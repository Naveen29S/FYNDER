from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from tests.conftest import make_test_image_bytes


def _auth_headers(
    client: TestClient,
    role: str = "venue_staff",
    venue_id: str | None = "venue-cmrl-central",
) -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/token",
        json={
            "user_id": f"usr-test-{role}",
            "role": role,
            "venue_id": venue_id,
            "display_alias": f"Test {role}",
        },
    )
    assert resp.status_code == 200
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_health_and_seeded_demo_data(client: TestClient) -> None:
    live = client.get("/health/live")
    assert live.status_code == 200
    assert live.json()["status"] == "alive"

    ready = client.get("/health/ready")
    assert ready.status_code == 200
    assert ready.json()["status"] == "ready"

    lost = client.get("/api/v1/items/lost")
    assert lost.status_code == 200
    assert len(lost.json()) >= 3

    found = client.get("/api/v1/items/found")
    assert found.status_code == 200
    assert len(found.json()) >= 3


def test_zero_leakage_found_upload_and_private_path_blocking(client: TestClient) -> None:
    img_bytes = make_test_image_bytes(color=(12, 140, 200), exif_dt="2026:12:11 10:15:00")

    # Reject finder text description (Zero-Leakage input enforcement)
    rejected = client.post(
        "/api/v1/items/found",
        data={"found_location": "CMRL Guindy", "category": "bag", "description": "Black bag with laptop"},
        files={"exterior_photo": ("bag.jpg", img_bytes, "image/jpeg")},
    )
    assert rejected.status_code == 422

    # Reject invalid image bytes
    bad_img = client.post(
        "/api/v1/items/found",
        data={"found_location": "CMRL Guindy", "category": "bag"},
        files={"exterior_photo": ("bad.jpg", b"not-a-real-image", "image/jpeg")},
    )
    assert bad_img.status_code == 400

    # Valid upload: only photo + location + category
    created = client.post(
        "/api/v1/items/found",
        data={"found_location": "CMRL Guindy Gate A", "category": "bag"},
        files={"exterior_photo": ("bag.jpg", img_bytes, "image/jpeg")},
    )
    assert created.status_code == 201
    payload = created.json()
    assert "found_at" not in payload
    assert "created_at" not in payload
    assert "private_exterior_path" not in payload
    assert payload["blurred_exterior_url"].startswith("/uploads/blurred/")
    assert payload["exif_temporal_recorded"] is True

    # Blurred preview is publicly servable
    blur_resp = client.get(payload["blurred_exterior_url"])
    assert blur_resp.status_code == 200
    assert blur_resp.headers["content-type"].startswith("image/jpeg")

    # Public found feed NEVER exposes found_at, created_at, or private paths
    feed_resp = client.get("/api/v1/items/found")
    assert feed_resp.status_code == 200
    for item in feed_resp.json():
        assert "found_at" not in item
        assert "created_at" not in item
        assert "exif_datetime_original" not in item
        assert "private_exterior_path" not in item

    # Direct access to /uploads/private is strictly 403 Forbidden
    priv_resp = client.get("/uploads/private/secret.jpg")
    assert priv_resp.status_code == 403


