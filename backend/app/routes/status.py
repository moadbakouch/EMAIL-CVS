from __future__ import annotations

import asyncio
import uuid
from pathlib import Path

from fastapi import APIRouter, File, Request, UploadFile
from sqlalchemy import func, select

from app.database.database import SessionLocal
from app.config import get_settings
from app.models.schema import Candidate, IngestedFile
from app.services.watcher_service import _get_unprocessed_pdfs, last_failure, resume_worker

router = APIRouter(prefix="/api", tags=["status"])


@router.get("/status")
def processing_status(request: Request) -> dict[str, object]:
    settings = get_settings()
    queue = getattr(request.app.state, "resume_queue", None)
    pending = queue.qsize() if queue else 0
    total_files = len(list(settings.resumes_dir.glob("*.pdf")))
    rejected_files = len(list(settings.rejected_pdfs_dir.glob("*.pdf")))
    with SessionLocal() as db:
        candidate_count = db.scalar(select(func.count()).select_from(Candidate)) or 0
        ingested_files = db.scalar(select(func.count()).select_from(IngestedFile)) or 0
    failure = last_failure()
    return {
        "pending": pending,
        "total_files": total_files,
        "candidate_count": candidate_count,
        "ingested_files": ingested_files,
        "rejected_files": rejected_files,
        "resumes_dir": str(settings.resumes_dir),
        "rejected_dir": str(settings.rejected_pdfs_dir),
        "last_error": failure["error"] if failure else None,
        "last_error_file": failure["file"] if failure else None,
    }


@router.post("/index")
async def trigger_indexing(request: Request) -> dict[str, int]:
    settings = get_settings()
    queue = getattr(request.app.state, "resume_queue", None)
    if queue is None:
        return {"queued": 0}
    unprocessed = await asyncio.to_thread(_get_unprocessed_pdfs, settings.resumes_dir)
    for pdf_path in unprocessed:
        await queue.put(pdf_path)
    return {"queued": len(unprocessed)}


@router.post("/restart-workers")
async def restart_workers(request: Request) -> dict:
    """Cancel dead worker tasks, start fresh ones, re-queue any stuck files."""
    settings = get_settings()
    queue = getattr(request.app.state, "resume_queue", None)
    if queue is None:
        return {"ok": False, "error": "Queue not initialized"}

    worker_tasks: list[asyncio.Task] = getattr(request.app.state, "worker_tasks", [])
    alive = [t for t in worker_tasks if not t.done()]
    dead_count = len(worker_tasks) - len(alive)

    # Drain queue to avoid duplicate processing after re-queue
    drained = 0
    while not queue.empty():
        try:
            queue.get_nowait()
            queue.task_done()
            drained += 1
        except Exception:
            break

    # Re-queue every file not yet in the database
    unprocessed = await asyncio.to_thread(_get_unprocessed_pdfs, settings.resumes_dir)
    for path in unprocessed:
        await queue.put(path)

    # Restart worker if all tasks are dead
    if not alive:
        new_task = asyncio.create_task(resume_worker(queue))
        request.app.state.worker_tasks = [new_task]
    else:
        request.app.state.worker_tasks = alive

    return {"ok": True, "requeued": len(unprocessed), "workers_restarted": dead_count}


@router.post("/upload")
async def upload_cvs(
    request: Request,
    files: list[UploadFile] = File(...),
) -> dict[str, list[str] | int]:
    settings = get_settings()
    queue = getattr(request.app.state, "resume_queue", None)

    saved: list[str] = []
    skipped: list[str] = []

    for upload in files:
        name = upload.filename or ""
        if not name.lower().endswith(".pdf"):
            skipped.append(name or "(unnamed)")
            continue
        safe_name = Path(name).name.replace(" ", "_")
        destination = settings.resumes_dir / f"{uuid.uuid4()}_{safe_name}"
        data = await upload.read()
        destination.write_bytes(data)
        saved.append(destination.name)
        if queue is not None:
            await queue.put(destination)

    return {"saved": saved, "skipped": skipped, "count": len(saved)}
