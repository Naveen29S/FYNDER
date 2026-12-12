from __future__ import annotations

import asyncio
import json
import logging
import threading
import time
import uuid
from collections import deque
from typing import Any

import redis.asyncio as aioredis
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import AsyncJob, utcnow

logger = logging.getLogger("fynder.queue")


class MessageQueue:
    QUEUE_KEY = "fynder:queue:jobs"
    DLQ_KEY = "fynder:queue:dlq"

    def __init__(self, redis_url: str = "") -> None:
        self.redis_url = redis_url.strip()
        self._redis: aioredis.Redis | None = None
        self._local_queue: deque[dict[str, Any]] = deque()
        self._queue_lock = threading.Lock()
        self._local_dlq: list[dict[str, Any]] = []

    async def connect(self) -> None:
        if not self.redis_url:
            return
        try:
            client = aioredis.from_url(
                self.redis_url,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=1.5,
                socket_timeout=5.0,
            )
            await client.ping()
            self._redis = client
            logger.info("MessageQueue connected to Redis")
        except Exception as exc:
            logger.warning("Redis unavailable for MessageQueue (%s); using asyncio.Queue", exc)
            self._redis = None

    async def close(self) -> None:
        if self._redis is not None:
            await self._redis.aclose()
            self._redis = None

    @property
    def backend_name(self) -> str:
        return "redis" if self._redis is not None else "asyncio_queue"

    async def enqueue(
        self,
        db: Session,
        job_type: str,
        payload: dict[str, Any],
        *,
        max_attempts: int = 3,
    ) -> str:
        job_id = f"job-{uuid.uuid4().hex[:12]}"
        now = utcnow()
        job_row = AsyncJob(
            job_id=job_id,
            job_type=job_type,
            status="queued",
            payload_json=json.dumps(payload, default=str),
            attempts=0,
            max_attempts=max_attempts,
            created_at=now,
            updated_at=now,
        )
        db.add(job_row)
        db.commit()

        envelope = {
            "job_id": job_id,
            "job_type": job_type,
            "payload": payload,
            "max_attempts": max_attempts,
        }
        await self.push_raw(envelope)
        return job_id

    async def push_raw(self, envelope: dict[str, Any]) -> None:
        serialized = json.dumps(envelope, default=str)
        if self._redis is not None:
            try:
                await self._redis.rpush(self.QUEUE_KEY, serialized)
                return
            except Exception as exc:
                logger.warning("Redis rpush failed (%s); pushing to local queue", exc)
        with self._queue_lock:
            self._local_queue.append(envelope)

    async def dequeue(self, timeout: float = 0.25) -> dict[str, Any] | None:
        if self._redis is not None:
            try:
                if timeout >= 1.0:
                    blpop_timeout = min(int(timeout), 3)
                    item = await self._redis.blpop(self.QUEUE_KEY, timeout=blpop_timeout)
                    if item is None:
                        return None
                    _, raw = item
                    return json.loads(raw)
                raw = await self._redis.lpop(self.QUEUE_KEY)
                if raw is not None:
                    return json.loads(raw)
                await asyncio.sleep(timeout)
                return None
            except Exception as exc:
                logger.warning("Redis dequeue failed (%s); checking local queue", exc)

        deadline = time.monotonic() + max(0.0, timeout)
        while True:
            with self._queue_lock:
                if self._local_queue:
                    return self._local_queue.popleft()
            if time.monotonic() >= deadline:
                return None
            await asyncio.sleep(0.02)

    async def push_dlq(self, envelope: dict[str, Any], error: str) -> None:
        dlq_entry = {**envelope, "error": error, "failed_at": utcnow().isoformat()}
        if self._redis is not None:
            try:
                await self._redis.rpush(self.DLQ_KEY, json.dumps(dlq_entry, default=str))
                return
            except Exception:
                pass
        with self._queue_lock:
            self._local_dlq.append(dlq_entry)

    async def depth(self) -> int:
        if self._redis is not None:
            try:
                return int(await self._redis.llen(self.QUEUE_KEY))
            except Exception as exc:
                logger.warning("Redis llen failed (%s)", exc)
        with self._queue_lock:
            return len(self._local_queue)

    async def dlq_depth(self) -> int:
        if self._redis is not None:
            try:
                return int(await self._redis.llen(self.DLQ_KEY))
            except Exception:
                pass
        with self._queue_lock:
            return len(self._local_dlq)

    async def stats(self, db: Session | None = None) -> dict[str, Any]:
        counts: dict[str, int] = {}
        if db is not None:
            rows = db.execute(select(AsyncJob.status, func.count()).group_by(AsyncJob.status)).all()
            counts = {str(status): int(cnt) for status, cnt in rows}
        return {
            "backend": self.backend_name,
            "pending_queue_depth": await self.depth(),
            "dlq_depth": await self.dlq_depth(),
            "job_counts_by_status": counts,
        }
