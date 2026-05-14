from __future__ import annotations

from fastapi import APIRouter
from sqlalchemy import text

from app.database.database import SessionLocal
from app.models.api import HealthRead
from app.services.llm_service import check_ollama
from app.services.vector_service import get_embedding_model

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health", response_model=HealthRead)
def health() -> HealthRead:
    database_ok = False
    try:
        with SessionLocal() as db:
            db.execute(text("select 1"))
            database_ok = True
    except Exception:
        pass

    ollama_ok, ollama_message = check_ollama()
    embedding_ok = get_embedding_model() is not None
    return HealthRead(
        status="ok" if database_ok and ollama_ok and embedding_ok else "degraded",
        database=database_ok,
        ollama=ollama_ok,
        ollama_message=ollama_message,
        embedding_model=embedding_ok,
    )
