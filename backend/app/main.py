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
from app.routes.candidates import router as candidates_router
from app.routes.documents import router as documents_router
from app.routes.health import router as health_router
from app.services.imap_service import imap_poll_loop
from app.services.vector_service import ensure_vector_table, get_embedding_model
from app.services.watcher_service import WatcherRuntime, resume_worker

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    init_db()
    ensure_vector_table()
    get_embedding_model()

    queue: asyncio.Queue[Path] = asyncio.Queue()
    tasks: list[asyncio.Task[None]] = [asyncio.create_task(resume_worker(queue))]
    watcher: WatcherRuntime | None = None

    if settings.enable_watcher:
        watcher = WatcherRuntime(settings.resumes_dir, queue)
        watcher.start(asyncio.get_running_loop())
    if settings.enable_imap:
        tasks.append(asyncio.create_task(imap_poll_loop(settings)))

    app.state.resume_queue = queue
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
    allow_origins=["http://localhost:1420", "http://localhost:5173", "tauri://localhost"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(health_router)
app.include_router(candidates_router)
app.include_router(documents_router)


@app.get("/")
def root() -> dict[str, str]:
    return {"status": "candidate-processing-api"}
