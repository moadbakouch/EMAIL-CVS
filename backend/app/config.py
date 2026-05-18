from __future__ import annotations

import os
import sys
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv


ROOT_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = Path(__file__).resolve().parents[1]

# Load .env files BEFORE computing paths so EMAIL_CVS_DATA_DIR set via .env is respected.
load_dotenv(ROOT_DIR / ".env")
load_dotenv(BACKEND_DIR / ".env")


def _data_dir() -> Path:
    if env := os.getenv("EMAIL_CVS_DATA_DIR"):
        return Path(env)
    if getattr(sys, "frozen", False):
        if sys.platform == "win32":
            base = os.getenv("APPDATA") or str(Path.home() / "AppData" / "Roaming")
            return Path(base) / "AICV"
        if sys.platform == "darwin":
            return Path.home() / "Library" / "Application Support" / "AICV"
        return Path.home() / ".local" / "share" / "AICV"
    return BACKEND_DIR / "local_data"


LOCAL_DATA_DIR = _data_dir()
RESUMES_DIR = LOCAL_DATA_DIR / "resumes"
REJECTED_PDFS_DIR = LOCAL_DATA_DIR / "rejected_pdfs"
DB_DIR = LOCAL_DATA_DIR / "db"
SQLITE_PATH = DB_DIR / "app.db"
LANCEDB_PATH = DB_DIR / "lancedb"
MODELS_DIR = LOCAL_DATA_DIR / "models"


@dataclass(frozen=True)
class Settings:
    sqlite_url: str
    lancedb_path: Path
    resumes_dir: Path
    rejected_pdfs_dir: Path
    ollama_url: str
    ollama_model: str
    embedding_model: str
    imap_host: str | None
    imap_port: int
    imap_user: str | None
    imap_password: str | None
    imap_interval_seconds: int
    enable_imap: bool
    enable_watcher: bool
    load_embedding_model: bool
    google_client_id: str | None
    google_client_secret: str | None


def ensure_local_dirs() -> None:
    for path in (RESUMES_DIR, REJECTED_PDFS_DIR, DB_DIR, LANCEDB_PATH, MODELS_DIR):
        path.mkdir(parents=True, exist_ok=True)


def get_settings() -> Settings:
    ensure_local_dirs()
    return Settings(
        sqlite_url=f"sqlite:///{SQLITE_PATH.resolve()}",
        lancedb_path=LANCEDB_PATH,
        resumes_dir=RESUMES_DIR,
        rejected_pdfs_dir=REJECTED_PDFS_DIR,
        ollama_url=os.getenv("OLLAMA_URL", "http://localhost:11434"),
        ollama_model=os.getenv("OLLAMA_MODEL", "qwen2.5-coder:7b"),
        embedding_model=os.getenv("EMBEDDING_MODEL", "sentence-transformers/all-MiniLM-L6-v2"),
        imap_host=os.getenv("IMAP_HOST"),
        imap_port=int(os.getenv("IMAP_PORT", "993")),
        imap_user=os.getenv("IMAP_USER"),
        imap_password=os.getenv("IMAP_PASSWORD"),
        imap_interval_seconds=int(os.getenv("IMAP_INTERVAL_SECONDS", "600")),
        enable_imap=os.getenv("ENABLE_IMAP", "false").lower() == "true",
        enable_watcher=os.getenv("ENABLE_WATCHER", "true").lower() == "true",
        load_embedding_model=os.getenv("LOAD_EMBEDDING_MODEL", "true").lower() == "true",
        google_client_id=os.getenv("GOOGLE_CLIENT_ID"),
        google_client_secret=os.getenv("GOOGLE_CLIENT_SECRET"),
    )
