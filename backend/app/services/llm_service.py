from __future__ import annotations

import logging
import re
import time

import requests

from app.config import get_settings
from app.models.api import CandidateExtract
from app.utils.text import parse_json_object

logger = logging.getLogger(__name__)
settings = get_settings()


def build_extraction_prompt(resume_text: str) -> str:
    return f"""You extract structured data from a résumé/CV. The CV may be in ANY language (French, English, Arabic, Spanish, etc.) — extract regardless of language. Do not invent facts. Use null only when a field is genuinely absent.

LANGUAGE NORMALIZATION — for consistency across all candidates, output these IN FRENCH regardless of the CV's language: job titles (work_history "title"), the country in "location", and descriptive skill phrases (e.g. "Backend Developer" → "Développeur Backend", "Morocco" → "Maroc", "Project Management" → "Gestion de projet"). KEEP VERBATIM (never translate): the person's name, company names, and universal technology/tool names (Python, React, Docker, Kubernetes, AWS, SQL, Git, Linux, etc.).

CV TEXT:
---
{resume_text}
---

Return ONE JSON object with EXACTLY these keys (always include every key):
- first_name / last_name: split the candidate's full name into given name vs family name (verbatim, not translated).
- email: a valid address from the CV (prefer a professional over a personal one), else null.
- phone: keep +, spaces, parentheses; prefer the mobile; else null.
- location: the candidate's own city and country, country IN FRENCH (e.g. "Rabat, Maroc", "Paris, France", "Londres, Royaume-Uni") — not an employer's address; else null.
- years_of_experience: best-effort total professional years; used only as a fallback — may be null (the system recomputes this from work_history dates).
- seniority_level: one of "Junior", "Mid", "Senior", "Lead", or null.
- skills: an array of SHORT atomic skills (≤4 words each), ONE technology/skill per array item. Split any list or "Category: A, B, C" into separate items (e.g. "C", "Java", "Python"). Strip version numbers ("React 18" → "React"). Exclude generic soft skills. Descriptive skills IN FRENCH ("Project Management" → "Gestion de projet"); universal tech names kept as-is (Python, React, Docker, AWS…).
- work_history: ONLY real professional experience — paid jobs, internships/stages, freelance, apprenticeship/alternance, contract roles. Do NOT include education, degrees, universities/schools, diplomas, "formation", coursework, certifications, or personal/academic projects. Each object {{"company","title","start_date","end_date"}}; "title" IN FRENCH (e.g. "Software Engineer" → "Ingénieur logiciel"); "company" kept verbatim. Dates "YYYY-MM-DD" (year-only → "YYYY-01-01"); end_date null if the role is current; one object per role, most recent first.
- role_category: one of "Frontend","Backend","Full-Stack","Data Engineer","Data Scientist","DevOps","Mobile","PM","Designer","QA","Security","Other", or null.
- cv_language: "fr", "en", or null.

Output ONLY the JSON object — no prose, no markdown fences.""".strip()


def _extraction_schema() -> dict:
    """Flat JSON schema for Ollama structured outputs. Dates are strings here;
    api.CandidateExtract's validators coerce them to real dates afterward."""
    ns = {"type": ["string", "null"]}
    return {
        "type": "object",
        "properties": {
            "first_name": ns,
            "last_name": ns,
            "email": ns,
            "phone": ns,
            "location": ns,
            "years_of_experience": {"type": ["number", "null"]},
            "seniority_level": ns,
            "skills": {"type": "array", "items": {"type": "string"}},
            "work_history": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "company": ns,
                        "title": ns,
                        "start_date": ns,
                        "end_date": ns,
                    },
                },
            },
            "role_category": ns,
            "cv_language": ns,
        },
        "required": [
            "first_name", "last_name", "email", "phone", "location",
            "years_of_experience", "seniority_level", "skills",
            "work_history", "role_category", "cv_language",
        ],
    }


_GEMINI_MODEL = "gemini-2.0-flash"
_GEMINI_MAX_RETRIES = 4


