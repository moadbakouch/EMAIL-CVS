from __future__ import annotations

import calendar
import re
from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, model_validator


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


def _coerce_str(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, str):
        return value.strip() or None
    return str(value).strip() or None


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

    @model_validator(mode="before")
    @classmethod
    def _sanitize(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return {}
        out = dict(data)

        for field in ("first_name", "last_name", "email", "phone", "location", "seniority_level"):
            out[field] = _coerce_str(out.get(field))

        # years_of_experience: handle "5 ans", "5+", "5 years", etc.
        yoe = out.get("years_of_experience")
        if isinstance(yoe, str):
            m = re.search(r"(\d+(?:\.\d+)?)", yoe)
            out["years_of_experience"] = float(m.group(1)) if m else None
        elif yoe is not None and not isinstance(yoe, (int, float)):
            out["years_of_experience"] = None

        # skills: must be list[str]; handle null, comma-string, list of dicts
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


class CollectionCreate(BaseModel):
    name: str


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


class CandidateListRead(BaseModel):
    candidates: list[CandidateRead]
    skills: list[str]
