from __future__ import annotations

import calendar
import json
import re
from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, model_validator


# Expanded IT/digital "poste" taxonomy. Canonical, English tokens (common in
# FR IT too); the frontend mirrors this list in types.ts. Order does not
# matter here — _normalize_role sorts by specificity for the substring pass.
ROLE_CATEGORIES = (
    "Frontend",
    "Backend",
    "Full-Stack",
    "Mobile",
    "Embedded/IoT",
    "Game Developer",
    "Data Engineer",
    "Data Scientist",
    "ML Engineer",
    "AI Engineer",
    "Data Analyst",
    "BI Engineer",
    "DevOps",
    "SRE",
    "Cloud Engineer",
    "Software Architect",
    "Solutions Architect",
    "Tech Lead",
    "Engineering Manager",
    "QA",
    "Security",
    "Database Administrator",
    "Network Engineer",
    "System Administrator",
    "IT Support",
    "Product Manager",
    "Product Owner",
    "Scrum Master",
    "Project Manager",
    "Business Analyst",
    "UX/UI Designer",
    "Graphic Designer",
    "IT Consultant",
    "ERP/SAP Consultant",
    "CRM Consultant",
    "Technical Writer",
    "Other",
)

# Lowercased, alnum (accents kept), spaces-collapsed variants → canonical.
# _normalize_role tries both the spaced key and a space-stripped compact key,
# so plain compact keys here match "Lead Développeur Full Stack" etc. Cover
# FR + EN; accents kept (str.isalnum() keeps "é"), unaccented dupes added
# where common.
_ROLE_ALIASES: dict[str, str] = {
    # Frontend
    "frontend": "Frontend", "front end": "Frontend",
    "frontenddeveloper": "Frontend", "frontenddev": "Frontend",
    "developpeurfrontend": "Frontend", "développeurfrontend": "Frontend",
    "intgrateurweb": "Frontend", "intégrateurweb": "Frontend",
    "ui": "Frontend", "uideveloper": "Frontend", "uiengineer": "Frontend",
    # Backend
    "backend": "Backend", "back end": "Backend",
    "backenddeveloper": "Backend", "backenddev": "Backend",
    "developpeurbackend": "Backend", "développeurbackend": "Backend",
    "serverside": "Backend", "ingenieurlogiciel": "Backend",
    "ingénieurlogiciel": "Backend", "softwareengineer": "Backend",
    "softwaredeveloper": "Backend", "developpeur": "Backend",
    "développeur": "Backend", "apideveloper": "Backend",
    # Full-Stack
    "fullstack": "Full-Stack", "full stack": "Full-Stack",
    "fullstackdeveloper": "Full-Stack", "fullstackengineer": "Full-Stack",
    "developpeurfullstack": "Full-Stack", "développeurfullstack": "Full-Stack",
    # Mobile
    "mobile": "Mobile", "mobiledeveloper": "Mobile",
    "developpeurmobile": "Mobile", "développeurmobile": "Mobile",
    "iosdeveloper": "Mobile", "ios": "Mobile", "swiftdeveloper": "Mobile",
    "androiddeveloper": "Mobile", "android": "Mobile",
    "reactnativedeveloper": "Mobile", "flutterdeveloper": "Mobile",
    # Embedded / IoT
    "embedded": "Embedded/IoT", "embeddeddeveloper": "Embedded/IoT",
    "embeddedengineer": "Embedded/IoT", "embeddedsoftwareengineer": "Embedded/IoT",
    "iot": "Embedded/IoT", "firmwareengineer": "Embedded/IoT",
    "developpeurembarque": "Embedded/IoT", "développeurembarqué": "Embedded/IoT",
    "ingenieursystemesembarques": "Embedded/IoT",
    # Game
    "gamedeveloper": "Game Developer", "gamedev": "Game Developer",
    "unitydeveloper": "Game Developer", "unrealdeveloper": "Game Developer",
    "developpeurjeuxvideo": "Game Developer",
    # Data Engineer
    "dataengineer": "Data Engineer", "data engineer": "Data Engineer",
    "ingenieurdata": "Data Engineer", "ingénieurdata": "Data Engineer",
    "etldeveloper": "Data Engineer", "etl": "Data Engineer",
    "bigdataengineer": "Data Engineer", "datapipelineengineer": "Data Engineer",
    # Data Scientist
    "datascientist": "Data Scientist", "data scientist": "Data Scientist",
    "researchscientist": "Data Scientist", "statisticien": "Data Scientist",
    # ML / AI
    "mlengineer": "ML Engineer", "machinelearningengineer": "ML Engineer",
    "ingenieurml": "ML Engineer", "ingénieurml": "ML Engineer",
    "mlopsengineer": "ML Engineer",
    "aiengineer": "AI Engineer", "artificialintelligenceengineer": "AI Engineer",
    "ingenieurintelligenceartificielle": "AI Engineer",
    "llmengineer": "AI Engineer", "genaiengineer": "AI Engineer",
    # Data / BI Analyst
    "dataanalyst": "Data Analyst", "analystededonnees": "Data Analyst",
    "analystededonnées": "Data Analyst", "analytiquedonnees": "Data Analyst",
    "bianalyst": "BI Engineer", "biengineer": "BI Engineer",
    "businessintelligence": "BI Engineer", "consultantbi": "BI Engineer",
    "developpeurbi": "BI Engineer", "powerbideveloper": "BI Engineer",
    # DevOps / SRE / Cloud / Platform
    "devops": "DevOps", "devopsengineer": "DevOps",
    "ingenieurdevops": "DevOps", "ingénieurdevops": "DevOps",
    "platformengineer": "DevOps",
    "sre": "SRE", "sitereliabilityengineer": "SRE",
    "cloudengineer": "Cloud Engineer", "cloudarchitect": "Solutions Architect",
    "ingenieurcloud": "Cloud Engineer", "ingénieurcloud": "Cloud Engineer",
    "awsengineer": "Cloud Engineer", "azureengineer": "Cloud Engineer",
    # Architecture / leadership
    "softwarearchitect": "Software Architect",
    "architectelogiciel": "Software Architect",
    "architecte": "Software Architect", "technicalarchitect": "Software Architect",
    "solutionsarchitect": "Solutions Architect",
    "solutionarchitect": "Solutions Architect",
    "architectesolution": "Solutions Architect",
    "architectesolutions": "Solutions Architect",
    "enterprisearchitect": "Solutions Architect",
    "techlead": "Tech Lead", "leaddeveloper": "Tech Lead",
    "leaddev": "Tech Lead", "leadtechnique": "Tech Lead",
    "engineeringmanager": "Engineering Manager",
    "managementtechnique": "Engineering Manager",
    "responsabletechnique": "Engineering Manager",
    "cto": "Engineering Manager",
    # QA
    "qa": "QA", "qaengineer": "QA", "tester": "QA", "testeur": "QA",
    "testautomation": "QA", "automationengineer": "QA",
    "qatester": "QA", "testqa": "QA", "ingenieurtest": "QA",
    "ingénieurtest": "QA", "qualityassurance": "QA",
    # Security
    "security": "Security", "securityengineer": "Security", "appsec": "Security",
    "infosec": "Security", "cybersecurity": "Security",
    "cybersecurite": "Security", "cybersécurité": "Security",
    "securityanalyst": "Security", "pentester": "Security",
    "ingenieursecurite": "Security", "ingénieursécurité": "Security",
    "soc analyst": "Security", "rssi": "Security",
    # Infra / sysadmin / DBA / network
    "dba": "Database Administrator",
    "databaseadministrator": "Database Administrator",
    "administrateurbasededonnees": "Database Administrator",
    "administrateurbdd": "Database Administrator",
    "networkengineer": "Network Engineer",
    "ingenieurreseau": "Network Engineer", "ingénieurréseau": "Network Engineer",
    "administrateurreseau": "Network Engineer",
    "systemadministrator": "System Administrator", "sysadmin": "System Administrator",
    "administrateursysteme": "System Administrator",
    "administrateursystème": "System Administrator",
    "administrateursystemes": "System Administrator",
    "itsupport": "IT Support", "supporttechnique": "IT Support",
    "technicieninformatique": "IT Support", "helpdesk": "IT Support",
    "supportinformatique": "IT Support", "technicien support": "IT Support",
    # Product / project / agile
    "productmanager": "Product Manager", "product manager": "Product Manager",
    "chefdeproduit": "Product Manager", "pm": "Product Manager",
    "productowner": "Product Owner", "po": "Product Owner",
    "scrummaster": "Scrum Master", "agilecoach": "Scrum Master",
    "projectmanager": "Project Manager", "chefdeprojet": "Project Manager",
    "cheffedeprojet": "Project Manager", "chefdeprojetit": "Project Manager",
    "directeurdeprojet": "Project Manager", "pmo": "Project Manager",
    "businessanalyst": "Business Analyst", "analystefonctionnel": "Business Analyst",
    "analystemetier": "Business Analyst", "analystemétier": "Business Analyst",
    "maitrisedouvrage": "Business Analyst", "moa": "Business Analyst",
    # Design
    "designer": "UX/UI Designer", "uxdesigner": "UX/UI Designer",
    "uidesigner": "UX/UI Designer", "uxuidesigner": "UX/UI Designer",
    "productdesigner": "UX/UI Designer", "uxui": "UX/UI Designer",
    "uxresearcher": "UX/UI Designer",
    "graphicdesigner": "Graphic Designer", "graphiste": "Graphic Designer",
    "directeurartistique": "Graphic Designer", "motiondesigner": "Graphic Designer",
    # Consulting / functional
    "itconsultant": "IT Consultant", "consultantit": "IT Consultant",
    "consultanttechnique": "IT Consultant", "consultant": "IT Consultant",
    "consultantinformatique": "IT Consultant",
    "sapconsultant": "ERP/SAP Consultant", "consultantsap": "ERP/SAP Consultant",
    "erpconsultant": "ERP/SAP Consultant", "consultanterp": "ERP/SAP Consultant",
    "consultantoracle": "ERP/SAP Consultant",
    "crmconsultant": "CRM Consultant", "consultantcrm": "CRM Consultant",
    "salesforceconsultant": "CRM Consultant",
    "salesforcedeveloper": "CRM Consultant",
    "dynamicsconsultant": "CRM Consultant",
    # Docs
    "technicalwriter": "Technical Writer", "redacteurtechnique": "Technical Writer",
    "rédacteurtechnique": "Technical Writer", "documentaliste": "Technical Writer",
}


