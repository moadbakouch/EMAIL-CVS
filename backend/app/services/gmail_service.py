from __future__ import annotations

import asyncio
import base64
import logging
import uuid
from pathlib import Path

from app.config import Settings
from app.services import user_settings

logger = logging.getLogger(__name__)


class GmailResumeFetcher:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def configured(self) -> bool:
        creds = user_settings.get_gmail_credentials()
        return creds is not None and bool(creds.get("refresh_token"))

    def fetch_unseen_pdfs(self) -> list[Path]:
        if not self.configured():
            logger.info("Gmail credentials are not configured; skipping fetch.")
            return []

        creds_data = user_settings.get_gmail_credentials()
        if not creds_data:
            return []

        try:
            from google.auth.exceptions import RefreshError  # type: ignore[import-untyped]
            from google.auth.transport.requests import Request  # type: ignore[import-untyped]
            from google.oauth2.credentials import Credentials  # type: ignore[import-untyped]
            from googleapiclient.discovery import build  # type: ignore[import-untyped]
        except ImportError:
            logger.error(
                "google-api-python-client is not installed; "
                "run: pip install google-api-python-client google-auth-oauthlib"
            )
            return []

        cfg = _get_google_config()
        if not cfg:
            logger.warning("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET not set; cannot refresh token.")
            return []

        creds = Credentials(
            token=creds_data.get("access_token"),
            refresh_token=creds_data.get("refresh_token"),
            token_uri="https://oauth2.googleapis.com/token",
            client_id=cfg["client_id"],
            client_secret=cfg["client_secret"],
            scopes=["https://www.googleapis.com/auth/gmail.readonly"],
        )

        if creds.expired and creds.refresh_token:
            try:
                creds.refresh(Request())
            except RefreshError:
                logger.warning(
                    "Gmail token expired or revoked — clearing credentials; "
                    "the user must reconnect their Gmail account."
                )
                user_settings.clear_gmail_credentials()
                return []
            expiry_str = creds.expiry.isoformat() if creds.expiry else ""
            user_settings.save_gmail_credentials(
                access_token=creds.token or "",
                refresh_token=creds.refresh_token or "",
                token_expiry=expiry_str,
                user_email=creds_data.get("user_email", ""),
            )

        service = build("gmail", "v1", credentials=creds)
        saved: list[Path] = []

        results = (
            service.users()
            .messages()
            .list(userId="me", q="has:attachment filename:pdf is:unread", maxResults=50)
            .execute()
        )

        for msg_ref in results.get("messages", []):
            try:
                saved.extend(self._process_message(service, msg_ref["id"]))
            except Exception:
                logger.exception("Failed to process Gmail message %s", msg_ref["id"])

        return saved

    def _process_message(self, service: object, msg_id: str) -> list[Path]:
        msg = service.users().messages().get(userId="me", id=msg_id, format="full").execute()  # type: ignore[attr-defined]
        saved: list[Path] = []

        for part in _flatten_parts(msg.get("payload", {})):
            filename: str = part.get("filename", "")
            if not filename.lower().endswith(".pdf"):
                continue
            body = part.get("body", {})
            attachment_id = body.get("attachmentId")
            if not attachment_id:
                pdf_bytes = base64.urlsafe_b64decode(body.get("data", "") + "==")
            else:
                attachment = (
                    service.users()  # type: ignore[attr-defined]
                    .messages()
                    .attachments()
                    .get(userId="me", messageId=msg_id, id=attachment_id)
                    .execute()
                )
                pdf_bytes = base64.urlsafe_b64decode(attachment["data"] + "==")

            safe_name = Path(filename).name.replace(" ", "_")
            destination = self.settings.resumes_dir / f"{uuid.uuid4()}_{safe_name}"
            destination.write_bytes(pdf_bytes)
            saved.append(destination)
            logger.info("Saved Gmail PDF attachment to %s", destination)

        # Mark as read so it won't be fetched again
        service.users().messages().modify(  # type: ignore[attr-defined]
            userId="me", id=msg_id, body={"removeLabelIds": ["UNREAD"]}
        ).execute()

        return saved


def _get_google_config() -> dict[str, str] | None:
    creds = user_settings.get_google_oauth()
    if creds:
        return creds
    from app.config import get_settings
    s = get_settings()
    if s.google_client_id and s.google_client_secret:
        return {"client_id": s.google_client_id, "client_secret": s.google_client_secret}
    return None


def _flatten_parts(payload: dict) -> list[dict]:
    parts: list[dict] = []
    if payload.get("filename"):
        parts.append(payload)
    for sub in payload.get("parts", []):
        parts.extend(_flatten_parts(sub))
    return parts


async def gmail_poll_loop(settings: Settings) -> None:
    fetcher = GmailResumeFetcher(settings)
    while True:
        try:
            await asyncio.to_thread(fetcher.fetch_unseen_pdfs)
        except Exception:
            logger.exception("Gmail polling failed")
        await asyncio.sleep(settings.imap_interval_seconds)
