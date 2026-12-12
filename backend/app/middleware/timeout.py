from __future__ import annotations

import asyncio
import json
import math

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.config import Settings


class TimeoutMiddleware:
    def __init__(self, app: ASGIApp, settings: Settings) -> None:
        self.app = app
        self.settings = settings

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path: str = scope.get("path", "")
        if path.startswith("/health/"):
            await self.app(scope, receive, send)
            return

        deadline = float(self.settings.REQUEST_TIMEOUT_SECONDS)
        for key, val in scope.get("headers", []):
            if key.decode("latin1").lower() == "x-request-timeout":
                try:
                    requested = float(val.decode("latin1"))
                    if math.isfinite(requested) and requested > 0:
                        deadline = min(deadline, requested)
                except ValueError:
                    pass

        response_started = False

        async def tracked_send(message: Message) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await asyncio.wait_for(self.app(scope, receive, tracked_send), timeout=deadline)
        except TimeoutError:
            if response_started:
                return
            state = scope.get("state") or {}
            req_id = state.get("request_id", "") if isinstance(state, dict) else ""
            body = json.dumps(
                {
                    "detail": f"Request exceeded gateway deadline ({deadline:.2f}s).",
                    "error_code": "gateway_timeout",
                    "request_id": req_id,
                }
            ).encode("utf-8")
            headers = [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode("latin1")),
            ]
            if req_id:
                headers.append((b"x-request-id", req_id.encode("latin1")))
            await send({"type": "http.response.start", "status": 504, "headers": headers})
            await send({"type": "http.response.body", "body": body})
