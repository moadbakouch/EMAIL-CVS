from __future__ import annotations

import logging
from functools import lru_cache
from typing import Any

import lancedb
import numpy as np
import pyarrow as pa

# Torch-free embedding. `sentence_transformers` imports `torch` at package
# init (util/distributed.py) — torch is ~2 GB and intentionally excluded, so
# the import failed silently in EVERY packaged build (embeddings disabled →
# zero vectors → useless "similar profiles"). We run the MiniLM ONNX model
# directly with onnxruntime + tokenizers, which are torch-free and already
# bundled. Same math sentence-transformers does for this model: mean-pool the
# last hidden state over the attention mask, then L2-normalize.
_EMBEDDINGS_IMPORT_ERROR: str | None = None
try:
    import onnxruntime as _ort
    from tokenizers import Tokenizer as _Tokenizer
    _EMBEDDINGS_AVAILABLE = True
except Exception as _exc:  # noqa: BLE001 - must see the real reason in logs
    _EMBEDDINGS_AVAILABLE = False
    _ort = None  # type: ignore[assignment]
    _Tokenizer = None  # type: ignore[assignment,misc]
    import traceback as _tb
    _EMBEDDINGS_IMPORT_ERROR = f"{type(_exc).__name__}: {_exc}\n{_tb.format_exc()}"


class _OnnxEmbedder:
    """Drop-in replacement for the slice of SentenceTransformer we use."""

    _MAX_LEN = 256

    def __init__(self, model_dir: str) -> None:
        self._tok = _Tokenizer.from_file(f"{model_dir}/tokenizer.json")
        self._tok.enable_truncation(max_length=self._MAX_LEN)
        self._tok.enable_padding()
        self._sess = _ort.InferenceSession(
            f"{model_dir}/onnx/model.onnx",
            providers=["CPUExecutionProvider"],
        )

    def encode(self, text: str, normalize_embeddings: bool = True) -> np.ndarray:
        enc = self._tok.encode(text or "candidate profile")
        ids = np.array([enc.ids], dtype=np.int64)
        att = np.array([enc.attention_mask], dtype=np.int64)
        typ = np.array([enc.type_ids], dtype=np.int64)
        hidden = self._sess.run(
            None,
            {"input_ids": ids, "attention_mask": att, "token_type_ids": typ},
        )[0]
        mask = att[..., None].astype(np.float32)
        pooled = (hidden * mask).sum(1) / np.clip(mask.sum(1), 1e-9, None)
        vec = pooled[0]
        if normalize_embeddings:
            n = np.linalg.norm(vec)
            if n > 0:
                vec = vec / n
        return vec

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
        logger.error(
            "onnxruntime/tokenizers import failed — embeddings disabled.\n%s",
            _EMBEDDINGS_IMPORT_ERROR,
        )
        return None
    if not settings.load_embedding_model:
        logger.warning("LOAD_EMBEDDING_MODEL is false — embeddings disabled.")
        return None
    # The flat, symlink-free model dir shipped with the app (run.py copies
    # bundled_models -> DATA_DIR/models, so it lands here). No HF-hub/network
    # dependency in the packaged binary.
    from app.config import MODELS_DIR

    model_dir = MODELS_DIR / "all-MiniLM-L6-v2"
    if not (model_dir / "onnx" / "model.onnx").is_file():
        logger.error("Bundled ONNX model missing at %s", model_dir)
        return None
    try:
        return _OnnxEmbedder(str(model_dir))
    except Exception:
        logger.exception("Failed to load ONNX embedder from %s", model_dir)
        return None


def get_lance_table() -> Any:
    database = lancedb.connect(str(settings.lancedb_path))
    if TABLE_NAME in database.table_names():
        return database.open_table(TABLE_NAME)
    return database.create_table(TABLE_NAME, schema=_schema(), mode="overwrite")


def ensure_vector_table() -> None:
    get_lance_table()


def candidate_text_blob(candidate: Candidate, resume_text: str | None = None) -> str:
    """A dense, normalized profile string for similarity.

    Raw CV text was previously appended, but MiniLM truncates at ~256 tokens
    and CV boilerplate ("Curriculum Vitae", addresses, "references available
    on request", school mottos) dominated the vector — so "similar profiles"
    matched on noise. We embed ONLY the structured, language-normalized
    signal that actually defines a candidate. resume_text is accepted for
    backward compatibility but intentionally not embedded.
    """
    skills = ", ".join(sorted({s.name for s in candidate.skills if s.name}))
    # Preserve order, drop dupes (dict.fromkeys), most-recent role first.
    titles = ", ".join(
        dict.fromkeys(i.job_title for i in candidate.work_history if i.job_title)
    )
    yrs = candidate.years_of_experience
    exp = ""
    if yrs is not None:
        exp = (
            "débutant" if yrs < 2
            else "junior" if yrs < 4
            else "confirmé" if yrs < 8
            else "senior"
        )
    parts = [
        f"Métier: {candidate.role_category}" if candidate.role_category else "",
        f"Niveau: {candidate.seniority_level}" if candidate.seniority_level else "",
        f"Expérience: {exp} ({yrs:g} ans)" if exp else "",
        f"Postes: {titles}" if titles else "",
        f"Compétences: {skills}" if skills else "",
        f"Lieu: {candidate.location}" if candidate.location else "",
    ]
    return " | ".join(p for p in parts if p) or "profil candidat"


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


def reembed_all_candidates() -> int:
    """Rebuild every candidate's vector with the current profile blob.

    Needed because (a) vectors written while the embedding model was broken
    were all zeros, and (b) the blob format changed. Idempotent — safe to run
    on every startup. No-op when the model is unavailable. Returns count.
    """
    if get_embedding_model() is None:
        logger.warning("Embedding model unavailable — skipping re-embed.")
        return 0
    from sqlalchemy import select
    from sqlalchemy.orm import selectinload

    from app.database.database import SessionLocal

    n = 0
    with SessionLocal() as db:
        stmt = select(Candidate).options(
            selectinload(Candidate.skills),
            selectinload(Candidate.work_history),
        )
        for cand in db.scalars(stmt).all():
            try:
                upsert_candidate_vector(cand)
                n += 1
            except Exception:
                logger.exception("Re-embed failed for candidate %s", cand.id)
    if n:
        logger.info("Re-embedded %d candidate vector(s)", n)
    return n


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
