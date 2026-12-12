from __future__ import annotations

import asyncio
import time
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.database import open_session
from app.models import EscrowTx, LockscreenChallenge, utcnow
from app.resilience.circuit_breaker import CircuitBreaker, CircuitBreakerOpenError, CircuitState
from app.resilience.retry import (
    NonRetryableUpstreamError,
    RetryMetricsTracker,
    TransientUpstreamError,
    retry_with_backoff,
)
from app.services.service_registry import ServiceRegistry
from tests.conftest import make_test_image_bytes


def _staff_headers(
    client: TestClient,
    role: str = "venue_staff",
    venue_id: str = "venue-cmrl-central",
) -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/token",
        json={"user_id": f"usr-{role}", "role": role, "venue_id": venue_id, "display_alias": role},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_01_caching_hit_miss_etag_and_invalidation(client: TestClient) -> None:
    # 1. Cold cache -> MISS, Warm cache -> HIT, If-None-Match -> 304
    r1 = client.get("/api/v1/items/found")
    assert r1.status_code == 200
    assert r1.headers["X-Cache"] == "MISS"
    etag = r1.headers["ETag"]

    r2 = client.get("/api/v1/items/found")
    assert r2.status_code == 200
    assert r2.headers["X-Cache"] == "HIT"
    assert r2.headers["ETag"] == etag

    r3 = client.get("/api/v1/items/found", headers={"If-None-Match": etag})
    assert r3.status_code == 304

    # Zero-leakage check inside cached payload
    for item in r2.json():
        assert "found_at" not in item
        assert "created_at" not in item

    # 2. Mutation invalidates cache -> next GET is MISS
    post_resp = client.post(
        "/api/v1/items/found",
        data={"found_location": "Velachery MRTS", "category": "keys"},
        files={"exterior_photo": ("keys.jpg", make_test_image_bytes(), "image/jpeg")},
    )
    assert post_resp.status_code == 201

    r4 = client.get("/api/v1/items/found")
    assert r4.status_code == 200
    assert r4.headers["X-Cache"] == "MISS"

    # 3. Venue Analytics cache MISS -> HIT -> invalidated by rapid intake
    headers = _staff_headers(client, "venue_staff")
    v1 = client.get("/api/v1/venue/analytics?venue_id=venue-cmrl-central", headers=headers)
    assert v1.headers["X-Cache"] == "MISS"
    v2 = client.get("/api/v1/venue/analytics?venue_id=venue-cmrl-central", headers=headers)
    assert v2.headers["X-Cache"] == "HIT"

    client.post(
        "/api/v1/venue/intake",
        headers=headers,
        data={"station_bay": "Gate 1", "category": "bag", "venue_id": "venue-cmrl-central"},
        files={"exterior_photo": ("bag.jpg", make_test_image_bytes(), "image/jpeg")},
    )
    v3 = client.get("/api/v1/venue/analytics?venue_id=venue-cmrl-central", headers=headers)
    assert v3.headers["X-Cache"] == "MISS"


def test_02_rate_limiting_429_and_retry_after_on_claims_and_found(client: TestClient) -> None:
    limiter = client.app.state.rate_limiter
    limiter.reset()

    # 1. Burst POST /api/v1/claims/verify-match past CLAIMS_RATE_LIMIT_RPM (10)
    statuses = []
    headers_seen = None
    for _i in range(12):
        resp = client.post(
            "/api/v1/claims/verify-match",
            headers={"X-User-Id": "usr-burst-claims"},
            json={"lost_post_id": "lost-iitm-backpack-002", "found_post_id": "found-iitm-backpack-002"},
        )
        statuses.append(resp.status_code)
        if resp.status_code == 429:
            headers_seen = resp.headers

    assert statuses[:10] == [200] * 10
    assert 429 in statuses[10:]
    assert headers_seen is not None
    assert int(headers_seen["Retry-After"]) >= 1
    assert headers_seen["X-RateLimit-Limit"] == "10"
    assert headers_seen["X-RateLimit-Remaining"] == "0"

    # 2. Burst POST /api/v1/items/found past general API threshold
    limiter.reset()
    original_rpm = client.app.state.settings.RATE_LIMIT_RPM
    client.app.state.settings.RATE_LIMIT_RPM = 4
    try:
        found_statuses = []
        img = make_test_image_bytes()
        for _ in range(6):
            r = client.post(
                "/api/v1/items/found",
                headers={"X-User-Id": "usr-burst-found"},
                data={"found_location": "Egmore Station", "category": "other"},
                files={"exterior_photo": ("item.jpg", img, "image/jpeg")},
            )
            found_statuses.append(r.status_code)
            if r.status_code == 429:
                assert int(r.headers["Retry-After"]) >= 1
        assert found_statuses[:4] == [201] * 4
        assert 429 in found_statuses[4:]
    finally:
        client.app.state.settings.RATE_LIMIT_RPM = original_rpm
        limiter.reset()