def _gemini_retry_delay(exc: Exception) -> float | None:
    """Return seconds to wait before retrying a 429, or None if not retryable."""
    msg = str(exc)
    if "429" not in msg and "quota" not in msg.lower() and "rate" not in msg.lower():
        return None
    # Daily quota is gone — no point retrying, must wait until reset
    if "PerDay" in msg or "PerDayPer" in msg:
        return None
    # "Please retry in 51.68s" — most reliable source in the error message
    m = re.search(r"retry in (\d+(?:\.\d+)?)\s*s", msg, re.IGNORECASE)
    if m:
        return float(m.group(1)) + 2
    # Fall back to proto field: "retry_delay { seconds: 51 }"
    m = re.search(r"retry_delay\s*\{[^}]*seconds:\s*(\d+)", msg, re.IGNORECASE | re.DOTALL)
    if m:
        return float(m.group(1)) + 2
    return 65.0


def _extract_with_gemini(resume_text: str, api_key: str) -> CandidateExtract:
    import google.generativeai as genai
    genai.configure(api_key=api_key)
    model = genai.GenerativeModel(
        _GEMINI_MODEL,
        system_instruction="You extract structured candidate data from resumes. Return only valid JSON, no prose.",
    )
    last_exc: Exception | None = None
    for attempt in range(_GEMINI_MAX_RETRIES):
        try:
            response = model.generate_content(
                build_extraction_prompt(resume_text),
                generation_config=genai.GenerationConfig(
                    temperature=0.0,
                    response_mime_type="application/json",
                ),
            )
            raw = response.text or ""
            logger.debug("Gemini raw response (first 500 chars): %.500s", raw)
            try:
                parsed = parse_json_object(raw)
                return CandidateExtract.model_validate(parsed)
            except Exception as parse_exc:
                logger.error(
                    "Failed to parse Gemini response: %s | Raw (first 1000): %.1000s",
                    parse_exc, raw,
                )
                raise
        except Exception as exc:
            last_exc = exc
            wait = _gemini_retry_delay(exc)
            if wait is None or attempt == _GEMINI_MAX_RETRIES - 1:
                raise
            logger.warning("Gemini rate-limited, retrying in %.0fs (attempt %d/%d)", wait, attempt + 1, _GEMINI_MAX_RETRIES)
            time.sleep(wait)
    raise last_exc  # type: ignore[misc]


def validate_gemini_key(api_key: str) -> tuple[bool, str]:
    """Probe a Gemini key with a 1-token call. (usable, human message).

    Distinguishes: works, recognised-but-no-quota, invalid/unauthorised,
    SDK-missing, network — so the UI can tell the user what to actually fix.
    """
    if not api_key or not api_key.strip():
        return False, "Aucune clé fournie."
    try:
        import google.generativeai as genai

        genai.configure(api_key=api_key.strip())
        model = genai.GenerativeModel(_GEMINI_MODEL)
        model.generate_content(
            "ping",
            generation_config=genai.GenerationConfig(
                max_output_tokens=1, temperature=0.0
            ),
        )
        return True, "Clé valide et fonctionnelle."
    except Exception as exc:  # noqa: BLE001 - classify for the user
        s = str(exc)
        if "RESOURCE_EXHAUSTED" in s or "429" in s or "exceeded your current quota" in s:
            return False, (
                "Clé reconnue mais quota épuisé. Activez la facturation ou "
                "l'API « Generative Language » sur le projet Google de cette clé."
            )
        if (
            "API_KEY_INVALID" in s
            or "API key not valid" in s
            or "PermissionDenied" in s
            or "permission_denied" in s.lower()
            or "403" in s
        ):
            return False, "Clé API invalide ou non autorisée pour Gemini."
        if "ModuleNotFoundError" in s or "No module named" in s:
            return False, "SDK Gemini indisponible dans cette version de l'application."
        first = s.strip().splitlines()[0] if s.strip() else exc.__class__.__name__
        return False, f"Échec de la validation : {first[:200]}"


_MODEL_RANK = [
    "qwen2.5-coder:7b", "qwen2.5:7b", "qwen3:8b",
    "mistral:latest", "llama3:latest",
]


