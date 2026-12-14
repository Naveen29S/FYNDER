from collections.abc import Generator

from sqlalchemy import create_engine, event, text
from sqlalchemy.exc import IntegrityError, ProgrammingError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.config import get_settings


class Base(DeclarativeBase):
    pass


def build_engine(database_url: str):
    if database_url.startswith("sqlite"):
        connect_args = {"check_same_thread": False, "timeout": 15.0}
        if ":memory:" in database_url:
            return create_engine(
                database_url,
                connect_args=connect_args,
                poolclass=StaticPool,
                future=True,
            )
        eng = create_engine(database_url, connect_args=connect_args, future=True)

        @event.listens_for(eng, "connect")
        def _set_sqlite_pragma(dbapi_conn, _connection_record) -> None:
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA busy_timeout=5000")
            cur.close()

        return eng
    return create_engine(database_url, pool_pre_ping=True, future=True)


_settings = get_settings()
engine = build_engine(_settings.DATABASE_URL)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def configure_database(database_url: str) -> None:
    global engine, SessionLocal
    engine = build_engine(database_url)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


_SQLITE_ADDITIVE_COLUMNS: dict[str, list[tuple[str, str]]] = {
    "users": [
        ("password_hash", "VARCHAR(255)"),
        ("upi_id_masked", "VARCHAR(120)"),
        ("is_verified", "BOOLEAN NOT NULL DEFAULT 1"),
    ],
    "venues": [
        ("city", "VARCHAR(80)"),
        ("address", "VARCHAR(255)"),
        ("lat", "FLOAT"),
        ("lng", "FLOAT"),
        ("operating_hours", "VARCHAR(120)"),
        ("is_safe_drop", "BOOLEAN NOT NULL DEFAULT 1"),
    ],
    "found_posts": [
        ("city", "VARCHAR(80)"),
        ("internal_exif_at", "DATETIME"),
        ("custody_receipt_hash", "VARCHAR(128)"),
        ("anti_theft_risk_score", "INTEGER NOT NULL DEFAULT 0"),
    ],
    "claim_verifications": [
        ("explainable_breakdown_json", "TEXT"),
        ("proxy_qr_token", "VARCHAR(128)"),
        ("proxy_delegate_name", "VARCHAR(120)"),
        ("proxy_delegate_last4", "VARCHAR(16)"),
        ("proxy_expires_at", "DATETIME"),
        ("attempt_count", "INTEGER NOT NULL DEFAULT 1"),
    ],
    "smart_tags": [
        ("style_preset", "VARCHAR(32) NOT NULL DEFAULT 'keychain'"),
        ("is_active", "BOOLEAN NOT NULL DEFAULT 1"),
        ("last_scanned_at", "DATETIME"),
        ("finder_note", "VARCHAR(240)"),
        ("reward_offer", "INTEGER"),
    ],
}


def _ensure_sqlite_additive_columns() -> None:
    """Safely adds v2.0 columns to existing SQLite tables without wiping data."""
    if engine.dialect.name != "sqlite":
        return
    with engine.begin() as conn:
        for table_name, columns in _SQLITE_ADDITIVE_COLUMNS.items():
            table_exists = conn.execute(
                text("SELECT name FROM sqlite_master WHERE type='table' AND name=:name"),
                {"name": table_name},
            ).scalar_one_or_none()
            if not table_exists:
                continue
            existing = {
                row[1]
                for row in conn.execute(text(f"PRAGMA table_info({table_name})")).fetchall()
            }
            for col_name, col_ddl in columns:
                if col_name not in existing:
                    conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_ddl}"))


def init_db() -> None:
    import app.models  # noqa: F401

    try:
        Base.metadata.create_all(bind=engine, checkfirst=True)
    except (IntegrityError, ProgrammingError):
        # Concurrent multi-replica startup race on PostgreSQL pg_type/CREATE TABLE IF NOT EXISTS
        Base.metadata.create_all(bind=engine, checkfirst=True)
    _ensure_sqlite_additive_columns()


def open_session() -> Session:
    return SessionLocal()


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
