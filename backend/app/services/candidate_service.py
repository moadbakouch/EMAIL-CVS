from __future__ import annotations

import json
import logging
import re
from collections import Counter
from datetime import date, datetime, time, timedelta
from pathlib import Path

from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models.api import (
    CandidateExtract,
    _coerce_str,
    _normalize_location,
    _normalize_name,
    _normalize_role,
    # aliased: candidate_service has its own dedup-only _normalize_phone
    # (digit-strip for duplicate matching) defined below — this one is the
    # display canonicalizer and must not be shadowed by it.
    _normalize_phone as _canonical_phone,
)
from app.models.schema import Candidate, CandidateNote, Collection, Skill, Tag, WorkHistory
from app.services.llm_service import extract_candidate, synthesize_profile
from app.services.pdf_service import (
    RejectedDocument,
    classify_pdf,
    move_to_rejected,
)
from app.services import search_service
from app.services.skill_aliases import canonicalize_skill
from app.services.vector_service import (
    get_embedding_model,
    search_by_text,
    upsert_candidate_vector,
)
from app.utils.text import normalize_for_keyword_scan

logger = logging.getLogger(__name__)


def _split_skill(raw: str) -> list[str]:
    """Models often return "Langages : C, Java, Python" or "React / Node / SQL"
    as one item — the >6-word/>50-char filter then silently drops it. Split
    into atomic skills first so they survive."""
    if not raw or not raw.strip():
        return []
    s = raw.strip()
    # Strip a leading "Category:" / "Label :" prefix (≤40 chars).
    s = re.sub(r"^[^:]{1,40}:\s*", "", s)
    # Drop parenthetical clarifiers ("(Ubuntu, etc.)") so we don't split inside them.
    s = re.sub(r"\s*\([^)]*\)", "", s).strip()
    parts = re.split(r"[,;/|•·]|\s[-–—]\s", s)
    out: list[str] = []
    for p in parts:
        p = p.strip(" .\t–-—")
        if not p or p.lower() in {"etc", "etc."} or len(p) > 50:
            continue
        out.append(p)
    return out or ([s] if s and s.lower() not in {"etc", "etc."} else [])


def _compute_experience_years(work_history) -> tuple[float | None, bool]:
    """Total *real work* experience from work_history date ranges.

    Education is structurally excluded (it is never a work_history entry);
    internships/jobs ARE entries so they count. Overlapping roles (e.g. job +
    freelance) are merged so concurrent time isn't double-counted.
    Returns (years, computed) — computed=False when no entry has usable dates.
    """
    today = date.today()
    intervals: list[tuple[date, date]] = []
    for item in work_history:
        start = item.start_date
        if not start:
            continue
        end = item.end_date or today
        if end > today:
            end = today
        if end < start:
            continue
        intervals.append((start, end))

    if not intervals:
        return None, False

    intervals.sort(key=lambda iv: iv[0])
    merged: list[list[date]] = [list(intervals[0])]
    for start, end in intervals[1:]:
        if start <= merged[-1][1]:
            if end > merged[-1][1]:
                merged[-1][1] = end
        else:
            merged.append([start, end])

    total_days = sum((end - start).days for start, end in merged)
    return total_days / 365.25, True


def _clean_skill_name(name: str) -> str:
    cleaned = " ".join(name.strip().split())
    return canonicalize_skill(cleaned) if cleaned else cleaned


def _is_skill_like(name: str) -> bool:
    if not name or len(name) > 50:
        return False
    words = name.split()
    if len(words) > 6:
        return False
    if name.endswith(".") or name.endswith(";"):
        return False
    return True


def _skill_for_name(db: Session, name: str) -> Skill | None:
    cleaned = _clean_skill_name(name)
    if not cleaned:
        return None
    existing = db.scalar(select(Skill).where(func.lower(Skill.name) == cleaned.lower()))
    if existing:
        return existing
    skill = Skill(name=cleaned)
    db.add(skill)
    # Flush so a follow-up case-insensitive lookup in the same session sees this row.
    db.flush()
    return skill