def _normalize_role(value: Any) -> str | None:
    if value is None:
        return None
    s = str(value).strip()
    if not s:
        return None
    if s in ROLE_CATEGORIES:
        return s
    key = "".join(ch for ch in s.lower() if ch.isalnum() or ch == " ").strip()
    key_compact = key.replace(" ", "")
    if key in _ROLE_ALIASES:
        return _ROLE_ALIASES[key]
    if key_compact in _ROLE_ALIASES:
        return _ROLE_ALIASES[key_compact]
    # Substring fallback: handle free-form like "Senior Frontend Developer".
    # Check canonical roles first (preferring more-specific names), then aliases.
    by_specificity = sorted(ROLE_CATEGORIES, key=lambda r: -len(r))
    for role in by_specificity:
        role_compact = "".join(ch for ch in role.lower() if ch.isalnum())
        if role_compact and role_compact in key_compact and role != "Other":
            return role
    for alias, role in sorted(_ROLE_ALIASES.items(), key=lambda kv: -len(kv[0])):
        if alias and alias in key_compact:
            return role
    return None


def _normalize_language(value: Any) -> str | None:
    if value is None:
        return None
    s = str(value).strip().lower()
    if not s:
        return None
    if s in ("fr", "français", "francais", "french"):
        return "fr"
    if s in ("en", "english", "anglais"):
        return "en"
    # Handle locale codes like "fr-FR", "fr_CA", "en-US", "en_GB"
    if s.startswith(("fr-", "fr_")):
        return "fr"
    if s.startswith(("en-", "en_")):
        return "en"
    return None


