from __future__ import annotations

import asyncio
import io
import json
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from starlette.websockets import WebSocketDisconnect

from app.config import Settings
from app.database import Base, configure_database, init_db, open_session
from app.main import create_app
from app.models import ChatMessage, ClaimVerification, FoundPost, LostPost, User, Venue, utcnow
from app.services.ai_verification_service import MAX_UPLOAD_BYTES
from app.services.ws_hub import WebSocketHub
from tests.conftest import make_test_image_bytes


def _make_webp_bytes(color: tuple[int, int, int] = (16, 185, 129)) -> bytes:
    img = Image.new("RGB", (64, 64), color=color)
    buf = io.BytesIO()
    img.save(buf, format="WEBP")
    return buf.getvalue()


def test_zero_leakage_public_found_and_private_uploads_blocked(client: TestClient) -> None:
    img_bytes = make_test_image_bytes(color=(25, 130, 195), exif_dt="2026:12:11 09:45:00")
    created = client.post(
        "/api/v1/items/found",
        data={"found_location": "CMRL Egmore Platform 1", "category": "bag"},
        files={"exterior_photo": ("bag.jpg", img_bytes, "image/jpeg")},
    )
    assert created.status_code == 201, created.text
    created_payload = created.json()

    # Created response must omit internal timestamps and private_* fields
    for forbidden_key in ("found_at", "internal_found_at", "internal_exif_at", "created_at"):
        assert forbidden_key not in created_payload
    assert not any(k.startswith("private_") for k in created_payload)

    # Public GET /api/v1/items/found must never leak timestamps or private_* fields
    feed = client.get("/api/v1/items/found")
    assert feed.status_code == 200
    items = feed.json()
    assert len(items) >= 1
    for item in items:
        for forbidden_key in ("found_at", "internal_found_at", "internal_exif_at", "created_at", "photo_path"):
            assert forbidden_key not in item
        assert not any(k.startswith("private_") for k in item)

    # Direct access and traversal to /uploads/private/ strictly blocked
    assert client.get("/uploads/private/").status_code in {403, 404}
    assert client.get("/uploads/private/secret.jpg").status_code == 403
    assert client.get("/uploads/blurred/../private/secret.jpg").status_code in {403, 404}


def test_upload_hardening_magic_bytes_and_8mb_limit(client: TestClient) -> None:
    assert MAX_UPLOAD_BYTES == 8 * 1024 * 1024

    # 1. Reject disguised HTML payload
    html_res = client.post(
        "/api/v1/items/found",
        data={"found_location": "Guindy Metro", "category": "bag"},
        files={"exterior_photo": ("evil.jpg", b"<!DOCTYPE html><html><script>alert(1)</script></html>", "image/jpeg")},
    )
    assert html_res.status_code == 400

    # 2. Reject disguised Windows PE/EXE payload
    exe_res = client.post(
        "/api/v1/items/found",
        data={"found_location": "Guindy Metro", "category": "bag"},
        files={"exterior_photo": ("malware.png", b"MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00", "image/png")},
    )
    assert exe_res.status_code == 400

    # 3. Reject GIF (not in JPEG/PNG/WEBP allowlist)
    gif_buf = io.BytesIO()
    Image.new("RGB", (32, 32), (10, 20, 30)).save(gif_buf, format="GIF")
    gif_res = client.post(
        "/api/v1/items/found",
        data={"found_location": "Guindy Metro", "category": "bag"},
        files={"exterior_photo": ("anim.jpg", gif_buf.getvalue(), "image/jpeg")},
    )
    assert gif_res.status_code == 400

    # 4. Reject > 8 MB payload
    oversized = client.post(
        "/api/v1/items/found",
        data={"found_location": "Guindy Metro", "category": "bag"},
        files={"exterior_photo": ("huge.jpg", b"\xff\xd8\xff" + b"0" * MAX_UPLOAD_BYTES, "image/jpeg")},
    )
    assert oversized.status_code in {400, 413}

    # 5. Accept valid JPEG, PNG, and WEBP
    for fname, raw, mime in (
        ("ok.jpg", make_test_image_bytes(fmt="JPEG"), "image/jpeg"),
        ("ok.png", make_test_image_bytes(fmt="PNG"), "image/png"),
        ("ok.webp", _make_webp_bytes(), "image/webp"),
    ):
        ok_res = client.post(
            "/api/v1/items/found",
            data={"found_location": "Anna Nagar Tower", "category": "other"},
            files={"exterior_photo": (fname, raw, mime)},
        )
        assert ok_res.status_code == 201, ok_res.text


