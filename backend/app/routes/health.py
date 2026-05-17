from __future__ import annotations

from fastapi import APIRouter
from sqlalchemy import text

from app.database.database import SessionLocal
from app.models.api import HealthRead
from app.services.llm_service import check_ollama
from app.services.user_settings import get_gemini_key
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

    gemini = bool(get_gemini_key())
    provider = "gemini" if gemini else "ollama"
    ollama_ok, ollama_message = check_ollama()
    embedding_ok = get_embedding_model() is not None
    # The active LLM provider is what gates extraction. Ollama being down or the
    # embedding model not loading must NOT mark the app degraded when Gemini is
    # the configured provider (embeddings only affect similarity/match).
    llm_ok = gemini or ollama_ok
    return HealthRead(
        status="ok" if database_ok and llm_ok else "degraded",
        database=database_ok,
        ollama=ollama_ok,
        ollama_message=ollama_message,
        embedding_model=embedding_ok,
        provider=provider,
    )
