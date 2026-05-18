from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from app.config import get_settings
from app.services import user_settings

router = APIRouter(prefix="/api", tags=["settings"])


class SettingsRead(BaseModel):
    provider: str               # always "ollama" — the app is 100% local
    gmail_connected: bool
    gmail_user_email: str | None
    font_size: str              # "small" | "medium" | "large"
    ollama_model: str | None    # effective active Ollama model


class SettingsWrite(BaseModel):
    font_size: str | None = None
    ollama_model: str | None = None


def _gmail_status() -> tuple[bool, str | None]:
    creds = user_settings.get_gmail_credentials()
    if creds and creds.get("refresh_token"):
        return True, creds.get("user_email")
    return False, None


def _effective_ollama_model() -> str:
    cfg = get_settings()
    return user_settings.get_ollama_model() or cfg.ollama_model


def _build_read() -> SettingsRead:
    connected, email = _gmail_status()
    return SettingsRead(
        provider="ollama",
        gmail_connected=connected,
        gmail_user_email=email,
        font_size=user_settings.get_font_size(),
        ollama_model=_effective_ollama_model(),
    )


@router.get("/settings", response_model=SettingsRead)
def get_settings_endpoint() -> SettingsRead:
    return _build_read()


@router.post("/settings", response_model=SettingsRead)
def save_settings_endpoint(body: SettingsWrite) -> SettingsRead:
    updates: dict = {}
    if body.font_size and body.font_size in ("small", "medium", "large"):
        updates["font_size"] = body.font_size
    if body.ollama_model and body.ollama_model.strip():
        updates["ollama_model"] = body.ollama_model.strip()
    if updates:
        user_settings.save(updates)
    return _build_read()