def create_candidate_from_extract(
    db: Session,
    extract: CandidateExtract,
    document_path: Path,
    resume_text: str | None = None,
) -> Candidate:
    # Run dedup lookup BEFORE adding the new row so the SELECT can't see it.
    duplicate_of = _find_duplicate(db, extract)
    needs_review = _compute_needs_review(extract)

    candidate = Candidate(document_path=str(document_path))
    db.add(candidate)

    candidate.first_name = extract.first_name
    candidate.last_name = extract.last_name
    candidate.email = extract.email
    candidate.phone = extract.phone
    candidate.location = extract.location
    # Experience = real work only. Computed from work_history date ranges so
    # education never inflates it. Date-less-but-has-jobs → trust the LLM
    # number but flag for review; no jobs at all (students) → 0.
    computed, did_compute = _compute_experience_years(extract.work_history)
    if did_compute:
        candidate.years_of_experience = computed
    elif extract.work_history:
        candidate.years_of_experience = extract.years_of_experience
        needs_review = True
    else:
        candidate.years_of_experience = 0.0
    candidate.seniority_level = extract.seniority_level
    candidate.role_category = extract.role_category
    candidate.cv_language = extract.cv_language
    candidate.document_path = str(document_path)

    for skill_name in extract.skills:
        for piece in _split_skill(skill_name):
            cleaned = _clean_skill_name(piece)
            if not _is_skill_like(cleaned):
                continue
            skill = _skill_for_name(db, cleaned)
            if skill and skill not in candidate.skills:
                candidate.skills.append(skill)

    for item in extract.work_history:
        candidate.work_history.append(
            WorkHistory(
                company_name=item.company,
                job_title=item.title,
                start_date=item.start_date,
                end_date=item.end_date,
            )
        )

    candidate.needs_review = needs_review
    candidate.duplicate_of = duplicate_of

    db.commit()
    db.refresh(candidate)
    upsert_candidate_vector(candidate, resume_text=resume_text)
    if resume_text:
        apply_profile_synthesis(db, candidate, resume_text)
    search_service.index_candidate(db, candidate)
    return candidate


def apply_profile_synthesis(
    db: Session, candidate: Candidate, resume_text: str
) -> bool:
    """Run the 2nd LLM pass and store the 4 export-template fields.

    Non-fatal: a synthesis/transport failure must not break ingestion or the
    request — it just leaves the fields as-is (NULL) for a later retry via the
    backfill/regenerate endpoints. Returns True if fields were updated.
    """
    full_name = " ".join(
        p for p in (candidate.first_name, candidate.last_name) if p
    ) or None
    try:
        fields = synthesize_profile(
            resume_text,
            full_name=full_name,
            years_of_experience=candidate.years_of_experience,
            seniority=candidate.seniority_level,
        )
    except Exception:
        logger.exception(
            "Profile synthesis failed for candidate %s — leaving fields unset",
            candidate.id,
        )
        return False
    candidate.diploma = fields.get("diploma")
    candidate.positioning = fields.get("positioning")
    candidate.profile_summary = fields.get("profile_summary")
    candidate.key_competencies = fields.get("key_competencies")
    db.commit()
    db.refresh(candidate)
    search_service.index_candidate(db, candidate)
    return True


_SENIORITY_FR = {
    "junior": "Junior", "jr": "Junior", "entry": "Junior", "débutant": "Junior",
    "debutant": "Junior", "stagiaire": "Junior", "intern": "Junior",
    "mid": "Mid", "medior": "Mid", "intermediate": "Mid",
    "intermédiaire": "Mid", "intermediaire": "Mid", "confirmé": "Mid",
    "confirme": "Mid",
    "senior": "Senior", "sr": "Senior", "expérimenté": "Senior",
    "experimente": "Senior",
    "lead": "Lead", "principal": "Lead", "staff": "Lead",
    "manager": "Lead", "head": "Lead",
}


def _normalize_seniority(value: str | None) -> str | None:
    s = _coerce_str(value)
    if not s:
        return None
    return _SENIORITY_FR.get(s.lower().strip(), s)