_NULL_DATE_STRINGS = {
    "", "null", "none", "present", "actuel", "aujourd'hui",
    "current", "en cours", "maintenant", "ongoing", "to date",
    "till date", "todate", "n/a", "na", "unknown", "—", "-",
}

_MONTH_MAP: dict[str, int] = {
    "january": 1, "jan": 1, "janvier": 1,
    "february": 2, "feb": 2, "février": 2, "fevrier": 2,
    "march": 3, "mar": 3, "mars": 3,
    "april": 4, "apr": 4, "avril": 4,
    "may": 5, "mai": 5,
    "june": 6, "jun": 6, "juin": 6,
    "july": 7, "jul": 7, "juillet": 7,
    "august": 8, "aug": 8, "août": 8, "aout": 8,
    "september": 9, "sep": 9, "sept": 9, "septembre": 9,
    "october": 10, "oct": 10, "octobre": 10,
    "november": 11, "nov": 11, "novembre": 11,
    "december": 12, "dec": 12, "décembre": 12, "decembre": 12,
}


def _parse_date(value: Any) -> date | None:
    if value is None:
        return None
    if isinstance(value, date):
        return value
    s = str(value).strip()
    if not s or s.lower().replace(" ", "").replace("'", "") in _NULL_DATE_STRINGS:
        return None

    # YYYY
    if re.fullmatch(r"\d{4}", s):
        return date(int(s), 1, 1)

    # YYYY-MM (any separator)
    m = re.fullmatch(r"(\d{4})[-/.](\d{1,2})", s)
    if m:
        y, mo = int(m.group(1)), int(m.group(2))
        mo = max(1, min(12, mo))
        return date(y, mo, 1)

    # YYYY-MM-DD (any separator)
    m = re.fullmatch(r"(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})", s)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        mo = max(1, min(12, mo))
        d = max(1, min(d, calendar.monthrange(y, mo)[1]))
        try:
            return date(y, mo, d)
        except ValueError:
            return date(y, mo, 1)

    # DD/MM/YYYY (European format, common in French CVs)
    m = re.fullmatch(r"(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})", s)
    if m:
        a, b, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        mo, d = b, a
        if mo > 12:
            mo, d = d, mo
        mo = max(1, min(12, mo))
        d = max(1, min(d, calendar.monthrange(y, mo)[1]))
        try:
            return date(y, mo, d)
        except ValueError:
            return date(y, mo, 1)

    # "Month YYYY", "YYYY Month", "Jan-2020", etc.
    year_m = re.search(r"\b(\d{4})\b", s)
    if year_m:
        y = int(year_m.group(1))
        lower_s = s.lower()
        for name, mo in _MONTH_MAP.items():
            if name in lower_s:
                return date(y, mo, 1)
        return date(y, 1, 1)

    return None


