from __future__ import annotations

import logging

import requests

from app.config import get_settings
from app.models.api import CandidateExtract
from app.utils.text import parse_json_object

logger = logging.getLogger(__name__)
settings = get_settings()


def build_extraction_prompt(resume_text: str) -> str:
    return f"""
Tu es un assistant spécialisé dans l'extraction d'informations structurées depuis des CVs.
Le CV peut être rédigé en français ou en anglais. Extrais toutes les informations avec précision.
Retourne exactement un objet JSON valide, sans aucun texte en dehors du JSON.
Utilise null pour les champs manquants. Ne déduis pas de faits non présents dans le texte.

Schéma attendu :
{{
  "first_name": string | null,
  "last_name": string | null,
  "email": string | null,
  "phone": string | null,
  "location": string | null,
  "years_of_experience": number | null,
  "seniority_level": "Junior" | "Mid" | "Senior" | "Lead" | null,
  "skills": string[],
  "work_history": [
    {{
      "company": string | null,
      "title": string | null,
      "start_date": "YYYY-MM-DD" | null,
      "end_date": "YYYY-MM-DD" | null
    }}
  ]
}}

Règles strictes pour les compétences (skills) :
- Chaque compétence doit être un terme court et précis, comme il apparaîtrait sur un CV professionnel.
- Exemples valides : "Python", "Gestion de projet", "React", "SQL", "Lean Six Sigma", "Comptabilité", "Node.js", "Management d'équipe"
- INTERDIT : Copier des phrases entières du texte. INTERDIT : Plus de 4 mots par compétence. INTERDIT : Compétences vagues sans valeur comme "Bonne communication" ou "Travail en équipe".
- Identifie et normalise les compétences techniques, outils, langues, certifications et savoir-faire métier.

Texte du CV :
---
{resume_text}
---
""".strip()


def _extract_with_gemini(resume_text: str, api_key: str) -> CandidateExtract:
    import google.generativeai as genai
    genai.configure(api_key=api_key)
    model = genai.GenerativeModel(
        "gemini-1.5-pro",
        system_instruction="You extract structured candidate data from resumes. Return only valid JSON, no prose.",
    )
    response = model.generate_content(
        build_extraction_prompt(resume_text),
        generation_config=genai.GenerationConfig(
            temperature=0.0,
            response_mime_type="application/json",
        ),
    )
    raw = response.text or ""
    parsed = parse_json_object(raw)
    return CandidateExtract.model_validate(parsed)


def _extract_with_ollama(resume_text: str) -> CandidateExtract:
    response = requests.post(
        f"{settings.ollama_url.rstrip('/')}/api/generate",
        json={
            "model": settings.ollama_model,
            "prompt": build_extraction_prompt(resume_text),
            "format": "json",
            "stream": False,
            "options": {"temperature": 0.0},
        },
        timeout=180,
    )
    response.raise_for_status()
    payload = response.json()
    raw_result = payload.get("response", "")
    parsed = parse_json_object(raw_result)
    return CandidateExtract.model_validate(parsed)


def extract_candidate(resume_text: str) -> CandidateExtract:
    from app.services.user_settings import get_gemini_key
    api_key = get_gemini_key()
    if api_key:
        logger.debug("Extracting via Gemini 1.5 Pro")
        return _extract_with_gemini(resume_text, api_key)
    logger.debug("Extracting via Ollama")
    return _extract_with_ollama(resume_text)


def check_ollama() -> tuple[bool, str | None]:
    try:
        response = requests.get(f"{settings.ollama_url.rstrip('/')}/api/tags", timeout=2)
        response.raise_for_status()
        models = response.json().get("models", [])
        model_names = {item.get("name") for item in models if isinstance(item, dict)}
        if settings.ollama_model not in model_names:
            return False, f"Ollama is running, but {settings.ollama_model} is not installed."
        return True, None
    except requests.RequestException as exc:
        logger.debug("Ollama health check failed: %s", exc)
        return False, "Ollama is not reachable at localhost:11434."