def backfill_candidate_normalization(db: Session) -> int:
    """Re-run name/location canonicalization over every existing candidate.

    Extraction-time normalization only touches *new* rows, so candidates
    imported before a normalizer change (or under an older rule) stay
    inconsistent — e.g. "Casablanca, Morocco" / "CASABLANCA, Morocco" /
    "Casablanca - Maroc" all coexist. The normalizers are idempotent, so
    running this on every startup only rewrites rows that actually differ
    and is a no-op once the list is consistent. Returns rows changed.
    """
    changed = 0
    for cand in db.scalars(select(Candidate)).all():
        dirty = False
        new_first = _normalize_name(cand.first_name)
        new_last = _normalize_name(cand.last_name)
        new_loc = _normalize_location(cand.location)
        new_email = cand.email.lower() if cand.email else cand.email
        new_phone = _canonical_phone(cand.phone, new_loc)
        new_seniority = _normalize_seniority(cand.seniority_level)
        # Adopt the expanded poste taxonomy on old rows; keep the prior value
        # if it maps to nothing rather than nulling a known role.
        new_role = _normalize_role(cand.role_category) or _coerce_str(cand.role_category)
        if (
            new_first != cand.first_name
            or new_last != cand.last_name
            or new_loc != cand.location
            or new_email != cand.email
            or new_phone != cand.phone
            or new_seniority != cand.seniority_level
            or new_role != cand.role_category
        ):
            cand.first_name = new_first
            cand.last_name = new_last
            cand.location = new_loc
            cand.email = new_email
            cand.phone = new_phone
            cand.seniority_level = new_seniority
            cand.role_category = new_role
            dirty = True
        # Poste column = work_history[0].job_title; clean dashes/whitespace on
        # every role so the same title renders identically across rows.
        for wh in cand.work_history:
            clean_title = _coerce_str(wh.job_title)
            clean_company = _coerce_str(wh.company_name)
            if clean_title != wh.job_title or clean_company != wh.company_name:
                wh.job_title = clean_title
                wh.company_name = clean_company
                dirty = True
        if dirty:
            changed += 1
    if changed:
        db.commit()
        logger.info("Backfill normalized %d candidate(s)", changed)
    _backfill_skill_canonicalization(db)
    # Keep the Spotlight index consistent with the backfilled data.
    search_service.reindex_all(db)
    return changed


def _backfill_skill_canonicalization(db: Session) -> int:
    """Re-run skill_aliases over every existing Skill row and merge variants
    that now collapse to the same canonical name (e.g. an old "ReactJS" row
    folds into "React"). Idempotent — a no-op once the table is canonical.
    Returns the number of skill rows removed by merging."""
    merged = 0
    skills = list(db.scalars(select(Skill)).all())
    by_lower: dict[str, Skill] = {}
    for sk in skills:
        if sk.name and sk.name.lower() not in by_lower:
            by_lower[sk.name.lower()] = sk
    for sk in skills:
        canon = _clean_skill_name(sk.name or "")
        if not canon or canon == sk.name:
            continue
        target = by_lower.get(canon.lower())
        if target is None or target.id == sk.id:
            sk.name = canon  # simple rename; no collision
            by_lower[canon.lower()] = sk
            continue
        # Collision: move every candidate of `sk` onto `target`, drop `sk`.
        for cand in list(sk.candidates):
            if target not in cand.skills:
                cand.skills.append(target)
            cand.skills.remove(sk)
        db.delete(sk)
        merged += 1
    if merged or any(s in db.dirty for s in skills):
        db.commit()
    if merged:
        logger.info("Backfill merged %d duplicate skill(s)", merged)
    return merged


def _extract_is_not_cv(extract: CandidateExtract) -> bool:
    """True when the LLM extracted nothing that identifies a person/CV."""
    return not (
        extract.first_name
        or extract.last_name
        or extract.email
        or extract.work_history
        or extract.skills
    )


def process_resume_file(db: Session, file_path: Path) -> Candidate | None:
    if not file_path.exists() or file_path.suffix.lower() != ".pdf":
        return None
    # Idempotency: the same path can be queued more than once (startup scan +
    # watcher + /api/index + /api/restart-workers) and extraction is slow, so
    # without this guard the file becomes two candidate rows. If a candidate
    # already exists for this exact document, this run is a no-op.
    already = db.scalar(
        select(Candidate.id).where(Candidate.document_path == str(file_path))
    )
    if already:
        logger.info("Skipping %s — candidate already exists for this file", file_path.name)
        return None
    try:
        verdict, resume_text = classify_pdf(file_path)
        extract = extract_candidate(resume_text)
        # For borderline PDFs the LLM is the arbiter: if it found no name,
        # no email, no jobs and no skills, it isn't a CV — reject it now so
        # it doesn't pollute the list with an empty row.
        if verdict == "uncertain" and _extract_is_not_cv(extract):
            move_to_rejected(file_path)
            raise RejectedDocument(
                f"LLM found no CV content: {file_path.name}"
            )
        return create_candidate_from_extract(db, extract, file_path, resume_text=resume_text)
    except RejectedDocument:
        # Terminal: file is moved to rejected_pdfs/. Safe to mark as ingested.
        db.rollback()
        return None
    except Exception:
        # Transient (Ollama timeout, network, LLM JSON parse, etc.).
        # Roll back and re-raise so the caller does NOT record this file in
        # ingested_files — that way the next startup re-queues it for retry.
        db.rollback()
        raise


