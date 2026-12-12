from __future__ import annotations

import asyncio
import contextlib
import json
import logging
from collections import defaultdict
from typing import Any

import redis.asyncio as aioredis
from fastapi import WebSocket

logger = logging.getLogger("fynder.ws")


class WebSocketHub:
    PUBSUB_CHANNEL = "fynder:ws:broadcast"

    def __init__(self, redis_url: str = "") -> None:
        self.redis_url = redis_url.strip()
        self._connections: dict[str, set[WebSocket]] = defaultdict(set)
        self._lock = asyncio.Lock()
        self._redis: aioredis.Redis | None = None
        self._sub_redis: aioredis.Redis | None = None
        self._sub_task: asyncio.Task[None] | None = None

    async def start(self) -> None:
        if not self.redis_url:
            return
        try:
            pub_client = aioredis.from_url(
                self.redis_url,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=1.5,
                socket_timeout=1.5,
            )
            await pub_client.ping()
            sub_client = aioredis.from_url(
                self.redis_url,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=1.5,
                socket_timeout=None,
            )
            self._redis = pub_client
            self._sub_redis = sub_client
            self._sub_task = asyncio.create_task(self._listen_pubsub())
            logger.info("WebSocketHub connected to Redis Pub/Sub")
        except Exception as exc:
            logger.warning("Redis unavailable for WebSocketHub (%s); using local hub", exc)
            self._redis = None
            self._sub_redis = None

    async def stop(self) -> None:
        if self._sub_task is not None:
            self._sub_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._sub_task
            self._sub_task = None
        if self._sub_redis is not None:
            await self._sub_redis.aclose()
            self._sub_redis = None
        if self._redis is not None:
            await self._redis.aclose()
            self._redis = None

    async def _listen_pubsub(self) -> None:
        if self._sub_redis is None:
            return
        while True:
            pubsub = self._sub_redis.pubsub()
            try:
                await pubsub.subscribe(self.PUBSUB_CHANNEL)
                async for message in pubsub.listen():
                    if message.get("type") != "message":
                        continue
                    try:
                        envelope = json.loads(message["data"])
                        await self._deliver_local(envelope["channel"], envelope["payload"])
                    except Exception as exc:
                        logger.warning("Pub/Sub dispatch error: %s", exc)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("Pub/Sub listener error (%s); retrying", exc)
                await asyncio.sleep(0.5)
            finally:
                with contextlib.suppress(BaseException):
                    await pubsub.unsubscribe(self.PUBSUB_CHANNEL)
                with contextlib.suppress(BaseException):
                    await pubsub.aclose()

    async def connect(self, channel: str, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._connections[channel].add(websocket)

    async def disconnect(self, channel: str, websocket: WebSocket) -> None:
        async with self._lock:
            conns = self._connections.get(channel)
            if conns:
                conns.discard(websocket)
                if not conns:
                    del self._connections[channel]

    async def _deliver_local(self, channel: str, payload: dict[str, Any]) -> int:
        async with self._lock:
            targets = list(self._connections.get(channel, ()))

        sent = 0
        dead: list[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_json(payload)
                sent += 1
            except Exception:
                dead.append(ws)

        if dead:
            async with self._lock:
                conns = self._connections.get(channel)
                if conns:
                    for ws in dead:
                        conns.discard(ws)
                    if not conns:
                        del self._connections[channel]
        return sent

    async def broadcast(self, channel: str, payload: dict[str, Any]) -> None:
        if self._redis is not None:
            try:
                envelope = json.dumps({"channel": channel, "payload": payload}, default=str)
                await self._redis.publish(self.PUBSUB_CHANNEL, envelope)
                return
            except Exception as exc:
                logger.warning("Redis publish failed (%s); delivering locally", exc)
        await self._deliver_local(channel, payload)

    def stats(self) -> dict[str, Any]:
        return {
            "backend": "redis_pubsub" if self._redis is not None else "in_memory",
            "active_channels": len(self._connections),
            "total_connections": sum(len(v) for v in self._connections.values()),
        }
