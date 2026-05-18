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
import zipfile
import zlib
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
    models = await _ollama_tags(cfg.ollama_url)

    # Check Ollama actually responds
    try:
        async with httpx.AsyncClient(timeout=2) as client:
            await client.get(cfg.ollama_url)
        ollama_ready = True
    except Exception:
        ollama_ready = False

    # 100% local: setup is needed only when no Ollama model is installed.
    needs_setup = not bool(models)

    return SetupStatus(
        needs_setup=needs_setup,
        ollama_ready=ollama_ready,
        models=models,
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
_OLLAMA_WINDOWS_URL = "https://github.com/ollama/ollama/releases/latest/download/ollama-windows-amd64.zip"


def _ollama_download_url() -> str:
    return _OLLAMA_WINDOWS_URL if sys.platform == "win32" else _OLLAMA_DARWIN_URL


def _extract_ollama_zip(archive: str, dest_dir: Path) -> None:
    dest_dir.mkdir(parents=True, exist_ok=True)
    with open(archive, "rb") as fh:
        head = fh.read(4)
    # A 404 / rate-limit / redirect page is HTML/JSON, not a zip.
    if not head.startswith(b"PK"):
        raise RuntimeError(
            "Le téléchargement n'est pas une archive Ollama "
            f"(réponse inattendue du serveur, débute par {head!r})."
        )
    try:
        with zipfile.ZipFile(archive) as zf:
            zf.extractall(dest_dir)
    except (zipfile.BadZipFile, OSError, EOFError) as exc:
        raise RuntimeError(
            "Archive Ollama illisible (téléchargement incomplet ou corrompu). "
            f"Réessayez. [{type(exc).__name__}: {exc}]"
        ) from exc
    if not (dest_dir / "ollama.exe").is_file():
        raise RuntimeError("archive did not contain an 'ollama.exe' binary")


def _extract_ollama_archive(archive: str, dest_dir: Path) -> None:
    if sys.platform == "win32":
        _extract_ollama_zip(archive, dest_dir)
    else:
        _extract_ollama_tgz(archive, dest_dir)


def _extract_ollama_tgz(archive: str, dest_dir: Path) -> None:
    dest_dir.mkdir(parents=True, exist_ok=True)
    with open(archive, "rb") as fh:
        head = fh.read(8)
    # A 404 / rate-limit / redirect page is HTML/JSON, not an archive. Surface
    # that clearly instead of the cryptic "incorrect header check".
    if head[:1] in (b"<", b"{") or head[:14].lower().startswith(b"<!doctype html"):
        raise RuntimeError(
            "Le téléchargement n'est pas une archive Ollama "
            f"(réponse inattendue du serveur, débute par {head[:8]!r})."
        )
    # "r:*" auto-detects compression (gzip, xz, bz2) AND plain tar. Its gzip
    # path catches OSError/EOFError but NOT zlib.error, so a truncated /
    # corrupt download (valid 1f8b header, broken stream — common on slow or
    # flaky links) leaks the raw "Error -3 ... incorrect header check".
    # Catch it and report something the user can act on.
    try:
        with tarfile.open(archive, "r:*") as tar:
            # filter="data" (3.9.17+/3.11.4+) blocks path traversal and
            # strips unsafe members — the archive is flat, no leading dir.
            tar.extractall(dest_dir, filter="data")
    except (tarfile.TarError, zlib.error, EOFError, OSError) as exc:
        raise RuntimeError(
            "Archive Ollama illisible (téléchargement incomplet ou corrompu). "
            f"Réessayez. [{type(exc).__name__}: {exc}]"
        ) from exc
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

        # Seamless path: the packaged app already ships Ollama (run.py copies
        # the bundled binary + its dylibs into DATA_DIR/bin on boot). If a
        # usable one is already present, there is nothing to download — a
        # 133 MB fetch on a slow/flaky link is exactly what was failing.
        existing = _find_ollama_binary()
        if existing is not None:
            logger.info("Ollama already present at %s — skipping download", existing)
            yield f"data: {json.dumps({'progress': 100})}\n\n"
            yield f"data: {json.dumps({'done': True})}\n\n"
            return

        try:
            _suffix = ".zip" if sys.platform == "win32" else ".tgz"
            with tempfile.NamedTemporaryFile(
                suffix=_suffix, dir=str(dest_dir), delete=False
            ) as tmp:
                tmp_path = tmp.name
                async with httpx.AsyncClient(timeout=None, follow_redirects=True) as client:
                    async with client.stream("GET", _ollama_download_url()) as resp:
                        resp.raise_for_status()
                        total = int(resp.headers.get("content-length", 0))
                        received = 0
                        last_pct = -1
                        # aiter_raw(): write the bytes exactly as sent (like
                        # curl). aiter_bytes() would transparently decode
                        # Content-Encoding, corrupting the .tgz so tarfile
                        # fails with "incorrect header check".
                        async for chunk in resp.aiter_raw(65536):
                            tmp.write(chunk)
                            received += len(chunk)
                            if total:
                                pct = int(received * 100 / total)
                                if pct != last_pct:
                                    last_pct = pct
                                    yield f"data: {json.dumps({'progress': pct})}\n\n"
                                    await asyncio.sleep(0)

            # Refuse to extract a short read — that is what produced the raw
            # zlib "incorrect header check" on truncated downloads.
            if total and received < total:
                raise RuntimeError(
                    f"Téléchargement incomplet ({received}/{total} octets) — "
                    "connexion interrompue. Réessayez."
                )

            yield f"data: {json.dumps({'status': 'Extraction…'})}\n\n"
            await asyncio.to_thread(_extract_ollama_archive, tmp_path, dest_dir)
            yield f"data: {json.dumps({'done': True})}\n\n"
        except Exception as exc:
            logger.exception("Ollama download/extract failed")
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
    if sys.platform == "win32":
        names = ("ollama.exe",)
    else:
        names = ("ollama-aarch64-apple-darwin", "ollama-x86_64-apple-darwin", "ollama")
    for name in names:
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
    _popen_kwargs = {}
    if sys.platform == "win32":
        _popen_kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
    _ollama_proc = subprocess.Popen(
        [str(binary), "serve"],
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        **_popen_kwargs,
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
