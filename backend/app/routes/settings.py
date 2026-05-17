from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from app.config import get_settings
from app.services import user_settings

router = APIRouter(prefix="/api", tags=["settings"])


class SettingsRead(BaseModel):
    gemini_api_key: str | None  # masked for display
    provider: str               # "gemini" | "ollama"
    gmail_connected: bool
    gmail_user_email: str | None
    font_size: str              # "small" | "medium" | "large"
    ollama_model: str | None    # effective active Ollama model


class SettingsWrite(BaseModel):
    gemini_api_key: str | None = None
    font_size: str | None = None
    ollama_model: str | None = None


class GeminiValidateRequest(BaseModel):
    # When omitted, validates the currently-saved key.
    api_key: str | None = None


class GeminiValidateResponse(BaseModel):
    valid: bool
    message: str


def _mask(key: str | None) -> str | None:
    if not key:
        return None
    return key[:7] + "•" * 20 if len(key) > 7 else "•" * len(key)


def _gmail_status() -> tuple[bool, str | None]:
    creds = user_settings.get_gmail_credentials()
    if creds and creds.get("refresh_token"):
        return True, creds.get("user_email")
    return False, None


def _effective_ollama_model() -> str:
    cfg = get_settings()
    return user_settings.get_ollama_model() or cfg.ollama_model


def _build_read(key: str | None) -> SettingsRead:
    connected, email = _gmail_status()
    return SettingsRead(
        gemini_api_key=_mask(key),
        provider="gemini" if key else "ollama",
        gmail_connected=connected,
        gmail_user_email=email,
        font_size=user_settings.get_font_size(),
        ollama_model=_effective_ollama_model(),
    )


@router.get("/settings", response_model=SettingsRead)
def get_settings_endpoint() -> SettingsRead:
    return _build_read(user_settings.get_gemini_key())


@router.post("/settings/validate-gemini", response_model=GeminiValidateResponse)
def validate_gemini_endpoint(body: GeminiValidateRequest) -> GeminiValidateResponse:
    from app.services.llm_service import validate_gemini_key

    key = (body.api_key or "").strip() or (user_settings.get_gemini_key() or "")
    ok, message = validate_gemini_key(key)
    return GeminiValidateResponse(valid=ok, message=message)


@router.post("/settings", response_model=SettingsRead)
def save_settings_endpoint(body: SettingsWrite) -> SettingsRead:
    updates: dict = {}
    # Only touch gemini_api_key when explicitly provided in the request body.
    if "gemini_api_key" in body.model_fields_set:
        updates["gemini_api_key"] = body.gemini_api_key.strip() if body.gemini_api_key else ""
    if body.font_size and body.font_size in ("small", "medium", "large"):
        updates["font_size"] = body.font_size
    if body.ollama_model and body.ollama_model.strip():
        updates["ollama_model"] = body.ollama_model.strip()
    if updates:
        user_settings.save(updates)
    return _build_read(user_settings.get_gemini_key())
