from __future__ import annotations

import logging
from collections.abc import Generator

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings


logger = logging.getLogger(__name__)


class Base(DeclarativeBase):
    pass


settings = get_settings()
engine = create_engine(
    settings.sqlite_url,
    connect_args={"check_same_thread": False},
    future=True,
)


@event.listens_for(Engine, "connect")
def _enable_sqlite_foreign_keys(dbapi_connection, connection_record):
    # SQLite has FK constraints off by default; turn them on for every connection
    # so cascades and integrity checks behave like other engines.
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


def init_db() -> None:
    from app.models import schema  # noqa: F401

    Base.metadata.create_all(bind=engine)
    _migrate_db()


def _migrate_db() -> None:
    """Patch existing tables that create_all cannot alter."""
    inspector = inspect(engine)
    tables = inspector.get_table_names()
    with engine.connect() as conn:
        if "candidates" in tables:
            cols = {col["name"] for col in inspector.get_columns("candidates")}
            if "status" not in cols:
                conn.execute(text("ALTER TABLE candidates ADD COLUMN status TEXT NOT NULL DEFAULT 'new'"))
                conn.commit()
            if "role_category" not in cols:
                conn.execute(text("ALTER TABLE candidates ADD COLUMN role_category TEXT"))
                conn.commit()
            if "cv_language" not in cols:
                conn.execute(text("ALTER TABLE candidates ADD COLUMN cv_language TEXT"))
                conn.commit()
            if "duplicate_of" not in cols:
                conn.execute(text("ALTER TABLE candidates ADD COLUMN duplicate_of TEXT"))
                conn.commit()
            if "needs_review" not in cols:
                conn.execute(text("ALTER TABLE candidates ADD COLUMN needs_review INTEGER NOT NULL DEFAULT 0"))
                conn.commit()
            if "deleted_at" not in cols:
                conn.execute(text("ALTER TABLE candidates ADD COLUMN deleted_at DATETIME"))
                conn.commit()
            if "is_favorite" not in cols:
                conn.execute(text("ALTER TABLE candidates ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0"))
                conn.commit()
            for _ai_col in ("diploma", "positioning", "profile_summary", "key_competencies"):
                if _ai_col not in cols:
                    conn.execute(text(f"ALTER TABLE candidates ADD COLUMN {_ai_col} TEXT"))
                    conn.commit()
            # Indexes on email/phone for fast dedup lookup at ingest time.
            existing_indexes = {idx["name"] for idx in inspector.get_indexes("candidates")}
            if "ix_candidates_email" not in existing_indexes:
                try:
                    conn.execute(text("CREATE INDEX ix_candidates_email ON candidates(email)"))
                    conn.commit()
                except Exception as exc:
                    logger.warning("Could not create index ix_candidates_email: %s", exc)
            if "ix_candidates_phone" not in existing_indexes:
                try:
                    conn.execute(text("CREATE INDEX ix_candidates_phone ON candidates(phone)"))
                    conn.commit()
                except Exception as exc:
                    logger.warning("Could not create index ix_candidates_phone: %s", exc)

        if "collections" in tables:
            ccols = {col["name"] for col in inspector.get_columns("collections")}
            if "kind" not in ccols:
                conn.execute(text(
                    "ALTER TABLE collections ADD COLUMN kind TEXT NOT NULL DEFAULT 'manual'"
                ))
                conn.commit()
            if "rules" not in ccols:
                conn.execute(text("ALTER TABLE collections ADD COLUMN rules TEXT"))
                conn.commit()

        # Standalone FTS5 index for the Spotlight search. Guarded: if this
        # SQLite build lacks the fts5 module we log and continue — the search
        # service falls back to the substring path.
        if "candidate_fts" not in tables:
            try:
                conn.execute(text(
                    "CREATE VIRTUAL TABLE candidate_fts USING fts5("
                    "candidate_id UNINDEXED, full_name, email, phone, titles, "
                    "companies, skills, location, role_category, positioning, "
                    "key_competencies, profile_summary, "
                    "tokenize = 'unicode61 remove_diacritics 2')"
                ))
                conn.commit()
                logger.info("Created candidate_fts FTS5 table")
            except Exception as exc:
                logger.warning(
                    "FTS5 unavailable — Spotlight search will use the "
                    "substring fallback: %s",
                    exc,
                )

        if "skills" in tables:
            # ORM declares Skill.name as UNIQUE; older DBs were created without
            # that constraint. Add a unique index, but skip gracefully if the
            # existing data has duplicates we'd refuse to enforce.
            index_names = {idx["name"] for idx in inspector.get_indexes("skills")}
            if "ix_skills_name_unique" not in index_names:
                try:
                    conn.execute(text("CREATE UNIQUE INDEX ix_skills_name_unique ON skills(name)"))
                    conn.commit()
                except Exception as exc:
                    logger.warning(
                        "Could not create UNIQUE INDEX on skills.name (probably duplicates): %s",
                        exc,
                    )


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
