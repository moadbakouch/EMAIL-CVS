from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database.database import get_db
from app.models.api import CandidateListRead, CandidateRead
from app.services.candidate_service import (
    candidates_by_ids,
    get_candidate,
    list_candidates,
    list_skill_names,
)
from app.services.vector_service import similar_candidate_ids

router = APIRouter(prefix="/api/candidates", tags=["candidates"])


@router.get("", response_model=CandidateListRead)
def candidates_index(
    min_experience: float | None = Query(default=None, ge=0),
    max_experience: float | None = Query(default=None, ge=0),
    skills: list[str] = Query(default_factory=list),
    db: Session = Depends(get_db),
) -> CandidateListRead:
    return CandidateListRead(
        candidates=list_candidates(db, min_experience, max_experience, skills),
        skills=list_skill_names(db),
    )


@router.get("/{candidate_id}", response_model=CandidateRead)
def candidates_show(candidate_id: str, db: Session = Depends(get_db)) -> CandidateRead:
    candidate = get_candidate(db, candidate_id)
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found.")
    return candidate


@router.get("/{candidate_id}/similar", response_model=list[CandidateRead])
def similar_candidates(candidate_id: str, db: Session = Depends(get_db)) -> list[CandidateRead]:
    if not get_candidate(db, candidate_id):
        raise HTTPException(status_code=404, detail="Candidate not found.")
    ids = similar_candidate_ids(candidate_id)
    return candidates_by_ids(db, ids)