def test_03_api_gateway_rbac_quotas_and_request_id(client: TestClient) -> None:
    # Request-ID propagated from client or generated automatically
    resp = client.get("/api/v1/items/found", headers={"X-Request-ID": "trace-custom-123"})
    assert resp.headers["X-Request-ID"] == "trace-custom-123"

    # Unauthenticated protected route -> 401
    unauth = client.get("/api/v1/venue/analytics")
    assert unauth.status_code == 401
    assert "X-Request-ID" in unauth.headers

    # Invalid JWT -> 401
    bad_jwt = client.get("/api/v1/items/found", headers={"Authorization": "Bearer invalid.jwt.token"})
    assert bad_jwt.status_code == 401

    # Citizen role rejected on Venue SaaS & Cron -> 403
    cit_headers = _staff_headers(client, role="citizen", venue_id="")
    forbidden_venue = client.get("/api/v1/venue/analytics", headers=cit_headers)
    assert forbidden_venue.status_code == 403
    forbidden_cron = client.post("/api/v1/system/cron/run", headers=cit_headers)
    assert forbidden_cron.status_code == 403

    # Venue SaaS per-tenant quota check -> 429 when venue quota exceeded
    staff_headers = _staff_headers(client, role="venue_staff", venue_id="venue-express-ave")
    client.app.state.quota_limiter.reset()
    # Temporarily set Express Avenue quota to 2 rpm in DB
    with open_session() as db:
        from app.models import Venue

        venue = db.get(Venue, "venue-express-ave")
        assert venue is not None
        orig_quota = venue.api_quota_rpm
        venue.api_quota_rpm = 2
        db.commit()

    try:
        q_statuses = [
            client.get("/api/v1/venue/analytics?venue_id=venue-express-ave", headers=staff_headers).status_code
            for _ in range(3)
        ]
        assert q_statuses == [200, 200, 429]
    finally:
        with open_session() as db:
            from app.models import Venue

            venue = db.get(Venue, "venue-express-ave")
            if venue is not None:
                venue.api_quota_rpm = orig_quota
                db.commit()
        client.app.state.quota_limiter.reset()


def test_03b_load_balancing_health_probes_200_and_503(client: TestClient) -> None:
    from app.database import get_db

    assert client.get("/health/live").status_code == 200
    assert client.get("/health/ready").status_code == 200

    class BrokenSession:
        def execute(self, *_args, **_kwargs):
            raise RuntimeError("Simulated DB connection drop")

    def _broken_db():
        yield BrokenSession()

    client.app.dependency_overrides[get_db] = _broken_db
    try:
        unready = client.get("/health/ready")
        assert unready.status_code == 503
        assert unready.json()["status"] == "unready"
    finally:
        client.app.dependency_overrides.clear()


def test_04_timeout_middleware_504(client: TestClient) -> None:
    @client.app.get("/api/v1/system/_test-slow")
    async def slow_endpoint() -> dict[str, str]:
        await asyncio.sleep(0.3)
        return {"ok": "never"}

    resp = client.get("/api/v1/system/_test-slow", headers={"X-Request-Timeout": "0.05"})
    assert resp.status_code == 504
    assert resp.json()["error_code"] == "gateway_timeout"
    assert "X-Request-ID" in resp.headers


def test_05_retries_and_full_jitter_exponential_backoff() -> None:
    async def _run() -> None:
        tracker = RetryMetricsTracker()
        calls = 0
        recorded_sleeps: list[float] = []

        async def _fake_sleep(delay: float) -> None:
            recorded_sleeps.append(delay)

        async def _flaky_call() -> str:
            nonlocal calls
            calls += 1
            if calls < 3:
                raise TransientUpstreamError("Upstream 503", status_code=503)
            return "recovered-200"

        res = await retry_with_backoff(
            _flaky_call,
            max_attempts=3,
            base_delay=0.5,
            max_delay=4.0,
            sleep_fn=_fake_sleep,
            tracker=tracker,
        )
        assert res == "recovered-200"
        assert calls == 3
        assert len(recorded_sleeps) == 2
        # Full jitter bounds: attempt 0 -> [0, 0.5], attempt 1 -> [0, 1.0]
        assert 0.0 <= recorded_sleeps[0] <= 0.5
        assert 0.0 <= recorded_sleeps[1] <= 1.0

        # Non-retryable 400 must NOT retry
        non_retry_calls = 0

        async def _bad_request() -> str:
            nonlocal non_retry_calls
            non_retry_calls += 1
            raise NonRetryableUpstreamError("Bad Request 400", status_code=400)

        with pytest.raises(NonRetryableUpstreamError):
            await retry_with_backoff(_bad_request, max_attempts=3, sleep_fn=_fake_sleep, tracker=tracker)
        assert non_retry_calls == 1

    asyncio.run(_run())


