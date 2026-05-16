"""First-run setup endpoints: status check and local model pull (SSE)."""
from __future__ import annotations

import asyncio
import json
import logging
import os
import subprocess
import sys
import tarfile
import tempfile
import threading
from pathlib import Path

import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.config import LOCAL_DATA_DIR, get_settings
from app.services import user_settings

_DATA_DIR = LOCAL_DATA_DIR

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/setup", tags=["setup"])


class SetupStatus(BaseModel):
    needs_setup: bool
    ollama_ready: bool
    models: list[str]
    gemini_configured: bool


async def _ollama_tags(ollama_url: str) -> list[str]:
    try:
        async with httpx.AsyncClient(timeout=3) as client:
            r = await client.get(f"{ollama_url}/api/tags")
            r.raise_for_status()
            return [m["name"] for m in r.json().get("models", [])]
    except Exception:
        return []


@router.get("/status", response_model=SetupStatus)
async def get_setup_status() -> SetupStatus:
    cfg = get_settings()
    saved = user_settings.load()
    gemini_configured = bool(saved.get("gemini_api_key"))
    models = await _ollama_tags(cfg.ollama_url)
    ollama_ready = len(models) >= 0  # True even when 0 models — Ollama is up

    # Check Ollama actually responds
    try:
        async with httpx.AsyncClient(timeout=2) as client:
            await client.get(cfg.ollama_url)
        ollama_ready = True
    except Exception:
        ollama_ready = False

    # needs_setup when we have no way to process CVs
    has_usable_model = gemini_configured or bool(models)
    needs_setup = not has_usable_model

    return SetupStatus(
        needs_setup=needs_setup,
        ollama_ready=ollama_ready,
        models=models,
        gemini_configured=gemini_configured,
    )


class PullRequest(BaseModel):
    model: str = "llama3.2:3b"


@router.post("/pull-model")
async def pull_model(body: PullRequest) -> StreamingResponse:
    cfg = get_settings()
    model_name = body.model

    async def stream():
        pulled_ok = False
        try:
            async with httpx.AsyncClient(timeout=None) as client:
                async with client.stream(
                    "POST",
                    f"{cfg.ollama_url}/api/pull",
                    json={"name": model_name, "stream": True},
                ) as resp:
                    async for line in resp.aiter_lines():
                        if line.strip():
                            yield f"data: {line}\n\n"
                            try:
                                if json.loads(line).get("status") == "success":
                                    pulled_ok = True
                            except Exception:
                                pass
                            await asyncio.sleep(0)
        except Exception as exc:
            yield f"data: {json.dumps({'error': str(exc)})}\n\n"
        if pulled_ok:
            user_settings.save({"ollama_model": model_name})
            logger.info("Saved ollama_model=%s to user settings", model_name)
        yield "data: {\"done\": true}\n\n"

    return StreamingResponse(stream(), media_type="text/event-stream")


# Ollama no longer ships a bare `ollama-darwin` binary; the macOS release asset
# is now a flat tarball (the `ollama` binary alongside its dylibs). Download the
# tgz and extract everything into DATA_DIR/bin so the binary finds its libs.
_OLLAMA_DARWIN_URL = "https://github.com/ollama/ollama/releases/latest/download/ollama-darwin.tgz"


def _extract_ollama_tgz(archive: str, dest_dir: Path) -> None:
    dest_dir.mkdir(parents=True, exist_ok=True)
    with tarfile.open(archive, "r:gz") as tar:
        # filter="data" (Python 3.9.17+/3.11.4+) blocks path traversal and
        # strips unsafe members — the archive is flat, no leading directory.
        tar.extractall(dest_dir, filter="data")
    binary = dest_dir / "ollama"
    if not binary.is_file():
        raise RuntimeError("archive did not contain an 'ollama' binary")
    binary.chmod(0o755)


