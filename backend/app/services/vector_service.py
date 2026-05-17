from __future__ import annotations

import logging
from functools import lru_cache
from typing import Any

import lancedb
import pyarrow as pa

try:
    from sentence_transformers import SentenceTransformer as _SentenceTransformer
    _EMBEDDINGS_AVAILABLE = True
except ImportError:
    _EMBEDDINGS_AVAILABLE = False
    _SentenceTransformer = None  # type: ignore[assignment,misc]

from app.config import get_settings
from app.models.schema import Candidate

logger = logging.getLogger(__name__)
settings = get_settings()
VECTOR_DIMENSION = 384
TABLE_NAME = "candidate_vectors"


def _schema() -> pa.Schema:
    return pa.schema(
        [
            pa.field("id", pa.string()),
            pa.field("vector", pa.list_(pa.float32(), list_size=VECTOR_DIMENSION)),
            pa.field("text_blob", pa.string()),
        ]
    )


@lru_cache(maxsize=1)
def get_embedding_model() -> object | None:
    if not _EMBEDDINGS_AVAILABLE:
        return None
    if not settings.load_embedding_model:
        return None
    try:
        return _SentenceTransformer(settings.embedding_model, backend="onnx")
    except Exception:
        logger.exception("Failed to load embedding model %s", settings.embedding_model)
        return None


def get_lance_table() -> Any:
    database = lancedb.connect(str(settings.lancedb_path))
    if TABLE_NAME in database.table_names():
        return database.open_table(TABLE_NAME)
    return database.create_table(TABLE_NAME, schema=_schema(), mode="overwrite")


def ensure_vector_table() -> None:
    get_lance_table()


_RESUME_TEXT_HEAD_CHARS = 4000
_RESUME_TEXT_TAIL_CHARS = 4000


def _trim_resume_text(resume_text: str) -> str:
    """Keep the intro and the most recent roles; drop the noisy middle.

    MiniLM truncates at 256 tokens (~1k chars) so longer payloads are wasted,
    but pre-truncation we want to bias toward the parts most likely to define
    the candidate: the top-of-CV summary and the recent work history.
    """
    if len(resume_text) <= _RESUME_TEXT_HEAD_CHARS + _RESUME_TEXT_TAIL_CHARS:
        return resume_text
    head = resume_text[:_RESUME_TEXT_HEAD_CHARS]
    tail = resume_text[-_RESUME_TEXT_TAIL_CHARS:]
    return f"{head}\n…\n{tail}"


def candidate_text_blob(candidate: Candidate, resume_text: str | None = None) -> str:
    skills = ", ".join(sorted(skill.name for skill in candidate.skills))
    titles = ", ".join(
        item.job_title for item in candidate.work_history if item.job_title
    )
    parts = [
        candidate.seniority_level or "",
        skills,
        titles,
        candidate.location or "",
    ]
    metadata = " | ".join(part for part in parts if part)
    if resume_text:
        return f"{metadata}\n\n{_trim_resume_text(resume_text)}"
    return metadata


def embed_text(text: str) -> list[float]:
    model = get_embedding_model()
    if model is None:
        logger.warning("Embedding model loading is disabled; returning zero vector.")
        return [0.0] * VECTOR_DIMENSION
    vector = model.encode(text or "candidate profile", normalize_embeddings=True)
    return [float(value) for value in vector]


def upsert_candidate_vector(candidate: Candidate, resume_text: str | None = None) -> None:
    if get_embedding_model() is None:
        logger.warning("Skipping vector insert because the embedding model is unavailable.")
        return
    table = get_lance_table()
    text_blob = candidate_text_blob(candidate, resume_text=resume_text)
    vector = embed_text(text_blob)
    try:
        table.delete(f"id = '{candidate.id}'")
    except Exception:
        logger.debug("No existing LanceDB vector to delete for candidate %s", candidate.id)
    table.add([{"id": candidate.id, "vector": vector, "text_blob": text_blob}])


def similar_candidate_ids(candidate_id: str, limit: int = 10) -> list[str]:
    table = get_lance_table()
    rows = table.search().where(f"id = '{candidate_id}'").limit(1).to_list()
    if not rows:
        return []
    target_vector = rows[0]["vector"]
    results = (
        table.search(target_vector)
        .metric("cosine")
        .limit(limit + 1)
        .to_list()
    )
    return [row["id"] for row in results if row["id"] != candidate_id][:limit]


def search_by_text(
    query: str,
    candidate_ids: set[str] | None,
    limit: int,
) -> list[tuple[str, float]]:
    """Embed `query`, return (candidate_id, similarity_score) ordered by relevance.

    Score is `1 - cosine_distance`, so higher is more relevant.
    If `candidate_ids` is given, results are restricted to that set.
    Returns at most `limit` items.
    """
    if not query or not query.strip():
        return []
    if get_embedding_model() is None:
        return []
    table = get_lance_table()
    vector = embed_text(query)
    # Over-fetch to leave room for post-filtering against `candidate_ids`.
    raw_limit = max(limit * 4, limit + 50)
    rows = table.search(vector).metric("cosine").limit(raw_limit).to_list()
    results: list[tuple[str, float]] = []
    for row in rows:
        cid = row.get("id")
        if not cid:
            continue
        if candidate_ids is not None and cid not in candidate_ids:
            continue
        distance = row.get("_distance", 1.0)
        results.append((cid, 1.0 - float(distance)))
        if len(results) >= limit:
            break
    return results
