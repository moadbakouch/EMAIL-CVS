from __future__ import annotations

import csv
import io
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

import base64
import logging
from pathlib import Path

from fastapi import BackgroundTasks

from app.database.database import SessionLocal, get_db
from app.models.api import (
    CandidateListRead,
    CandidatePatch,
    CandidateRead,
    ExportRequest,
    ExportResult,
    SynthesizeResult,
)
from app.models.schema import Candidate, Collection, Tag
from app.services.candidate_service import (
    apply_profile_synthesis,
    candidates_by_ids,
    delete_candidate,
    facet_counts,
    get_candidate,
    list_candidates,
    list_skill_names,
    merge_candidates,
    patch_candidate,
    restore_candidate,
    soft_delete_candidate,
)
from app.services import search_service
from app.services.export_service import build_csv, build_xlsx
from app.services.llm_service import SYNTHESIS_FIELDS, synthesize_profile
from app.services.pdf_service import extract_full_text
from app.services.vector_service import similar_candidate_ids

logger = logging.getLogger(__name__)
_backfill_running = False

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
    favorites_only: bool | None = Query(default=None),
    skills_match_any: bool = Query(default=False),
    diploma_levels: list[str] = Query(default_factory=list),
    company_contains: str | None = Query(default=None),
    has_work_history: bool | None = Query(default=None),
    exclude_archived: bool = Query(default=False),
    sort: str | None = Query(default=None),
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
        favorites_only=favorites_only,
        skills_match_any=skills_match_any,
        diploma_levels=diploma_levels or None,
        company_contains=company_contains,
        has_work_history=has_work_history,
        exclude_archived=exclude_archived,
        sort=sort,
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
    favorites_only: bool | None = Query(default=None),
    skills_match_any: bool = Query(default=False),
    diploma_levels: list[str] = Query(default_factory=list),
    company_contains: str | None = Query(default=None),
    has_work_history: bool | None = Query(default=None),
    exclude_archived: bool = Query(default=False),
    sort: str | None = Query(default=None),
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
        favorites_only=favorites_only,
        skills_match_any=skills_match_any,
        diploma_levels=diploma_levels or None,
        company_contains=company_contains,
        has_work_history=has_work_history,
        exclude_archived=exclude_archived,
        sort=sort,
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


@router.get("/search")
def candidates_search(
    q: str = Query(default=""),
    limit: int = Query(default=20, ge=1, le=50),
    db: Session = Depends(get_db),
) -> dict:
    """Spotlight: grouped candidats / postes / compétences / parcours."""
    return search_service.search(db, q, limit=limit)


