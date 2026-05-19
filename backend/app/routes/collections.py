from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.database import get_db
from app.models.api import CollectionCreate, CollectionRead
from app.models.schema import Collection

router = APIRouter(prefix="/api/collections", tags=["collections"])


@router.get("", response_model=list[CollectionRead])
def list_collections(db: Session = Depends(get_db)) -> list[Collection]:
    return list(db.scalars(select(Collection).order_by(Collection.name)).all())


@router.post("", response_model=CollectionRead, status_code=201)
def create_collection(payload: CollectionCreate, db: Session = Depends(get_db)) -> Collection:
    kind = "smart" if payload.kind == "smart" else "manual"
    collection = Collection(
        name=payload.name,
        kind=kind,
        rules=json.dumps(payload.rules) if (kind == "smart" and payload.rules) else None,
    )
    db.add(collection)
    db.commit()
    db.refresh(collection)
    return collection


@router.patch("/{collection_id}", response_model=CollectionRead)
def update_collection(
    collection_id: str, payload: CollectionCreate, db: Session = Depends(get_db)
) -> Collection:
    collection = db.get(Collection, collection_id)
    if not collection:
        raise HTTPException(status_code=404, detail="Collection not found")
    collection.name = payload.name
    # A smart folder's rules can be re-saved; kind is immutable after create.
    if collection.kind == "smart" and payload.rules is not None:
        collection.rules = json.dumps(payload.rules)
    db.commit()
    db.refresh(collection)
    return collection


@router.delete("/{collection_id}")
def delete_collection(collection_id: str, db: Session = Depends(get_db)) -> dict[str, bool]:
    collection = db.get(Collection, collection_id)
    if not collection:
        raise HTTPException(status_code=404, detail="Collection not found")
    db.delete(collection)
    db.commit()
    return {"ok": True}
