from __future__ import annotations

import csv
import io
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database.database import get_db
from app.models.api import CandidateListRead, CandidatePatch, CandidateRead
from app.models.schema import Candidate, Collection, Tag
from app.services.candidate_service import (
    candidates_by_ids,
    delete_candidate,
    get_candidate,
    list_candidates,
    list_skill_names,
    patch_candidate,
    restore_candidate,
    soft_delete_candidate,
)
from app.services.vector_service import similar_candidate_ids

router = APIRouter(prefix="/api/candidates", tags=["candidates"])


@router.get("/export")
def export_candidates(
    min_experience: float | None = Query(default=None, ge=0),
    max_experience: float | None = Query(default=None, ge=0),
    skills: list[str] = Query(default_factory=list),
    status: list[str] = Query(default_factory=list),
    tag_ids: list[str] = Query(default_factory=list),
    collection_id: str | None = Query(default=None),
    q: str | None = Query(default=None),
    location_contains: list[str] = Query(default_factory=list),
    seniority: list[str] = Query(default_factory=list),
    parsed_after: date | None = Query(default=None),
    parsed_before: date | None = Query(default=None),
    has_email: bool | None = Query(default=None),
    has_phone: bool | None = Query(default=None),
    role_category: list[str] = Query(default_factory=list),
    cv_language: list[str] = Query(default_factory=list),
    duplicates_only: bool | None = Query(default=None),
    needs_review: bool | None = Query(default=None),
    db: Session = Depends(get_db),
) -> Response:
    candidates = list_candidates(
        db,
        min_experience=min_experience,
        max_experience=max_experience,
        skills=skills or None,
        status=status or None,
        tag_ids=tag_ids or None,
        collection_id=collection_id,
        query=q,
        location_contains=location_contains or None,
        seniority=seniority or None,
        parsed_after=parsed_after,
        parsed_before=parsed_before,
        has_email=has_email,
        has_phone=has_phone,
        role_category=role_category or None,
        cv_language=cv_language or None,
        duplicates_only=duplicates_only,
        needs_review=needs_review,
    )
    output = io.StringIO()
    writer = csv.DictWriter(
        output,
        fieldnames=["name", "email", "phone", "location", "years_experience", "title", "skills", "status", "tags"],
    )
    writer.writeheader()
    for c in candidates:
        name = " ".join(filter(None, [c.first_name, c.last_name])) or ""
        title = (c.work_history[0].job_title if c.work_history else None) or c.seniority_level or ""
        writer.writerow({
            "name": name,
            "email": c.email or "",
            "phone": c.phone or "",
            "location": c.location or "",
            "years_experience": c.years_of_experience or "",
            "title": title,
            "skills": ", ".join(s.name for s in c.skills),
            "status": c.status,
            "tags": ", ".join(t.name for t in c.tags),
        })
    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=candidates.csv"},
    )


