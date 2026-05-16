from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.database.database import init_db
from app.routes.auth import router as auth_router
from app.routes.candidates import router as candidates_router
from app.routes.collections import router as collections_router
from app.routes.documents import router as documents_router
from app.routes.health import router as health_router
from app.routes.match import router as match_router
from app.routes.notes import router as notes_router
from app.routes.settings import router as settings_router
from app.routes.setup import router as setup_router
from app.routes.status import router as status_router
from app.routes.tags import router as tags_router
from app.services.gmail_service import GmailResumeFetcher, gmail_poll_loop
from app.services.imap_service import imap_poll_loop
from app.services.vector_service import ensure_vector_table, get_embedding_model
from app.services.watcher_service import WatcherRuntime, _get_unprocessed_pdfs, resume_worker

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    init_db()
    ensure_vector_table()

    queue: asyncio.Queue[Path] = asyncio.Queue()
    # Load embedding model in background so uvicorn accepts connections immediately
    tasks: list[asyncio.Task[None]] = [
        asyncio.create_task(asyncio.to_thread(get_embedding_model)),
        asyncio.create_task(resume_worker(queue)),
    ]
    watcher: WatcherRuntime | None = None

    existing = await asyncio.to_thread(_get_unprocessed_pdfs, settings.resumes_dir)
    for pdf_path in existing:
        await queue.put(pdf_path)
    if existing:
        logging.getLogger(__name__).info("Queued %d existing resumes for processing", len(existing))

    if settings.enable_watcher:
        watcher = WatcherRuntime(settings.resumes_dir, queue)
        watcher.start(asyncio.get_running_loop())
    if settings.enable_imap:
        tasks.append(asyncio.create_task(imap_poll_loop(settings)))
    if GmailResumeFetcher(settings).configured():
        tasks.append(asyncio.create_task(gmail_poll_loop(settings)))

    app.state.resume_queue = queue
    app.state.worker_tasks = tasks
    try:
        yield
    finally:
        if watcher:
            watcher.stop()
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


app = FastAPI(title="Local Candidate Processing API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:1420",
        "http://127.0.0.1:1420",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "tauri://localhost",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth_router)
app.include_router(health_router)
app.include_router(candidates_router)
app.include_router(collections_router)
app.include_router(documents_router)
app.include_router(match_router)
app.include_router(notes_router)
app.include_router(setup_router)
app.include_router(status_router)
app.include_router(settings_router)
app.include_router(tags_router)


@app.get("/")
def root() -> dict[str, str]:
    return {"status": "candidate-processing-api"}