def test_tier_a_lockscreen_and_serial_imei_ceir_checks(client: TestClient) -> None:
    # 1. Lockscreen OTP Challenge + Verify
    ch_resp = client.post(
        "/api/v1/claims/lockscreen-challenge",
        json={"lost_post_id": "lost-cmrl-iphone-001", "found_post_id": "found-cmrl-iphone-001"},
    )
    assert ch_resp.status_code == 201
    otp = ch_resp.json()["otp_code"]
    assert otp.startswith("FYN-")

    # Wrong OTP stays locked
    bad_verify = client.post(
        "/api/v1/claims/verify-lockscreen",
        json={
            "lost_post_id": "lost-cmrl-iphone-001",
            "found_post_id": "found-cmrl-iphone-001",
            "submitted_otp": "FYN-0000",
        },
    )
    assert bad_verify.status_code == 200
    assert bad_verify.json()["chat_unlocked"] is False

    # Correct OTP passes 100%
    good_verify = client.post(
        "/api/v1/claims/verify-lockscreen",
        json={
            "lost_post_id": "lost-cmrl-iphone-001",
            "found_post_id": "found-cmrl-iphone-001",
            "submitted_otp": otp,
        },
    )
    assert good_verify.status_code == 200
    data = good_verify.json()
    assert data["verification_tier"] == "tier_a"
    assert data["tier_a_result"]["passed"] is True
    assert data["total_score"] == 100.0
    assert data["chat_unlocked"] is True
    assert data["handover_token"] is not None

    # 2. CEIR Stolen IMEI blocks claim verification
    now = datetime.now(UTC)
    stolen_lost = client.post(
        "/api/v1/items/lost",
        json={
            "title": "Stolen Flagged Phone",
            "category": "phone",
            "lost_location": "T Nagar",
            "lost_at": (now - timedelta(hours=3)).isoformat(),
            "reward_inr": 1000.0,
            "serial_or_imei": "359999000000000",
        },
    )
    assert stolen_lost.status_code == 201
    stolen_lost_id = stolen_lost.json()["id"]

    stolen_found = client.post(
        "/api/v1/items/found",
        data={"found_location": "T Nagar Bus Stand", "category": "phone", "serial_or_imei": "359999000000000"},
        files={"exterior_photo": ("phone.jpg", make_test_image_bytes(), "image/jpeg")},
    )
    assert stolen_found.status_code == 201

    ceir_verify = client.post(
        "/api/v1/claims/verify-match",
        json={
            "lost_post_id": stolen_lost_id,
            "found_post_id": stolen_found.json()["id"],
            "serial_or_imei": "359999000000000",
        },
    )
    assert ceir_verify.status_code == 200
    ceir_data = ceir_verify.json()
    assert ceir_data["tier_a_result"]["ceir_status"] == "stolen_ceir"
    assert ceir_data["tier_a_result"]["passed"] is False
    assert ceir_data["chat_unlocked"] is False


    # 3. DigiLocker Masked 4-Digit ID + Smart QR Tag Tier A verification
    id_verify = client.post(
        "/api/v1/claims/verify-match",
        json={
            "lost_post_id": "lost-mas-wallet-003",
            "found_post_id": "found-mas-wallet-003",
            "id_last4": "4821",
            "digilocker_verified": True,
        },
    )
    assert id_verify.status_code == 200
    assert id_verify.json()["tier_a_result"]["method"] == "digilocker_id"
    assert id_verify.json()["chat_unlocked"] is True

    qr_verify = client.post(
        "/api/v1/claims/verify-match",
        json={
            "lost_post_id": "lost-cmrl-iphone-001",
            "found_post_id": "found-cmrl-iphone-001",
            "smart_tag_id": "FYN-TAG-CMRL01",
        },
    )
    assert qr_verify.status_code == 200
    assert qr_verify.json()["tier_a_result"]["method"] == "smart_qr_tag"
    assert qr_verify.json()["chat_unlocked"] is True