@router.get("", response_model=CandidateListRead)
def candidates_index(
    min_experience: float | None = Query(default=None, ge=0),
    max_experience: float | None = Query(default=None, ge=0),
    skills: list[str] = Query(default_factory=list),
    status: list[str] = Query(default_factory=list),
    tag_ids: list[str] = Query(default_factory=list),
    collection_id: str | None = Query(default=None),
    q: str | None = Query(default=None),
    location_contains: list[str] = Query(default_factory=list),
    seniority: list[str] = Query(default_factory=list),
    parsed_after: date | None = Query(default=None),
    parsed_before: date | None = Query(default=None),
    has_email: bool | None = Query(default=None),
    has_phone: bool | None = Query(default=None),
    role_category: list[str] = Query(default_factory=list),
    cv_language: list[str] = Query(default_factory=list),
    duplicates_only: bool | None = Query(default=None),
    needs_review: bool | None = Query(default=None),
    deleted_only: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> CandidateListRead:
    candidates = list_candidates(
        db,
        deleted_only=deleted_only,
        min_experience=min_experience,
        max_experience=max_experience,
        skills=skills or None,
        status=status or None,
        tag_ids=tag_ids or None,
        collection_id=collection_id,
        query=q,
        location_contains=location_contains or None,
        seniority=seniority or None,
        parsed_after=parsed_after,
        parsed_before=parsed_before,
        has_email=has_email,
        has_phone=has_phone,
        role_category=role_category or None,
        cv_language=cv_language or None,
        duplicates_only=duplicates_only,
        needs_review=needs_review,
    )
    total_candidates = db.scalar(
        select(func.count()).select_from(Candidate).where(Candidate.deleted_at.is_(None))
    ) or 0
    return CandidateListRead(
        candidates=candidates,
        skills=list_skill_names(db),
        total_candidates=total_candidates,
        filtered_candidates=len(candidates),
    )


@router.get("/{candidate_id}", response_model=CandidateRead)
def candidates_show(candidate_id: str, db: Session = Depends(get_db)) -> CandidateRead:
    candidate = get_candidate(db, candidate_id)
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found.")
    return candidate


@router.patch("/{candidate_id}", response_model=CandidateRead)
def candidates_update(
    candidate_id: str,
    payload: CandidatePatch,
    db: Session = Depends(get_db),
) -> CandidateRead:
    data = payload.model_dump(exclude_unset=True)
    candidate = patch_candidate(db, candidate_id, data)
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found.")
    return candidate


@router.delete("/{candidate_id}")
def candidates_delete(candidate_id: str, db: Session = Depends(get_db)) -> dict[str, bool]:
    """Soft delete — moves the candidate to 'recently deleted' (reversible)."""
    if not soft_delete_candidate(db, candidate_id):
        raise HTTPException(status_code=404, detail="Candidate not found.")
    return {"ok": True}


@router.post("/{candidate_id}/restore")
def candidates_restore(candidate_id: str, db: Session = Depends(get_db)) -> dict[str, bool]:
    if not restore_candidate(db, candidate_id):
        raise HTTPException(status_code=404, detail="Candidate not found.")
    return {"ok": True}


@router.delete("/{candidate_id}/purge")
def candidates_purge(candidate_id: str, db: Session = Depends(get_db)) -> dict[str, bool]:
    """Permanent, irreversible deletion (used from the recently-deleted view)."""
    if not delete_candidate(db, candidate_id):
        raise HTTPException(status_code=404, detail="Candidate not found.")
    return {"ok": True}


@router.post("/{candidate_id}/tags/{tag_id}", response_model=CandidateRead)
def add_tag_to_candidate(
    candidate_id: str, tag_id: str, db: Session = Depends(get_db)
) -> CandidateRead:
    candidate = get_candidate(db, candidate_id)
    tag = db.get(Tag, tag_id)
    if not candidate or not tag:
        raise HTTPException(status_code=404, detail="Not found")
    if tag not in candidate.tags:
        candidate.tags.append(tag)
        db.commit()
        db.refresh(candidate)
    return get_candidate(db, candidate_id)  # type: ignore[return-value]


@router.delete("/{candidate_id}/tags/{tag_id}")
def remove_tag_from_candidate(
    candidate_id: str, tag_id: str, db: Session = Depends(get_db)
) -> dict[str, bool]:
    candidate = get_candidate(db, candidate_id)
    tag = db.get(Tag, tag_id)
    if not candidate or not tag:
        raise HTTPException(status_code=404, detail="Not found")
    if tag in candidate.tags:
        candidate.tags.remove(tag)
        db.commit()
        db.refresh(candidate)
    return {"ok": True}


@router.post("/{candidate_id}/collections/{collection_id}", response_model=CandidateRead)
def add_candidate_to_collection(
    candidate_id: str, collection_id: str, db: Session = Depends(get_db)
) -> CandidateRead:
    candidate = get_candidate(db, candidate_id)
    collection = db.get(Collection, collection_id)
    if not candidate or not collection:
        raise HTTPException(status_code=404, detail="Not found")
    if candidate not in collection.members:
        collection.members.append(candidate)
        db.commit()
        db.refresh(candidate)
    return get_candidate(db, candidate_id)  # type: ignore[return-value]


@router.delete("/{candidate_id}/collections/{collection_id}")
def remove_candidate_from_collection(
    candidate_id: str, collection_id: str, db: Session = Depends(get_db)
) -> dict[str, bool]:
    candidate = get_candidate(db, candidate_id)
    collection = db.get(Collection, collection_id)
    if not candidate or not collection:
        raise HTTPException(status_code=404, detail="Not found")
    if candidate in collection.members:
        collection.members.remove(candidate)
        db.commit()
        db.refresh(candidate)
    return {"ok": True}


@router.get("/{candidate_id}/similar", response_model=list[CandidateRead])
def similar_candidates(candidate_id: str, db: Session = Depends(get_db)) -> list[CandidateRead]:
    if not get_candidate(db, candidate_id):
        raise HTTPException(status_code=404, detail="Candidate not found.")
    ids = similar_candidate_ids(candidate_id)
    return candidates_by_ids(db, ids)
