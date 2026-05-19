"""Spotlight search — SQLite FTS5 lexical index + optional semantic blend.

`candidate_fts` (created in database._migrate_db, guarded) is a standalone
FTS5 table kept in sync via `index_candidate` at every candidate mutation
point. `search()` returns results grouped like macOS Spotlight: matching
candidates plus pivotable facet suggestions (postes / compétences / parcours)
derived from the matched set.

If FTS5 is unavailable (older SQLite build) every function degrades to a
Python substring scan so search still works, just slower / unranked.
"""
from __future__ import annotations

import logging
import re
from collections import Counter
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.models.schema import Candidate
from app.services.vector_service import get_embedding_model, search_by_text

logger = logging.getLogger(__name__)

_FTS_COLUMNS = (
    "candidate_id", "full_name", "email", "phone", "titles", "companies",
    "skills", "location", "role_category", "positioning",
    "key_competencies", "profile_summary",
)


def _row_for(candidate: Candidate) -> dict[str, str]:
    titles = " ".join(w.job_title or "" for w in candidate.work_history)
    companies = " ".join(w.company_name or "" for w in candidate.work_history)
    skills = " ".join(s.name for s in candidate.skills)
    full_name = " ".join(
        p for p in (candidate.first_name, candidate.last_name) if p
    )
    return {
        "candidate_id": candidate.id,
        "full_name": full_name,
        "email": candidate.email or "",
        "phone": candidate.phone or "",
        "titles": titles,
        "companies": companies,
        "skills": skills,
        "location": candidate.location or "",
        "role_category": candidate.role_category or "",
        "positioning": candidate.positioning or "",
        "key_competencies": candidate.key_competencies or "",
        "profile_summary": candidate.profile_summary or "",
    }


def _fts_available(db: Session) -> bool:
    try:
        db.execute(text("SELECT 1 FROM candidate_fts LIMIT 1"))
        return True
    except OperationalError:
        return False


def index_candidate(db: Session, candidate: Candidate) -> None:
    """Upsert one candidate into the FTS index. No-op if FTS5 is unavailable.
    Must be called after the candidate (and its skills/work_history) is
    committed so the relationships are populated."""
    try:
        db.execute(
            text("DELETE FROM candidate_fts WHERE candidate_id = :cid"),
            {"cid": candidate.id},
        )
        cols = ", ".join(_FTS_COLUMNS)
        placeholders = ", ".join(f":{c}" for c in _FTS_COLUMNS)
        db.execute(
            text(f"INSERT INTO candidate_fts ({cols}) VALUES ({placeholders})"),
            _row_for(candidate),
        )
        db.commit()
    except OperationalError:
        db.rollback()  # FTS5 not compiled in — search uses the fallback path
    except Exception:
        db.rollback()
        logger.exception("FTS index failed for candidate %s", candidate.id)


def remove_candidate(db: Session, candidate_id: str) -> None:
    try:
        db.execute(
            text("DELETE FROM candidate_fts WHERE candidate_id = :cid"),
            {"cid": candidate_id},
        )
        db.commit()
    except OperationalError:
        db.rollback()
    except Exception:
        db.rollback()


def reindex_all(db: Session) -> int:
    """Rebuild the whole FTS index from the candidates table. Idempotent;
    called once per startup after the taxonomy/skill backfill."""
    if not _fts_available(db):
        return 0
    try:
        db.execute(text("DELETE FROM candidate_fts"))
        n = 0
        for cand in db.scalars(select(Candidate)).all():
            cols = ", ".join(_FTS_COLUMNS)
            placeholders = ", ".join(f":{c}" for c in _FTS_COLUMNS)
            db.execute(
                text(f"INSERT INTO candidate_fts ({cols}) VALUES ({placeholders})"),
                _row_for(cand),
            )
            n += 1
        db.commit()
        logger.info("Rebuilt candidate_fts (%d rows)", n)
        return n
    except Exception:
        db.rollback()
        logger.exception("FTS reindex failed")
        return 0


