from __future__ import annotations

import secrets
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import HTMLResponse
from google_auth_oauthlib.flow import Flow

from app.config import get_settings
from app.services import user_settings

router = APIRouter(prefix="/api/auth", tags=["auth"])

SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/userinfo.email",
    "openid",
]
REDIRECT_URI = "http://127.0.0.1:8771/api/auth/google/callback"

# In-memory CSRF state store (single-process desktop app; cleared on restart)
_pending_states: dict[str, bool] = {}


def _build_flow() -> Flow:
    creds = user_settings.get_google_oauth()
    if creds:
        client_id: str | None = creds["client_id"]
        client_secret: str | None = creds["client_secret"]
    else:
        settings = get_settings()
        client_id = settings.google_client_id
        client_secret = settings.google_client_secret
    if not client_id or not client_secret:
        raise HTTPException(
            status_code=503,
            detail=(
                "Identifiants Google OAuth absents. Renseignez l'ID client et "
                "le secret dans Paramètres → Source d'e-mails."
            ),
        )
    return Flow.from_client_config(
        {
            "installed": {
                "client_id": client_id,
                "client_secret": client_secret,
                "redirect_uris": [REDIRECT_URI],
                "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                "token_uri": "https://oauth2.googleapis.com/token",
            }
        },
        scopes=SCOPES,
        redirect_uri=REDIRECT_URI,
    )


@router.post("/google/start")
def start_google_auth() -> dict[str, str]:
    flow = _build_flow()
    state = secrets.token_urlsafe(32)
    _pending_states[state] = True
    auth_url, _ = flow.authorization_url(
        access_type="offline",
        include_granted_scopes="true",
        prompt="consent",
        state=state,
    )
    return {"auth_url": auth_url}


@router.get("/google/callback", response_class=HTMLResponse)
def google_auth_callback(
    code: str = Query(...),
    state: str = Query(...),
    error: str | None = Query(None),
) -> Any:
    if error:
        return HTMLResponse(
            _page("Authorization denied", f"Google returned an error: {error}", ok=False),
            status_code=400,
        )
    if state not in _pending_states:
        return HTMLResponse(_page("Invalid state", "This link has expired or is invalid.", ok=False), status_code=400)

    _pending_states.pop(state, None)

    flow = _build_flow()
    flow.fetch_token(code=code)
    creds = flow.credentials

    # Fetch the connected email address
    from googleapiclient.discovery import build  # type: ignore[import-untyped]

    service = build("oauth2", "v2", credentials=creds)
    user_info = service.userinfo().get().execute()
    user_email: str = user_info.get("email", "")

    expiry_str = creds.expiry.isoformat() if creds.expiry else ""
    user_settings.save_gmail_credentials(
        access_token=creds.token or "",
        refresh_token=creds.refresh_token or "",
        token_expiry=expiry_str,
        user_email=user_email,
    )

    return HTMLResponse(_page("Connected!", f"Gmail account <b>{user_email}</b> is now linked. You can close this tab.", ok=True))


@router.delete("/google")
def disconnect_google() -> dict[str, bool]:
    user_settings.clear_gmail_credentials()
    return {"ok": True}


def _page(title: str, body: str, ok: bool) -> str:
    color = "#16a34a" if ok else "#dc2626"
    return f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>{title}</title>
<style>body{{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f9fafb}}
.card{{background:#fff;border:1px solid #e5e7eb;padding:2rem 2.5rem;max-width:400px;text-align:center}}
h1{{color:{color};font-size:1.25rem;margin:0 0 .75rem}}p{{color:#374151;margin:0}}</style></head>
<body><div class="card"><h1>{title}</h1><p>{body}</p></div></body>
</html>"""
