from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from app.services import user_settings

router = APIRouter(prefix="/api", tags=["settings"])


class SettingsRead(BaseModel):
    gemini_api_key: str | None  # masked for display
    provider: str               # "gemini" | "ollama"
    gmail_connected: bool
    gmail_user_email: str | None
    font_size: str              # "small" | "medium" | "large"


class SettingsWrite(BaseModel):
    gemini_api_key: str | None = None
    font_size: str | None = None


def _mask(key: str | None) -> str | None:
    if not key:
        return None
    return key[:7] + "•" * 20 if len(key) > 7 else "•" * len(key)


def _gmail_status() -> tuple[bool, str | None]:
    creds = user_settings.get_gmail_credentials()
    if creds and creds.get("refresh_token"):
        return True, creds.get("user_email")
    return False, None


@router.get("/settings", response_model=SettingsRead)
def get_settings_endpoint() -> SettingsRead:
    key = user_settings.get_gemini_key()
    connected, email = _gmail_status()
    return SettingsRead(
        gemini_api_key=_mask(key),
        provider="gemini" if key else "ollama",
        gmail_connected=connected,
        gmail_user_email=email,
        font_size=user_settings.get_font_size(),
    )


@router.post("/settings", response_model=SettingsRead)
def save_settings_endpoint(body: SettingsWrite) -> SettingsRead:
    key = body.gemini_api_key.strip() if body.gemini_api_key else None
    updates: dict = {"gemini_api_key": key or ""}
    if body.font_size and body.font_size in ("small", "medium", "large"):
        updates["font_size"] = body.font_size
    user_settings.save(updates)
    connected, email = _gmail_status()
    return SettingsRead(
        gemini_api_key=_mask(key),
        provider="gemini" if key else "ollama",
        gmail_connected=connected,
        gmail_user_email=email,
        font_size=user_settings.get_font_size(),
    )
