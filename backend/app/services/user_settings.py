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


def get_gemini_key() -> str | None:
    return load().get("gemini_api_key") or None