def test_tier_b_temporal_causality_gate_and_5_signal_scoring(client: TestClient) -> None:
    now = datetime.now(UTC)
    prior_img = make_test_image_bytes(color=(80, 90, 210))

    # Lost post with all Tier B proofs at T - 2 hours
    lost_resp = client.post(
        "/api/v1/items/lost",
        data={
            "title": "Peak Design Sling Bag",
            "category": "bag",
            "description": "Black camera sling bag",
            "lost_location": "Chennai Airport T1",
            "lost_at": (now - timedelta(hours=2)).isoformat(),
            "reward_inr": "2000",
            "escrow_mode": "upi_escrow",
            "declared_contents": "blue lens cloth, nd filter, metro smart card",
            "travel_proof_text": "CMRL Metro Ticket Airport to Central",
            "receipt_text": "Peak Design GST Tax Invoice Paid",
        },
        files={"prior_photo_file": ("prior.jpg", prior_img, "image/jpeg")},
    )
    assert lost_resp.status_code == 201
    lost_id = lost_resp.json()["id"]

    # Case A: Temporal causality violation (found_at BEFORE lost_at) -> HARD FAIL even with 100/100 signals
    earlier_found = client.post(
        "/api/v1/items/found",
        data={
            "found_location": "Chennai Airport Gate 3",
            "category": "bag",
            "found_at": (now - timedelta(hours=5)).isoformat(),
            "interior_tokens": "blue lens cloth nd filter metro smart card",
        },
        files={"exterior_photo": ("ext.jpg", prior_img, "image/jpeg")},
    )
    assert earlier_found.status_code == 201

    rejected_claim = client.post(
        "/api/v1/claims/verify-match",
        json={"lost_post_id": lost_id, "found_post_id": earlier_found.json()["id"]},
    )
    assert rejected_claim.status_code == 200
    rej = rejected_claim.json()
    assert rej["verification_tier"] == "tier_b"
    assert rej["tier_b_breakdown"]["temporal_gate_passed"] is False
    assert rej["tier_b_breakdown"]["total_score"] >= 75.0
    assert rej["chat_unlocked"] is False
    assert rej["status"] == "rejected"

    # Case B: Valid temporal causality (found_at AFTER lost_at) -> PASS >= 75/100
    valid_found = client.post(
        "/api/v1/items/found",
        data={
            "found_location": "Chennai Airport T1 Lounge",
            "category": "bag",
            "found_at": (now - timedelta(minutes=30)).isoformat(),
            "interior_tokens": "blue lens cloth nd filter metro smart card",
        },
        files={"exterior_photo": ("ext.jpg", prior_img, "image/jpeg")},
    )
    assert valid_found.status_code == 201

    passed_claim = client.post(
        "/api/v1/claims/verify-match",
        json={"lost_post_id": lost_id, "found_post_id": valid_found.json()["id"]},
    )
    assert passed_claim.status_code == 200
    ok = passed_claim.json()
    assert ok["tier_b_breakdown"]["temporal_gate_passed"] is True
    assert ok["total_score"] >= 75.0
    assert ok["chat_unlocked"] is True
    assert ok["handover_ready"] is True

    # Case C: EXIF DateTimeOriginal precedes lost_at -> HARD FAIL even without explicit found_at override
    exif_early_img = make_test_image_bytes(
        color=(80, 90, 210),
        exif_dt=(now - timedelta(hours=6)).strftime("%Y:%m:%d %H:%M:%S"),
    )
    exif_found = client.post(
        "/api/v1/items/found",
        data={
            "found_location": "Chennai Airport Gate 4",
            "category": "bag",
            "interior_tokens": "blue lens cloth nd filter metro smart card",
        },
        files={"exterior_photo": ("ext_exif.jpg", exif_early_img, "image/jpeg")},
    )
    assert exif_found.status_code == 201
    exif_rej = client.post(
        "/api/v1/claims/verify-match",
        json={"lost_post_id": lost_id, "found_post_id": exif_found.json()["id"]},
    )
    assert exif_rej.status_code == 200
    assert exif_rej.json()["tier_b_breakdown"]["temporal_gate_passed"] is False
    assert exif_rej.json()["chat_unlocked"] is False

    # Case D: Dissimilar color & missing proofs -> score < 75 -> chat stays locked & handover forbidden (403)
    unrelated_img = make_test_image_bytes(color=(240, 20, 20))
    unrelated_found = client.post(
        "/api/v1/items/found",
        data={
            "found_location": "Parrys Corner",
            "category": "bag",
            "found_at": (now - timedelta(minutes=10)).isoformat(),
            "interior_tokens": "red notebook keys",
        },
        files={"exterior_photo": ("red.jpg", unrelated_img, "image/jpeg")},
    )
    low_claim = client.post(
        "/api/v1/claims/verify-match",
        json={"lost_post_id": lost_id, "found_post_id": unrelated_found.json()["id"]},
    )
    assert low_claim.status_code == 200
    assert low_claim.json()["total_score"] < 75.0
    assert low_claim.json()["tier_b_breakdown"]["temporal_gate_passed"] is True
    assert client.get(f"/api/v1/claims/{low_claim.json()['id']}/chat").status_code == 200
    assert client.post(f"/api/v1/claims/{low_claim.json()['id']}/handover").status_code in (400, 403)


def test_dual_qr_handover_85_15_split_and_14_day_auto_refund(client: TestClient) -> None:
    # 1. Verify seeded bag claim via Tier B
    claim_resp = client.post(
        "/api/v1/claims/verify-match",
        json={"lost_post_id": "lost-iitm-backpack-002", "found_post_id": "found-iitm-backpack-002"},
    )
    assert claim_resp.status_code == 200
    claim = claim_resp.json()
    assert claim["chat_unlocked"] is True

    # Invalid handover QR token rejected
    bad_qr = client.post(
        f"/api/v1/claims/{claim['id']}/handover",
        json={"owner_qr_token": "QR-INVALID", "finder_qr_confirmed": True},
    )
    assert bad_qr.status_code == 400

    # Valid Dual-QR handover releases 85% Finder / 15% Fynder split
    handover = client.post(
        f"/api/v1/claims/{claim['id']}/handover",
        json={"owner_qr_token": claim["handover_token"], "finder_qr_confirmed": True},
    )
    assert handover.status_code == 200
    h = handover.json()
    assert h["status"] == "released"
    assert h["amount_inr"] == 1500.0
    assert h["finder_share_inr"] == 1275.0
    assert h["platform_fee_inr"] == 225.0
    assert h["handover_hash"].startswith("0x")

    # Double handover rejected (409)
    dup_handover = client.post(
        f"/api/v1/claims/{claim['id']}/handover",
        json={"owner_qr_token": claim["handover_token"], "finder_qr_confirmed": True},
    )
    assert dup_handover.status_code == 409

    # 2. 14-day Auto-Refund on locked wallet bounty
    early_refund = client.post("/api/v1/claims/lost-mas-wallet-003/auto-refund")
    assert early_refund.status_code == 400

    sim_refund = client.post("/api/v1/claims/lost-mas-wallet-003/auto-refund?simulate_expiry=true")
    assert sim_refund.status_code == 200
    ref = sim_refund.json()
    assert ref["status"] == "refunded"
    assert ref["auto_expired"] is True
    assert ref["amount_inr"] == 1000.0

    # Second refund rejected (409)
    dup_refund = client.post("/api/v1/claims/lost-mas-wallet-003/auto-refund?simulate_expiry=true")
    assert dup_refund.status_code == 409