def test_06_circuit_breaker_closed_open_half_open_and_api_fallback(client: TestClient) -> None:
    async def _run_unit() -> None:
        fake_now = [100.0]
        cb = CircuitBreaker(
            name="test_gemini",
            failure_threshold=3,
            recovery_timeout=10.0,
            clock_fn=lambda: fake_now[0],
        )

        async def _fail() -> str:
            raise TransientUpstreamError("503", 503)

        async def _succeed() -> str:
            return "ok"

        for _ in range(3):
            with pytest.raises(TransientUpstreamError):
                await cb.call(_fail)

        assert await cb.current_state() == CircuitState.OPEN
        # Fails fast without invoking primary
        with pytest.raises(CircuitBreakerOpenError):
            await cb.call(_succeed)

        # Advance past recovery_timeout -> HALF_OPEN -> probe succeeds -> CLOSED
        fake_now[0] += 11.0
        assert await cb.current_state() == CircuitState.HALF_OPEN
        assert await cb.call(_succeed) == "ok"
        assert await cb.current_state() == CircuitState.CLOSED

    asyncio.run(_run_unit())

    # Integration check: simulate upstream failure on /verify-match -> trips breaker -> fallback executes cleanly
    breakers = client.app.state.breakers
    asyncio.run(breakers.reset_all())
    for _ in range(3):
        resp = client.post(
            "/api/v1/claims/verify-match",
            json={
                "lost_post_id": "lost-iitm-backpack-002",
                "found_post_id": "found-iitm-backpack-002",
                "simulate_upstream_failure": True,
            },
        )
        assert resp.status_code == 200
        assert resp.json()["execution_mode"] == "sandbox_fallback"

    assert breakers.get("gemini_vision").snapshot()["state"] == "OPEN"
    asyncio.run(breakers.reset_all())


def test_07_service_discovery_registration_heartbeat_and_expiry(client: TestClient) -> None:
    async def _run() -> None:
        fake_clock = [1000.0]
        reg = ServiceRegistry(default_ttl_seconds=10, clock_fn=lambda: fake_clock[0])
        await reg.register("ai-worker", "worker-1", host="10.0.0.2", port=8001, ttl_seconds=10)
        await reg.register("api-node", "api-1", host="10.0.0.1", port=8000, ttl_seconds=10)

        healthy = await reg.query()
        assert len(healthy) == 2

        # Advance 6s, renew heartbeat only on worker-1
        fake_clock[0] += 6.0
        await reg.heartbeat("ai-worker", "worker-1", ttl_seconds=10)

        # Advance another 6s (t=1012): api-1 expired (1010 < 1012), worker-1 alive (1016 > 1012)
        fake_clock[0] += 6.0
        remaining = await reg.query()
        assert [inst["instance_id"] for inst in remaining] == ["worker-1"]

    asyncio.run(_run())

    # Live HTTP endpoint returns currently registered api-node instance
    svc_resp = client.get("/api/v1/system/services")
    assert svc_resp.status_code == 200
    assert svc_resp.json()["count"] >= 1


def test_08_message_queue_worker_execution_and_dlq(client: TestClient) -> None:
    # 1. Found upload enqueues security.anti_theft_scan and inline worker completes it
    created = client.post(
        "/api/v1/items/found",
        data={"found_location": "Guindy Metro", "category": "phone"},
        files={"exterior_photo": ("p.jpg", make_test_image_bytes(), "image/jpeg")},
    )
    assert created.status_code == 201
    job_id = created.json()["anti_theft_job_id"]
    assert job_id is not None

    # Poll briefly for inline worker completion
    final_status = None
    for _ in range(30):
        jr = client.get(f"/api/v1/jobs/{job_id}")
        assert jr.status_code == 200
        final_status = jr.json()["status"]
        if final_status == "completed":
            break
        time.sleep(0.05)
    assert final_status == "completed"

    # 2. Failing job exhausts max_attempts and routes to Dead-Letter Queue
    async def _enqueue_fail() -> str:
        queue = client.app.state.queue
        with open_session() as db:
            return await queue.enqueue(
                db,
                "ai.deep_forensics",
                {"force_fail": True},
                max_attempts=2,
            )

    dlq_job_id = asyncio.run(_enqueue_fail())
    dlq_status = None
    for _ in range(40):
        jr = client.get(f"/api/v1/jobs/{dlq_job_id}")
        assert jr.status_code == 200
        dlq_status = jr.json()["status"]
        if dlq_status == "dead_letter":
            break
        time.sleep(0.05)

    assert dlq_status == "dead_letter"
    res = client.get("/api/v1/system/resilience")
    assert res.status_code == 200
    assert res.json()["queue"]["dlq_depth"] >= 1


