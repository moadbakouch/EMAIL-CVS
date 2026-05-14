from __future__ import annotations

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class WorkHistoryExtract(BaseModel):
    company: str | None = None
    title: str | None = None
    start_date: date | None = None
    end_date: date | None = None

    @field_validator("start_date", "end_date", mode="before")
    @classmethod
    def parse_loose_dates(cls, value: object) -> object:
        if value in ("", "null", "None", "Present", "present", "actuel", "Actuel",
                     "aujourd'hui", "current", "Current", None):
            return None
        if not isinstance(value, str):
            return value
        if len(value) == 4 and value.isdigit():
            return f"{value}-01-01"
        if len(value) == 7 and value[4] == "-":
            return f"{value}-01"
        if len(value) == 10 and value[4] == "-" and value[7] == "-":
            return value
        return None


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
