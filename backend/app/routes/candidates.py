from __future__ import annotations

import csv
import io

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.database.database import get_db
from app.models.api import CandidateListRead, CandidatePatch, CandidateRead
from app.models.schema import Collection, Tag
from app.services.candidate_service import (
    candidates_by_ids,
    delete_candidate,
    get_candidate,
    list_candidates,
    list_skill_names,
    patch_candidate,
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
    db: Session = Depends(get_db),
) -> Response:
    candidates = list_candidates(
        db, min_experience, max_experience,
        skills or None, status or None, tag_ids or None, collection_id,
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
    db: Session = Depends(get_db),
) -> CandidateListRead:
    return CandidateListRead(
        candidates=list_candidates(
            db, min_experience, max_experience,
            skills or None, status or None, tag_ids or None, collection_id,
        ),
        skills=list_skill_names(db),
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
    return {"ok": True}


@router.get("/{candidate_id}/similar", response_model=list[CandidateRead])
def similar_candidates(candidate_id: str, db: Session = Depends(get_db)) -> list[CandidateRead]:
    if not get_candidate(db, candidate_id):
        raise HTTPException(status_code=404, detail="Candidate not found.")
    ids = similar_candidate_ids(candidate_id)
    return candidates_by_ids(db, ids)
