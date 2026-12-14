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


def _make_client(tmp_path, *, enable_demo_seed: bool = True) -> TestClient:
    db_file = tmp_path / f"v2_{uuid.uuid4().hex[:8]}.db"
    settings = Settings(
        DATABASE_URL=f"sqlite:///{db_file}",
        UPLOADS_DIR=str(tmp_path / "uploads"),
        SEED_ON_STARTUP=True,
        ENABLE_DEMO_SEED=enable_demo_seed,
        ENVIRONMENT="sandbox",
        RATE_LIMIT_RPM=500,
    )
    app = create_app(settings_override=settings)
    return TestClient(app)


def test_healthz_and_readyz_and_private_upload_guard(tmp_path) -> None:
    with _make_client(tmp_path) as client:
        r_live = client.get("/healthz")
        assert r_live.status_code == 200
        assert r_live.json()["status"] == "alive"

        r_ready = client.get("/readyz")
        assert r_ready.status_code == 200
        assert r_ready.json()["status"] == "ready"

        r_priv = client.get("/uploads/private/secret.jpg")
        assert r_priv.status_code in {403, 404}


def test_auth_register_login_me_and_demo_switch(tmp_path) -> None:
    with _make_client(tmp_path, enable_demo_seed=True) as client:
        alias = f"Citizen-{uuid.uuid4().hex[:6]}"
        reg = client.post(
            "/api/v1/auth/register",
            json={
                "display_alias": alias,
                "contact": f"{alias.lower()}@fynder.test",
                "password": "StrongPassword!123",
                "role": "citizen",
                "upi_id_masked": "ci***@upi",
            },
        )
        assert reg.status_code == 201, reg.text
        reg_data = reg.json()
        assert reg_data["access_token"]
        assert reg_data["user"]["display_alias"] == alias

        # Wrong password rejected
        bad = client.post(
            "/api/v1/auth/login",
            json={"identifier": alias, "password": "wrong-password"},
        )
        assert bad.status_code == 401

        # Correct login by email
        ok = client.post(
            "/api/v1/auth/login",
            json={"identifier": f"{alias.lower()}@fynder.test", "password": "StrongPassword!123"},
        )
        assert ok.status_code == 200, ok.text
        token = ok.json()["access_token"]

        me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert me.status_code == 200
        assert me.json()["display_alias"] == alias

        # X-User-Id fallback works
        me_fb = client.get("/api/v1/auth/me", headers={"X-User-Id": reg_data["user"]["id"]})
        assert me_fb.status_code == 200
        assert me_fb.json()["id"] == reg_data["user"]["id"]

        # Demo switch enabled when ENABLE_DEMO_SEED=True
        demo = client.post("/api/v1/auth/demo-switch", json={"role": "venue_staff"})
        assert demo.status_code == 200
        assert demo.json()["user"]["role"] == "venue_staff"

    # Demo switch forbidden when ENABLE_DEMO_SEED=False
    with _make_client(tmp_path, enable_demo_seed=False) as client_no_demo:
        denied = client_no_demo.post("/api/v1/auth/demo-switch", json={"role": "admin"})
        assert denied.status_code == 403


def test_safe_drop_venues_endpoint(tmp_path) -> None:
    with _make_client(tmp_path) as client:
        all_v = client.get("/api/v1/venues/safe-drop")
        assert all_v.status_code == 200
        venues = all_v.json()
        assert len(venues) >= 4
        assert all(v["is_safe_drop"] is True for v in venues)

        chennai = client.get("/api/v1/venues/safe-drop?city=Chennai")
        assert chennai.status_code == 200
        assert len(chennai.json()) >= 1
        assert all((v["city"] or "").lower() == "chennai" for v in chennai.json())

        metro = client.get("/api/v1/venues/safe-drop?venue_type=metro")
        assert metro.status_code == 200
        assert len(metro.json()) >= 1
        assert all(v["venue_type"].lower() == "metro" for v in metro.json())


def test_lost_patch_found_receipt_pdf_and_zero_leakage(tmp_path) -> None:
    with _make_client(tmp_path) as client:
        lost_res = client.post(
            "/api/v1/items/lost",
            json={
                "title": "Blue Leather Wallet",
                "category": "wallet",
                "lost_location": "Chennai Central Platform 2",
                "lost_at": datetime.now(UTC).isoformat(),
                "reward_inr": 0,
            },
        )
        assert lost_res.status_code == 201
        lost_id = lost_res.json()["id"]

        patch_res = client.patch(
            f"/api/v1/items/lost/{lost_id}",
            json={"title": "Navy Leather Wallet", "status": "closed"},
        )
        assert patch_res.status_code == 200
        assert patch_res.json()["title"] == "Navy Leather Wallet"
        assert patch_res.json()["status"] == "closed"

        png = _make_png_bytes()
        found_res = client.post(
            "/api/v1/items/found",
            data={"category": "wallet", "found_location": "Egmore Concourse"},
            files={"exterior_photo": ("wallet.png", png, "image/png")},
        )
        assert found_res.status_code == 201, found_res.text
        found_id = found_res.json()["id"]

        # Zero-Leakage check on public found listing
        feed = client.get("/api/v1/items/found")
        assert feed.status_code == 200
        forbidden = {"found_at", "internal_found_at", "internal_exif_at", "created_at", "private_exterior_path"}
        for item in feed.json():
            assert forbidden.isdisjoint(item.keys())

        # Custody Receipt PDF
        pdf_res = client.get(f"/api/v1/items/found/{found_id}/receipt.pdf")
        assert pdf_res.status_code == 200
        assert pdf_res.headers["content-type"].startswith("application/pdf")
        assert pdf_res.content.startswith(b"%PDF-1.4")
        assert found_id.encode("ascii") in pdf_res.content
        assert b"private" not in pdf_res.content.lower() or b"no raw photos" in pdf_res.content.lower()


