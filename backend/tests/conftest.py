from __future__ import annotations

import io
import os
import sys
import tempfile
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

# Ensure module-level import of app.main never writes artifacts into backend root
_BOOT_DIR = Path(tempfile.gettempdir()) / f"fynder_pytest_boot_{os.getpid()}"
_BOOT_DIR.mkdir(parents=True, exist_ok=True)
os.environ.setdefault("DATABASE_URL", f"sqlite:///{(_BOOT_DIR / 'boot.db').as_posix()}")
os.environ.setdefault("UPLOADS_DIR", (_BOOT_DIR / "uploads").as_posix())
os.environ.setdefault("SEED_ON_STARTUP", "false")

import app.database as db_mod  # noqa: E402
from app.config import Settings  # noqa: E402
from app.database import Base, configure_database, init_db  # noqa: E402
from app.main import create_app  # noqa: E402


def make_test_image_bytes(
    color: tuple[int, int, int] = (40, 120, 220),
    size: tuple[int, int] = (160, 120),
    exif_dt: str | None = None,
    fmt: str = "JPEG",
) -> bytes:
    img = Image.new("RGB", size, color=color)
    buf = io.BytesIO()
    if exif_dt and fmt.upper() == "JPEG":
        exif = Image.Exif()
        exif[36867] = exif_dt
        img.save(buf, format="JPEG", exif=exif.tobytes())
    else:
        img.save(buf, format=fmt)
    return buf.getvalue()


@pytest.fixture
def test_settings(tmp_path: Path) -> Settings:
    db_file = tmp_path / "test_fynder.db"
    uploads_dir = tmp_path / "uploads"
    return Settings(
        ENVIRONMENT="sandbox",
        DATABASE_URL=f"sqlite:///{db_file.as_posix()}",
        REDIS_URL="",
        UPLOADS_DIR=str(uploads_dir),
        RATE_LIMIT_RPM=100,
        CLAIMS_RATE_LIMIT_RPM=10,
        CB_FAILURE_THRESHOLD=3,
        CB_RECOVERY_SECONDS=30.0,
        REQUEST_TIMEOUT_SECONDS=8.0,
        UPSTREAM_TIMEOUT_SECONDS=2.0,
        CRON_INTERVAL_SECONDS=3600.0,
        SEED_ON_STARTUP=True,
    )


@pytest.fixture
def client(test_settings: Settings) -> Iterator[TestClient]:
    configure_database(test_settings.DATABASE_URL)
    Base.metadata.drop_all(bind=db_mod.engine)
    init_db()
    app = create_app(test_settings)
    with TestClient(app) as tc:
        yield tc