def test_09_cron_job_14_day_auto_refund_sweep_and_otp_prune(client: TestClient) -> None:
    now = utcnow()
    # Backdate an escrow expiration + lockscreen challenge to simulate 14-day expiry
    with open_session() as db:
        escrow = db.query(EscrowTx).filter(EscrowTx.lost_post_id == "lost-cmrl-iphone-001").first()
        assert escrow is not None
        escrow.expires_at = now - timedelta(minutes=5)
        db.add(
            LockscreenChallenge(
                id="lck-expired-test",
                lost_post_id="lost-cmrl-iphone-001",
                owner_id="usr-citizen-ananya",
                otp_code="FYN-9999",
                status="pending",
                expires_at=now - timedelta(minutes=1),
                created_at=now - timedelta(minutes=20),
            )
        )
        db.commit()

    admin_headers = _staff_headers(client, role="admin", venue_id="")
    cron_resp = client.post("/api/v1/system/cron/run", headers=admin_headers)
    assert cron_resp.status_code == 200
    summary = cron_resp.json()["summary"]
    assert summary["auto_refunded_count"] >= 1
    assert summary["expired_otps_pruned"] >= 1

    escrow_after = client.get("/api/v1/claims/lost-cmrl-iphone-001/escrow")
    assert escrow_after.status_code == 200
    assert escrow_after.json()["status"] == "refunded"
    assert escrow_after.json()["auto_expired"] is True


def test_10_websocket_chat_gating_live_messaging_and_qr_alerts(client: TestClient) -> None:
    # 1. Create rejected claim -> chat_unlocked=False -> WebSocket must reject connection
    now = utcnow()
    rejected = client.post(
        "/api/v1/items/found",
        data={
            "found_location": "Tambaram",
            "category": "bag",
            "found_at": (now - timedelta(days=5)).isoformat(),
        },
        files={"exterior_photo": ("bag.jpg", make_test_image_bytes(), "image/jpeg")},
    )
    bad_claim = client.post(
        "/api/v1/claims/verify-match",
        json={"lost_post_id": "lost-iitm-backpack-002", "found_post_id": rejected.json()["id"]},
    )
    bad_claim_id = bad_claim.json()["id"]
    assert bad_claim.json()["chat_unlocked"] is False

    with pytest.raises(WebSocketDisconnect), client.websocket_connect(f"/api/v1/ws/claims/{bad_claim_id}"):
        pass

    # 2. Verify valid claim -> WebSocket unlocks bidirectional masked chat
    ok_claim = client.post(
        "/api/v1/claims/verify-match",
        json={"lost_post_id": "lost-iitm-backpack-002", "found_post_id": "found-iitm-backpack-002"},
    )
    ok_claim_id = ok_claim.json()["id"]
    assert ok_claim.json()["chat_unlocked"] is True

    def _recv_chat_message(ws) -> dict:
        for _ in range(5):
            msg = ws.receive_json()
            if msg.get("type") == "chat_message":
                return msg
        raise AssertionError("Did not receive chat_message over WebSocket")

    with client.websocket_connect(f"/api/v1/ws/claims/{ok_claim_id}") as ws_owner:
        hello = ws_owner.receive_json()
        assert hello["type"] == "chat_unlocked"
        with client.websocket_connect(f"/api/v1/ws/claims/{ok_claim_id}") as ws_finder:
            _ = ws_finder.receive_json()
            ws_owner.send_json(
                {
                    "sender_role": "owner",
                    "sender_alias": "Karthik M.",
                    "body": "Meet at IITM Gajendra Circle, call 9876543210",
                }
            )
            msg_for_owner = _recv_chat_message(ws_owner)
            msg_for_finder = _recv_chat_message(ws_finder)
            assert msg_for_finder["type"] == "chat_message"
            assert "[masked-phone]" in msg_for_finder["body"]
            assert msg_for_owner["body"] == msg_for_finder["body"]

    # 3. Smart QR scan pushes live alert over alerts WebSocket
    with client.websocket_connect("/api/v1/ws/alerts/global") as ws_alerts:
        sub_msg = ws_alerts.receive_json()
        assert sub_msg["type"] == "subscribed"
        scan_resp = client.get("/api/v1/tags/scan/FYN-TAG-CMRL01?location=Guindy%20Platform%202")
        assert scan_resp.status_code == 200
        alert = None
        for _ in range(5):
            evt = ws_alerts.receive_json()
            if evt.get("type") == "smart_tag_scanned":
                alert = evt
                break
        assert alert is not None
        assert alert["tag_id"] == "FYN-TAG-CMRL01"


def test_11_system_health_and_resilience_observability(client: TestClient) -> None:
    health = client.get("/api/v1/system/health")
    assert health.status_code == 200
    h = health.json()
    assert "circuit_breakers" in h
    assert set(h["circuit_breakers"].keys()) >= {"gemini_vision", "polygon_rpc", "ceir_api"}

    res = client.get("/api/v1/system/resilience")
    assert res.status_code == 200
    r = res.json()
    assert "cache" in r
    assert "rate_limiter" in r
    assert "retries" in r
    assert "queue" in r
    assert "cron" in r