_DASHES = "—–―‒−"  # em / en / horizontal-bar / figure / minus

# Country canonicalization → French (extensible; add variants as observed).
_COUNTRY_FR: dict[str, str] = {
    "morocco": "Maroc", "maroc": "Maroc", "ma": "Maroc", "mar": "Maroc",
    "france": "France", "fr": "France", "fra": "France",
    "usa": "États-Unis", "united states": "États-Unis", "us": "États-Unis",
    "united states of america": "États-Unis", "états-unis": "États-Unis",
    "etats-unis": "États-Unis", "u.s.a.": "États-Unis",
    "uk": "Royaume-Uni", "united kingdom": "Royaume-Uni",
    "royaume-uni": "Royaume-Uni", "england": "Royaume-Uni",
    "spain": "Espagne", "espagne": "Espagne", "españa": "Espagne",
    "germany": "Allemagne", "allemagne": "Allemagne", "deutschland": "Allemagne",
    "canada": "Canada", "tunisia": "Tunisie", "tunisie": "Tunisie",
    "algeria": "Algérie", "algérie": "Algérie", "algerie": "Algérie",
    "belgium": "Belgique", "belgique": "Belgique",
    "switzerland": "Suisse", "suisse": "Suisse",
    "italy": "Italie", "italie": "Italie", "portugal": "Portugal",
    "netherlands": "Pays-Bas", "pays-bas": "Pays-Bas",
    "senegal": "Sénégal", "sénégal": "Sénégal",
    "ivory coast": "Côte d'Ivoire", "côte d'ivoire": "Côte d'Ivoire",
    "cote d'ivoire": "Côte d'Ivoire",
    "egypt": "Égypte", "égypte": "Égypte", "egypte": "Égypte",
    "ireland": "Irlande", "irlande": "Irlande",
    "luxembourg": "Luxembourg",
    "sweden": "Suède", "suède": "Suède", "norway": "Norvège", "norvège": "Norvège",
    "denmark": "Danemark", "danemark": "Danemark",
    "poland": "Pologne", "pologne": "Pologne",
    "turkey": "Turquie", "turquie": "Turquie",
    "india": "Inde", "inde": "Inde", "china": "Chine", "chine": "Chine",
    "japan": "Japon", "japon": "Japon",
    "brazil": "Brésil", "brésil": "Brésil", "bresil": "Brésil",
    "mexico": "Mexique", "mexique": "Mexique",
    "australia": "Australie", "australie": "Australie",
    "qatar": "Qatar",
    "saudi arabia": "Arabie Saoudite", "arabie saoudite": "Arabie Saoudite",
    "uae": "Émirats Arabes Unis", "united arab emirates": "Émirats Arabes Unis",
    "émirats arabes unis": "Émirats Arabes Unis",
    "emirats arabes unis": "Émirats Arabes Unis",
}