def test_ws_stability_ping_pong_and_pre_verification_pii_redaction(client: TestClient) -> None:
    # 1. alerts/global handles ping/pong cleanly without dropping client
    with client.websocket_connect("/api/v1/ws/alerts/global") as ws_alerts:
        sub = ws_alerts.receive_json()
        assert sub == {"type": "subscribed", "channel": "global"}

        ws_alerts.send_json({"type": "ping"})
        pong = ws_alerts.receive_json()
        assert pong["type"] == "pong"
        assert pong["channel"] == "global"

        ws_alerts.send_text("not-json-garbage")
        ws_alerts.send_json({"type": "ping"})
        pong2 = ws_alerts.receive_json()
        assert pong2["type"] == "pong"

    # 2. Pre-Verification PII Redaction Guard over WS and WebSocketHub
    now = utcnow()
    pre_claim_id = f"clm-pre-{uuid.uuid4().hex[:8]}"
    locked_claim_id = f"clm-lock-{uuid.uuid4().hex[:8]}"
    with open_session() as db:
        db.add(
            ClaimVerification(
                id=pre_claim_id,
                lost_post_id="lost-iitm-backpack-002",
                found_post_id="found-iitm-backpack-002",
                claimant_id="usr-citizen-ananya",
                verification_tier="tier_b",
                chat_unlocked=True,
                status="pending",
                created_at=now,
                updated_at=now,
            )
        )
        db.add(
            ClaimVerification(
                id=locked_claim_id,
                lost_post_id="lost-iitm-backpack-002",
                found_post_id="found-iitm-backpack-002",
                claimant_id="usr-citizen-karthik",
                verification_tier="tier_b",
                chat_unlocked=False,
                status="rejected",
                created_at=now,
                updated_at=now,
            )
        )
        db.commit()

    # Locked claim rejected with WebSocketDisconnect
    with pytest.raises(WebSocketDisconnect), client.websocket_connect(f"/api/v1/ws/claims/{locked_claim_id}"):
        pass

    # Pre-verification claim redacts phones, emails, UPI IDs, and URLs, and handles ping/pong
    with client.websocket_connect(f"/api/v1/ws/claims/{pre_claim_id}") as ws_chat:
        hello = ws_chat.receive_json()
        assert hello["type"] == "chat_unlocked"

        ws_chat.send_json({"type": "ping"})
        chat_pong = ws_chat.receive_json()
        assert chat_pong["type"] == "pong"
        assert chat_pong["claim_id"] == pre_claim_id

        ws_chat.send_json(
            {
                "sender_role": "owner",
                "sender_alias": "Ananya",
                "body": (
                    "Lost 2026-12-11, call +91 9876543210 or +1 (415) 555-0199, "
                    "email ananya@example.com, pay ananya.r@okicici or 9876543210@ybl, "
                    "link https://evil.example/meet"
                ),
            }
        )
        evt = ws_chat.receive_json()
        assert evt["type"] == "chat_message"
        assert evt["pii_guarded"] is True
        body = evt["body"]
        assert "2026-12-11" in body
        assert "9876543210" not in body
        assert "555-0199" not in body
        assert "ananya@example.com" not in body
        assert "ananya.r@okicici" not in body
        assert "@ybl" not in body
        assert "https://evil.example/meet" not in body
        assert "[masked-phone]" in body
        assert "[masked-email]" in body
        assert "[masked-upi]" in body
        assert "[masked-url]" in body

    with open_session() as db:
        saved = db.query(ChatMessage).filter(ChatMessage.claim_id == pre_claim_id).all()
        assert len(saved) == 1
        assert "9876543210" not in saved[0].body
        assert "[masked-upi]" in saved[0].body
        assert "[masked-url]" in saved[0].body

    # Defense-in-depth: direct WebSocketHub.broadcast on claim:* redacts PII
    async def _check_hub_guard() -> None:
        hub = WebSocketHub()
        delivered: list[dict] = []

        class _FakeWs:
            async def accept(self) -> None:
                return None

            async def send_json(self, payload: dict) -> None:
                delivered.append(payload)

        await hub.connect("claim:clm-direct", _FakeWs())  # type: ignore[arg-type]
        await hub.broadcast(
            "claim:clm-direct",
            {
                "type": "chat_message",
                "body": "Pay rahul@okaxis or call 9876543210 at https://phish.test/x",
            },
        )
        assert len(delivered) == 1
        assert "[masked-upi]" in delivered[0]["body"]
        assert "[masked-phone]" in delivered[0]["body"]
        assert "[masked-url]" in delivered[0]["body"]

    asyncio.run(_check_hub_guard())