def test_smart_tags_and_venue_saas_intake_flow(client: TestClient) -> None:
    tag_resp = client.post(
        "/api/v1/tags/create",
        json={"owner_id": "usr-citizen-ananya", "item_label": "Kindle Paperwhite", "category": "electronics"},
    )
    assert tag_resp.status_code == 201
    tag_id = tag_resp.json()["tag_id"]
    assert "<svg" in tag_resp.json()["qr_svg"]

    scan_resp = client.get(f"/api/v1/tags/scan/{tag_id}?location=Anna%20Nagar%20Metro")
    assert scan_resp.status_code == 200
    scan_data = scan_resp.json()
    assert scan_data["scan_count"] == 1
    assert scan_data["alert_dispatched"] is True
    assert "owner_id" not in scan_data

    staff_headers = _auth_headers(client, role="venue_staff", venue_id="venue-cmrl-central")
    intake_resp = client.post(
        "/api/v1/venue/intake",
        headers=staff_headers,
        data={"station_bay": "CMRL Central Gate 4", "category": "watch", "venue_id": "venue-cmrl-central"},
        files={"exterior_photo": ("watch.jpg", make_test_image_bytes(), "image/jpeg")},
    )
    assert intake_resp.status_code == 201
    assert intake_resp.json()["found_post"]["blurred_exterior_url"].startswith("/uploads/blurred/")

    analytics = client.get("/api/v1/venue/analytics?venue_id=venue-cmrl-central", headers=staff_headers)
    assert analytics.status_code == 200
    assert analytics.json()["total_found_items"] >= 2

    # 404 edge guards
    assert client.get("/api/v1/tags/scan/FYN-TAG-DOES-NOT-EXIST").status_code == 404
    assert client.get("/api/v1/jobs/job-missing-000").status_code == 404


def test_zero_bounty_handover_and_web3_sandbox_parity(client: TestClient) -> None:
    from datetime import UTC

    now = datetime.now(UTC)
    lost_zero = client.post(
        "/api/v1/items/lost",
        json={
            "title": "Campus Umbrella",
            "category": "other",
            "lost_location": "IITM Library",
            "lost_at": (now - timedelta(hours=3)).isoformat(),
            "reward_inr": 0.0,
            "escrow_mode": "upi_escrow",
            "smart_tag_id": "FYN-TAG-IITM02",
        },
    )
    assert lost_zero.status_code == 201
    assert lost_zero.json()["escrow_status"] is None

    found_zero = client.post(
        "/api/v1/items/found",
        data={
            "found_location": "IITM Library Porch",
            "category": "other",
            "smart_tag_id": "FYN-TAG-IITM02",
        },
        files={"exterior_photo": ("umb.jpg", make_test_image_bytes(), "image/jpeg")},
    )
    assert found_zero.status_code == 201

    claim_resp = client.post(
        "/api/v1/claims/verify-match",
        json={
            "lost_post_id": lost_zero.json()["id"],
            "found_post_id": found_zero.json()["id"],
            "smart_tag_id": "FYN-TAG-IITM02",
        },
    )
    assert claim_resp.status_code == 200
    claim_id = claim_resp.json()["id"]

    handover = client.post(
        f"/api/v1/claims/{claim_id}/handover",
        json={"owner_qr_token": claim_resp.json()["handover_token"], "finder_qr_confirmed": True},
    )
    assert handover.status_code == 200
    assert handover.json()["amount_inr"] == 0.0
    assert handover.json()["finder_share_inr"] == 0.0
    assert handover.json()["platform_fee_inr"] == 0.0
    assert handover.json()["status"] == "released"

    # Settled/recovered items reject subsequent claim re-verification (409)
    reverify = client.post(
        "/api/v1/claims/verify-match",
        json={
            "lost_post_id": lost_zero.json()["id"],
            "found_post_id": found_zero.json()["id"],
            "smart_tag_id": "FYN-TAG-IITM02",
        },
    )
    assert reverify.status_code == 409