@router.get("/facets")
def candidates_facets(
    min_experience: float | None = Query(default=None, ge=0),
    max_experience: float | None = Query(default=None, ge=0),
    skills: list[str] = Query(default_factory=list),
    status: list[str] = Query(default_factory=list),
    tag_ids: list[str] = Query(default_factory=list),
    collection_id: str | None = Query(default=None),
    q: str | None = Query(default=None),
    location_contains: list[str] = Query(default_factory=list),
    seniority: list[str] = Query(default_factory=list),
    role_category: list[str] = Query(default_factory=list),
    cv_language: list[str] = Query(default_factory=list),
    has_email: bool | None = Query(default=None),
    has_phone: bool | None = Query(default=None),
    needs_review: bool | None = Query(default=None),
    favorites_only: bool | None = Query(default=None),
    skills_match_any: bool = Query(default=False),
    diploma_levels: list[str] = Query(default_factory=list),
    company_contains: str | None = Query(default=None),
    has_work_history: bool | None = Query(default=None),
    exclude_archived: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> dict:
    return facet_counts(db, {
        "min_experience": min_experience,
        "max_experience": max_experience,
        "skills": skills or None,
        "status": status or None,
        "tag_ids": tag_ids or None,
        "collection_id": collection_id,
        "query": q,
        "location_contains": location_contains or None,
        "seniority": seniority or None,
        "role_category": role_category or None,
        "cv_language": cv_language or None,
        "has_email": has_email,
        "has_phone": has_phone,
        "needs_review": needs_review,
        "favorites_only": favorites_only,
        "skills_match_any": skills_match_any,
        "diploma_levels": diploma_levels or None,
        "company_contains": company_contains,
        "has_work_history": has_work_history,
        "exclude_archived": exclude_archived,
    })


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


def _resume_text_for(candidate: Candidate) -> str | None:
    """Re-derive the CV text from the stored PDF for (re)synthesis.

    Returns None when the file is gone/unreadable so callers can skip
    instead of crashing or (worse) moving the file to rejected_pdfs.
    """
    path = Path(candidate.document_path)
    if not path.is_file():
        return None
    try:
        text = extract_full_text(path)
    except Exception:
        logger.exception("Could not extract text for candidate %s", candidate.id)
        return None
    return text or None


@router.post("/export", response_model=ExportResult)
def export_template(payload: ExportRequest, db: Session = Depends(get_db)) -> ExportResult:
    """Build the KL-teams selection .xlsx (+ mirrored .csv) for the given
    candidate ids, in the order supplied (Code = list order)."""
    candidates = candidates_by_ids(db, payload.ids)
    if not candidates:
        raise HTTPException(status_code=400, detail="No candidates selected.")
    title = payload.title.strip()
    xlsx = build_xlsx(candidates, title)
    csv_text = build_csv(candidates, title)
    stamp = date.today().strftime("%d_%m_%Y")
    return ExportResult(
        filename=f"candidates_{stamp}",
        xlsx_b64=base64.b64encode(xlsx).decode("ascii"),
        csv_text=csv_text,
    )


@router.post("/{candidate_id}/synthesize", response_model=CandidateRead)
def synthesize_candidate(
    candidate_id: str,
    field: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> CandidateRead:
    """(Re)generate the AI export fields for one candidate. With ?field=<name>
    only that field is overwritten; otherwise all four are regenerated."""
    candidate = get_candidate(db, candidate_id)
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found.")
    if field is not None and field not in SYNTHESIS_FIELDS:
        raise HTTPException(status_code=422, detail=f"Unknown field '{field}'.")
    resume_text = _resume_text_for(candidate)
    if resume_text is None:
        raise HTTPException(
            status_code=422,
            detail="CV introuvable ou illisible — impossible de régénérer.",
        )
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
    except Exception as exc:
        logger.exception("Synthesis failed for %s", candidate_id)
        raise HTTPException(status_code=502, detail="Échec de la génération IA.") from exc
    targets = (field,) if field else SYNTHESIS_FIELDS
    for key in targets:
        setattr(candidate, key, fields.get(key))
    db.commit()
    db.refresh(candidate)
    return candidate


def _run_backfill() -> None:
    global _backfill_running
    db = SessionLocal()
    try:
        rows = list(
            db.scalars(
                select(Candidate).where(
                    Candidate.deleted_at.is_(None),
                    or_(
                        Candidate.diploma.is_(None),
                        Candidate.positioning.is_(None),
                        Candidate.profile_summary.is_(None),
                        Candidate.key_competencies.is_(None),
                    ),
                )
            ).all()
        )
        logger.info("Profile backfill: %d candidate(s) to process", len(rows))
        for c in rows:
            text = _resume_text_for(c)
            if text is None:
                continue
            apply_profile_synthesis(db, c, text)
    finally:
        db.close()
        _backfill_running = False


@router.post("/synthesize-missing", response_model=SynthesizeResult)
def synthesize_missing(
    background: BackgroundTasks, db: Session = Depends(get_db)
) -> SynthesizeResult:
    """Backfill: queue synthesis for every live candidate missing any AI field.
    Runs in the background; returns how many will be processed."""
    global _backfill_running
    pending = db.scalar(
        select(func.count(Candidate.id)).where(
            Candidate.deleted_at.is_(None),
            or_(
                Candidate.diploma.is_(None),
                Candidate.positioning.is_(None),
                Candidate.profile_summary.is_(None),
                Candidate.key_competencies.is_(None),
            ),
        )
    ) or 0
    if pending and not _backfill_running:
        _backfill_running = True
        background.add_task(_run_backfill)
    return SynthesizeResult(queued=int(pending))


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
    if collection.kind == "smart":
        raise HTTPException(
            status_code=400,
            detail="Un dossier intelligent se remplit automatiquement par ses règles.",
        )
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
    if collection.kind == "smart":
        raise HTTPException(
            status_code=400,
            detail="Un dossier intelligent se remplit automatiquement par ses règles.",
        )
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


@router.post("/{candidate_id}/merge", response_model=CandidateRead)
def merge_candidate(
    candidate_id: str,
    into: str = Query(..., description="Target candidate id to merge into"),
    db: Session = Depends(get_db),
) -> CandidateRead:
    """Fold the duplicate `candidate_id` into `into` (soft-deletes the dupe)."""
    target = merge_candidates(db, candidate_id, into)
    if target is None:
        raise HTTPException(status_code=404, detail="Candidat introuvable.")
    return target  # type: ignore[return-value]
