from __future__ import annotations

import json
import re
import string
import unicodedata
from typing import Any


CV_KEYWORDS = [
    # English
    "experience", "education", "skills", "university", "bachelor",
    "summary", "employment", "technologies", "projects", "certifications",
    "career", "curriculum", "linkedin", "profile", "objective",
    "work", "history", "contact", "achievements", "responsibilities",
    "internship", "references", "awards", "languages",
    # French (accents stripped by normalize_for_keyword_scan)
    "formation", "competences", "professionnel", "diplome", "entreprise",
    "poste", "stage", "profil", "langues", "projets", "parcours",
    "baccalaureat", "licence", "master", "doctorat", "coordonnees",
    "realisations", "objectif", "atouts", "interets", "adresse",
    "telephone", "mission", "alternance", "benevolat",
    # Spanish
    "experiencia", "habilidades", "formacion",
]


def normalize_for_keyword_scan(text: str) -> str:
    # Strip diacritics so accented chars match base form:
    # expérience→experience, compétences→competences, diplôme→diplome
    nfkd = unicodedata.normalize("NFKD", text)
    no_accents = "".join(c for c in nfkd if not unicodedata.combining(c))
    translator = str.maketrans("", "", string.punctuation)
    return no_accents.lower().translate(translator)


def count_cv_keywords(text: str) -> int:
    normalized = normalize_for_keyword_scan(text)
    return sum(1 for keyword in CV_KEYWORDS if keyword in normalized)


_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE_RE = re.compile(r"(?:\+?\d[\d\s().-]{7,}\d)")
# "2019 - 2022", "2019–présent", "2018 to now", "Jan 2020 – Dec 2021"
_DATE_RANGE_RE = re.compile(
    r"(?:19|20)\d{2}\s*[-–—/]+\s*"
    r"(?:(?:19|20)\d{2}|present|present|now|today|current|actuel|"
    r"aujourd|en cours|present|present)",
    re.IGNORECASE,
)


def cv_signal_score(text: str) -> int:
    """Graded 'is this a CV?' score combining several weak signals.

    A single keyword threshold wrongly drops design-heavy / short / OCR'd
    CVs. Email + phone + date-ranges are strong structural CV markers that
    survive bad text extraction, so a real CV almost always scores high even
    when keyword density is low. Invoices / contracts / letters score ~0.
    """
    score = count_cv_keywords(text)
    if _EMAIL_RE.search(text):
        score += 3
    if _PHONE_RE.search(text):
        score += 1
    if _DATE_RANGE_RE.search(text):
        score += 2
    return score


def trim_to_words(text: str, max_words: int = 3000) -> str:
    words = text.split()
    if len(words) <= max_words:
        return text
    return " ".join(words[:max_words])


def strip_markdown_json(raw: str) -> str:
    text = raw.strip()
    fenced = re.match(r"^```(?:json)?\s*(.*?)\s*```$", text, re.DOTALL | re.IGNORECASE)
    if fenced:
        return fenced.group(1).strip()
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1 and end > start:
        return text[start : end + 1]
    return text


def parse_json_object(raw: str) -> dict[str, Any]:
    parsed = json.loads(strip_markdown_json(raw))
    if not isinstance(parsed, dict):
        raise ValueError("Expected a JSON object from LLM response.")
    return parsed
