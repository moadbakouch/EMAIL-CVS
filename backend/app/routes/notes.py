from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.database import get_db
from app.models.api import NoteCreate, NoteRead
from app.models.schema import Candidate, CandidateNote

router = APIRouter(prefix="/api", tags=["notes"])


@router.get("/candidates/{candidate_id}/notes", response_model=list[NoteRead])
def list_notes(candidate_id: str, db: Session = Depends(get_db)) -> list[CandidateNote]:
    if not db.get(Candidate, candidate_id):
        raise HTTPException(404, "Candidate not found")
    return list(
        db.scalars(
            select(CandidateNote)
            .where(CandidateNote.candidate_id == candidate_id)
            .order_by(CandidateNote.created_at.desc())
        ).all()
    )


@router.post("/candidates/{candidate_id}/notes", response_model=NoteRead)
def create_note(candidate_id: str, body: NoteCreate, db: Session = Depends(get_db)) -> CandidateNote:
    if not db.get(Candidate, candidate_id):
        raise HTTPException(404, "Candidate not found")
    note = CandidateNote(candidate_id=candidate_id, content=body.content.strip())
    db.add(note)
    db.commit()
    db.refresh(note)
    return note


@router.delete("/candidates/{candidate_id}/notes/{note_id}")
def delete_note(candidate_id: str, note_id: str, db: Session = Depends(get_db)) -> dict:
    note = db.scalar(
        select(CandidateNote).where(
            CandidateNote.id == note_id,
            CandidateNote.candidate_id == candidate_id,
        )
    )
    if not note:
        raise HTTPException(404, "Note not found")
    db.delete(note)
    db.commit()
    return {"ok": True}
