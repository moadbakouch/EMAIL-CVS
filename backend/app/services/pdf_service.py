from __future__ import annotations

import logging
import shutil
from pathlib import Path

import fitz

from app.config import get_settings
from app.utils.text import count_cv_keywords, trim_to_words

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


def assert_cv_like_pdf(file_path: Path) -> None:
    # Scan the whole document, not just page 1: keyword-dense sections
    # (Expérience, Compétences) often start on page 2, and student CVs are
    # short. Threshold of 2 still blocks non-CV PDFs (invoices, contracts).
    full_text = extract_full_text(file_path)
    keyword_count = count_cv_keywords(full_text)
    if keyword_count < 2:
        move_to_rejected(file_path)
        raise RejectedDocument(f"PDF failed CV keyword gate: {file_path.name}")
