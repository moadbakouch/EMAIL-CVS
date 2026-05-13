from __future__ import annotations

import json
import re
import string
from typing import Any


CV_KEYWORDS = [
    "experience",
    "education",
    "skills",
    "university",
    "bachelor",
    "summary",
    "employment",
    "technologies",
    "projects",
    "certifications",
    "career",
]


def normalize_for_keyword_scan(text: str) -> str:
    translator = str.maketrans("", "", string.punctuation)
    return text.lower().translate(translator)


def count_cv_keywords(text: str) -> int:
    normalized = normalize_for_keyword_scan(text)
    return sum(1 for keyword in CV_KEYWORDS if keyword in normalized)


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