def candidate_query() -> Select[tuple[Candidate]]:
    return select(Candidate).options(
        selectinload(Candidate.skills),
        selectinload(Candidate.work_history),
        selectinload(Candidate.tags),
        selectinload(Candidate.collections),
    )


def _normalize_phone(value: str | None) -> str:
    """Strip everything except digits so '+33 6 12 34 56 78' == '0033612345678' won't match
    but '06 12 34 56 78' == '0612345678' and '00 33 6 12 34 56 78' == '0033612345678' do."""
    if not value:
        return ""
    return "".join(ch for ch in value if ch.isdigit())


def _find_duplicate_root(db: Session, candidate_id: str) -> str:
    """Walk duplicate_of chain to the root."""
    visited: set[str] = set()
    current = candidate_id
    while current not in visited:
        visited.add(current)
        parent = db.scalar(select(Candidate.duplicate_of).where(Candidate.id == current))
        if not parent:
            return current
        current = parent
    return current


def _find_duplicate(db: Session, extract: CandidateExtract) -> str | None:
    """Return the id of the oldest existing candidate that matches `extract` on email
    or digits-normalized phone, or None. Returns the root if the match itself is
    already a duplicate (so chains collapse to one root).

    Caller must invoke this BEFORE adding the new candidate to the session, otherwise
    the in-progress row could match itself after autoflush.
    """
    email = (extract.email or "").strip().lower()
    phone_digits = _normalize_phone(extract.phone)
    if not email and not phone_digits:
        return None

    statement = select(Candidate.id, Candidate.email, Candidate.phone, Candidate.parsed_at)
    conditions = []
    if email:
        conditions.append(func.lower(Candidate.email) == email)
    if phone_digits:
        # SQLite can't strip in SQL portably — fetch a superset by any non-null phone,
        # then digits-normalize and compare in Python.
        conditions.append(Candidate.phone.isnot(None))
    statement = statement.where(or_(*conditions))

    rows = list(db.execute(statement).all())
    matches: list[tuple[str, datetime]] = []
    for row in rows:
        row_email = (row.email or "").strip().lower()
        row_phone = _normalize_phone(row.phone)
        if email and row_email == email:
            matches.append((row.id, row.parsed_at))
        elif phone_digits and row_phone and row_phone == phone_digits:
            matches.append((row.id, row.parsed_at))
    if not matches:
        return None
    matches.sort(key=lambda t: t[1])  # oldest first
    return _find_duplicate_root(db, matches[0][0])


def _compute_needs_review(extract: CandidateExtract) -> bool:
    """A row needs review if extraction looks too thin to trust."""
    no_identity = not any([extract.first_name, extract.last_name, extract.email, extract.phone])
    skill_count = sum(1 for s in extract.skills if _is_skill_like(_clean_skill_name(s)))
    return no_identity or skill_count < 2 or len(extract.work_history) == 0


def _fallback_text_match(candidate: Candidate, q: str) -> bool:
    haystack = " ".join(
        part for part in (
            candidate.first_name,
            candidate.last_name,
            candidate.email,
            candidate.location,
            " ".join(s.name for s in candidate.skills),
            " ".join(w.job_title or "" for w in candidate.work_history),
            " ".join(w.company_name or "" for w in candidate.work_history),
        ) if part
    ).lower()
    return q in haystack


