from __future__ import annotations

import logging
from pathlib import Path

from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models.api import CandidateExtract
from app.models.schema import Candidate, Collection, Skill, Tag, WorkHistory
from app.services.llm_service import extract_candidate
from app.services.pdf_service import RejectedDocument, assert_cv_like_pdf, extract_full_text
from app.services.vector_service import upsert_candidate_vector

logger = logging.getLogger(__name__)


def _clean_skill_name(name: str) -> str:
    return " ".join(name.strip().split())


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
    return skill


def create_candidate_from_extract(
    db: Session,
    extract: CandidateExtract,
    document_path: Path,
) -> Candidate:
    candidate = Candidate(document_path=str(document_path))
    db.add(candidate)

    candidate.first_name = extract.first_name
    candidate.last_name = extract.last_name
    candidate.email = extract.email
    candidate.phone = extract.phone
    candidate.location = extract.location
    candidate.years_of_experience = extract.years_of_experience
    candidate.seniority_level = extract.seniority_level
    candidate.document_path = str(document_path)

    for skill_name in extract.skills:
        cleaned = _clean_skill_name(skill_name)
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

    db.commit()
    db.refresh(candidate)
    upsert_candidate_vector(candidate)
    return candidate


def process_resume_file(db: Session, file_path: Path) -> Candidate | None:
    if not file_path.exists() or file_path.suffix.lower() != ".pdf":
        return None
    try:
        assert_cv_like_pdf(file_path)
        resume_text = extract_full_text(file_path)
        extract = extract_candidate(resume_text)
        return create_candidate_from_extract(db, extract, file_path)
    except RejectedDocument:
        db.rollback()
        return None
    except Exception as exc:
        logger.warning("LLM extraction failed for %s: %s", file_path.name, exc)
        db.rollback()
        return None


def candidate_query() -> Select[tuple[Candidate]]:
    return select(Candidate).options(
        selectinload(Candidate.skills),
        selectinload(Candidate.work_history),
        selectinload(Candidate.tags),
        selectinload(Candidate.collections),
    )


def list_candidates(
    db: Session,
    min_experience: float | None = None,
    max_experience: float | None = None,
    skills: list[str] | None = None,
    status: list[str] | None = None,
    tag_ids: list[str] | None = None,
    collection_id: str | None = None,
) -> list[Candidate]:
    statement = candidate_query().order_by(Candidate.parsed_at.desc())
    if min_experience is not None:
        statement = statement.where(
            or_(Candidate.years_of_experience >= min_experience, Candidate.years_of_experience.is_(None))
        )
    if max_experience is not None:
        statement = statement.where(
            or_(Candidate.years_of_experience <= max_experience, Candidate.years_of_experience.is_(None))
        )
    candidates = list(db.scalars(statement).unique().all())
    if skills:
        requested = {s.lower() for s in skills}
        candidates = [c for c in candidates if requested.issubset({s.name.lower() for s in c.skills})]
    if status:
        status_set = {s.lower() for s in status}
        candidates = [c for c in candidates if (c.status or "new").lower() in status_set]
    if tag_ids:
        tag_id_set = set(tag_ids)
        candidates = [c for c in candidates if tag_id_set.issubset({t.id for t in c.tags})]
    if collection_id:
        candidates = [c for c in candidates if any(col.id == collection_id for col in c.collections)]
    return candidates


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
    allowed = {"first_name", "last_name", "location", "years_of_experience", "seniority_level", "status"}
    for key, value in data.items():
        if key in allowed:
            setattr(candidate, key, value)
    db.commit()
    db.refresh(candidate)
    return candidate


def delete_candidate(db: Session, candidate_id: str) -> bool:
    candidate = db.get(Candidate, candidate_id)
    if not candidate:
        return False
    try:
        from app.services.vector_service import get_lance_table
        get_lance_table().delete(f"id = '{candidate_id}'")
    except Exception:
        pass
    db.delete(candidate)
    db.commit()
    return True