# Segments that are street/address noise, not a city.
_ADDR_NOISE = re.compile(
    r"\d|\b(rue|avenue|av|bd|boulevard|blvd|app|apt|appartement|apartment|"
    r"n°|no|street|st|road|rd|étage|etage|floor|lot|résidence|residence|"
    r"quartier|secteur|bp|cedex|imm|immeuble)\b",
    re.IGNORECASE,
)

_NAME_PARTICLES = {
    "de", "du", "des", "la", "le", "l", "von", "van", "der", "den",
    "da", "di", "del", "della", "dello", "bin", "ben", "al", "el", "of", "the",
}


def _clean_text(s: str) -> str:
    """Strip em/en-dashes & bullets, collapse whitespace, trim edge separators."""
    for d in _DASHES:
        s = s.replace(d, "-")
    s = s.replace("•", " ").replace("·", " ")
    s = re.sub(r"\s+", " ", s).strip()
    return s.strip(" -–—·,;|")


def _title_token(tok: str) -> str:
    def cap(w: str) -> str:
        return w[:1].upper() + w[1:].lower() if w else w

    # Title-case across hyphens and apostrophes (Jean-Pierre, O'Brien).
    for sep in ("-", "'", "’"):
        if sep in tok:
            return sep.join(_title_token(p) for p in tok.split(sep))
    low = tok.lower()
    if low.startswith("mc") and len(tok) > 2:
        return "Mc" + cap(tok[2:])
    return cap(tok)


def _normalize_name(value: Any) -> str | None:
    s = _coerce_str(value)
    if not s:
        return None
    tokens = [t for t in _clean_text(s).split(" ") if t]
    out: list[str] = []
    for i, tok in enumerate(tokens):
        if i > 0 and tok.lower().strip(".") in _NAME_PARTICLES:
            out.append(tok.lower().strip("."))
        else:
            out.append(_title_token(tok))
    return " ".join(out) or None


