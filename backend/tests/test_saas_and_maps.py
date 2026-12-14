from __future__ import annotations

import io
import uuid
from datetime import UTC, datetime

from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings
from app.main import create_app


def _make_png_bytes(color: tuple[int, int, int] = (16, 185, 129)) -> bytes:
    img = Image.new("RGB", (64, 64), color=color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _make_client(tmp_path) -> TestClient:
    db_file = tmp_path / f"wave6_{uuid.uuid4().hex[:8]}.db"
    settings = Settings(
        DATABASE_URL=f"sqlite:///{db_file}",
        UPLOADS_DIR=str(tmp_path / "uploads"),
        SEED_ON_STARTUP=True,
        ENABLE_DEMO_SEED=True,
        ENVIRONMENT="sandbox",
        RATE_LIMIT_RPM=500,
    )
    app = create_app(settings_override=settings)
    return TestClient(app)


def test_maps_status_endpoint(tmp_path) -> None:
    with _make_client(tmp_path) as client:
        res = client.get("/api/v1/maps/status")
        assert res.status_code == 200
        data = res.json()
        assert "configured" in data
        assert isinstance(data["configured"], bool)


def test_saas_plans_onboard_and_revenue(tmp_path) -> None:
    with _make_client(tmp_path) as client:
        plans_res = client.get("/api/v1/saas/plans")
        assert plans_res.status_code == 200
        plans = plans_res.json()
        assert len(plans) == 3
        assert [p["tier"] for p in plans] == ["starter", "pro", "enterprise"]

        onboard_res = client.post(
            "/api/v1/saas/onboard",
            json={
                "venue_name": "Phoenix MarketCity Desk",
                "city": "Chennai",
                "venue_type": "mall",
                "plan_tier": "pro",
                "contact_email": "desk@phoenix.example",
            },
        )
        assert onboard_res.status_code == 201, onboard_res.text
        sub = onboard_res.json()
        assert sub["venue_name"] == "Phoenix MarketCity Desk"
        assert sub["plan_tier"] == "pro"
        assert sub["monthly_inr"] == 2499.0
        assert sub["status"] == "active"

        # Newly onboarded venue should appear in Safe-Drop list
        safe_drop = client.get("/api/v1/venues/safe-drop?city=Chennai").json()
        assert any(v["id"] == sub["venue_id"] for v in safe_drop)

        rev_res = client.get("/api/v1/saas/revenue")
        assert rev_res.status_code == 200
        rev = rev_res.json()
        assert rev["active_subscriptions_count"] >= 1
        assert rev["monthly_saas_mrr_inr"] >= 2499.0
        assert rev["active_safe_drop_venues"] >= 1
        assert rev["platform_commission_inr"] >= 0.0


def test_ai_match_candidates_endpoint(tmp_path) -> None:
    with _make_client(tmp_path) as client:
        lost_res = client.post(
            "/api/v1/items/lost",
            json={
                "title": "Silver MacBook Pro",
                "category": "electronics",
                "description": "Laptop sleeve at Anna Nagar metro gate",
                "lost_location": "Anna Nagar Metro Gate 2",
                "lost_at": datetime.now(UTC).isoformat(),
                "reward_inr": 0,
            },
        )
        assert lost_res.status_code == 201

        found_res = client.post(
            "/api/v1/items/found",
            data={"category": "electronics", "found_location": "Anna Nagar Metro Concourse"},
            files={"exterior_photo": ("laptop.png", _make_png_bytes(), "image/png")},
        )
        assert found_res.status_code == 201
        found_id = found_res.json()["id"]

        matches_res = client.get("/api/v1/items/matches")
        assert matches_res.status_code == 200
        matches = matches_res.json()
        assert len(matches) >= 1
        hit = next((m for m in matches if m["found_post_id"] == found_id), None)
        assert hit is not None
        assert hit["confidence_score"] >= 50.0
        assert len(hit["match_reasons"]) >= 1
