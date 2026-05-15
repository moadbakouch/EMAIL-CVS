from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.database import get_db
from app.models.api import TagCreate, TagRead
from app.models.schema import Tag

router = APIRouter(prefix="/api/tags", tags=["tags"])


@router.get("", response_model=list[TagRead])
def list_tags(db: Session = Depends(get_db)) -> list[Tag]:
    return list(db.scalars(select(Tag).order_by(Tag.name)).all())


@router.post("", response_model=TagRead)
def create_tag(payload: TagCreate, db: Session = Depends(get_db)) -> Tag | JSONResponse:
    existing = db.scalar(select(Tag).where(Tag.name == payload.name))
    if existing:
        existing.colour = payload.colour
        db.commit()
        db.refresh(existing)
        return JSONResponse(
            status_code=200,
            content={"id": existing.id, "name": existing.name, "colour": existing.colour},
        )
    tag = Tag(name=payload.name, colour=payload.colour)
    db.add(tag)
    db.commit()
    db.refresh(tag)
    return JSONResponse(
        status_code=201,
        content={"id": tag.id, "name": tag.name, "colour": tag.colour},
    )


@router.patch("/{tag_id}", response_model=TagRead)
def update_tag(tag_id: str, payload: TagCreate, db: Session = Depends(get_db)) -> Tag:
    tag = db.get(Tag, tag_id)
    if not tag:
        raise HTTPException(status_code=404, detail="Tag not found")
    if payload.name != tag.name:
        conflict = db.scalar(select(Tag).where(Tag.name == payload.name, Tag.id != tag_id))
        if conflict:
            raise HTTPException(status_code=409, detail="A tag with this name already exists")
    tag.name = payload.name
    tag.colour = payload.colour
    db.commit()
    db.refresh(tag)
    return tag


@router.delete("/{tag_id}")
def delete_tag(tag_id: str, db: Session = Depends(get_db)) -> dict[str, bool]:
    tag = db.get(Tag, tag_id)
    if not tag:
        raise HTTPException(status_code=404, detail="Tag not found")
    db.delete(tag)
    db.commit()
    return {"ok": True}