def _normalize_location(value: Any) -> str | None:
    s = _coerce_str(value)
    if not s:
        return None
    # Split on commas AND " - " separators. _clean_text already turned every
    # en/em-dash into "-", so "Casablanca – Maroc" arrives as "Casablanca -
    # Maroc"; we must split that too (spaces required, so hyphenated city
    # names like "Aix-en-Provence" stay intact).
    segments = [
        seg.strip()
        for seg in re.split(r"\s*,\s*|\s+-\s+", _clean_text(s))
        if seg.strip()
    ]
    if not segments:
        return None
    country = None
    if segments and segments[-1].lower() in _COUNTRY_FR:
        country = _COUNTRY_FR[segments[-1].lower()]
        segments = segments[:-1]
    # City = last remaining segment that isn't street/number noise.
    city = None
    for seg in reversed(segments):
        if not _ADDR_NOISE.search(seg):
            city = seg
            break
    if not city:
        return country
    city = " ".join(_title_token(w) for w in city.split(" ") if w)
    return f"{city}, {country}" if country else city


# Longest-match country calling codes (covers this dataset's region: Morocco
# / France / Maghreb / EU / Gulf). Used only to split CC from the national
# part for readable grouping — not exhaustive, just deterministic.
_PHONE_CC = (
    "212", "213", "216", "218", "351", "352", "353", "971", "966", "974",
    "1", "7", "20", "27", "30", "31", "32", "33", "34", "39", "40", "41",
    "43", "44", "45", "46", "47", "48", "49",
)


def _group_pairs(digits: str) -> str:
    return " ".join(digits[i : i + 2] for i in range(0, len(digits), 2))


# Canonical French country name (as produced by _normalize_location) -> calling
# code. Lets a local "06…" be promoted to "+212 6…" using the candidate's own
# location, so the local and international forms of one number unify.
_COUNTRY_CC = {
    "Maroc": "212", "France": "33", "Tunisie": "216", "Algérie": "213",
    "Belgique": "32", "Suisse": "41", "Espagne": "34", "Allemagne": "49",
    "Italie": "39", "Portugal": "351", "Pays-Bas": "31",
    "Royaume-Uni": "44", "Canada": "1", "États-Unis": "1",
    "Sénégal": "221", "Côte d'Ivoire": "225", "Égypte": "20",
    "Irlande": "353", "Luxembourg": "352", "Suède": "46", "Norvège": "47",
    "Danemark": "45", "Pologne": "48", "Turquie": "90", "Inde": "91",
    "Chine": "86", "Japon": "81", "Brésil": "55", "Mexique": "52",
    "Australie": "61", "Qatar": "974", "Arabie Saoudite": "966",
    "Émirats Arabes Unis": "971",
}


def _cc_from_location(location: Any) -> str | None:
    """Calling code from a normalized "City, Pays" (or bare "Pays") string."""
    if not location or not isinstance(location, str):
        return None
    country = location.split(",")[-1].strip()
    return _COUNTRY_CC.get(country)


def _normalize_phone(value: Any, location: Any = None) -> str | None:
    """Canonicalize a phone so the same number always renders identically.

    Input is noisy ("(+212) 6-12.34 56 78", "00 33 6 12 34 56 78",
    "0612345678"). Output:
      - international       -> "+CC N NN NN NN NN" (00 -> +, CC via _PHONE_CC)
      - local + known loc   -> promoted to "+CC …" using the candidate's
                               country (so local & intl forms of one number
                               unify, e.g. "06…" + Maroc -> "+212 6…")
      - local, unknown loc  -> "0N NN NN NN NN"
    Consistency is the goal, not perfect E.164 (no phone lib is bundled).
    """
    s = _coerce_str(value)
    if not s:
        return None
    # A "+" anywhere means international ("(+212)…", "tel: +212…"); so does a
    # leading 00 trunk. Without either, treat as a local number.
    intl = "+" in s or re.match(r"^\D*00\d", s) is not None
    digits = re.sub(r"\D", "", s)
    if digits.startswith("00"):
        digits = digits[2:]
    if not digits or len(digits) < 6:
        return None
    if intl:
        for cc in sorted(_PHONE_CC, key=len, reverse=True):
            if digits.startswith(cc) and len(digits) > len(cc):
                rest = digits[len(cc) :]
                # Drop a trunk 0 right after the country code (e.g. +33 06…).
                rest = rest.lstrip("0") or rest
                return f"+{cc} {rest[:1]} {_group_pairs(rest[1:])}".strip()
        return f"+{_group_pairs(digits)}"
    if digits.startswith("0"):
        national = digits.lstrip("0") or digits
        cc = _cc_from_location(location)
        if cc:
            return f"+{cc} {national[:1]} {_group_pairs(national[1:])}".strip()
        return f"{digits[:2]} {_group_pairs(digits[2:])}".strip()
    return _group_pairs(digits)


