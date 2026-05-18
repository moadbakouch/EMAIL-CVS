from __future__ import annotations

import logging
import shutil
from pathlib import Path

import fitz

from app.config import get_settings
from app.utils.text import cv_signal_score, trim_to_words

logger = logging.getLogger(__name__)
settings = get_settings()


class RejectedDocument(Exception):
    """Raised when a PDF does not pass the CV classification gate."""


def _open_pdf(file_path: Path) -> fitz.Document:
    try:
        doc = fitz.open(file_path)
    except Exception as exc:
        move_to_rejected(file_path)
        raise RejectedDocument(f"Cannot open as PDF: {file_path.name}") from exc
    return doc


def extract_first_page_text(file_path: Path) -> str:
    with _open_pdf(file_path) as document:
        if document.page_count == 0:
            return ""
        return document[0].get_text()


def extract_full_text(file_path: Path, max_words: int = 3000) -> str:
    text_parts: list[str] = []
    with _open_pdf(file_path) as document:
        for page in document:
            # sort=True → reading order; default mode scrambles multi-column
            # / designed CV templates, which then extract as "Unknown".
            text_parts.append(page.get_text(sort=True))
    text = "\n".join(text_parts)

    # Likely scanned/image-only CV — attempt OCR (best effort; needs Tesseract).
    # If OCR is unavailable the (near-empty) text falls through to the CV
    # keyword gate, which rejects it with a clear, surfaced reason.
    if len(text.strip()) < 80:
        try:
            ocr_parts: list[str] = []
            with _open_pdf(file_path) as document:
                for page in document:
                    tp = page.get_textpage_ocr(full=True)
                    ocr_parts.append(page.get_text(textpage=tp))
            ocr_text = "\n".join(ocr_parts)
            if len(ocr_text.strip()) > len(text.strip()):
                text = ocr_text
        except Exception:
            logger.info(
                "OCR unavailable/failed for %s — treating as image-only PDF",
                file_path.name,
            )
    return trim_to_words(text, max_words=max_words)


def move_to_rejected(file_path: Path) -> Path:
    destination = settings.rejected_pdfs_dir / file_path.name
    counter = 1
    while destination.exists():
        destination = settings.rejected_pdfs_dir / f"{file_path.stem}_{counter}{file_path.suffix}"
        counter += 1
    shutil.move(str(file_path), str(destination))
    logger.info("Rejected non-CV PDF moved to %s", destination)
    return destination


def classify_pdf(file_path: Path) -> tuple[str, str]:
    """Decide whether a PDF is a CV. Returns ``(verdict, full_text)``.

    The text (incl. any OCR) is returned so the caller does not extract
    twice. Verdict:

    - ``"accept"``   — strong CV signals; index it.
    - ``"reject"``   — substantial readable text with zero CV signals
      (invoice, contract, letter). Hard-rejected here.
    - ``"uncertain"``— sparse / borderline (image-only, very short, unusual
      layout). The LLM is the better classifier for these, so we let
      extraction run and only reject afterwards if it yields nothing
      CV-like. This rescues real CVs the old keyword gate wrongly dropped.
    """
    full_text = extract_full_text(file_path)
    score = cv_signal_score(full_text)
    word_count = len(full_text.split())

    if score >= 4:
        return "accept", full_text
    if word_count >= 60 and score == 0:
        move_to_rejected(file_path)
        raise RejectedDocument(f"PDF has no CV signals: {file_path.name}")
    return "uncertain", full_text
