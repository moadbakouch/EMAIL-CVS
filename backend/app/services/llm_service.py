from __future__ import annotations

import logging

import requests

from app.config import get_settings
from app.models.api import CandidateExtract
from app.utils.text import parse_json_object, trim_to_words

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
- location: the candidate's OWN place of residence as "City, Country" with the country IN FRENCH (e.g. "Rabat, Maroc", "Paris, France", "Londres, Royaume-Uni"). LOOK HARD before giving up — this is almost always present somewhere even if not labelled. Check, in order: an "Adresse"/"Address"/"Localisation"/"Domicile"/"Résidence" line; the CV header/top block near the name, email or phone; a postal address (take only its city — drop street, number, building, postal code); a "Ville" field; the city of the most recent job if the CV states the candidate lives there. A city ALONE is acceptable — output just the city if no country is written. If only the country/region is given, output just that country in French. If the city is written but the country is not, INFER the country from strong signals and append it: the phone's international dialling code (+212→Maroc, +33→France, +44→Royaume-Uni, +1→États-Unis/Canada, +213→Algérie, +216→Tunisie, +32→Belgique, +41→Suisse, +34→Espagne, etc.), an explicit nationality ("Nationalité : Marocaine"→Maroc), or a well-known city (Casablanca/Rabat/Marrakech→Maroc, Paris/Lyon→France, Tunis→Tunisie, Alger→Algérie, Dakar→Sénégal). Do NOT use an employer's or school's address as the candidate's location. Only output null if the CV genuinely contains no city, no address, no country and no nationality anywhere.
- years_of_experience: best-effort total professional years; used only as a fallback — may be null (the system recomputes this from work_history dates).
- seniority_level: one of "Junior", "Mid", "Senior", "Lead", or null.
- skills: an array of SHORT atomic skills (≤4 words each), ONE technology/skill per array item. Split any list or "Category: A, B, C" into separate items (e.g. "C", "Java", "Python"). Strip version numbers ("React 18" → "React"). Exclude generic soft skills. Descriptive skills IN FRENCH ("Project Management" → "Gestion de projet"); universal tech names kept as-is (Python, React, Docker, AWS…).
- work_history: ONLY real professional experience — paid jobs, internships/stages, freelance, apprenticeship/alternance, contract roles. Do NOT include education, degrees, universities/schools, diplomas, "formation", coursework, certifications, or personal/academic projects. Each object {{"company","title","start_date","end_date"}}; "title" IN FRENCH (e.g. "Software Engineer" → "Ingénieur logiciel"); "company" kept verbatim. Dates "YYYY-MM-DD" (year-only → "YYYY-01-01"); end_date null if the role is current; one object per role, most recent first.
- role_category: the single CLOSEST match from this list — "Frontend","Backend","Full-Stack","Mobile","Embedded/IoT","Game Developer","Data Engineer","Data Scientist","ML Engineer","AI Engineer","Data Analyst","BI Engineer","DevOps","SRE","Cloud Engineer","Software Architect","Solutions Architect","Tech Lead","Engineering Manager","QA","Security","Database Administrator","Network Engineer","System Administrator","IT Support","Product Manager","Product Owner","Scrum Master","Project Manager","Business Analyst","UX/UI Designer","Graphic Designer","IT Consultant","ERP/SAP Consultant","CRM Consultant","Technical Writer","Other". If none fits well, output the candidate's most specific job-title words in English instead and the system will map it. Use null only if there is no professional role at all.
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


# ---------------------------------------------------------------------------
# Profile synthesis — a second LLM pass producing the AI fields used by the
# KL-teams export template (Diplôme, Recommandation/positionnement,
# Description détaillée, compétences clés). Output is ALWAYS in French.
# ---------------------------------------------------------------------------

SYNTHESIS_FIELDS = ("diploma", "positioning", "profile_summary", "key_competencies")


