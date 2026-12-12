from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from typing import Any

import redis.asyncio as aioredis

logger = logging.getLogger("fynder.registry")


@dataclass
class ServiceInstance:
    service_name: str
    instance_id: str
    host: str
    port: int
    status: str = "healthy"
    ttl_seconds: int = 15
    metadata: dict[str, Any] = field(default_factory=dict)
    registered_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())
    last_heartbeat_iso: str = field(default_factory=lambda: datetime.now(UTC).isoformat())
    expires_at_mono: float = field(default_factory=lambda: time.monotonic() + 15.0)

    def to_public_dict(self, now_mono: float | None = None) -> dict[str, Any]:
        now = now_mono if now_mono is not None else time.monotonic()
        data = asdict(self)
        data["ttl_remaining_seconds"] = max(0.0, round(self.expires_at_mono - now, 2))
        data["healthy"] = self.expires_at_mono > now and self.status == "healthy"
        data.pop("expires_at_mono", None)
        return data


class ServiceRegistry:
    KEY_PREFIX = "fynder:registry:"

    def __init__(
        self,
        redis_url: str = "",
        default_ttl_seconds: int = 15,
        clock_fn: Callable[[], float] = time.monotonic,
    ) -> None:
        self.redis_url = redis_url.strip()
        self.default_ttl_seconds = default_ttl_seconds
        self.clock_fn = clock_fn
        self._redis: aioredis.Redis | None = None
        self._instances: dict[str, ServiceInstance] = {}
        self._lock = asyncio.Lock()

    async def connect(self) -> None:
        if not self.redis_url:
            return
        try:
            client = aioredis.from_url(
                self.redis_url,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=1.5,
                socket_timeout=1.5,
            )
            await client.ping()
            self._redis = client
        except Exception as exc:
            logger.warning("Redis unavailable for ServiceRegistry (%s); using in-memory registry", exc)
            self._redis = None

    async def close(self) -> None:
        if self._redis is not None:
            await self._redis.aclose()
            self._redis = None

    @property
    def backend_name(self) -> str:
        return "redis" if self._redis is not None else "memory"

    @classmethod
    def _key(cls, service_name: str, instance_id: str) -> str:
        return f"{cls.KEY_PREFIX}{service_name}:{instance_id}"

    async def register(
        self,
        service_name: str,
        instance_id: str,
        host: str = "127.0.0.1",
        port: int = 8000,
        *,
        ttl_seconds: int | None = None,
        metadata: dict[str, Any] | None = None,
        status: str = "healthy",
    ) -> ServiceInstance:
        ttl = ttl_seconds if ttl_seconds is not None else self.default_ttl_seconds
        now_iso = datetime.now(UTC).isoformat()
        now_mono = self.clock_fn()
        inst = ServiceInstance(
            service_name=service_name,
            instance_id=instance_id,
            host=host,
            port=port,
            status=status,
            ttl_seconds=ttl,
            metadata=metadata or {},
            registered_at=now_iso,
            last_heartbeat_iso=now_iso,
            expires_at_mono=now_mono + ttl,
        )

        key = self._key(service_name, instance_id)
        if self._redis is not None:
            try:
                payload = inst.to_public_dict(now_mono)
                await self._redis.set(key, json.dumps(payload), ex=max(1, int(ttl)))
            except Exception as exc:
                logger.warning("Redis register failed (%s); storing in memory", exc)

        async with self._lock:
            self._instances[key] = inst
        return inst

    async def heartbeat(
        self,
        service_name: str,
        instance_id: str,
        *,
        ttl_seconds: int | None = None,
        status: str = "healthy",
    ) -> ServiceInstance | None:
        key = self._key(service_name, instance_id)
        async with self._lock:
            inst = self._instances.get(key)
            if inst is None:
                return None
            ttl = ttl_seconds if ttl_seconds is not None else inst.ttl_seconds
            now_mono = self.clock_fn()
            inst.ttl_seconds = ttl
            inst.status = status
            inst.last_heartbeat_iso = datetime.now(UTC).isoformat()
            inst.expires_at_mono = now_mono + ttl

        if self._redis is not None:
            try:
                payload = inst.to_public_dict(now_mono)
                await self._redis.set(key, json.dumps(payload), ex=max(1, int(ttl)))
            except Exception:
                pass
        return inst

    async def deregister(self, service_name: str, instance_id: str) -> None:
        key = self._key(service_name, instance_id)
        if self._redis is not None:
            with contextlib.suppress(Exception):
                await self._redis.delete(key)
        async with self._lock:
            self._instances.pop(key, None)

    async def prune_expired(self) -> int:
        now = self.clock_fn()
        removed = 0
        async with self._lock:
            expired_keys = [k for k, inst in self._instances.items() if inst.expires_at_mono <= now]
            for k in expired_keys:
                del self._instances[k]
                removed += 1
        return removed

    async def query(
        self,
        service_name: str | None = None,
        *,
        include_stale: bool = False,
    ) -> list[dict[str, Any]]:
        if self._redis is not None:
            try:
                pattern = (
                    f"{self.KEY_PREFIX}{service_name}:*"
                    if service_name
                    else f"{self.KEY_PREFIX}*"
                )
                results: list[dict[str, Any]] = []
                async for key in self._redis.scan_iter(match=pattern):
                    raw = await self._redis.get(key)
                    if raw:
                        ttl_rem = max(0, int(await self._redis.ttl(key)))
                        item = json.loads(raw)
                        item["ttl_remaining_seconds"] = ttl_rem
                        item["healthy"] = ttl_rem > 0 and item.get("status") == "healthy"
                        if include_stale or item["healthy"]:
                            results.append(item)
                return results
            except Exception:
                pass

        now = self.clock_fn()
        async with self._lock:
            if not include_stale:
                expired_keys = [k for k, inst in self._instances.items() if inst.expires_at_mono <= now]
                for k in expired_keys:
                    del self._instances[k]

            items: list[dict[str, Any]] = []
            for inst in self._instances.values():
                if service_name and inst.service_name != service_name:
                    continue
                d = inst.to_public_dict(now)
                if include_stale or d["healthy"]:
                    items.append(d)
            return items

    async def clear(self) -> None:
        async with self._lock:
            self._instances.clear()
