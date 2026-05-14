"""First-run setup endpoints: status check and local model pull (SSE)."""
from __future__ import annotations

import asyncio
import json
import logging

import httpx
from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.config import get_settings
from app.services import user_settings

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

    async def stream():
        try:
            async with httpx.AsyncClient(timeout=None) as client:
                async with client.stream(
                    "POST",
                    f"{cfg.ollama_url}/api/pull",
                    json={"name": body.model, "stream": True},
                ) as resp:
                    async for line in resp.aiter_lines():
                        if line.strip():
                            yield f"data: {line}\n\n"
                            await asyncio.sleep(0)
        except Exception as exc:
            yield f"data: {json.dumps({'error': str(exc)})}\n\n"
        yield "data: {\"done\": true}\n\n"

    return StreamingResponse(stream(), media_type="text/event-stream")
