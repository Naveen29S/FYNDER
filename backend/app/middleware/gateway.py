from __future__ import annotations

import asyncio
import hmac
import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import parse_qs

import jwt
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.config import Settings
from app.database import open_session
from app.middleware.rate_limiter import SlidingWindowRateLimiter
from app.models import Venue

FORBIDDEN_FOUND_KEYS = frozenset(
    {
        "found_at",
        "created_at",
        "exif_datetime_original",
        "exif_metadata_json",
        "private_exterior_path",
        "private_interior_path",
        "private_serial_hash",
        "private_lockscreen_code",
        "private_id_last4_hash",
        "private_interior_tokens",
        "private_visual_phash",
        "private_smart_tag_id",
        "finder_id",
    }
)


def create_access_token(
    settings: Settings,
    *,
    user_id: str,
    role: str,
    venue_id: str | None = None,
    display_alias: str = "FYNDER User",
    expires_hours: int = 24,
) -> str:
    now = datetime.now(UTC)
    payload = {
        "sub": user_id,
        "role": role,
        "venue_id": venue_id,
        "display_alias": display_alias,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=expires_hours)).timestamp()),
    }
    return jwt.encode(payload, settings.JWT_SIGNING_KEY, algorithm="HS256")


def sanitize_found_payload(obj: Any) -> Any:
    if isinstance(obj, list):
        return [sanitize_found_payload(item) for item in obj]
    if isinstance(obj, dict):
        return {k: sanitize_found_payload(v) for k, v in obj.items() if k not in FORBIDDEN_FOUND_KEYS}
    return obj


def _parse_headers(scope: Scope) -> dict[str, str]:
    return {k.decode("latin1").lower(): v.decode("latin1") for k, v in scope.get("headers", [])}


async def _send_json_error(
    send: Send,
    status: int,
    detail: str,
    error_code: str,
    request_id: str,
    extra_headers: list[tuple[bytes, bytes]] | None = None,
) -> None:
    body = json.dumps(
        {
            "detail": detail,
            "error_code": error_code,
            "request_id": request_id,
        }
    ).encode("utf-8")
    headers = [
        (b"content-type", b"application/json"),
        (b"x-request-id", request_id.encode("latin1")),
        (b"content-length", str(len(body)).encode("latin1")),
    ]
    if extra_headers:
        headers.extend(extra_headers)
    await send({"type": "http.response.start", "status": status, "headers": headers})
    await send({"type": "http.response.body", "body": body})