def test_security_validation_exif_subifd_and_live_mode_parsing(client: TestClient) -> None:
    import io

    from PIL import Image

    from app.database import open_session
    from app.models import LockscreenChallenge, User, utcnow
    from app.services.ai_verification_service import extract_exif_datetime

    # 1. Expired and single-use Lockscreen OTP cannot be reused via lost_post fallback
    ch = client.post(
        "/api/v1/claims/lockscreen-challenge",
        json={"lost_post_id": "lost-cmrl-iphone-001", "found_post_id": "found-cmrl-iphone-001"},
    ).json()
    with open_session() as db:
        row = db.get(LockscreenChallenge, ch["challenge_id"])
        assert row is not None
        row.expires_at = utcnow() - timedelta(minutes=2)
        db.commit()

    exp_resp = client.post(
        "/api/v1/claims/verify-lockscreen",
        json={
            "lost_post_id": "lost-cmrl-iphone-001",
            "found_post_id": "found-cmrl-iphone-001",
            "submitted_otp": ch["otp_code"],
        },
    )
    assert exp_resp.status_code == 200
    assert exp_resp.json()["chat_unlocked"] is False

    # Fresh OTP succeeds once, then single-use blocks replay
    ch2 = client.post(
        "/api/v1/claims/lockscreen-challenge",
        json={"lost_post_id": "lost-cmrl-iphone-001", "found_post_id": "found-cmrl-iphone-001"},
    ).json()
    ok1 = client.post(
        "/api/v1/claims/verify-lockscreen",
        json={
            "lost_post_id": "lost-cmrl-iphone-001",
            "found_post_id": "found-cmrl-iphone-001",
            "submitted_otp": ch2["otp_code"],
        },
    )
    assert ok1.json()["chat_unlocked"] is True
    replay = client.post(
        "/api/v1/claims/verify-lockscreen",
        json={
            "lost_post_id": "lost-cmrl-iphone-001",
            "found_post_id": "found-cmrl-iphone-001",
            "submitted_otp": ch2["otp_code"],
        },
    )
    assert replay.json()["chat_unlocked"] is False

    # 2. Empty owner_qr_token cannot bypass handover token check
    empty_qr = client.post(
        f"/api/v1/claims/{ok1.json()['id']}/handover",
        json={"owner_qr_token": "", "finder_qr_confirmed": True},
    )
    assert empty_qr.status_code == 400

    # 3. Unverified DigiLocker user & category mismatch rejected on Tier A
    with open_session() as db:
        db.add(User(id="usr-unverified-dl", role="citizen", display_alias="Unverified", digilocker_verified=False))
        db.commit()
    unv_resp = client.post(
        "/api/v1/claims/verify-match",
        json={
            "lost_post_id": "lost-mas-wallet-003",
            "found_post_id": "found-mas-wallet-003",
            "claimant_id": "usr-unverified-dl",
            "id_last4": "4821",
        },
    )
    assert unv_resp.status_code == 200
    assert unv_resp.json()["chat_unlocked"] is False

    cat_mismatch = client.post(
        "/api/v1/claims/verify-match",
        json={
            "lost_post_id": "lost-cmrl-iphone-001",
            "found_post_id": "found-mas-wallet-003",
            "smart_tag_id": "FYN-TAG-CMRL01",
        },
    )
    assert cat_mismatch.status_code == 200
    assert cat_mismatch.json()["chat_unlocked"] is False

    # 4. EXIF SubIFD (0x8769) DateTimeOriginal extraction works for real camera JPEGs
    img = Image.new("RGB", (60, 60), (20, 40, 80))
    exif = Image.Exif()
    exif.get_ifd(0x8769)[36867] = "2026:12:11 08:30:00"
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes())
    buf.seek(0)
    dt, meta = extract_exif_datetime(Image.open(buf))
    assert dt is not None and dt.hour == 8 and dt.minute == 30
    assert meta["DateTimeOriginal"] == "2026:12:11 08:30:00"

    # 5. Bad receipt/JSON/reward inputs return clean 400/422 (never 500), and PDF receipts succeed
    assert (
        client.post(
            "/api/v1/items/lost",
            data={"title": "Test Bag", "lost_location": "CMRL"},
            files={"receipt_file": ("bad.jpg", b"not-an-image", "image/jpeg")},
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/v1/items/lost",
            data={"title": "Test Bag", "lost_location": "CMRL", "reward_inr": "abc"},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/items/lost",
            content="[1, 2, 3]",
            headers={"Content-Type": "application/json"},
        ).status_code
        == 422
    )
    pdf_ok = client.post(
        "/api/v1/items/lost",
        data={"title": "PDF Receipt Bag", "lost_location": "CMRL", "reward_inr": "100"},
        files={"receipt_file": ("invoice.pdf", b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n", "application/pdf")},
    )
    assert pdf_ok.status_code == 201

    # 6. Live Gemini Vision JSON scoring parses candidate scores accurately
    ai_svc = client.app.state.ai_service
    orig_key = client.app.state.settings.GEMINI_API_KEY
    orig_call = ai_svc._call_gemini_vision

    async def _mock_gemini(_prompt: str, _paths: list[str | None]) -> dict:
        return {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "text": '```json\n{"interior_score": 31, "visual_twin_score": 21, '
                                '"travel_ocr_score": 17, "receipt_ocr_score": 16}\n```'
                            }
                        ]
                    }
                }
            ]
        }

    client.app.state.settings.GEMINI_API_KEY = "AIzaTestKeyForUnitParsing"
    ai_svc._call_gemini_vision = _mock_gemini  # type: ignore[method-assign]
    try:
        live_res = client.post(
            "/api/v1/claims/verify-match",
            json={"lost_post_id": "lost-iitm-backpack-002", "found_post_id": "found-iitm-backpack-002"},
        )
        assert live_res.status_code == 200
        body = live_res.json()
        assert body["execution_mode"] == "live"
        assert body["tier_b_breakdown"]["interior_score"] == 31.0
        assert body["tier_b_breakdown"]["visual_twin_score"] == 21.0
        assert body["total_score"] == 85.0
    finally:
        client.app.state.settings.GEMINI_API_KEY = orig_key
        ai_svc._call_gemini_vision = orig_call  # type: ignore[method-assign]


