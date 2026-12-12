from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import logging
import time
from collections import OrderedDict, deque
from dataclasses import dataclass
from typing import Any

import redis.asyncio as aioredis

logger = logging.getLogger("fynder.cache")


@dataclass
class CacheLookupResult:
    hit: bool
    value: Any = None
    ttl_remaining: int = 0
    etag: str | None = None
    backend: str = "memory"


class CacheService:
    def __init__(self, redis_url: str = "", max_items: int = 512) -> None:
        self.redis_url = redis_url.strip()
        self.max_items = max_items
        self._redis: aioredis.Redis | None = None
        self._memory: OrderedDict[str, tuple[float, str, str]] = OrderedDict()
        self._lock = asyncio.Lock()

        self.hits = 0
        self.misses = 0
        self.invalidations = 0
        self.recent_events: deque[dict[str, Any]] = deque(maxlen=40)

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
            logger.info("CacheService connected to Redis")
        except Exception as exc:
            logger.warning("Redis unavailable for CacheService (%s); falling back to memory LRU+TTL", exc)
            self._redis = None

    async def close(self) -> None:
        if self._redis is not None:
            await self._redis.aclose()
            self._redis = None

    @property
    def backend_name(self) -> str:
        return "redis" if self._redis is not None else "memory"

    @staticmethod
    def compute_etag(serialized: str) -> str:
        return f'"{hashlib.sha256(serialized.encode("utf-8")).hexdigest()[:24]}"'

    @staticmethod
    def make_query_hash(params: dict[str, Any]) -> str:
        normalized = json.dumps(params, sort_keys=True, default=str)
        return hashlib.sha256(normalized.encode("utf-8")).hexdigest()[:16]

    def _record_event(self, key: str, status: str, ttl: int = 0) -> None:
        self.recent_events.appendleft(
            {
                "key": key,
                "status": status,
                "ttl": ttl,
                "backend": self.backend_name,
                "ts": time.time(),
            }
        )

    async def get(self, key: str) -> CacheLookupResult:
        if self._redis is not None:
            try:
                raw = await self._redis.get(key)
                if raw is not None:
                    ttl = max(0, int(await self._redis.ttl(key)))
                    self.hits += 1
                    self._record_event(key, "HIT", ttl)
                    return CacheLookupResult(
                        hit=True,
                        value=json.loads(raw),
                        ttl_remaining=ttl,
                        etag=self.compute_etag(raw),
                        backend="redis",
                    )
                self.misses += 1
                self._record_event(key, "MISS", 0)
                return CacheLookupResult(hit=False, backend="redis")
            except Exception as exc:
                logger.warning("Redis get failed (%s); using memory cache", exc)

        async with self._lock:
            entry = self._memory.get(key)
            if entry is not None:
                expires_at, serialized, etag = entry
                now = time.monotonic()
                if expires_at > now:
                    self._memory.move_to_end(key)
                    ttl_remaining = max(1, int(expires_at - now))
                    self.hits += 1
                    self._record_event(key, "HIT", ttl_remaining)
                    return CacheLookupResult(
                        hit=True,
                        value=json.loads(serialized),
                        ttl_remaining=ttl_remaining,
                        etag=etag,
                        backend="memory",
                    )
                del self._memory[key]

        self.misses += 1
        self._record_event(key, "MISS", 0)
        return CacheLookupResult(hit=False, backend="memory")

    async def set(self, key: str, value: Any, ttl_seconds: int) -> str:
        serialized = json.dumps(value, default=str)
        etag = self.compute_etag(serialized)

        if self._redis is not None:
            try:
                await self._redis.set(key, serialized, ex=max(1, ttl_seconds))
                return etag
            except Exception as exc:
                logger.warning("Redis set failed (%s); writing to memory cache", exc)

        async with self._lock:
            self._memory[key] = (time.monotonic() + max(1, ttl_seconds), serialized, etag)
            self._memory.move_to_end(key)
            while len(self._memory) > self.max_items:
                self._memory.popitem(last=False)
        return etag

    async def delete(self, key: str) -> None:
        if self._redis is not None:
            with contextlib.suppress(Exception):
                await self._redis.delete(key)
        async with self._lock:
            self._memory.pop(key, None)
        self.invalidations += 1
        self._record_event(key, "INVALIDATE", 0)

    async def invalidate_prefix(self, prefix: str) -> int:
        removed = 0
        if self._redis is not None:
            try:
                keys = [k async for k in self._redis.scan_iter(match=f"{prefix}*")]
                if keys:
                    removed += int(await self._redis.delete(*keys))
            except Exception:
                pass

        async with self._lock:
            matching = [k for k in self._memory if k.startswith(prefix)]
            for k in matching:
                del self._memory[k]
                removed += 1

        self.invalidations += 1
        self._record_event(f"{prefix}*", "INVALIDATE", 0)
        return removed

    async def clear(self) -> None:
        async with self._lock:
            self._memory.clear()
        self.hits = 0
        self.misses = 0
        self.invalidations = 0
        self.recent_events.clear()

    def stats(self) -> dict[str, Any]:
        total = self.hits + self.misses
        hit_rate = round((self.hits / total) * 100, 2) if total > 0 else 0.0
        return {
            "backend": self.backend_name,
            "hits": self.hits,
            "misses": self.misses,
            "hit_rate_pct": hit_rate,
            "invalidations": self.invalidations,
            "memory_entries": len(self._memory),
            "max_items": self.max_items,
            "recent_events": list(self.recent_events)[:15],
        }
