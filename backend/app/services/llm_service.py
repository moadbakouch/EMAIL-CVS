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
  ],
  "role_category": "Frontend" | "Backend" | "Full-Stack" | "Data Engineer" | "Data Scientist" | "DevOps" | "Mobile" | "PM" | "Designer" | "QA" | "Security" | "Other" | null,
  "cv_language": "fr" | "en" | null
}}

Règles détaillées par champ :

Email :
- Extrait uniquement une adresse email valide (format xxx@xxx.xxx).
- Si plusieurs emails sont présents, préfère l'adresse professionnelle plutôt que Gmail/Yahoo/Hotmail.
- Retourne null si aucun email valide n'est présent dans le texte.

Phone :
- Conserve tous les caractères de formatage (+, -, espaces, parenthèses).
- Si plusieurs numéros sont listés, préfère celui étiqueté "Mobile" ou prends le premier.
- Ne retourne pas de numéros de fax ou de standard (hotline).
- Retourne null si aucun numéro de téléphone n'est présent.

Location :
- Inclut ville ET pays si les deux sont disponibles (ex: "Paris, France", "Montréal, Canada").
- Utilise la localisation personnelle du candidat, pas l'adresse d'une entreprise.
- Si plusieurs localisations apparaissent, prends la plus récente ou la plus explicite.
- Retourne null si aucune localisation personnelle n'est identifiable.

Years of experience :
- Pour les plages ("2-5 ans d'expérience"), utilise la valeur minimale (2).
- Pour "5+" ou "plus de 5 ans", utilise le nombre exact (5).
- Si non explicitement mentionné, estime à partir de la somme des durées de work_history (hors formation académique).
- Exclut les stages de moins de 3 mois.
- Retourne null si impossible à déterminer.

Seniority level :
- "Junior" : 0-2 ans OU titre contient Junior, Stagiaire, Apprenti, Entry-level, Débutant.
- "Mid" : 2-6 ans OU titre contient Confirmé, Intermediate, Intermédiaire.
- "Senior" : 6+ ans OU titre contient Senior, Expert, Principal.
- "Lead" : rôle de management ou mentorat explicite (Team Lead, Tech Lead, Engineering Manager, Responsable technique).
- Base-toi d'abord sur years_of_experience; utilise les titres comme signal secondaire.

Skills (compétences) :
- Chaque compétence doit être un terme court et précis, comme il apparaîtrait sur un CV professionnel.
- Maximum 4 mots par compétence.
- SÉPARE HTML et CSS comme deux compétences distinctes. "C++" et "C#" sont chacun une seule compétence.
- Supprime les numéros de version : "React 18" → "React", "Python 3.11" → "Python".
- Normalise les variantes courantes : "JS" → "JavaScript", "K8s" → "Kubernetes", "Postgres" → "PostgreSQL", "py" → "Python".
- INTERDIT : phrases copiées du texte, soft skills génériques sans valeur ("Bonne communication", "Travail en équipe", "Ponctualité"), doublons.
- Inclut les outils propriétaires inconnus s'ils apparaissent dans un contexte professionnel.
- Exemples valides : "Python", "React", "Node.js", "SQL", "Docker", "Kubernetes", "Gestion de projet", "Machine Learning", "Management d'équipe", "Google Cloud", "Lean Six Sigma".

Work history :
- Extrait TOUS les postes, y compris les postes simultanés (ex: emploi principal + freelance).
- Ordonne par start_date décroissant (le plus récent en premier).
- Format des dates : "YYYY-MM-DD". Si seul l'année est disponible : "2020" → "2020-01-01".
- Pour les CVs français/ambigus, le format DD/MM/YYYY est prioritaire (01/06/2020 = 1er juin).
- Si le poste est en cours, utilise null pour end_date (pas la date actuelle, pas "Présent").
- Ne fusionne jamais deux postes distincts en un seul.

Role category :
- Choisis parmi : Frontend, Backend, Full-Stack, Data Engineer, Data Scientist, DevOps, Mobile, PM, Designer, QA, Security, Other.
- Utilise "Other" si le profil est technique ou managérial mais n'entre dans aucune catégorie ci-dessus.
- Utilise null si le profil n'est ni technique ni managérial (ex: comptable, juriste sans lien avec l'IT).

CV language :
- "fr" si majoritairement en français, "en" si majoritairement en anglais, null si indéterminé.

--- EXEMPLE ---
CV Texte :
---
Marie Leroy
marie.leroy@techcorp.fr | +33 6 45 67 89 12 | Lyon, France

EXPÉRIENCE
Senior Data Engineer | DataCorp | Jan 2020 - Présent
Pipeline ETL sur Google Cloud (BigQuery, Dataflow). Encadrement de 2 data engineers.

Data Analyst | StartupABC | Mar 2018 - Déc 2019
Analyse de données avec Python et SQL. Tableaux de bord Tableau.

COMPÉTENCES
Python, SQL, Google Cloud, BigQuery, Dataflow, Apache Spark, dbt, Tableau, Management d'équipe

FORMATION
Master Data Science | INSA Lyon | 2018
---

Réponse JSON :
{{
  "first_name": "Marie",
  "last_name": "Leroy",
  "email": "marie.leroy@techcorp.fr",
  "phone": "+33 6 45 67 89 12",
  "location": "Lyon, France",
  "years_of_experience": 7,
  "seniority_level": "Senior",
  "skills": ["Python", "SQL", "Google Cloud", "BigQuery", "Dataflow", "Apache Spark", "dbt", "Tableau", "Management d'équipe"],
  "work_history": [
    {{"company": "DataCorp", "title": "Senior Data Engineer", "start_date": "2020-01-01", "end_date": null}},
    {{"company": "StartupABC", "title": "Data Analyst", "start_date": "2018-03-01", "end_date": "2019-12-31"}}
  ],
  "role_category": "Data Engineer",
  "cv_language": "fr"
}}
--- FIN EXEMPLE ---

Texte du CV :
---
{resume_text}
---
""".strip()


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


def _effective_ollama_model() -> str:
    from app.services.user_settings import get_ollama_model
    return get_ollama_model() or settings.ollama_model


def _extract_with_ollama(resume_text: str) -> CandidateExtract:
    # Read settings fresh: OLLAMA_URL is set at runtime (run.py bundled-Ollama
    # boot, or /api/setup/start-ollama), AFTER this module was imported. The
    # module-level `settings` would otherwise be frozen to the wrong port.
    settings = get_settings()
    response = requests.post(
        f"{settings.ollama_url.rstrip('/')}/api/generate",
        json={
            "model": _effective_ollama_model(),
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


def extract_candidate(resume_text: str) -> CandidateExtract:
    from app.services.user_settings import get_gemini_key
    api_key = get_gemini_key()
    if api_key:
        logger.debug("Extracting via Gemini")
        return _extract_with_gemini(resume_text, api_key)
    logger.debug("Extracting via Ollama")
    return _extract_with_ollama(resume_text)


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