def test_hardening_single_use_otp_ceir_lock_and_refund_revert(client: TestClient) -> None:
    # 1. Seeded lockscreen OTP on lost-cmrl-iphone-001 (without calling /lockscreen-challenge) is single-use
    #    and rejects category mismatch
    bad_cat_otp = client.post(
        "/api/v1/claims/verify-lockscreen",
        json={
            "lost_post_id": "lost-cmrl-iphone-001",
            "found_post_id": "found-mas-wallet-003",
            "submitted_otp": "FYN-7391",
        },
    )
    assert bad_cat_otp.status_code == 200
    assert bad_cat_otp.json()["chat_unlocked"] is False

    first_seed_otp = client.post(
        "/api/v1/claims/verify-lockscreen",
        json={
            "lost_post_id": "lost-cmrl-iphone-001",
            "found_post_id": "found-cmrl-iphone-001",
            "submitted_otp": "FYN-7391",
        },
    )
    assert first_seed_otp.status_code == 200
    assert first_seed_otp.json()["chat_unlocked"] is True

    replay_seed_otp = client.post(
        "/api/v1/claims/verify-lockscreen",
        json={
            "lost_post_id": "lost-cmrl-iphone-001",
            "found_post_id": "found-cmrl-iphone-001",
            "submitted_otp": "FYN-7391",
        },
    )
    assert replay_seed_otp.status_code == 200
    assert replay_seed_otp.json()["chat_unlocked"] is False

    # 2. Auto-refund on matched claim reverts found_post back to unclaimed
    refund_matched = client.post("/api/v1/claims/lost-cmrl-iphone-001/auto-refund?simulate_expiry=true")
    assert refund_matched.status_code == 200
    assert refund_matched.json()["status"] == "refunded"
    found_feed = client.get("/api/v1/items/found").json()
    reverted_phone = [x for x in found_feed if x["id"] == "found-cmrl-iphone-001"][0]
    assert reverted_phone["status"] == "unclaimed"

    # 3. Stolen CEIR found post cannot be bypassed via Tier B or Lockscreen
    now = datetime.now(UTC)
    stolen_lost = client.post(
        "/api/v1/items/lost",
        json={
            "title": "Stolen Phone Bypass Test",
            "category": "phone",
            "lost_location": "Adyar",
            "lost_at": (now - timedelta(hours=3)).isoformat(),
            "reward_inr": 500.0,
            "serial_or_imei": "359999000012345",
            "lockscreen_otp": "FYN-4444",
            "smart_tag_id": "FYN-TAG-CMRL01",
        },
    ).json()
    stolen_found = client.post(
        "/api/v1/items/found",
        data={"found_location": "Adyar Bus Stop", "category": "phone", "serial_or_imei": "359999000012345"},
        files={"exterior_photo": ("p.jpg", make_test_image_bytes(), "image/jpeg")},
    ).json()
    ceir_hit = client.post(
        "/api/v1/claims/verify-match",
        json={
            "lost_post_id": stolen_lost["id"],
            "found_post_id": stolen_found["id"],
            "serial_or_imei": "359999000012345",
        },
    )
    assert ceir_hit.json()["chat_unlocked"] is False

    bypass_tier_b = client.post(
        "/api/v1/claims/verify-match",
        json={"lost_post_id": stolen_lost["id"], "found_post_id": stolen_found["id"]},
    )
    assert bypass_tier_b.json()["chat_unlocked"] is False

    bypass_otp = client.post(
        "/api/v1/claims/verify-lockscreen",
        json={
            "lost_post_id": stolen_lost["id"],
            "found_post_id": stolen_found["id"],
            "submitted_otp": "FYN-4444",
        },
    )
    assert bypass_otp.json()["chat_unlocked"] is False