def list_candidates(
    db: Session,
    min_experience: float | None = None,
    max_experience: float | None = None,
    skills: list[str] | None = None,
    status: list[str] | None = None,
    tag_ids: list[str] | None = None,
    collection_id: str | None = None,
    query: str | None = None,
    location_contains: list[str] | None = None,
    seniority: list[str] | None = None,
    parsed_after: date | None = None,
    parsed_before: date | None = None,
    has_email: bool | None = None,
    has_phone: bool | None = None,
    role_category: list[str] | None = None,
    cv_language: list[str] | None = None,
    duplicates_only: bool | None = None,
    needs_review: bool | None = None,
    favorites_only: bool | None = None,
    skills_match_any: bool = False,
    diploma_levels: list[str] | None = None,
    company_contains: str | None = None,
    has_work_history: bool | None = None,
    exclude_archived: bool = False,
    sort: str | None = None,
    deleted_only: bool = False,
) -> list[Candidate]:
    # Smart folders: a collection whose kind == "smart" defines membership by
    # stored filter `rules` instead of explicit M2M rows. Merge those rules
    # into the params (caller-supplied values win so the UI can further
    # narrow a smart folder) and clear collection_id so the manual M2M filter
    # below is skipped — this reuses the entire normal filter pipeline.
    if collection_id:
        _coll = db.get(Collection, collection_id)
        if _coll is not None and _coll.kind == "smart":
            try:
                _rules = json.loads(_coll.rules or "{}")
            except (ValueError, TypeError):
                _rules = {}
            if not skills:
                skills = _rules.get("skills") or None
            if not status:
                status = _rules.get("status") or None
            if not seniority:
                seniority = _rules.get("seniority") or None
            if not role_category:
                role_category = _rules.get("role_category") or None
            if not cv_language:
                cv_language = _rules.get("cv_language") or None
            if not location_contains:
                location_contains = _rules.get("location_contains") or None
            if min_experience is None:
                min_experience = _rules.get("min_experience")
            if max_experience is None:
                max_experience = _rules.get("max_experience")
            if has_email is None:
                has_email = _rules.get("has_email")
            if has_phone is None:
                has_phone = _rules.get("has_phone")
            if needs_review is None:
                needs_review = _rules.get("needs_review")
            if favorites_only is None:
                favorites_only = _rules.get("favorites_only")
            if not skills_match_any:
                skills_match_any = bool(_rules.get("skills_match_any"))
            if not diploma_levels:
                diploma_levels = _rules.get("diploma_levels") or None
            if not company_contains:
                company_contains = _rules.get("company_contains") or None
            if has_work_history is None:
                has_work_history = _rules.get("has_work_history")
            if not exclude_archived:
                exclude_archived = bool(_rules.get("exclude_archived"))
            collection_id = None

    if sort == "exp_desc":
        order = (func.coalesce(Candidate.years_of_experience, -1.0).desc(), Candidate.parsed_at.desc())
    elif sort == "exp_asc":
        order = (func.coalesce(Candidate.years_of_experience, 1e9).asc(), Candidate.parsed_at.desc())
    elif sort == "name":
        order = (
            func.lower(func.coalesce(Candidate.last_name, Candidate.first_name, "")).asc(),
            func.lower(func.coalesce(Candidate.first_name, "")).asc(),
        )
    else:  # "recent" (default)
        order = (Candidate.parsed_at.desc(),)
    statement = candidate_query().order_by(*order)
    # Recently-deleted view shows only soft-deleted rows; every other view
    # hides them.
    if deleted_only:
        statement = statement.where(Candidate.deleted_at.isnot(None))
    else:
        statement = statement.where(Candidate.deleted_at.is_(None))
    if min_experience is not None:
        statement = statement.where(
            or_(Candidate.years_of_experience >= min_experience, Candidate.years_of_experience.is_(None))
        )
    if max_experience is not None:
        statement = statement.where(
            or_(Candidate.years_of_experience <= max_experience, Candidate.years_of_experience.is_(None))
        )
    if seniority:
        statement = statement.where(Candidate.seniority_level.in_(seniority))
    if role_category:
        statement = statement.where(Candidate.role_category.in_(role_category))
    if cv_language:
        statement = statement.where(Candidate.cv_language.in_(cv_language))
    if duplicates_only is True:
        statement = statement.where(Candidate.duplicate_of.isnot(None))
    elif duplicates_only is False:
        statement = statement.where(Candidate.duplicate_of.is_(None))
    if needs_review is not None:
        statement = statement.where(Candidate.needs_review.is_(needs_review))
    if parsed_after is not None:
        statement = statement.where(Candidate.parsed_at >= datetime.combine(parsed_after, time.min))
    if parsed_before is not None:
        # `parsed_before` is inclusive (end-of-day): treat as < next day 00:00.
        statement = statement.where(
            Candidate.parsed_at < datetime.combine(parsed_before + timedelta(days=1), time.min)
        )
    if has_email is True:
        statement = statement.where(Candidate.email.isnot(None), func.trim(Candidate.email) != "")
    elif has_email is False:
        statement = statement.where(
            or_(Candidate.email.is_(None), func.trim(Candidate.email) == "")
        )
    if has_phone is True:
        statement = statement.where(Candidate.phone.isnot(None), func.trim(Candidate.phone) != "")
    elif has_phone is False:
        statement = statement.where(
            or_(Candidate.phone.is_(None), func.trim(Candidate.phone) == "")
        )

    if skills:
        lowered = [s.lower() for s in skills]
        if skills_match_any:
            statement = statement.where(
                Candidate.skills.any(func.lower(Skill.name).in_(lowered))
            )
        else:
            for s_lower in lowered:
                statement = statement.where(
                    Candidate.skills.any(func.lower(Skill.name) == s_lower)
                )
    if favorites_only is True:
        statement = statement.where(Candidate.is_favorite.is_(True))
    elif favorites_only is False:
        statement = statement.where(Candidate.is_favorite.is_(False))
    if exclude_archived:
        statement = statement.where(
            func.lower(func.coalesce(Candidate.status, "new")) != "archived"
        )
    if has_work_history is True:
        statement = statement.where(Candidate.work_history.any())
    elif has_work_history is False:
        statement = statement.where(~Candidate.work_history.any())
    if company_contains and company_contains.strip():
        needle = company_contains.strip().lower()
        statement = statement.where(
            Candidate.work_history.any(
                func.lower(WorkHistory.company_name).contains(needle)
            )
        )
    if diploma_levels:
        statement = statement.where(
            or_(*[Candidate.diploma.like(f"{lvl}%") for lvl in diploma_levels])
        )
    if status:
        status_lower = [s.lower() for s in status]
        statement = statement.where(
            func.lower(func.coalesce(Candidate.status, "new")).in_(status_lower)
        )
    if tag_ids:
        for tid in tag_ids:
            statement = statement.where(Candidate.tags.any(Tag.id == tid))
    if collection_id:
        statement = statement.where(
            Candidate.collections.any(Collection.id == collection_id)
        )

    candidates = list(db.scalars(statement).unique().all())

    if location_contains:
        needles = [normalize_for_keyword_scan(t) for t in location_contains if t and t.strip()]
        if needles:
            candidates = [
                c for c in candidates
                if c.location and any(n in normalize_for_keyword_scan(c.location) for n in needles)
            ]

    if query and query.strip():
        q = query.strip()
        if get_embedding_model() is not None:
            cid_set = {c.id for c in candidates}
            scored = search_by_text(q, cid_set, limit=200)
            by_id = {c.id: c for c in candidates}
            candidates = [by_id[cid] for cid, _score in scored if cid in by_id]
        else:
            # Embedding model disabled — degrade to substring match across fields.
            q_lower = q.lower()
            candidates = [c for c in candidates if _fallback_text_match(c, q_lower)]
    return candidates


