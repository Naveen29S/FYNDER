from __future__ import annotations

import asyncio
import ipaddress
import json
import logging
import time
import uuid
from collections import defaultdict, deque
from typing import Any

import redis.asyncio as aioredis
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.config import Settings

logger = logging.getLogger("fynder.ratelimit")


class SlidingWindowRateLimiter:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._redis: aioredis.Redis | None = None
        self._windows: dict[str, deque[float]] = defaultdict(deque)
        self._lock = asyncio.Lock()
        self.total_checked = 0
        self.total_blocked = 0

    async def connect(self) -> None:
        if not self.settings.redis_configured:
            return
        try:
            client = aioredis.from_url(
                self.settings.REDIS_URL,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=1.5,
                socket_timeout=1.5,
            )
            await client.ping()
            self._redis = client
        except Exception as exc:
            logger.warning("Redis unavailable for RateLimiter (%s); using in-memory sliding window", exc)
            self._redis = None

    async def close(self) -> None:
        if self._redis is not None:
            await self._redis.aclose()
            self._redis = None

    def reset(self) -> None:
        self._windows.clear()
        self.total_checked = 0
        self.total_blocked = 0

    async def check(self, key: str, limit: int, window_seconds: int = 60) -> tuple[bool, int, int]:
        """Returns (allowed, remaining, retry_after_seconds)."""
        self.total_checked += 1
        now = time.time()
        window_start = now - window_seconds

        if self._redis is not None:
            try:
                redis_key = f"fynder:rl:{key}"
                member = f"{now}:{uuid.uuid4().hex[:8]}"
                pipe = self._redis.pipeline()
                pipe.zremrangebyscore(redis_key, 0, window_start)
                pipe.zadd(redis_key, {member: now})
                pipe.zcard(redis_key)
                pipe.expire(redis_key, window_seconds + 2)
                results = await pipe.execute()
                count = int(results[2])
                if count > limit:
                    oldest = await self._redis.zrange(redis_key, 0, 0, withscores=True)
                    await self._redis.zrem(redis_key, member)
                    self.total_blocked += 1
                    retry_after = max(1, window_seconds)
                    if oldest:
                        oldest_ts = float(oldest[0][1])
                        retry_after = max(1, int(window_seconds - (now - oldest_ts)) + 1)
                    return False, 0, retry_after
                return True, max(0, limit - count), 0
            except Exception:
                pass

        async with self._lock:
            dq = self._windows[key]
            while dq and dq[0] <= window_start:
                dq.popleft()
            if len(dq) >= limit:
                self.total_blocked += 1
                oldest = dq[0]
                retry_after = max(1, int(window_seconds - (now - oldest)) + 1)
                return False, 0, retry_after
            dq.append(now)
            remaining = max(0, limit - len(dq))
            return True, remaining, 0

    def stats(self) -> dict[str, Any]:
        return {
            "backend": "redis" if self._redis is not None else "memory",
            "api_rpm": self.settings.RATE_LIMIT_RPM,
            "claims_rpm": self.settings.CLAIMS_RATE_LIMIT_RPM,
            "total_checked": self.total_checked,
            "total_blocked_429": self.total_blocked,
            "active_buckets": len(self._windows),
        }


def _header_map(scope: Scope) -> dict[str, str]:
    return {k.decode("latin1").lower(): v.decode("latin1") for k, v in scope.get("headers", [])}


_TRUSTED_PROXY_NETWORKS = (
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
)


def _resolve_client_ip(scope: Scope, headers: dict[str, str]) -> str:
    scope_client = (scope.get("client") or ("127.0.0.1", 0))[0]
    trusted_peer = scope_client == "testclient"
    if not trusted_peer:
        try:
            ip_obj = ipaddress.ip_address(scope_client)
            trusted_peer = any(ip_obj in net for net in _TRUSTED_PROXY_NETWORKS)
        except ValueError:
            trusted_peer = False
    if trusted_peer:
        real_ip = headers.get("x-real-ip", "").strip()
        forwarded_parts = [p.strip() for p in headers.get("x-forwarded-for", "").split(",") if p.strip()]
        return real_ip or (forwarded_parts[-1] if forwarded_parts else "") or scope_client
    return scope_client


class RateLimitMiddleware:
    def __init__(self, app: ASGIApp, limiter: SlidingWindowRateLimiter) -> None:
        self.app = app
        self.limiter = limiter

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path: str = scope.get("path", "")
        method: str = scope.get("method", "GET").upper()
        if not path.startswith("/api/"):
            await self.app(scope, receive, send)
            return

        headers = _header_map(scope)
        client_host = _resolve_client_ip(scope, headers)
        state = scope.get("state") or {}
        auth_user = state.get("user") if isinstance(state, dict) else None
        auth_method = auth_user.get("auth_method") if isinstance(auth_user, dict) else None
        user_id = (
            auth_user.get("id", "")
            if isinstance(auth_user, dict) and auth_method in {"jwt", "api_key"}
            else ""
        )

        if path.startswith("/api/v1/claims/") and method == "POST":
            bucket = "claims"
            limit = self.limiter.settings.CLAIMS_RATE_LIMIT_RPM
        else:
            bucket = "api"
            limit = self.limiter.settings.RATE_LIMIT_RPM

        allowed, remaining, retry_after = await self.limiter.check(f"{bucket}:ip:{client_host}", limit=limit)
        if allowed and user_id:
            u_allowed, u_remaining, u_retry_after = await self.limiter.check(
                f"{bucket}:user:{user_id}",
                limit=limit,
            )
            if not u_allowed:
                allowed, remaining, retry_after = False, 0, u_retry_after
            else:
                remaining = min(remaining, u_remaining)
        reset_ts = str(int(time.time()) + 60)

        if not allowed:
            req_id = state.get("request_id", "") if isinstance(state, dict) else ""
            body = json.dumps(
                {
                    "detail": f"Rate limit exceeded for {bucket} endpoint ({limit} req/min).",
                    "error_code": "rate_limit_exceeded",
                    "request_id": req_id,
                    "retry_after_seconds": retry_after,
                }
            ).encode("utf-8")
            resp_headers = [
                (b"content-type", b"application/json"),
                (b"retry-after", str(retry_after).encode("latin1")),
                (b"x-ratelimit-limit", str(limit).encode("latin1")),
                (b"x-ratelimit-remaining", b"0"),
                (b"x-ratelimit-reset", reset_ts.encode("latin1")),
                (b"content-length", str(len(body)).encode("latin1")),
            ]
            if req_id:
                resp_headers.append((b"x-request-id", req_id.encode("latin1")))
            await send({"type": "http.response.start", "status": 429, "headers": resp_headers})
            await send({"type": "http.response.body", "body": body})
            return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                hdrs = list(message.get("headers", []))
                hdrs.extend(
                    [
                        (b"x-ratelimit-limit", str(limit).encode("latin1")),
                        (b"x-ratelimit-remaining", str(remaining).encode("latin1")),
                        (b"x-ratelimit-reset", reset_ts.encode("latin1")),
                    ]
                )
                message = {**message, "headers": hdrs}
            await send(message)

        await self.app(scope, receive, send_with_headers)