def test_12_hardening_ip_ratelimit_tenant_isolation_202_jobs_and_breaker_cleanliness(client: TestClient) -> None:
    from datetime import UTC, datetime

    # 1. Sandbox web3 posts do NOT poison polygon_rpc circuit breaker
    for i in range(4):
        resp = client.post(
            "/api/v1/items/lost",
            json={
                "title": f"Sandbox Web3 Item {i}",
                "category": "bag",
                "lost_location": "CMRL Central",
                "lost_at": datetime.now(UTC).isoformat(),
                "reward_inr": 500.0,
                "escrow_mode": "web3",
            },
        )
        assert resp.status_code == 201
    poly = client.app.state.breakers.get("polygon_rpc").snapshot()
    assert poly["state"] == "CLOSED"
    assert poly["total_failures"] == 0

    # 2. Rotating X-User-Id header cannot bypass per-IP CLAIMS_RATE_LIMIT_RPM
    limiter = client.app.state.rate_limiter
    limiter.reset()
    burst_codes = [
        client.post(
            "/api/v1/claims/verify-match",
            headers={"X-User-Id": f"spoof-{i}"},
            json={"lost_post_id": "lost-iitm-backpack-002", "found_post_id": "found-iitm-backpack-002"},
        ).status_code
        for i in range(12)
    ]
    assert burst_codes[:10] == [200] * 10
    assert 429 in burst_codes[10:]
    limiter.reset()

    # 3. Multi-tenant Venue SaaS RBAC isolates venue_staff to own venue, allows admin
    ea_headers = _staff_headers(client, role="venue_staff", venue_id="venue-express-ave")
    assert (
        client.get("/api/v1/venue/analytics?venue_id=venue-cmrl-central", headers=ea_headers).status_code
        == 403
    )
    assert client.get("/api/v1/venue/analytics?venue_id=venue-express-ave", headers=ea_headers).status_code == 200
    admin_headers = _staff_headers(client, role="admin", venue_id="")
    assert client.get("/api/v1/venue/analytics?venue_id=venue-cmrl-central", headers=admin_headers).status_code == 200

    # 4. Cache invalidation on verify-match & venue monthly_recovered_count update on handover
    r_warm = client.get("/api/v1/items/found")
    assert r_warm.status_code == 200
    assert client.get("/api/v1/items/found").headers["X-Cache"] == "HIT"

    cmrl_before = client.get("/api/v1/venue/analytics?venue_id=venue-cmrl-central", headers=admin_headers).json()
    claim = client.post(
        "/api/v1/claims/verify-match",
        json={
            "lost_post_id": "lost-cmrl-iphone-001",
            "found_post_id": "found-cmrl-iphone-001",
            "smart_tag_id": "FYN-TAG-CMRL01",
        },
    ).json()
    assert claim["chat_unlocked"] is True

    r_after_verify = client.get("/api/v1/items/found")
    assert r_after_verify.headers["X-Cache"] == "MISS"
    iphone_status = [x["status"] for x in r_after_verify.json() if x["id"] == "found-cmrl-iphone-001"][0]
    assert iphone_status == "in_claim"

    ho = client.post(
        f"/api/v1/claims/{claim['id']}/handover",
        json={"owner_qr_token": claim["handover_token"], "finder_qr_confirmed": True},
    )
    assert ho.status_code == 200
    cmrl_after = client.get("/api/v1/venue/analytics?venue_id=venue-cmrl-central", headers=admin_headers).json()
    assert cmrl_after["monthly_recovered_count"] == cmrl_before["monthly_recovered_count"] + 1

    # 5. Direct 202 Accepted job enqueue endpoint completes via worker
    accepted = client.post(
        "/api/v1/jobs",
        json={"job_type": "ai.deep_forensics", "payload": {"claim_id": claim["id"]}},
    )
    assert accepted.status_code == 202
    job_id = accepted.json()["job_id"]
    final_status = None
    for _ in range(30):
        jr = client.get(f"/api/v1/jobs/{job_id}")
        final_status = jr.json()["status"]
        if final_status == "completed":
            break
        time.sleep(0.05)
    assert final_status == "completed"

    # 6. WebSocket rapid multi-message + malformed JSON resilience
    with client.websocket_connect(f"/api/v1/ws/claims/{claim['id']}") as ws:
        _ = ws.receive_json()
        ws.send_text("{not-valid-json")
        err_msg = ws.receive_json()
        assert err_msg["type"] == "error"
        for idx in range(5):
            ws.send_json({"sender_role": "owner", "sender_alias": "Ananya", "body": f"Burst msg {idx}"})
        ids = set()
        for _ in range(5):
            m = ws.receive_json()
            if m.get("type") == "chat_message":
                ids.add(m["id"])
        assert len(ids) == 5

    # 7. ServiceRegistry with simulated Redis returning empty keys does not leak stale memory
    async def _check_empty_redis_registry() -> None:
        reg = ServiceRegistry()

        class EmptyScanRedis:
            async def scan_iter(self, match: str):
                if False:
                    yield match

        await reg.register("api-node", "stale-local-1", ttl_seconds=60)
        reg._redis = EmptyScanRedis()  # type: ignore[assignment]
        assert await reg.query() == []

    asyncio.run(_check_empty_redis_registry())

    # 8. WebSocket masks international phone (+91 ...) and receives handover_completed broadcast
    ho_claim = client.post(
        "/api/v1/claims/verify-match",
        json={
            "lost_post_id": "lost-mas-wallet-003",
            "found_post_id": "found-mas-wallet-003",
            "id_last4": "4821",
            "digilocker_verified": True,
        },
    ).json()
    assert ho_claim["chat_unlocked"] is True
    with client.websocket_connect(f"/api/v1/ws/claims/{ho_claim['id']}") as ws_ho:
        _ = ws_ho.receive_json()
        ws_ho.send_json(
            {
                "sender_role": "owner",
                "sender_alias": "Ananya R.",
                "body": "Call +91 9876543210 or email ananya@example.com",
            }
        )
        chat_evt = ws_ho.receive_json()
        assert chat_evt["type"] == "chat_message"
        assert "+91" not in chat_evt["body"]
        assert "9876543210" not in chat_evt["body"]
        assert "[masked-phone]" in chat_evt["body"]
        assert "[masked-email]" in chat_evt["body"]

        ho_resp = client.post(
            f"/api/v1/claims/{ho_claim['id']}/handover",
            json={"owner_qr_token": ho_claim["handover_token"], "finder_qr_confirmed": True},
        )
        assert ho_resp.status_code == 200
        ho_evt = None
        for _ in range(5):
            evt = ws_ho.receive_json()
            if evt.get("type") == "handover_completed":
                ho_evt = evt
                break
        assert ho_evt is not None
        assert ho_evt["status"] == "released"
        assert ho_evt["finder_share_inr"] == 850.0
        assert ho_evt["platform_fee_inr"] == 150.0

    # 9. CircuitBreaker HALF_OPEN probe cancellation releases probe lock cleanly
    async def _check_half_open_cancellation() -> None:
        fake_now = [100.0]
        cb = CircuitBreaker(
            name="cancel_probe",
            failure_threshold=1,
            recovery_timeout=5.0,
            clock_fn=lambda: fake_now[0],
        )

        async def _boom() -> str:
            raise TransientUpstreamError("503", 503)

        with pytest.raises(TransientUpstreamError):
            await cb.call(_boom)
        assert await cb.current_state() == CircuitState.OPEN

        fake_now[0] += 6.0
        assert await cb.current_state() == CircuitState.HALF_OPEN

        async def _slow_cancel() -> str:
            await asyncio.sleep(5.0)
            return "never"

        task = asyncio.create_task(cb.call(_slow_cancel))
        await asyncio.sleep(0.02)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

        async def _recover() -> str:
            return "recovered"

        assert await cb.call(_recover) == "recovered"
        assert await cb.current_state() == CircuitState.CLOSED

    asyncio.run(_check_half_open_cancellation())

    # 10. Weak ETag (W/"...") returns 304 and venue analytics cache invalidates on found upload
    r_items = client.get("/api/v1/items/found")
    etag = r_items.headers["ETag"]
    assert client.get("/api/v1/items/found", headers={"If-None-Match": f"W/{etag}"}).status_code == 304

    v_warm = client.get("/api/v1/venue/analytics?venue_id=venue-cmrl-central", headers=admin_headers)
    assert v_warm.status_code == 200
    v_hit = client.get("/api/v1/venue/analytics?venue_id=venue-cmrl-central", headers=admin_headers)
    assert v_hit.headers["X-Cache"] == "HIT"
    client.post(
        "/api/v1/items/found",
        data={"found_location": "CMRL Washermanpet", "category": "watch", "venue_id": "venue-cmrl-central"},
        files={"exterior_photo": ("w.jpg", make_test_image_bytes(), "image/jpeg")},
    )
    v_after = client.get("/api/v1/venue/analytics?venue_id=venue-cmrl-central", headers=admin_headers)
    assert v_after.headers["X-Cache"] == "MISS"


