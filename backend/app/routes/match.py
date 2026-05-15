"""Job-description matching endpoint.

Embeds a free-text JD, ranks candidates by cosine similarity against their
stored resume embedding, and returns the top-k with scores. Optional filters
mirror the shape used by /api/candidates so a JD search can be scoped to
e.g. a specific role/location/seniority.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database.database import get_db
from app.models.api import (
    CandidateRead,
    MatchFilters,
    MatchRequest,
    MatchResponse,
    MatchResult,
)
from app.services.candidate_service import list_candidates
from app.services.vector_service import get_embedding_model, search_by_text

router = APIRouter(prefix="/api", tags=["match"])


@router.post("/match", response_model=MatchResponse)
def match_jd(payload: MatchRequest, db: Session = Depends(get_db)) -> MatchResponse:
    jd = (payload.jd or "").strip()
    if not jd:
        raise HTTPException(status_code=400, detail="Field 'jd' must not be empty.")
    if get_embedding_model() is None:
        raise HTTPException(
            status_code=503,
            detail="Embedding model is not loaded; semantic match is unavailable.",
        )
    filters = payload.filters or MatchFilters()
    pool = list_candidates(
        db,
        min_experience=filters.min_experience,
        max_experience=filters.max_experience,
        skills=filters.skills,
        status=filters.status,
        tag_ids=filters.tag_ids,
        collection_id=filters.collection_id,
        location_contains=filters.location_contains,
        seniority=filters.seniority,
        parsed_after=filters.parsed_after,
        parsed_before=filters.parsed_before,
        has_email=filters.has_email,
        has_phone=filters.has_phone,
        role_category=filters.role_category,
        cv_language=filters.cv_language,
        duplicates_only=filters.duplicates_only,
        needs_review=filters.needs_review,
    )
    pool_by_id = {c.id: c for c in pool}
    scored = search_by_text(jd, set(pool_by_id.keys()), limit=payload.top_k)
    results = [
        MatchResult(candidate=CandidateRead.model_validate(pool_by_id[cid]), score=score)
        for cid, score in scored
        if cid in pool_by_id
    ]
    return MatchResponse(results=results)