_FACET_RULE_KEYS = (
    "min_experience", "max_experience", "skills", "status", "seniority",
    "role_category", "cv_language", "location_contains", "has_email",
    "has_phone", "needs_review", "collection_id", "tag_ids", "query",
    "favorites_only", "skills_match_any", "diploma_levels",
    "company_contains", "has_work_history", "exclude_archived",
)


def facet_counts(db: Session, filters: dict) -> dict[str, list[dict]]:
    """Counts per poste / statut / séniorité / top compétences over the
    candidate set matching `filters` (same kwargs as list_candidates). Drives
    the sidebar facet badges."""
    kwargs = {k: filters.get(k) for k in _FACET_RULE_KEYS if filters.get(k) is not None}
    matched = list_candidates(db, **kwargs)
    postes: Counter[str] = Counter()
    statuses: Counter[str] = Counter()
    seniorities: Counter[str] = Counter()
    skills: Counter[str] = Counter()
    for c in matched:
        if c.role_category:
            postes[c.role_category] += 1
        statuses[(c.status or "new").lower()] += 1
        if c.seniority_level:
            seniorities[c.seniority_level] += 1
        for s in c.skills:
            skills[s.name] += 1

    def _items(counter: Counter[str], limit: int | None = None) -> list[dict]:
        ordered = sorted(counter.items(), key=lambda kv: (-kv[1], kv[0]))
        if limit:
            ordered = ordered[:limit]
        return [{"value": k, "count": v} for k, v in ordered]

    return {
        "total": [{"value": "all", "count": len(matched)}],
        "postes": _items(postes),
        "statuts": _items(statuses),
        "seniorites": _items(seniorities),
        "competences": _items(skills, limit=40),
    }