def test_13_redis_backends_proxy_spoof_and_escrow_breaker_guards(client: TestClient) -> None:
    import asyncio
    import fnmatch
    import json
    from collections import defaultdict, deque

    from app.middleware.rate_limiter import SlidingWindowRateLimiter, _resolve_client_ip
    from app.services.cache_service import CacheService
    from app.services.escrow_service import EscrowService
    from app.services.message_queue import MessageQueue
    from app.services.ws_hub import WebSocketHub

    # Faithful in-memory async Redis simulator exercising all Redis client paths
    class SimRedisPipeline:
        def __init__(self, redis_sim: SimRedis) -> None:
            self.redis = redis_sim
            self.ops: list = []

        def zremrangebyscore(self, key: str, min_s: float, max_s: float):
            self.ops.append(("zremrangebyscore", key, min_s, max_s))
            return self

        def zadd(self, key: str, mapping: dict[str, float]):
            self.ops.append(("zadd", key, mapping))
            return self

        def zcard(self, key: str):
            self.ops.append(("zcard", key))
            return self

        def expire(self, key: str, seconds: int):
            self.ops.append(("expire", key, seconds))
            return self

        async def execute(self):
            out = []
            for op in self.ops:
                kind = op[0]
                if kind == "zremrangebyscore":
                    _, key, mn, mx = op
                    z = self.redis.zsets[key]
                    removed = [m for m, s in z.items() if mn <= s <= mx]
                    for m in removed:
                        del z[m]
                    out.append(len(removed))
                elif kind == "zadd":
                    _, key, mapping = op
                    self.redis.zsets[key].update(mapping)
                    out.append(len(mapping))
                elif kind == "zcard":
                    _, key = op
                    out.append(len(self.redis.zsets[key]))
                elif kind == "expire":
                    _, key, sec = op
                    self.redis.ttls[key] = time.monotonic() + sec
                    out.append(True)
            return out

    class SimPubSub:
        def __init__(self, redis_sim: SimRedis) -> None:
            self.redis = redis_sim
            self.q: asyncio.Queue = asyncio.Queue()
            self.closed = False

        async def subscribe(self, channel: str) -> None:
            self.redis.channels[channel].append(self.q)

        async def unsubscribe(self, _channel: str) -> None:
            return None

        async def aclose(self) -> None:
            self.closed = True

        async def listen(self):
            while not self.closed:
                item = await self.q.get()
                yield item

    class SimRedis:
        def __init__(self) -> None:
            self.kv: dict[str, str] = {}
            self.ttls: dict[str, float] = {}
            self.lists: dict[str, deque[str]] = defaultdict(deque)
            self.zsets: dict[str, dict[str, float]] = defaultdict(dict)
            self.channels: dict[str, list[asyncio.Queue]] = defaultdict(list)

        async def ping(self) -> bool:
            return True

        async def aclose(self) -> None:
            return None

        def _prune(self, key: str) -> None:
            exp = self.ttls.get(key)
            if exp is not None and exp <= time.monotonic():
                self.kv.pop(key, None)
                self.zsets.pop(key, None)
                self.ttls.pop(key, None)

        async def get(self, key: str) -> str | None:
            self._prune(key)
            return self.kv.get(key)

        async def set(self, key: str, value: str, ex: int | None = None) -> bool:
            self.kv[key] = value
            if ex is not None:
                self.ttls[key] = time.monotonic() + ex
            return True

        async def ttl(self, key: str) -> int:
            self._prune(key)
            if key not in self.kv and key not in self.zsets:
                return -2
            exp = self.ttls.get(key)
            if exp is None:
                return -1
            return max(0, int(exp - time.monotonic()))

        async def delete(self, *keys: str) -> int:
            cnt = 0
            for k in keys:
                if k in self.kv or k in self.zsets:
                    cnt += 1
                self.kv.pop(k, None)
                self.zsets.pop(k, None)
                self.ttls.pop(k, None)
            return cnt

        async def scan_iter(self, match: str = "*"):
            for k in list(self.kv.keys()):
                self._prune(k)
                if k in self.kv and fnmatch.fnmatch(k, match):
                    yield k

        def pipeline(self) -> SimRedisPipeline:
            return SimRedisPipeline(self)

        async def zrange(self, key: str, start: int, end: int, withscores: bool = False):
            items = sorted(self.zsets[key].items(), key=lambda kv: kv[1])
            sliced = items[start:] if end == -1 else items[start : end + 1]
            return sliced if withscores else [m for m, _ in sliced]

        async def zrem(self, key: str, *members: str) -> int:
            removed = 0
            for m in members:
                if m in self.zsets[key]:
                    del self.zsets[key][m]
                    removed += 1
            return removed

        async def rpush(self, key: str, value: str) -> int:
            self.lists[key].append(value)
            return len(self.lists[key])

        async def lpop(self, key: str) -> str | None:
            return self.lists[key].popleft() if self.lists[key] else None

        async def blpop(self, key: str, timeout: int = 1):
            val = await self.lpop(key)
            return (key, val) if val is not None else None

        async def llen(self, key: str) -> int:
            return len(self.lists[key])

        async def publish(self, channel: str, payload: str) -> int:
            for q in self.channels[channel]:
                await q.put({"type": "message", "data": payload})
            return len(self.channels[channel])

        def pubsub(self) -> SimPubSub:
            return SimPubSub(self)

    async def _run_redis_paths() -> None:
        sim = SimRedis()

        # 1. CacheService Redis path: set -> get -> invalidate_prefix
        cache = CacheService()
        cache._redis = sim  # type: ignore[assignment]
        assert cache.backend_name == "redis"
        await cache.set("fynder:items:found:public:abc", [{"id": "f1"}], ttl_seconds=30)
        hit = await cache.get("fynder:items:found:public:abc")
        assert hit.hit and hit.backend == "redis" and hit.value == [{"id": "f1"}]
        assert await cache.invalidate_prefix("fynder:items:found:public:") == 1
        assert not (await cache.get("fynder:items:found:public:abc")).hit

        # 2. SlidingWindowRateLimiter Redis path: enforces limit + returns accurate retry_after
        rl = SlidingWindowRateLimiter(client.app.state.settings)
        rl._redis = sim  # type: ignore[assignment]
        assert (await rl.check("claims:ip:10.0.0.1", limit=2, window_seconds=60))[0] is True
        assert (await rl.check("claims:ip:10.0.0.1", limit=2, window_seconds=60))[0] is True
        blocked, rem, retry_after = await rl.check("claims:ip:10.0.0.1", limit=2, window_seconds=60)
        assert blocked is False and rem == 0 and 1 <= retry_after <= 61

        # 3. MessageQueue Redis path: push -> depth -> dequeue -> push_dlq
        mq = MessageQueue()
        mq._redis = sim  # type: ignore[assignment]
        assert mq.backend_name == "redis"
        with open_session() as db:
            jid = await mq.enqueue(db, "ai.deep_forensics", {"claim_id": "clm-r1"})
        assert await mq.depth() == 1
        env = await mq.dequeue(timeout=0.05)
        assert env is not None and env["job_id"] == jid
        await mq.push_dlq(env, "sim-err")
        assert await mq.dlq_depth() == 1

        # 4. ServiceRegistry Redis path: register -> heartbeat -> query
        reg = ServiceRegistry(default_ttl_seconds=10)
        reg._redis = sim  # type: ignore[assignment]
        await reg.register("api-node", "redis-node-1", host="10.0.1.5", port=8000, ttl_seconds=10)
        await reg.heartbeat("api-node", "redis-node-1", ttl_seconds=15)
        found_svcs = await reg.query("api-node")
        assert len(found_svcs) == 1 and found_svcs[0]["instance_id"] == "redis-node-1"

        # 5. WebSocketHub Redis Pub/Sub path
        hub = WebSocketHub()
        hub._redis = sim  # type: ignore[assignment]
        hub._sub_redis = sim  # type: ignore[assignment]
        delivered: list[dict] = []

        class FakeWS:
            async def accept(self):
                return None

            async def send_json(self, data: dict):
                delivered.append(data)

        fake_ws = FakeWS()
        await hub.connect("claim:c1", fake_ws)  # type: ignore[arg-type]
        hub._sub_task = asyncio.create_task(hub._listen_pubsub())
        await asyncio.sleep(0.02)
        await hub.broadcast("claim:c1", {"type": "chat_message", "body": "redis-hello"})
        await asyncio.sleep(0.05)
        await hub.stop()
        assert delivered and json.loads(json.dumps(delivered[0]))["body"] == "redis-hello"

    asyncio.run(_run_redis_paths())

    # 6. Untrusted public peer IP cannot spoof X-Real-IP / X-Forwarded-For
    for peer_ip in ("8.8.8.8", "203.0.113.55"):
        untrusted_scope = {
            "client": (peer_ip, 50000),
            "headers": [(b"x-real-ip", b"1.2.3.4"), (b"x-forwarded-for", b"5.6.7.8")],
        }
        assert _resolve_client_ip(untrusted_scope, {"x-real-ip": "1.2.3.4", "x-forwarded-for": "5.6.7.8"}) == peer_ip
    trusted_nginx_scope = {"client": ("172.18.0.5", 50000), "headers": []}
    assert _resolve_client_ip(trusted_nginx_scope, {"x-real-ip": "198.51.100.9"}) == "198.51.100.9"

    # 7. NonRetryableUpstreamError does not poison CircuitBreaker, and CEIR fallback is not cached
    async def _check_non_retryable_cb() -> None:
        cb = CircuitBreaker(name="non_trip", failure_threshold=1, recovery_timeout=10.0)

        async def _client_400() -> str:
            raise NonRetryableUpstreamError("Bad Request 400", status_code=400)

        with pytest.raises(NonRetryableUpstreamError):
            await cb.call(_client_400)
        assert await cb.current_state() == CircuitState.CLOSED
        assert cb.snapshot()["total_failures"] == 0

        # Ensure Decimal _inr_to_wei has exact integer precision for large values
        esc_svc: EscrowService = client.app.state.escrow_service
        assert esc_svc._inr_to_wei(650.0) == 10 * (10**18)

        # Ensure check_ceir_status fallback is NOT cached for 15m when CEIR_API_URL fails
        import httpx

        ai_svc = client.app.state.ai_service
        orig_ceir_url = client.app.state.settings.CEIR_API_URL
        orig_post = httpx.AsyncClient.post
        client.app.state.settings.CEIR_API_URL = "https://ceir.example.invalid/check"

        async def _fail_ceir(self, url, *args, **kwargs):
            raise httpx.ConnectError("CEIR down", request=httpx.Request("POST", url))

        httpx.AsyncClient.post = _fail_ceir  # type: ignore[method-assign]
        try:
            _, meta1 = await ai_svc.check_ceir_status("357777000011111")
            assert meta1["circuit_breaker"]["fallback_used"] is True
            assert meta1["cache"] == "MISS"
            _, meta2 = await ai_svc.check_ceir_status("357777000011111")
            assert meta2["cache"] == "MISS"
        finally:
            httpx.AsyncClient.post = orig_post  # type: ignore[method-assign]
            client.app.state.settings.CEIR_API_URL = orig_ceir_url
            await client.app.state.breakers.reset_all()

    asyncio.run(_check_non_retryable_cb())