def test_proxy_qr_disputes_smart_tag_patch_and_csv_export(tmp_path) -> None:
    with _make_client(tmp_path) as client:
        # Mint staff token via demo-switch for privileged routes
        staff_token = client.post("/api/v1/auth/demo-switch", json={"role": "venue_staff"}).json()["access_token"]
        staff_hdrs = {"Authorization": f"Bearer {staff_token}"}

        # Create matched claim via lockscreen OTP flow
        lost_res = client.post(
            "/api/v1/items/lost",
            json={
                "title": "Test Phone for Proxy QR",
                "category": "phone",
                "lost_location": "CMRL Central",
                "lost_at": datetime.now(UTC).isoformat(),
                "reward_inr": 0,
            },
        )
        lost_id = lost_res.json()["id"]
        found_res = client.post(
            "/api/v1/items/found",
            data={"category": "phone", "found_location": "CMRL Central", "venue_id": "venue-cmrl-central"},
            files={"exterior_photo": ("phone.png", _make_png_bytes((20, 40, 80)), "image/png")},
        )
        found_id = found_res.json()["id"]

        ch_res = client.post(
            "/api/v1/claims/lockscreen-challenge",
            json={"lost_post_id": lost_id, "found_post_id": found_id},
        )
        otp = ch_res.json()["otp_code"]

        ver_res = client.post(
            "/api/v1/claims/verify-lockscreen",
            json={"lost_post_id": lost_id, "found_post_id": found_id, "submitted_otp": otp},
        )
        assert ver_res.status_code == 200
        claim_id = ver_res.json()["id"]
        assert ver_res.json()["chat_unlocked"] is True

        # Proxy QR generation
        qr_res = client.post(
            f"/api/v1/claims/{claim_id}/proxy-qr",
            json={"delegate_name": "Karthik S", "delegate_last4": "4821", "expires_in_hours": 24},
        )
        assert qr_res.status_code == 200, qr_res.text
        qr_data = qr_res.json()
        assert qr_data["proxy_qr_token"]
        assert qr_data["proxy_auth_hash"].startswith("0x")
        assert qr_data["delegate_last4"] == "4821"
        assert "<svg" in (qr_data["qr_svg"] or "")

        # Dispute open -> citizen cannot resolve -> staff resolves
        dsp_res = client.post(
            "/api/v1/disputes",
            json={"claim_id": claim_id, "reason": "Serial mismatch reported at desk"},
        )
        assert dsp_res.status_code == 201, dsp_res.text
        dsp_id = dsp_res.json()["id"]
        assert dsp_res.json()["status"] == "open"

        dsp_list = client.get("/api/v1/disputes", headers=staff_hdrs)
        assert dsp_list.status_code == 200
        assert any(d["id"] == dsp_id for d in dsp_list.json())

        forbidden_resolve = client.patch(
            f"/api/v1/disputes/{dsp_id}/resolve",
            json={"status": "resolved_release", "moderator_notes": "nope"},
        )
        assert forbidden_resolve.status_code == 403

        resolved = client.patch(
            f"/api/v1/disputes/{dsp_id}/resolve",
            headers=staff_hdrs,
            json={"status": "resolved_release", "moderator_notes": "Verified at CMRL desk"},
        )
        assert resolved.status_code == 200
        assert resolved.json()["status"] == "resolved_release"
        assert resolved.json()["resolved_at"] is not None

        # SmartTag PATCH
        tag_res = client.post(
            "/api/v1/tags/create",
            json={"item_label": "Laptop Sleeve", "category": "electronics"},
        )
        assert tag_res.status_code == 201
        tag_id = tag_res.json()["tag_id"]

        tag_patch = client.patch(
            f"/api/v1/tags/{tag_id}",
            json={
                "status": "lost",
                "style_preset": "luggage",
                "finder_note": "Please drop at CMRL Central security desk",
                "reward_offer": 500,
            },
        )
        assert tag_patch.status_code == 200
        assert tag_patch.json()["status"] == "lost"
        assert tag_patch.json()["finder_note"] == "Please drop at CMRL Central security desk"
        assert tag_patch.json()["reward_offer"] == 500

        # Public ?tag= info endpoint must NOT increment scan_count or leak owner_id
        pub_info = client.get(f"/api/v1/tags/public/{tag_id}")
        assert pub_info.status_code == 200, pub_info.text
        pub_data = pub_info.json()
        assert pub_data["tag_id"] == tag_id
        assert pub_data["status"] == "lost"
        assert pub_data["finder_note"] == "Please drop at CMRL Central security desk"
        assert pub_data["reward_offer"] == 500
        assert "owner_id" not in pub_data

        # POST /scan/{tag_id} increments scan_count
        post_scan = client.post(
            f"/api/v1/tags/scan/{tag_id}",
            json={"location": "CMRL Gate B"},
        )
        assert post_scan.status_code == 200, post_scan.text
        assert post_scan.json()["scan_count"] == 1
        assert post_scan.json()["alert_dispatched"] is True

        # Venue CSV export (staff succeeds, citizen/unauth blocked)
        unauth_csv = client.get("/api/v1/venue/export.csv")
        assert unauth_csv.status_code == 401

        csv_res = client.get("/api/v1/venue/export.csv?venue_id=venue-cmrl-central", headers=staff_hdrs)
        assert csv_res.status_code == 200
        assert "text/csv" in csv_res.headers["content-type"]
        csv_text = csv_res.text
        assert "item_id,venue_id,category,zone,city,status,anti_theft_status,custody_receipt_hash" in csv_text
        assert found_id in csv_text
        assert "finder_id" not in csv_text
