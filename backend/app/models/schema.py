from __future__ import annotations

import uuid
from datetime import datetime

from datetime import date

from sqlalchemy import Column, Date, DateTime, Float, ForeignKey, String, Table
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.database import Base


def uuid_string() -> str:
    return str(uuid.uuid4())


candidate_skills = Table(
    "candidate_skills",
    Base.metadata,
    Column("candidate_id", ForeignKey("candidates.id"), primary_key=True),
    Column("skill_id", ForeignKey("skills.id"), primary_key=True),
)


class Candidate(Base):
    __tablename__ = "candidates"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=uuid_string)
    first_name: Mapped[str | None] = mapped_column(String, nullable=True)
    last_name: Mapped[str | None] = mapped_column(String, nullable=True)
    email: Mapped[str | None] = mapped_column(String, unique=True, nullable=True)
    phone: Mapped[str | None] = mapped_column(String, nullable=True)
    location: Mapped[str | None] = mapped_column(String, nullable=True)
    years_of_experience: Mapped[float | None] = mapped_column(Float, nullable=True)
    seniority_level: Mapped[str | None] = mapped_column(String, nullable=True)
    document_path: Mapped[str] = mapped_column(String, nullable=False)
    parsed_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)

    skills: Mapped[list[Skill]] = relationship(
        secondary=candidate_skills,
        back_populates="candidates",
        lazy="selectin",
    )
    work_history: Mapped[list[WorkHistory]] = relationship(
        back_populates="candidate",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class Skill(Base):
    __tablename__ = "skills"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=uuid_string)
    name: Mapped[str] = mapped_column(String, unique=True, nullable=False, index=True)

    candidates: Mapped[list[Candidate]] = relationship(
        secondary=candidate_skills,
        back_populates="skills",
    )


class WorkHistory(Base):
    __tablename__ = "work_history"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=uuid_string)
    candidate_id: Mapped[str] = mapped_column(ForeignKey("candidates.id"), nullable=False)
    company_name: Mapped[str | None] = mapped_column(String, nullable=True)
    job_title: Mapped[str | None] = mapped_column(String, nullable=True)
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    candidate: Mapped[Candidate] = relationship(back_populates="work_history")


class IngestedFile(Base):
    """Tracks every PDF path that has been run through the ingestion pipeline.

    Keyed by absolute path so that restarts never re-queue already-processed
    files even when email-dedup causes document_path to change on the Candidate.
    """

    __tablename__ = "ingested_files"

    path: Mapped[str] = mapped_column(String, primary_key=True)