def merge_candidates(db: Session, source_id: str, target_id: str) -> Candidate | None:
    """Fold a duplicate `source` into `target`: move skills, work history,
    tags, collections and notes onto target, fill blank AI fields from
    source, then soft-delete source (reversible). Returns the target."""
    if source_id == target_id:
        return db.scalar(candidate_query().where(Candidate.id == target_id))
    source = db.scalar(candidate_query().where(Candidate.id == source_id))
    target = db.scalar(candidate_query().where(Candidate.id == target_id))
    if source is None or target is None:
        return None

    for sk in list(source.skills):
        if sk not in target.skills:
            target.skills.append(sk)
    for wh in list(source.work_history):
        wh.candidate_id = target.id
        wh.candidate = target
    for tg in list(source.tags):
        if tg not in target.tags:
            target.tags.append(tg)
    for col in list(source.collections):
        if col not in target.collections:
            target.collections.append(col)
    for note in db.scalars(
        select(CandidateNote).where(CandidateNote.candidate_id == source_id)
    ).all():
        note.candidate_id = target.id
    for field in ("diploma", "positioning", "profile_summary", "key_competencies"):
        if not getattr(target, field) and getattr(source, field):
            setattr(target, field, getattr(source, field))
    if (not target.email) and source.email:
        target.email = source.email
    if (not target.phone) and source.phone:
        target.phone = source.phone

    source.deleted_at = datetime.utcnow()
    source.duplicate_of = target.id
    db.commit()
    db.refresh(target)
    search_service.index_candidate(db, target)
    search_service.remove_candidate(db, source_id)
    return target


def get_candidate(db: Session, candidate_id: str) -> Candidate | None:
    return db.scalar(candidate_query().where(Candidate.id == candidate_id))


def list_skill_names(db: Session) -> list[str]:
    return list(db.scalars(select(Skill.name).order_by(Skill.name)).all())


def candidates_by_ids(db: Session, ids: list[str]) -> list[Candidate]:
    if not ids:
        return []
    candidates = list(db.scalars(candidate_query().where(Candidate.id.in_(ids))).unique().all())
    by_id = {c.id: c for c in candidates}
    return [by_id[cid] for cid in ids if cid in by_id]


def patch_candidate(db: Session, candidate_id: str, data: dict) -> Candidate | None:
    candidate = db.scalar(candidate_query().where(Candidate.id == candidate_id))
    if not candidate:
        return None
    allowed = {
        "first_name", "last_name", "location", "years_of_experience",
        "seniority_level", "status", "needs_review", "is_favorite",
        "diploma", "positioning", "profile_summary", "key_competencies",
    }
    for key, value in data.items():
        if key in allowed:
            setattr(candidate, key, value)
    db.commit()
    db.refresh(candidate)
    search_service.index_candidate(db, candidate)
    return candidate


def soft_delete_candidate(db: Session, candidate_id: str) -> bool:
    """Move a candidate to 'recently deleted' (reversible)."""
    candidate = db.get(Candidate, candidate_id)
    if not candidate:
        return False
    candidate.deleted_at = datetime.utcnow()
    db.commit()
    return True


def restore_candidate(db: Session, candidate_id: str) -> bool:
    """Bring a soft-deleted candidate back to the live list."""
    candidate = db.get(Candidate, candidate_id)
    if not candidate:
        return False
    candidate.deleted_at = None
    db.commit()
    return True


def delete_candidate(db: Session, candidate_id: str) -> bool:
    """Permanent purge — removes the row, its notes and its vector."""
    candidate = db.get(Candidate, candidate_id)
    if not candidate:
        return False
    # CandidateNote has no relationship/cascade on Candidate, and SQLite FK
    # enforcement is off — clean up notes explicitly to avoid orphans.
    notes_to_delete = list(db.scalars(select(CandidateNote).where(CandidateNote.candidate_id == candidate_id)))
    for note in notes_to_delete:
        db.delete(note)
    try:
        from app.services.vector_service import get_lance_table
        if re.fullmatch(r"[0-9a-f-]{36}", candidate_id):
            get_lance_table().delete(f"id = '{candidate_id}'")
    except Exception:
        pass
    db.delete(candidate)
    db.commit()
    search_service.remove_candidate(db, candidate_id)
    return True
