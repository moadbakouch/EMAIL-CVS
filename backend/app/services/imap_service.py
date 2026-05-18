from __future__ import annotations

import asyncio
import email
import imaplib
import logging
import uuid
from email.message import Message
from pathlib import Path

from app.config import Settings

logger = logging.getLogger(__name__)


class ImapResumeFetcher:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def configured(self) -> bool:
        return all(
            [
                self.settings.imap_host,
                self.settings.imap_user,
                self.settings.imap_password,
            ]
        )

    def fetch_unseen_pdfs(self) -> list[Path]:
        if not self.configured():
            logger.info("IMAP credentials are not configured; skipping fetch.")
            return []

        saved: list[Path] = []
        with imaplib.IMAP4_SSL(self.settings.imap_host, self.settings.imap_port) as client:
            client.login(self.settings.imap_user or "", self.settings.imap_password or "")
            client.select("INBOX")
            status, data = client.search(None, "(UNSEEN)")
            if status != "OK" or not data:
                return saved
            for message_id in data[0].split():
                fetch_status, message_data = client.fetch(message_id, "(RFC822)")
                if fetch_status != "OK":
                    continue
                for response_part in message_data:
                    if not isinstance(response_part, tuple):
                        continue
                    message = email.message_from_bytes(response_part[1])
                    saved.extend(self._save_pdf_attachments(message))
                client.store(message_id, "+FLAGS", "\\Seen")
        return saved

    def _save_pdf_attachments(self, message: Message) -> list[Path]:
        saved: list[Path] = []
        for part in message.walk():
            disposition = part.get("Content-Disposition", "")
            filename = part.get_filename()
            if "attachment" not in disposition.lower() or not filename:
                continue
            if not filename.lower().endswith(".pdf"):
                continue
            payload = part.get_payload(decode=True)
            if not payload:
                continue
            safe_name = Path(filename).name.replace(" ", "_")
            destination = self.settings.resumes_dir / f"{uuid.uuid4()}_{safe_name}"
            destination.write_bytes(payload)
            saved.append(destination)
            logger.info("Saved PDF attachment to %s", destination)
        return saved


async def imap_poll_loop(settings: Settings) -> None:
    fetcher = ImapResumeFetcher(settings)
    while True:
        try:
            await asyncio.to_thread(fetcher.fetch_unseen_pdfs)
        except Exception:
            logger.exception("IMAP polling failed")
        await asyncio.sleep(settings.imap_interval_seconds)
