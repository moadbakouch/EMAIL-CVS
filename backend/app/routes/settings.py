from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from app.services import user_settings

router = APIRouter(prefix="/api", tags=["settings"])


class SettingsRead(BaseModel):
    gemini_api_key: str | None  # masked for display
    provider: str               # "gemini" | "ollama"


class SettingsWrite(BaseModel):
    gemini_api_key: str | None = None


def _mask(key: str | None) -> str | None:
    if not key:
        return None
    return key[:7] + "•" * 20 if len(key) > 7 else "•" * len(key)


@router.get("/settings", response_model=SettingsRead)
def get_settings_endpoint() -> SettingsRead:
    key = user_settings.get_gemini_key()
    return SettingsRead(
        gemini_api_key=_mask(key),
        provider="gemini" if key else "ollama",
    )


@router.post("/settings", response_model=SettingsRead)
def save_settings_endpoint(body: SettingsWrite) -> SettingsRead:
    key = body.gemini_api_key.strip() if body.gemini_api_key else None
    user_settings.save({"gemini_api_key": key or ""})
    return SettingsRead(
        gemini_api_key=_mask(key),
        provider="gemini" if key else "ollama",
    )
