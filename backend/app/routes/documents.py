from __future__ import annotations

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from app.config import get_settings

router = APIRouter(prefix="/api/documents", tags=["documents"])
settings = get_settings()


@router.get("/{filename}")
def serve_document(filename: str) -> FileResponse:
    safe_path = (settings.resumes_dir / filename).resolve()
    resumes_root = settings.resumes_dir.resolve()
    if resumes_root not in safe_path.parents and safe_path != resumes_root:
        raise HTTPException(status_code=400, detail="Invalid document path.")
    if not safe_path.exists() or safe_path.suffix.lower() != ".pdf":
        raise HTTPException(status_code=404, detail="Document not found.")
    return FileResponse(safe_path, media_type="application/pdf", filename=safe_path.name)