def build_synthesis_prompt(
    resume_text: str,
    *,
    full_name: str | None,
    years_of_experience: float | None,
    seniority: str | None,
) -> str:
    yrs = (
        f"{round(years_of_experience)} ans"
        if years_of_experience is not None
        else "inconnu"
    )
    return f"""Tu es analyste RH chez KL-teams. À partir du CV ci-dessous, produis une synthèse de positionnement. RÉPONDS TOUJOURS EN FRANÇAIS, quelle que soit la langue du CV. N'invente aucun fait.

Contexte déjà extrait — nom: {full_name or "inconnu"} ; années d'expérience professionnelle: {yrs} ; séniorité: {seniority or "inconnue"}.

CV:
---
{resume_text}
---

Retourne UN objet JSON avec EXACTEMENT ces clés (toujours les quatre) :

- diploma: le diplôme le PLUS ÉLEVÉ, converti en niveau "Bac + N" selon : Licence/Bachelor = "Bac + 3" ; Maîtrise = "Bac + 4" ; Master / diplôme d'ingénieur / grande école = "Bac + 5" ; Mastère spécialisé / MBA post-master = "Bac + 6" ; Doctorat/PhD = "Bac + 8". S'il y a DEUX diplômes distincts du même niveau le plus élevé, ajoute " (double diplôme)" (ex: "Bac + 5 (double diplôme)"). Le diplôme est le NIVEAU D'ÉTUDES, à ne pas confondre avec l'expérience. Si le CV ne mentionne aucun diplôme, mets null.

- positioning: une recommandation de positionnement en EXACTEMENT deux lignes, séparées par un saut de ligne \\n :
"Positionnement principal : <rôles / domaines cibles, séparés par /> "
"Positionnement secondaire : <rôles / domaines, ou \\"Néant\\" s'il n'y en a pas>"
Phrases courtes orientées mission (ex: "Chef de Projet Data & BI / Delivery Manager BI"). Base-toi sur l'ensemble du CV.

- profile_summary: UN seul paragraphe en français (60 à 90 mots), à la 3e personne, style cabinet de conseil, commençant par la séniorité et les années (ex: "Consultant senior avec 15 ans d'expérience en …"), puis les forces du profil ("Profil très …"). Pas de listes, pas de markdown.

- key_competencies: les compétences clés regroupées en 5 à 8 DOMAINES thématiques français. UNE ligne par domaine, séparées par \\n, au format exact "Domaine : élément, élément, élément" (ex: "BI & Reporting : Power BI, DAX, KPI"). Déduis les domaines de l'ensemble du CV.

Mets null pour toute clé que le CV ne permet pas de déterminer (sauf "Positionnement secondaire" qui prend "Néant"). Réponds UNIQUEMENT par l'objet JSON, sans prose ni balises markdown.""".strip()


def _synthesis_schema() -> dict:
    ns = {"type": ["string", "null"]}
    return {
        "type": "object",
        "properties": {
            "diploma": ns,
            "positioning": ns,
            "profile_summary": ns,
            "key_competencies": ns,
        },
        "required": list(SYNTHESIS_FIELDS),
    }


def _normalize_positioning(value: str | None) -> str | None:
    """Force the exact two-line template shape regardless of model
    compliance:

        Positionnement principal : <...>
        Positionnement secondaire : <...>

    Small/weak local models often drop the labels or merge the lines, but
    this is the column the export must match exactly.
    """
    if not value:
        return None
    import re

    text = value.replace("\r", "").strip()
    # Pull out whatever follows each label if the model used them.
    pri = re.search(
        r"positionnement\s*principal\s*[:\-]\s*(.+?)(?=\n|positionnement\s*secondaire|$)",
        text,
        re.IGNORECASE | re.DOTALL,
    )
    sec = re.search(
        r"positionnement\s*secondaire\s*[:\-]\s*(.+)$",
        text,
        re.IGNORECASE | re.DOTALL,
    )
    if pri:
        principal = pri.group(1).strip(" \n/-")
        secondaire = sec.group(1).strip(" \n/-") if sec else "Néant"
    else:
        # No labels — treat the first line as principal, the rest as
        # secondaire (joined), so the shape is still correct.
        lines = [ln.strip(" \n/-") for ln in text.split("\n") if ln.strip(" \n/-")]
        if not lines:
            return None
        principal = lines[0]
        secondaire = " / ".join(lines[1:]) if len(lines) > 1 else "Néant"
    secondaire = secondaire or "Néant"
    return f"Positionnement principal : {principal}\nPositionnement secondaire : {secondaire}"


def synthesize_profile(
    resume_text: str,
    *,
    full_name: str | None = None,
    years_of_experience: float | None = None,
    seniority: str | None = None,
) -> dict[str, str | None]:
    """Second LLM pass → the 4 AI fields for the export template.

    Returns a dict with keys ``SYNTHESIS_FIELDS``; any value may be None.
    Raises on transport/parse errors so callers can decide whether to retry
    or persist NULLs (ingestion treats failure as non-fatal).
    """
    settings = get_settings()
    # Cap the prompt: synthesis only needs the gist, and a 7B model doing
    # JSON-constrained generation on a 3000-word CV is minutes per call.
    # ~1200 words keeps quality while making this fast enough for a backfill.
    resume_text = trim_to_words(resume_text, max_words=1200)
    response = requests.post(
        f"{settings.ollama_url.rstrip('/')}/api/generate",
        json={
            "model": _effective_ollama_model(),
            "prompt": build_synthesis_prompt(
                resume_text,
                full_name=full_name,
                years_of_experience=years_of_experience,
                seniority=seniority,
            ),
            "format": _synthesis_schema(),
            "stream": False,
            "options": {"temperature": 0.2},
        },
        timeout=180,
    )
    response.raise_for_status()
    raw = response.json().get("response", "")
    parsed = parse_json_object(raw)
    out: dict[str, str | None] = {}
    for key in SYNTHESIS_FIELDS:
        val = parsed.get(key)
        if isinstance(val, str):
            val = val.strip() or None
        elif val is not None:
            val = str(val)
        if key == "positioning":
            val = _normalize_positioning(val)
        out[key] = val
    return out
