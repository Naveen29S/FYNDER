from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app.config import Settings
from app.data.seed import seed_demo_data
from app.database import Base, _ensure_sqlite_additive_columns
from app.models import (
    AuditLog,
    ClaimVerification,
    Dispute,
    FoundPost,
    SmartTag,
    User,
    Venue,
)
from app.schemas import (
    AuthResponse,
    DisputeCreateRequest,
    DisputeResolveRequest,
    DisputeResponse,
    FoundPostPublicOut,
    FoundPostPublicResponse,
    ProxyQrRequest,
    ProxyQrResponse,
    UserLoginRequest,
    UserProfileOut,
    UserRegisterRequest,
    VenuePublicResponse,
)

FORBIDDEN_PUBLIC_FOUND_KEYS = {
    "found_at",
    "internal_found_at",
    "internal_exif_at",
    "created_at",
    "private_exterior_path",
    "private_interior_path",
    "photo_path",
}


def test_zero_leakage_found_post_public_schemas():
    for schema in (FoundPostPublicOut, FoundPostPublicResponse):
        leaked = FORBIDDEN_PUBLIC_FOUND_KEYS.intersection(schema.model_fields.keys())
        assert leaked == set(), f"{schema.__name__} leaked forbidden keys: {leaked}"


def test_v2_config_defaults():
    s = Settings()
    assert s.ENABLE_DEMO_SEED is True
    assert s.APP_ENV == "development"
    assert s.STORAGE_BACKEND == "local"
    assert s.JWT_EXPIRE_MINUTES == 1440


def test_v2_models_and_schemas_roundtrip():
    now = datetime.now(UTC)

    reg = UserRegisterRequest(
        display_alias="Deepak V.",
        contact="deepak@example.in",
        password="strong-password-123",
        upi_id_masked="de***@okaxis",
    )
    login = UserLoginRequest(identifier="deepak@example.in", password="strong-password-123")
    assert reg.role == "citizen"
    assert login.identifier == "deepak@example.in"

    profile = UserProfileOut(
        id="usr-1",
        role="citizen",
        display_alias="Deepak V.",
        digilocker_verified=False,
    )
    auth = AuthResponse(access_token="tok-123", user=profile)
    assert auth.token_type == "bearer"
    assert auth.expires_in_minutes == 1440

    venue = VenuePublicResponse(
        id="venue-cmrl-central",
        name="Chennai Metro — Central Station",
        venue_type="metro",
        city="Chennai",
        address="Park Town, Chennai",
        lat=13.0819,
        lng=80.2755,
        operating_hours="05:00 - 23:00 IST",
        is_safe_drop=True,
    )
    assert venue.is_safe_drop is True

    d_create = DisputeCreateRequest(claim_id="clm-1", reason="Serial verification mismatch reported.")
    d_resolve = DisputeResolveRequest(status="resolved_release", moderator_notes="Approved after CCTV check.")
    d_resp = DisputeResponse(
        id="dsp-1",
        claim_id=d_create.claim_id,
        opened_by_id="usr-1",
        reason=d_create.reason,
        status=d_resolve.status,
        moderator_notes=d_resolve.moderator_notes,
        resolved_by_id="usr-admin-fynder",
        created_at=now,
        resolved_at=now,
    )
    assert d_resp.status == "resolved_release"

    p_req = ProxyQrRequest(delegate_name="Karthik M.", delegate_last4="9104", expires_in_hours=12)
    p_resp = ProxyQrResponse(
        claim_id="clm-1",
        proxy_qr_token="pxy-tok-abc",
        proxy_auth_hash="0x" + "a" * 64,
        delegate_name=p_req.delegate_name,
        delegate_last4=p_req.delegate_last4,
        expires_at=now + timedelta(hours=p_req.expires_in_hours),
    )
    assert p_resp.delegate_last4 == "9104"

    # Confirm new SQLAlchemy column mappings exist
    for attr in ("password_hash", "upi_id_masked", "is_verified"):
        assert hasattr(User, attr)
    for attr in ("venue_type", "city", "address", "lat", "lng", "operating_hours", "is_safe_drop"):
        assert hasattr(Venue, attr)
    for attr in ("city", "internal_exif_at", "custody_receipt_hash", "anti_theft_risk_score"):
        assert hasattr(FoundPost, attr)
    for attr in (
        "explainable_breakdown_json",
        "proxy_qr_token",
        "proxy_delegate_name",
        "proxy_delegate_last4",
        "proxy_expires_at",
        "attempt_count",
    ):
        assert hasattr(ClaimVerification, attr)
    for attr in ("style_preset", "is_active", "scan_count", "last_scanned_at"):
        assert hasattr(SmartTag, attr)
    assert Dispute.__tablename__ == "disputes"
    assert AuditLog.__tablename__ == "audit_logs"


def test_seed_safe_drop_venues_when_demo_seed_disabled():
    engine = create_engine("sqlite:///:memory:", future=True)
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)

    settings = Settings(ENABLE_DEMO_SEED=False)
    with Session() as db:
        seeded_demo = seed_demo_data(db, settings)
        assert seeded_demo is False

        venues = db.query(Venue).all()
        assert len(venues) >= 5
        cities = {v.city for v in venues}
        assert "Chennai" in cities
        assert "Bengaluru" in cities
        assert all(v.is_safe_drop and v.lat is not None and v.lng is not None for v in venues)
        assert db.query(User).count() == 0
        assert db.query(FoundPost).count() == 0


def test_sqlite_additive_column_migration_preserves_rows(monkeypatch):
    import app.database as db_mod

    engine = create_engine("sqlite:///:memory:", future=True)
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE users ("
                "id VARCHAR(64) PRIMARY KEY, "
                "role VARCHAR(32), "
                "display_alias VARCHAR(120), "
                "masked_contact VARCHAR(120), "
                "digilocker_verified BOOLEAN, "
                "digilocker_last4 VARCHAR(16), "
                "wallet_address VARCHAR(64), "
                "venue_id VARCHAR(64), "
                "created_at DATETIME)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO users (id, role, display_alias, masked_contact, digilocker_verified) "
                "VALUES ('u-legacy', 'citizen', 'Legacy User', '***', 1)"
            )
        )

    monkeypatch.setattr(db_mod, "engine", engine)
    _ensure_sqlite_additive_columns()

    with engine.connect() as conn:
        cols = {row[1] for row in conn.execute(text("PRAGMA table_info(users)")).fetchall()}
        assert {"password_hash", "upi_id_masked", "is_verified"}.issubset(cols)
        row = conn.execute(text("SELECT id, is_verified FROM users WHERE id='u-legacy'")).fetchone()
        assert row is not None
        assert row[0] == "u-legacy"
        assert row[1] == 1
