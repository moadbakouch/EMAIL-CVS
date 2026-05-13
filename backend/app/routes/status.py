from __future__ import annotations

import asyncio

from fastapi import APIRouter, Request

from app.config import get_settings
from app.services.watcher_service import _get_unprocessed_pdfs

router = APIRouter(prefix="/api", tags=["status"])


@router.get("/status")
def processing_status(request: Request) -> dict[str, int]:
    settings = get_settings()
    queue = getattr(request.app.state, "resume_queue", None)
    pending = queue.qsize() if queue else 0
    total_files = len(list(settings.resumes_dir.glob("*.pdf")))
    return {"pending": pending, "total_files": total_files}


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
