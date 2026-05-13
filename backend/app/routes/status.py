from __future__ import annotations

from fastapi import APIRouter, Request

router = APIRouter(prefix="/api", tags=["status"])


@router.get("/status")
def processing_status(request: Request) -> dict[str, int]:
    queue = getattr(request.app.state, "resume_queue", None)
    return {"pending": queue.qsize() if queue else 0}
