from __future__ import annotations

import json
from pathlib import Path

from app.config import LOCAL_DATA_DIR

_SETTINGS_FILE = LOCAL_DATA_DIR / "settings.json"


def load() -> dict[str, str]:
    if _SETTINGS_FILE.exists():
        try:
            return json.loads(_SETTINGS_FILE.read_text())
        except Exception:
            return {}
    return {}


def save(data: dict[str, str]) -> None:
    _SETTINGS_FILE.parent.mkdir(parents=True, exist_ok=True)
    existing = load()
    existing.update(data)
    _SETTINGS_FILE.write_text(json.dumps(existing, indent=2))


def get_gmail_credentials() -> dict | None:
    data = load()
    if not data.get("gmail_refresh_token"):
        return None
    return {
        "access_token": data.get("gmail_access_token"),
        "refresh_token": data.get("gmail_refresh_token"),
        "token_expiry": data.get("gmail_token_expiry"),
        "user_email": data.get("gmail_user_email"),
    }


def save_gmail_credentials(
    access_token: str,
    refresh_token: str,
    token_expiry: str,
    user_email: str,
) -> None:
    save({
        "gmail_access_token": access_token,
        "gmail_refresh_token": refresh_token,
        "gmail_token_expiry": token_expiry,
        "gmail_user_email": user_email,
    })


def get_google_oauth() -> dict | None:
    data = load()
    client_id = data.get("google_client_id")
    client_secret = data.get("google_client_secret")
    if not client_id or not client_secret:
        return None
    return {"client_id": client_id, "client_secret": client_secret}


def save_google_oauth(client_id: str, client_secret: str) -> None:
    save({"google_client_id": client_id, "google_client_secret": client_secret})


def clear_google_oauth() -> None:
    data = load()
    for key in ("google_client_id", "google_client_secret"):
        data.pop(key, None)
    _SETTINGS_FILE.write_text(json.dumps(data, indent=2))


def get_ollama_model() -> str | None:
    return load().get("ollama_model") or None


def save_ollama_model(model: str) -> None:
    save({"ollama_model": model})


def get_font_size() -> str:
    return load().get("font_size") or "medium"


def save_font_size(size: str) -> None:
    save({"font_size": size})


def clear_gmail_credentials() -> None:
    data = load()
    for key in ("gmail_access_token", "gmail_refresh_token", "gmail_token_expiry", "gmail_user_email"):
        data.pop(key, None)
    _SETTINGS_FILE.write_text(json.dumps(data, indent=2))
