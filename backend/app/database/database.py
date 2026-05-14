from __future__ import annotations

from collections.abc import Generator

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings


class Base(DeclarativeBase):
    pass


settings = get_settings()
engine = create_engine(
    settings.sqlite_url,
    connect_args={"check_same_thread": False},
    future=True,
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


def init_db() -> None:
    from app.models import schema  # noqa: F401

    Base.metadata.create_all(bind=engine)
    _migrate_db()


def _migrate_db() -> None:
    """Add columns to existing tables that create_all cannot alter."""
    inspector = inspect(engine)
    tables = inspector.get_table_names()
    if "candidates" in tables:
        cols = {col["name"] for col in inspector.get_columns("candidates")}
        with engine.connect() as conn:
            if "status" not in cols:
                conn.execute(text("ALTER TABLE candidates ADD COLUMN status TEXT NOT NULL DEFAULT 'new'"))
                conn.commit()


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