def test_hardening_zero_bounty_double_handover_exif_ist_and_upload_bounds(client: TestClient) -> None:
    import io

    from PIL import Image

    from app.services.ai_verification_service import MAX_UPLOAD_BYTES, extract_exif_datetime

    now = datetime.now(UTC)

    # 4. Zero-bounty double claim handover rejected (409) on second claim
    zero_lost = client.post(
        "/api/v1/items/lost",
        json={
            "title": "Zero Bounty Keys",
            "category": "keys",
            "lost_location": "Guindy",
            "lost_at": (now - timedelta(hours=2)).isoformat(),
            "reward_inr": 0.0,
            "smart_tag_id": "FYN-TAG-IITM02",
        },
    ).json()
    zero_found = client.post(
        "/api/v1/items/found",
        data={"found_location": "Guindy Gate", "category": "keys", "smart_tag_id": "FYN-TAG-IITM02"},
        files={"exterior_photo": ("k.jpg", make_test_image_bytes(), "image/jpeg")},
    ).json()
    c1 = client.post(
        "/api/v1/claims/verify-match",
        json={"lost_post_id": zero_lost["id"], "found_post_id": zero_found["id"], "smart_tag_id": "FYN-TAG-IITM02"},
    ).json()
    c2 = client.post(
        "/api/v1/claims/verify-match",
        json={"lost_post_id": zero_lost["id"], "found_post_id": zero_found["id"], "smart_tag_id": "FYN-TAG-IITM02"},
    ).json()
    assert c1["chat_unlocked"] is True and c2["chat_unlocked"] is True
    assert (
        client.post(
            f"/api/v1/claims/{c1['id']}/handover",
            json={"owner_qr_token": c1["handover_token"], "finder_qr_confirmed": True},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/claims/{c2['id']}/handover",
            json={"owner_qr_token": c2["handover_token"], "finder_qr_confirmed": True},
        ).status_code
        == 409
    )

    # 5. EXIF OffsetTimeOriginal (+05:30 IST) parses accurately to UTC
    img = Image.new("RGB", (40, 40), (10, 20, 30))
    exif = Image.Exif()
    ifd = exif.get_ifd(0x8769)
    ifd[36867] = "2026:12:11 14:00:00"
    ifd[36881] = "+05:30"
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes())
    buf.seek(0)
    dt_utc, _ = extract_exif_datetime(Image.open(buf))
    assert dt_utc is not None
    assert dt_utc.hour == 8 and dt_utc.minute == 30

    # 6. Oversized upload (>15 MB) returns 400 cleanly and path traversal cannot leak /uploads/private
    oversized = client.post(
        "/api/v1/items/found",
        data={"found_location": "Marina Beach", "category": "bag"},
        files={"exterior_photo": ("huge.jpg", b"x" * (MAX_UPLOAD_BYTES + 1), "image/jpeg")},
    )
    assert oversized.status_code == 400
    assert client.get("/uploads/blurred/../private/secret.jpg").status_code in {403, 404}