def _list_installed_models() -> list[str]:
    try:
        cfg = get_settings()
        r = requests.get(f"{cfg.ollama_url.rstrip('/')}/api/tags", timeout=3)
        r.raise_for_status()
        return [
            m.get("name", "")
            for m in r.json().get("models", [])
            if isinstance(m, dict) and m.get("name")
        ]
    except requests.RequestException:
        return []


def _best_extraction_model(installed: list[str]) -> str | None:
    """Pick the strongest installed model for structured extraction.
    llama3.2:3b is intentionally last — it's too weak for reliable CV parsing."""
    for pref in _MODEL_RANK:
        if pref in installed:
            return pref
    for m in installed:
        if m.startswith("qwen2.5-coder") or m.startswith("qwen2.5:"):
            return m
    for m in installed:
        if not m.startswith("llama3.2"):
            return m
    return installed[0] if installed else None


def _effective_ollama_model() -> str:
    from app.services.user_settings import get_ollama_model

    best = _best_extraction_model(_list_installed_models())
    if best:
        return best
    return get_ollama_model() or settings.ollama_model


def _extract_with_ollama(
    resume_text: str, force_model: str | None = None
) -> CandidateExtract:
    # Read settings fresh: OLLAMA_URL is set at runtime (run.py bundled-Ollama
    # boot, or /api/setup/start-ollama), AFTER this module was imported. The
    # module-level `settings` would otherwise be frozen to the wrong port.
    settings = get_settings()
    response = requests.post(
        f"{settings.ollama_url.rstrip('/')}/api/generate",
        json={
            "model": force_model or _effective_ollama_model(),
            "prompt": build_extraction_prompt(resume_text),
            # Constrain generation to the exact schema (structured outputs) —
            # far more reliable than "json" for small/mid models.
            "format": _extraction_schema(),
            "stream": False,
            "options": {"temperature": 0.0},
        },
        timeout=180,
    )
    response.raise_for_status()
    payload = response.json()
    raw_result = payload.get("response", "")
    logger.debug("Ollama raw response (first 500 chars): %.500s", raw_result)
    try:
        parsed = parse_json_object(raw_result)
        return CandidateExtract.model_validate(parsed)
    except Exception as parse_exc:
        logger.error(
            "Failed to parse Ollama response: %s | Raw (first 1000): %.1000s",
            parse_exc, raw_result,
        )
        raise


def _is_effectively_empty(e: CandidateExtract) -> bool:
    return not (e.first_name or e.last_name or e.email)


def extract_candidate(resume_text: str) -> CandidateExtract:
    from app.services.user_settings import get_gemini_key
    api_key = get_gemini_key()
    if api_key:
        logger.debug("Extracting via Gemini")
        return _extract_with_gemini(resume_text, api_key)
    logger.debug("Extracting via Ollama")
    result = _extract_with_ollama(resume_text)
    # Safety net for any CV: if the primary model produced nothing usable,
    # retry once with the next-best different installed model before giving up.
    if _is_effectively_empty(result):
        installed = _list_installed_models()
        used = _effective_ollama_model()
        alt = next(
            (m for m in _MODEL_RANK if m in installed and m != used), None
        ) or next(
            (m for m in installed if m != used and not m.startswith("llama3.2")),
            None,
        )
        if alt:
            logger.info("Empty extraction; retrying with fallback model %s", alt)
            try:
                retry = _extract_with_ollama(resume_text, force_model=alt)
                if not _is_effectively_empty(retry):
                    return retry
            except Exception:
                logger.exception("Fallback extraction with %s failed", alt)
    return result


def check_ollama() -> tuple[bool, str | None]:
    settings = get_settings()
    try:
        response = requests.get(f"{settings.ollama_url.rstrip('/')}/api/tags", timeout=2)
        response.raise_for_status()
        models = response.json().get("models", [])
        model_names = {item.get("name") for item in models if isinstance(item, dict)}
        effective_model = _effective_ollama_model()
        if effective_model not in model_names:
            return False, f"Ollama is running, but {effective_model} is not installed."
        return True, None
    except requests.RequestException as exc:
        logger.debug("Ollama health check failed: %s", exc)
        return False, f"Ollama is not reachable at {settings.ollama_url}."