def _coerce_str(value: Any) -> str | None:
    if value is None:
        return None
    s = value if isinstance(value, str) else str(value)
    s = _clean_text(s)
    return s or None


class WorkHistoryExtract(BaseModel):
    company: str | None = None
    title: str | None = None
    start_date: date | None = None
    end_date: date | None = None

    @model_validator(mode="before")
    @classmethod
    def _sanitize(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return {}
        out = dict(data)
        out["company"] = _coerce_str(out.get("company"))
        out["title"] = _coerce_str(out.get("title") or out.get("role") or out.get("position"))
        out["start_date"] = _parse_date(out.get("start_date") or out.get("from") or out.get("date_start"))
        out["end_date"] = _parse_date(out.get("end_date") or out.get("to") or out.get("date_end"))
        return out


class CandidateExtract(BaseModel):
    first_name: str | None = None
    last_name: str | None = None
    email: str | None = None
    phone: str | None = None
    location: str | None = None
    years_of_experience: float | None = None
    seniority_level: str | None = None
    skills: list[str] = Field(default_factory=list)
    work_history: list[WorkHistoryExtract] = Field(default_factory=list)
    role_category: str | None = None
    cv_language: str | None = None

    @model_validator(mode="before")
    @classmethod
    def _sanitize(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return {}
        out = dict(data)

        for field in ("first_name", "last_name", "email", "phone", "location", "seniority_level"):
            out[field] = _coerce_str(out.get(field))

        # Universal formatting so the same input always renders identically.
        out["first_name"] = _normalize_name(out.get("first_name"))
        out["last_name"] = _normalize_name(out.get("last_name"))
        out["location"] = _normalize_location(out.get("location"))
        out["phone"] = _normalize_phone(out.get("phone"), out.get("location"))
        if out.get("email"):
            out["email"] = out["email"].lower()

        out["role_category"] = _normalize_role(out.get("role_category"))
        out["cv_language"] = _normalize_language(out.get("cv_language"))

        # years_of_experience: handle "5 ans", "5+", "5 years", etc.
        yoe = out.get("years_of_experience")
        if isinstance(yoe, str):
            m = re.search(r"(\d+(?:\.\d+)?)", yoe)
            out["years_of_experience"] = float(m.group(1)) if m else None
        elif yoe is not None and not isinstance(yoe, (int, float)):
            out["years_of_experience"] = None

        # skills: must be list[str]; handle null, comma-string, list of dicts.
        # Canonicalization/dedup happens later in candidate_service via
        # _split_skill + _clean_skill_name (skill_aliases.canonicalize_skill).
        raw_skills = out.get("skills")
        if isinstance(raw_skills, str):
            out["skills"] = [s.strip() for s in raw_skills.split(",") if s.strip()]
        elif isinstance(raw_skills, list):
            cleaned: list[str] = []
            for item in raw_skills:
                if isinstance(item, str) and item.strip():
                    cleaned.append(item.strip())
                elif isinstance(item, dict):
                    name = item.get("name") or item.get("skill") or item.get("value")
                    if isinstance(name, str) and name.strip():
                        cleaned.append(name.strip())
            out["skills"] = cleaned
        else:
            out["skills"] = []

        # work_history: must be list[dict]; handle null, single dict, nested wrapper
        raw_wh = out.get("work_history")
        if isinstance(raw_wh, dict):
            for key in ("positions", "history", "experience", "experiences", "jobs", "entries"):
                if isinstance(raw_wh.get(key), list):
                    raw_wh = raw_wh[key]
                    break
        if isinstance(raw_wh, list):
            out["work_history"] = [item for item in raw_wh if isinstance(item, dict)]
        elif isinstance(raw_wh, dict):
            out["work_history"] = [raw_wh]
        else:
            out["work_history"] = []

        return out


class SkillRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str


class WorkHistoryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    company_name: str | None
    job_title: str | None
    start_date: date | None
    end_date: date | None


class TagRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    colour: str


class TagCreate(BaseModel):
    name: str
    colour: str = "#6366f1"


class CollectionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    created_at: datetime
    kind: str = "manual"
    rules: dict | None = None

    @model_validator(mode="before")
    @classmethod
    def _parse_rules(cls, data: Any) -> Any:
        # ORM stores `rules` as a JSON string; expose it as an object.
        raw = getattr(data, "rules", None)
        if isinstance(raw, str):
            try:
                parsed = json.loads(raw) if raw else None
            except (ValueError, TypeError):
                parsed = None
            return {
                "id": data.id, "name": data.name, "created_at": data.created_at,
                "kind": getattr(data, "kind", "manual"), "rules": parsed,
            }
        return data


class CollectionCreate(BaseModel):
    name: str
    kind: str = "manual"
    rules: dict | None = None


class CandidateRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    first_name: str | None
    last_name: str | None
    email: str | None
    phone: str | None
    location: str | None
    years_of_experience: float | None
    seniority_level: str | None
    document_path: str
    parsed_at: datetime
    status: str
    role_category: str | None = None
    cv_language: str | None = None
    duplicate_of: str | None = None
    needs_review: bool = False
    is_favorite: bool = False
    diploma: str | None = None
    positioning: str | None = None
    profile_summary: str | None = None
    key_competencies: str | None = None
    skills: list[SkillRead]
    work_history: list[WorkHistoryRead]
    tags: list[TagRead]
    collections: list[CollectionRead]


class CandidatePatch(BaseModel):
    first_name: str | None = None
    last_name: str | None = None
    location: str | None = None
    years_of_experience: float | None = None
    seniority_level: str | None = None
    status: str | None = None
    needs_review: bool | None = None
    is_favorite: bool | None = None
    diploma: str | None = None
    positioning: str | None = None
    profile_summary: str | None = None
    key_competencies: str | None = None


class ExportRequest(BaseModel):
    ids: list[str]
    title: str


class ExportResult(BaseModel):
    filename: str
    xlsx_b64: str
    csv_text: str


class SynthesizeResult(BaseModel):
    queued: int


class NoteRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    candidate_id: str
    content: str
    created_at: datetime


class NoteCreate(BaseModel):
    content: str


class HealthRead(BaseModel):
    status: str
    database: bool
    ollama: bool
    ollama_message: str | None = None
    embedding_model: bool
    provider: str = "ollama"


class CandidateListRead(BaseModel):
    candidates: list[CandidateRead]
    skills: list[str]
    total_candidates: int = 0
    filtered_candidates: int = 0


class MatchFilters(BaseModel):
    min_experience: float | None = None
    max_experience: float | None = None
    skills: list[str] | None = None
    status: list[str] | None = None
    tag_ids: list[str] | None = None
    collection_id: str | None = None
    location_contains: list[str] | None = None
    seniority: list[str] | None = None
    parsed_after: date | None = None
    parsed_before: date | None = None
    has_email: bool | None = None
    has_phone: bool | None = None
    role_category: list[str] | None = None
    cv_language: list[str] | None = None
    duplicates_only: bool | None = None
    needs_review: bool | None = None


class MatchRequest(BaseModel):
    jd: str
    top_k: int = Field(default=25, ge=1, le=200)
    filters: MatchFilters | None = None


class MatchResult(BaseModel):
    candidate: CandidateRead
    score: float


class MatchResponse(BaseModel):
    results: list[MatchResult]