def test_anti_probing_cooldown_429_and_tier_b_explainable_breakdown(client: TestClient) -> None:
    now = datetime.now(UTC)
    lost_res = client.post(
        "/api/v1/items/lost",
        json={
            "title": "Black Leather Messenger",
            "category": "bag",
            "lost_location": "Guindy Metro",
            "lost_at": (now - timedelta(hours=3)).isoformat(),
            "reward_inr": 500.0,
            "declared_contents": "silver laptop charger, red notebook, usb-c hub",
        },
    )
    assert lost_res.status_code == 201
    lost_id = lost_res.json()["id"]

    found_res = client.post(
        "/api/v1/items/found",
        data={
            "found_location": "Guindy Metro Gate B",
            "category": "bag",
            "found_at": (now - timedelta(minutes=20)).isoformat(),
            "interior_tokens": "blue umbrella headphones metro card",
        },
        files={"exterior_photo": ("bag.jpg", make_test_image_bytes(color=(15, 25, 35)), "image/jpeg")},
    )
    assert found_res.status_code == 201
    found_id = found_res.json()["id"]

    # Attempts 1..3 fail (< 75) and increment attempt_count 1 -> 2 -> 3
    claimant_id = "usr-prober-01"
    for expected_attempt in (1, 2, 3):
        resp = client.post(
            "/api/v1/claims/verify-match",
            json={
                "lost_post_id": lost_id,
                "found_post_id": found_id,
                "claimant_id": claimant_id,
                "declared_contents": "wrong guess",
            },
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data["chat_unlocked"] is False
        assert data["status"] == "rejected"
        with open_session() as db:
            row = db.get(ClaimVerification, data["id"])
            assert row is not None
            assert row.attempt_count == expected_attempt
            assert row.explainable_breakdown_json is not None
            parsed_bd = json.loads(row.explainable_breakdown_json)
            assert parsed_bd["verification_tier"] == "tier_b"
            assert parsed_bd["threshold"] == 75.0
            assert len(parsed_bd["signals"]) == 5

    # 4th attempt by the same claimant on the unverified pair is blocked with 429 cooldown
    blocked = client.post(
        "/api/v1/claims/verify-match",
        json={
            "lost_post_id": lost_id,
            "found_post_id": found_id,
            "claimant_id": claimant_id,
            "declared_contents": "silver laptop charger, red notebook, usb-c hub",
        },
    )
    assert blocked.status_code == 429
    assert "cooldown" in blocked.json()["detail"].lower()
    assert int(blocked.headers["Retry-After"]) >= 1

    # Independent claimant is NOT blocked by prober's cooldown
    other = client.post(
        "/api/v1/claims/verify-match",
        json={
            "lost_post_id": lost_id,
            "found_post_id": found_id,
            "claimant_id": "usr-legit-claimant-02",
            "declared_contents": "wrong guess",
        },
    )
    assert other.status_code == 200


def test_clean_launch_enable_demo_seed_false(tmp_path: Path) -> None:
    db_file = tmp_path / "clean_launch.db"
    settings = Settings(
        ENVIRONMENT="sandbox",
        DATABASE_URL=f"sqlite:///{db_file.as_posix()}",
        REDIS_URL="",
        UPLOADS_DIR=str(tmp_path / "uploads"),
        SEED_ON_STARTUP=True,
        ENABLE_DEMO_SEED=False,
        RATE_LIMIT_RPM=200,
    )
    configure_database(settings.DATABASE_URL)
    import app.database as db_mod

    Base.metadata.drop_all(bind=db_mod.engine)
    init_db()
    app = create_app(settings)

    with TestClient(app) as tc:
        assert tc.get("/api/v1/items/lost").json() == []
        assert tc.get("/api/v1/items/found").json() == []
        venues_resp = tc.get("/api/v1/venues/safe-drop")
        assert venues_resp.status_code == 200
        assert len(venues_resp.json()) >= 4
        assert tc.post("/api/v1/auth/demo-switch", json={"role": "admin"}).status_code == 403

    with open_session() as db:
        assert db.query(User).count() == 0
        assert db.query(LostPost).count() == 0
        assert db.query(FoundPost).count() == 0
        assert db.query(Venue).count() >= 4