@router.post("/download-ollama")
async def download_ollama() -> StreamingResponse:
    """Download the Ollama macOS tarball and extract it into DATA_DIR/bin,
    streaming SSE download progress."""

    async def stream():
        dest_dir = _DATA_DIR / "bin"
        dest_dir.mkdir(parents=True, exist_ok=True)
        tmp_path: str | None = None
        try:
            with tempfile.NamedTemporaryFile(
                suffix=".tgz", dir=str(dest_dir), delete=False
            ) as tmp:
                tmp_path = tmp.name
                async with httpx.AsyncClient(timeout=None, follow_redirects=True) as client:
                    async with client.stream("GET", _OLLAMA_DARWIN_URL) as resp:
                        resp.raise_for_status()
                        total = int(resp.headers.get("content-length", 0))
                        received = 0
                        last_pct = -1
                        async for chunk in resp.aiter_bytes(65536):
                            tmp.write(chunk)
                            received += len(chunk)
                            if total:
                                pct = int(received * 100 / total)
                                if pct != last_pct:
                                    last_pct = pct
                                    yield f"data: {json.dumps({'progress': pct})}\n\n"
                                    await asyncio.sleep(0)

            yield f"data: {json.dumps({'status': 'Extraction…'})}\n\n"
            await asyncio.to_thread(_extract_ollama_tgz, tmp_path, dest_dir)
            yield f"data: {json.dumps({'done': True})}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'error': str(exc)})}\n\n"
        finally:
            if tmp_path and os.path.exists(tmp_path):
                try:
                    os.unlink(tmp_path)
                except OSError:
                    pass

    return StreamingResponse(stream(), media_type="text/event-stream")


# Port chosen to match run.py's frozen convention — avoids clashing with a
# user-installed Ollama on the default 11434.
_OLLAMA_HOST = "127.0.0.1:11435"
_OLLAMA_URL = f"http://{_OLLAMA_HOST}"
_ollama_proc: subprocess.Popen | None = None  # type: ignore[type-arg]


def _find_ollama_binary() -> Path | None:
    """Locate an Ollama binary: bundled next to the frozen exe, or one the
    setup UI downloaded to DATA_DIR/bin."""
    search_dirs = [_DATA_DIR / "bin"]
    if getattr(sys, "frozen", False):
        search_dirs.insert(0, Path(sys.executable).parent)
    for name in ("ollama-aarch64-apple-darwin", "ollama-x86_64-apple-darwin", "ollama"):
        for d in search_dirs:
            p = d / name
            if p.is_file():
                return p
    return None


def _spawn_ollama(binary: Path) -> None:
    global _ollama_proc
    models_dir = _DATA_DIR / "ollama_models"
    models_dir.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ)
    env["OLLAMA_HOST"] = _OLLAMA_HOST
    env["OLLAMA_MODELS"] = str(models_dir)
    _ollama_proc = subprocess.Popen(
        [str(binary), "serve"],
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    _ollama_proc.wait()


@router.post("/start-ollama")
async def start_ollama() -> dict:
    """Spawn the downloaded Ollama server on demand and wait until it responds.

    Avoids needing a full backend/sidecar restart: run.py only starts a bundled
    Ollama once at process boot, so a binary fetched afterwards via
    /download-ollama would otherwise never run. We set OLLAMA_URL in the
    environment so get_settings() (status check + llm_service) targets the
    freshly-started server.
    """
    global _ollama_proc

    # Already up (either started here earlier, or a server is reachable)?
    if _ollama_proc is not None and _ollama_proc.poll() is None:
        os.environ["OLLAMA_URL"] = _OLLAMA_URL
        return {"ok": True, "ollama_url": _OLLAMA_URL, "already_running": True}

    binary = _find_ollama_binary()
    if binary is None:
        raise HTTPException(404, "Binaire Ollama introuvable — téléchargez-le d'abord.")

    os.environ["OLLAMA_URL"] = _OLLAMA_URL
    threading.Thread(target=_spawn_ollama, args=(binary,), daemon=True).start()

    # Wait for the server to accept connections (up to ~30s).
    for _ in range(60):
        try:
            async with httpx.AsyncClient(timeout=2) as client:
                await client.get(_OLLAMA_URL)
            return {"ok": True, "ollama_url": _OLLAMA_URL}
        except Exception:
            await asyncio.sleep(0.5)

    raise HTTPException(504, "Ollama n'a pas démarré dans le délai imparti.")