_FTS_TOKEN = re.compile(r"[0-9A-Za-zÀ-ÿ]+")


def _match_expr(q: str) -> str:
    """Turn free user text into a safe FTS5 MATCH expression: keep only
    alphanumeric word tokens (drops all punctuation that would be an FTS5
    syntax error), quote each and add a prefix '*' so partial words match
    as you type. Tokens are AND-ed."""
    tokens = _FTS_TOKEN.findall(q)
    return " ".join(f'"{t}"*' for t in tokens)


def search(db: Session, q: str, limit: int = 20) -> dict[str, Any]:
    """Grouped Spotlight result for query `q`."""
    q = (q or "").strip()
    empty = {"candidats": [], "postes": [], "competences": [], "parcours": []}
    if not q:
        return empty

    # 1. Lexical candidate ids (FTS bm25) — falls back to substring scan.
    ranked_ids: list[str] = []
    snippets: dict[str, str] = {}
    fts = _fts_available(db)
    if fts:
        try:
            rows = db.execute(
                text(
                    "SELECT candidate_id, bm25(candidate_fts) AS rank, "
                    "snippet(candidate_fts, -1, '', '', ' … ', 12) AS snip "
                    "FROM candidate_fts WHERE candidate_fts MATCH :m "
                    "ORDER BY rank LIMIT :lim"
                ),
                {"m": _match_expr(q), "lim": limit * 3},
            ).all()
            for r in rows:
                ranked_ids.append(r.candidate_id)
                snippets[r.candidate_id] = (r.snip or "").strip()
        except OperationalError:
            fts = False

    # 2. Semantic blend: fold in vector hits (different recall than lexical).
    if get_embedding_model() is not None:
        for cid, _score in search_by_text(q, None, limit):
            if cid not in ranked_ids:
                ranked_ids.append(cid)

    # Load live (non-deleted) candidates, preserving rank order.
    from app.services.candidate_service import _fallback_text_match, candidate_query

    if ranked_ids:
        found = db.scalars(
            candidate_query().where(
                Candidate.id.in_(ranked_ids), Candidate.deleted_at.is_(None)
            )
        ).unique().all()
        by_id = {c.id: c for c in found}
        candidates = [by_id[cid] for cid in ranked_ids if cid in by_id]
    else:
        # No FTS and no vectors → substring scan over the live list.
        live = db.scalars(
            candidate_query().where(Candidate.deleted_at.is_(None))
        ).unique().all()
        ql = q.lower()
        candidates = [c for c in live if _fallback_text_match(c, ql)]

    candidates = candidates[: limit * 3]

    # 3. Build grouped output + facet suggestions from the matched set.
    ql = q.lower()
    cand_out = []
    for c in candidates[:limit]:
        name = " ".join(p for p in (c.first_name, c.last_name) if p) or "Sans nom"
        title = (c.work_history[0].job_title if c.work_history else None) or c.seniority_level or ""
        cand_out.append({
            "id": c.id,
            "name": name,
            "title": title,
            "location": c.location,
            "role_category": c.role_category,
            "snippet": snippets.get(c.id, ""),
        })

    poste_counts: Counter[str] = Counter()
    skill_counts: Counter[str] = Counter()
    parcours_counts: Counter[str] = Counter()
    for c in candidates:
        if c.role_category:
            poste_counts[c.role_category] += 1
        for s in c.skills:
            skill_counts[s.name] += 1
        for w in c.work_history:
            if w.company_name:
                parcours_counts[w.company_name] += 1

    def _top(counter: Counter[str], prefer_q: bool) -> list[dict[str, Any]]:
        items = sorted(
            counter.items(),
            key=lambda kv: (-(ql in kv[0].lower()) if prefer_q else 0, -kv[1], kv[0]),
        )
        return [{"value": k, "count": v} for k, v in items[:6]]

    return {
        "candidats": cand_out,
        "postes": _top(poste_counts, prefer_q=True),
        "competences": _top(skill_counts, prefer_q=True),
        "parcours": _top(parcours_counts, prefer_q=True),
    }