class GatewayMiddleware:
    def __init__(self, app: ASGIApp, settings: Settings, quota_limiter: SlidingWindowRateLimiter) -> None:
        self.app = app
        self.settings = settings
        self.quota_limiter = quota_limiter

    @staticmethod
    def _lookup_venue_quota_sync(venue_id: str) -> int:
        with open_session() as db:
            venue = db.get(Venue, venue_id)
            if venue is not None:
                return max(1, int(venue.api_quota_rpm))
        return 100

    def _authenticate(self, headers: dict[str, str], path: str) -> tuple[dict[str, Any] | None, str | None]:
        auth_header = headers.get("authorization", "").strip()
        api_key = headers.get("x-api-key", "").strip()

        if auth_header:
            if not auth_header.lower().startswith("bearer "):
                return None, "Invalid Authorization scheme"
            token = auth_header[7:].strip()
            try:
                decoded = jwt.decode(token, self.settings.JWT_SIGNING_KEY, algorithms=["HS256"])
                role = decoded.get("role", "citizen")
                if role not in {"citizen", "venue_staff", "admin"}:
                    return None, "Unsupported role in token"
                return {
                    "id": decoded.get("sub", "usr-unknown"),
                    "role": role,
                    "venue_id": decoded.get("venue_id"),
                    "display_alias": decoded.get("display_alias", "User"),
                    "auth_method": "jwt",
                }, None
            except jwt.PyJWTError as exc:
                return None, f"Invalid bearer token: {exc}"

        if api_key:
            if not hmac.compare_digest(api_key, self.settings.GATEWAY_API_SECRET):
                return None, "Invalid gateway API key"
            role = headers.get("x-role", "citizen").strip()
            if role not in {"citizen", "venue_staff", "admin"}:
                return None, "Unsupported X-Role header"
            return {
                "id": headers.get("x-user-id", "usr-gateway-client"),
                "role": role,
                "venue_id": headers.get("x-venue-id") or None,
                "display_alias": headers.get("x-user-alias", "Gateway Client"),
                "auth_method": "api_key",
            }, None

        # Protected RBAC routes strictly require explicit credentials
        if path.startswith("/api/v1/venue/") or path.startswith("/api/v1/system/cron/"):
            return None, "Authentication required for protected route"

        # Default citizen persona for public/sandbox endpoints when no invalid credentials were supplied
        return {
            "id": headers.get("x-user-id", "usr-citizen-ananya"),
            "role": "citizen",
            "venue_id": None,
            "display_alias": "Citizen User",
            "auth_method": "sandbox_default",
        }, None

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = _parse_headers(scope)
        request_id = headers.get("x-request-id", "").strip() or f"req-{uuid.uuid4().hex[:16]}"
        path: str = scope.get("path", "")

        state = scope.setdefault("state", {})
        state["request_id"] = request_id

        extra_resp_headers: list[tuple[bytes, bytes]] = [(b"x-request-id", request_id.encode("latin1"))]

        if path.startswith("/api/"):
            user, auth_err = self._authenticate(headers, path)
            if auth_err is not None or user is None:
                await _send_json_error(
                    send,
                    status=401,
                    detail=auth_err or "Unauthorized",
                    error_code="unauthorized",
                    request_id=request_id,
                )
                return

            state["user"] = user
            role = user["role"]

            # RBAC enforcement for Venue SaaS and Cron trigger endpoints
            if (path.startswith("/api/v1/venue/") or path.startswith("/api/v1/system/cron/")) and role not in {
                "venue_staff",
                "admin",
            }:
                await _send_json_error(
                    send,
                    status=403,
                    detail=f"Role '{role}' is not authorized to access '{path}'. Requires venue_staff or admin.",
                    error_code="forbidden_role",
                    request_id=request_id,
                )
                return

            # Multi-tenant Venue SaaS RBAC & Per-Venue API Quota check
            if path.startswith("/api/v1/venue/"):
                query_params = parse_qs(scope.get("query_string", b"").decode("latin1"))
                query_venue_id = (query_params.get("venue_id") or [None])[0]
                venue_id = (
                    (query_venue_id.strip() if query_venue_id else None)
                    or headers.get("x-venue-id", "").strip()
                    or user.get("venue_id")
                    or "venue-cmrl-central"
                )
                if role == "venue_staff" and user.get("venue_id") and venue_id != user["venue_id"]:
                    await _send_json_error(
                        send,
                        status=403,
                        detail=f"Tenant isolation: staff for '{user['venue_id']}' cannot access venue '{venue_id}'.",
                        error_code="forbidden_venue_tenant",
                        request_id=request_id,
                    )
                    return

                quota_rpm = await asyncio.to_thread(self._lookup_venue_quota_sync, venue_id)
                allowed, remaining, retry_after = await self.quota_limiter.check(
                    f"venue_quota:{venue_id}",
                    limit=quota_rpm,
                    window_seconds=60,
                )
                extra_resp_headers.extend(
                    [
                        (b"x-venue-quota-limit", str(quota_rpm).encode("latin1")),
                        (b"x-venue-quota-remaining", str(remaining).encode("latin1")),
                    ]
                )
                if not allowed:
                    await _send_json_error(
                        send,
                        status=429,
                        detail=f"Venue SaaS API quota exceeded for '{venue_id}' ({quota_rpm} req/min).",
                        error_code="venue_quota_exceeded",
                        request_id=request_id,
                        extra_headers=extra_resp_headers + [(b"retry-after", str(retry_after).encode("latin1"))],
                    )
                    return

        # Zero-Leakage Sanitizer for /api/v1/items/found responses
        is_found_endpoint = path.startswith("/api/v1/items/found")
        if not is_found_endpoint:
            async def send_with_req_id(message: Message) -> None:
                if message["type"] == "http.response.start":
                    hdrs = [
                        (k, v)
                        for k, v in message.get("headers", [])
                        if k.decode("latin1").lower() != "x-request-id"
                    ]
                    hdrs.extend(extra_resp_headers)
                    message = {**message, "headers": hdrs}
                await send(message)

            await self.app(scope, receive, send_with_req_id)
            return

        # Buffer JSON body on /api/v1/items/found to enforce zero-leakage sanitizer
        start_message: Message | None = None
        body_chunks: list[bytes] = []
        is_json = False

        async def capture_send(message: Message) -> None:
            nonlocal start_message, is_json
            if message["type"] == "http.response.start":
                start_message = message
                for k, v in message.get("headers", []):
                    if k.decode("latin1").lower() == "content-type" and b"application/json" in v.lower():
                        is_json = True
                if not is_json:
                    hdrs = [
                        (k, v)
                        for k, v in message.get("headers", [])
                        if k.decode("latin1").lower() != "x-request-id"
                    ]
                    hdrs.extend(extra_resp_headers)
                    await send({**message, "headers": hdrs})
                return

            if message["type"] == "http.response.body":
                if not is_json:
                    await send(message)
                    return
                body_chunks.append(message.get("body", b""))
                if not message.get("more_body", False):
                    raw_body = b"".join(body_chunks)
                    try:
                        parsed = json.loads(raw_body.decode("utf-8"))
                        sanitized = sanitize_found_payload(parsed)
                        out_bytes = (
                            json.dumps(sanitized).encode("utf-8")
                            if sanitized != parsed
                            else raw_body
                        )
                    except Exception:
                        out_bytes = raw_body
                    assert start_message is not None
                    hdrs = [
                        (k, v)
                        for k, v in start_message.get("headers", [])
                        if k.decode("latin1").lower() not in {"content-length", "x-request-id"}
                    ]
                    hdrs.extend(extra_resp_headers)
                    hdrs.append((b"content-length", str(len(out_bytes)).encode("latin1")))
                    await send({**start_message, "headers": hdrs})
                    await send({"type": "http.response.body", "body": out_bytes, "more_body": False})

        await self.app(scope, receive, capture_send)
