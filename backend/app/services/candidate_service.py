from __future__ import annotations

import logging
from pathlib import Path

from sqlalchemy import Select, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.models.api import CandidateExtract
from app.models.schema import Candidate, Skill, WorkHistory
from app.services.llm_service import extract_candidate_with_ollama
from app.services.pdf_service import RejectedDocument, assert_cv_like_pdf, extract_full_text
from app.services.vector_service import upsert_candidate_vector

logger = logging.getLogger(__name__)


def _clean_skill_name(name: str) -> str:
    return " ".join(name.strip().split())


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
    if extract.email:
        existing = db.scalar(select(Candidate).where(Candidate.email == extract.email))
        if existing:
            logger.info("Updating existing candidate with email %s", extract.email)
            candidate = existing
            candidate.skills.clear()
            candidate.work_history.clear()
        else:
            candidate = Candidate(document_path=str(document_path))
            db.add(candidate)
    else:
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
        skill = _skill_for_name(db, skill_name)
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
        extract = extract_candidate_with_ollama(resume_text)
        return create_candidate_from_extract(db, extract, file_path)
    except RejectedDocument:
        db.rollback()
        return None
    except IntegrityError:
        db.rollback()
        logger.exception("Candidate insert failed for %s", file_path)
        raise


def candidate_query() -> Select[tuple[Candidate]]:
    return select(Candidate).options(
        selectinload(Candidate.skills),
        selectinload(Candidate.work_history),
    )


def list_candidates(
    db: Session,
    min_experience: float | None = None,
    max_experience: float | None = None,
    skills: list[str] | None = None,
) -> list[Candidate]:
    statement = candidate_query().order_by(Candidate.parsed_at.desc())
    if min_experience is not None:
        statement = statement.where(Candidate.years_of_experience >= min_experience)
    if max_experience is not None:
        statement = statement.where(Candidate.years_of_experience <= max_experience)
    candidates = list(db.scalars(statement).unique().all())
    if skills:
        requested = {skill.lower() for skill in skills}
        candidates = [
            candidate
            for candidate in candidates
            if requested.issubset({skill.name.lower() for skill in candidate.skills})
        ]
    return candidates


def get_candidate(db: Session, candidate_id: str) -> Candidate | None:
    return db.scalar(candidate_query().where(Candidate.id == candidate_id))


def list_skill_names(db: Session) -> list[str]:
    return list(db.scalars(select(Skill.name).order_by(Skill.name)).all())


def candidates_by_ids(db: Session, ids: list[str]) -> list[Candidate]:
    if not ids:
        return []
    candidates = list(db.scalars(candidate_query().where(Candidate.id.in_(ids))).unique().all())
    by_id = {candidate.id: candidate for candidate in candidates}
    return [by_id[candidate_id] for candidate_id in ids if candidate_id in by_id]
