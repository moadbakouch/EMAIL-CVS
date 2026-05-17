from __future__ import annotations

import asyncio
import logging
import time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy.orm import Session
from watchdog.events import FileCreatedEvent, FileSystemEventHandler
from watchdog.observers import Observer

from app.database.database import SessionLocal
from app.services.candidate_service import process_resume_file

logger = logging.getLogger(__name__)

# Bounded record of recent extraction failures so the UI can surface *why*
# nothing appeared instead of failing silently to stderr.
_recent_failures: deque[dict[str, str]] = deque(maxlen=20)


def _summarize_error(exc: Exception) -> str:
    s = str(exc)
    if "RESOURCE_EXHAUSTED" in s or "429" in s or "exceeded your current quota" in s:
        return (
            "Gemini : quota d'API dépassé (clé sans quota ou facturation "
            "désactivée). Ouvrez Paramètres pour changer de clé ou passer à Ollama."
        )
    if "google.api_core.exceptions.PermissionDenied" in s or "API key not valid" in s or "API_KEY_INVALID" in s:
        return "Gemini : clé API invalide. Ouvrez Paramètres pour la corriger ou passer à Ollama."
    if "ModuleNotFoundError" in s or "No module named" in s:
        return f"Fournisseur IA indisponible : {s.strip().splitlines()[0][:200]}"
    if "ConnectionError" in s or "Connection refused" in s or "Max retries" in s:
        return "Ollama injoignable. Ouvrez Paramètres pour (re)démarrer Ollama ou utiliser Gemini."
    first = s.strip().splitlines()[0] if s.strip() else exc.__class__.__name__
    return first[:240]


def record_failure(path: Path, exc: Exception) -> None:
    _recent_failures.append(
        {
            "file": path.name,
            "error": _summarize_error(exc),
            "when": datetime.now(timezone.utc).isoformat(),
        }
    )


def last_failure() -> dict[str, str] | None:
    return _recent_failures[-1] if _recent_failures else None


class ResumeCreatedHandler(FileSystemEventHandler):
    def __init__(self, loop: asyncio.AbstractEventLoop, queue: asyncio.Queue[Path]) -> None:
        self.loop = loop
        self.queue = queue

    def on_created(self, event: FileCreatedEvent) -> None:
        if event.is_directory:
            return
        path = Path(event.src_path)
        if path.suffix.lower() != ".pdf":
            return
        self.loop.call_soon_threadsafe(self.queue.put_nowait, path)


class WatcherRuntime:
    def __init__(self, resumes_dir: Path, queue: asyncio.Queue[Path]) -> None:
        self.resumes_dir = resumes_dir
        self.queue = queue
        self.observer: Observer | None = None

    def start(self, loop: asyncio.AbstractEventLoop) -> None:
        handler = ResumeCreatedHandler(loop, self.queue)
        observer = Observer()
        observer.schedule(handler, str(self.resumes_dir), recursive=False)
        observer.start()
        self.observer = observer
        logger.info("Watching %s for new resumes", self.resumes_dir)

    def stop(self) -> None:
        if not self.observer:
            return
        self.observer.stop()
        self.observer.join(timeout=5)
        self.observer = None


def _get_unprocessed_pdfs(resumes_dir: Path) -> list[Path]:
    from sqlalchemy import select

    from app.models.schema import Candidate, IngestedFile

    db: Session = SessionLocal()
    try:
        processed = set(db.scalars(select(Candidate.document_path)).all())
        processed |= set(db.scalars(select(IngestedFile.path)).all())
    finally:
        db.close()
    return [p for p in sorted(resumes_dir.glob("*.pdf")) if str(p) not in processed]


def _wait_until_stable(path: Path, attempts: int = 10) -> bool:
    previous_size = -1
    for _ in range(attempts):
        if not path.exists():
            return False
        size = path.stat().st_size
        if size > 0 and size == previous_size:
            return True
        previous_size = size
        time.sleep(0.5)
    return path.exists() and path.stat().st_size > 0


async def resume_worker(queue: asyncio.Queue[Path]) -> None:
    while True:
        path = await queue.get()
        try:
            stable = await asyncio.to_thread(_wait_until_stable, path)
            if not stable:
                logger.warning("Skipping unstable or missing PDF: %s", path)
                continue
            await asyncio.to_thread(_process_with_session, path)
        except Exception as exc:
            logger.exception("Resume processing failed for %s", path)
            record_failure(path, exc)
        finally:
            queue.task_done()


def _record_ingested(db: Session, path: Path) -> None:
    from app.models.schema import IngestedFile

    try:
        db.add(IngestedFile(path=str(path)))
        db.commit()
    except Exception:
        db.rollback()


def _process_with_session(path: Path) -> None:
    db: Session = SessionLocal()
    try:
        process_resume_file(db, path)
        # Record regardless of accept/reject so restarts never re-queue this file.
        # Only skipped when an exception propagates (e.g. Ollama timeout) so the
        # file can be retried on the next startup.
        _record_ingested(db, path)
    finally:
        db.close()