def test_review_fixes_tier_b_anti_gaming_zero_leakage_griefing_and_refund_state(client: TestClient) -> None:
    now = datetime.now(UTC)

    # 1. Single-word guess & keyword-stuffing in Tier B interior match MUST NOT score 35/35 or unlock chat
    guess_lost = client.post(
        "/api/v1/items/lost",
        json={
            "title": "Wildcraft Navy Laptop Backpack",
            "category": "bag",
            "lost_location": "IIT Madras",
            "lost_at": (now - timedelta(hours=8)).isoformat(),
            "reward_inr": 100.0,
            "declared_contents": "blue",
            "travel_proof_text": "CMRL Metro Ticket IITM",
            "receipt_text": "Wildcraft GST Tax Invoice Paid",
        },
    ).json()
    guess_res = client.post(
        "/api/v1/claims/verify-match",
        json={"lost_post_id": guess_lost["id"], "found_post_id": "found-iitm-backpack-002"},
    ).json()
    assert guess_res["tier_b_breakdown"]["interior_score"] < 10.0
    assert guess_res["tier_b_breakdown"]["temporal_gate_passed"] is True

    # 2. Cross-category Tier B match (phone lost vs bag found) MUST NOT unlock chat
    cross_lost = client.post(
        "/api/v1/items/lost",
        json={
            "title": "Wildcraft Backpack Phone",
            "category": "phone",
            "lost_location": "IIT Madras",
            "lost_at": (now - timedelta(hours=8)).isoformat(),
            "reward_inr": 100.0,
            "declared_contents": "blue umbrella sony xm5 pouch iitm library card",
            "travel_proof_text": "CMRL Metro Ticket IITM",
            "receipt_text": "Wildcraft GST Tax Invoice Paid",
        },
    ).json()
    cross_res = client.post(
        "/api/v1/claims/verify-match",
        json={"lost_post_id": cross_lost["id"], "found_post_id": "found-iitm-backpack-002"},
    ).json()
    assert cross_res["chat_unlocked"] is False

    # 3. Case-insensitive forbidden finder field ("Description") rejected with 422
    cap_forbidden = client.post(
        "/api/v1/items/found",
        data={"found_location": "CMRL Gate", "category": "bag", "Description": "Black laptop bag"},
        files={"exterior_photo": ("bag.jpg", make_test_image_bytes(), "image/jpeg")},
    )
    assert cap_forbidden.status_code == 422

    # 4. Griefer sending a stolen IMEI against clean found-cmrl-iphone-001 MUST NOT poison it
    client.get("/api/v1/items/found")
    grief = client.post(
        "/api/v1/claims/verify-match",
        json={
            "lost_post_id": "lost-cmrl-iphone-001",
            "found_post_id": "found-cmrl-iphone-001",
            "serial_or_imei": "359999000012345",
        },
    ).json()
    assert grief["chat_unlocked"] is False
    clean_phone = [x for x in client.get("/api/v1/items/found").json() if x["id"] == "found-cmrl-iphone-001"][0]
    assert clean_phone["anti_theft_status"] == "clear"

    # 5. Refunded claim expires linked ClaimVerification (chat_unlocked=False, handover_ready=False)
    #    and preserves ISO dates in chat PII masking
    ok_claim = client.post(
        "/api/v1/claims/verify-match",
        json={"lost_post_id": "lost-iitm-backpack-002", "found_post_id": "found-iitm-backpack-002"},
    ).json()
    assert ok_claim["chat_unlocked"] is True
    chat_msg = client.post(
        f"/api/v1/claims/{ok_claim['id']}/chat",
        json={
            "sender_role": "owner",
            "body": "Lost on 2026-12-11 near bay 1-2-3-4-5, call +91 9876543210",
        },
    ).json()
    assert "2026-12-11" in chat_msg["body"]
    assert "1-2-3-4-5" in chat_msg["body"]
    assert "[masked-phone]" in chat_msg["body"]
    assert "9876543210" not in chat_msg["body"]

    client.post("/api/v1/claims/lost-iitm-backpack-002/auto-refund?simulate_expiry=true")
    expired_claims = [c for c in client.get("/api/v1/claims").json() if c["id"] == ok_claim["id"]]
    assert expired_claims[0]["status"] == "expired"
    assert expired_claims[0]["chat_unlocked"] is False
    assert expired_claims[0]["handover_ready"] is False
    assert client.post(
        "/api/v1/claims/lockscreen-challenge",
        json={"lost_post_id": "lost-iitm-backpack-002"},
    ).status_code == 409

    # 6. Gemini API key passed via x-goog-api-key header (never URL) & CEIR fallback not cached
    import httpx

    orig_key = client.app.state.settings.GEMINI_API_KEY
    client.app.state.settings.GEMINI_API_KEY = "AIzaTestSecretHeaderOnly"
    captured_urls: list[str] = []
    captured_headers: list[dict[str, str]] = []
    orig_post = httpx.AsyncClient.post

    async def _inspect_gemini_post(self, url, *args, **kwargs):
        captured_urls.append(str(url))
        captured_headers.append(dict(kwargs.get("headers") or {}))
        raise httpx.ConnectError("Simulated network outage", request=httpx.Request("POST", url))

    httpx.AsyncClient.post = _inspect_gemini_post  # type: ignore[method-assign]
    try:
        client.post(
            "/api/v1/claims/verify-match",
            json={"lost_post_id": "lost-mas-wallet-003", "found_post_id": "found-mas-wallet-003"},
        )
        assert captured_urls and "AIzaTestSecretHeaderOnly" not in captured_urls[0]
        assert captured_headers[0].get("x-goog-api-key") == "AIzaTestSecretHeaderOnly"
        health = client.get("/api/v1/system/health").json()
        assert "AIzaTestSecretHeaderOnly" not in str(health)
    finally:
        httpx.AsyncClient.post = orig_post  # type: ignore[method-assign]
        client.app.state.settings.GEMINI_API_KEY = orig_key
        asyncio_run = __import__("asyncio").run
        asyncio_run(client.app.state.breakers.reset_all())
