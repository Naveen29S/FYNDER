from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any, TypeVar

T = TypeVar("T")


class CircuitState(StrEnum):
    CLOSED = "CLOSED"
    OPEN = "OPEN"
    HALF_OPEN = "HALF_OPEN"


class CircuitBreakerOpenError(Exception):
    def __init__(self, name: str, retry_after_seconds: float) -> None:
        self.name = name
        self.retry_after_seconds = retry_after_seconds
        super().__init__(f"Circuit breaker '{name}' is OPEN (retry in {retry_after_seconds:.1f}s)")


@dataclass
class CircuitBreaker:
    name: str
    failure_threshold: int = 3
    recovery_timeout: float = 30.0
    clock_fn: Callable[[], float] = time.monotonic

    state: CircuitState = field(default=CircuitState.CLOSED, init=False)
    failure_count: int = field(default=0, init=False)
    total_failures: int = field(default=0, init=False)
    total_successes: int = field(default=0, init=False)
    total_short_circuits: int = field(default=0, init=False)
    opened_at: float | None = field(default=None, init=False)
    last_error: str | None = field(default=None, init=False)
    _half_open_in_flight: bool = field(default=False, init=False)
    _lock: asyncio.Lock = field(default_factory=asyncio.Lock, init=False, repr=False)

    def _refresh_state_unlocked(self) -> None:
        if self.state == CircuitState.OPEN and self.opened_at is not None:
            elapsed = self.clock_fn() - self.opened_at
            if elapsed >= self.recovery_timeout:
                self.state = CircuitState.HALF_OPEN
                self._half_open_in_flight = False

    async def current_state(self) -> CircuitState:
        async with self._lock:
            self._refresh_state_unlocked()
            return self.state

    async def reset(self) -> None:
        async with self._lock:
            self.state = CircuitState.CLOSED
            self.failure_count = 0
            self.opened_at = None
            self.last_error = None
            self._half_open_in_flight = False

    async def call(self, primary_fn: Callable[[], Awaitable[T]]) -> T:
        is_probe = False
        async with self._lock:
            self._refresh_state_unlocked()
            if self.state == CircuitState.OPEN:
                self.total_short_circuits += 1
                remaining = max(0.0, self.recovery_timeout - (self.clock_fn() - (self.opened_at or 0.0)))
                raise CircuitBreakerOpenError(self.name, remaining)
            if self.state == CircuitState.HALF_OPEN:
                if self._half_open_in_flight:
                    self.total_short_circuits += 1
                    raise CircuitBreakerOpenError(self.name, 1.0)
                self._half_open_in_flight = True
                is_probe = True

        try:
            result = await primary_fn()
        except BaseException as exc:
            if not isinstance(exc, Exception):
                if is_probe:
                    async with self._lock:
                        self._half_open_in_flight = False
                raise
            if not getattr(exc, "trip_breaker", True):
                if is_probe:
                    async with self._lock:
                        self._half_open_in_flight = False
                raise
            async with self._lock:
                self.total_failures += 1
                self.last_error = str(exc)
                if is_probe:
                    self.state = CircuitState.OPEN
                    self.opened_at = self.clock_fn()
                    self._half_open_in_flight = False
                else:
                    self.failure_count += 1
                    if self.failure_count >= self.failure_threshold:
                        self.state = CircuitState.OPEN
                        self.opened_at = self.clock_fn()
            raise

        async with self._lock:
            self.total_successes += 1
            self.failure_count = 0
            self.opened_at = None
            self.last_error = None
            self.state = CircuitState.CLOSED
            if is_probe:
                self._half_open_in_flight = False
        return result

    async def call_with_fallback(
        self,
        primary_fn: Callable[[], Awaitable[T]],
        fallback_fn: Callable[[str], Awaitable[T] | T],
    ) -> tuple[T, dict[str, Any]]:
        try:
            result = await self.call(primary_fn)
            return result, {
                "breaker": self.name,
                "state": self.state.value,
                "fallback_used": False,
            }
        except CircuitBreakerOpenError as exc:
            fb_result = fallback_fn(str(exc))
            if asyncio.iscoroutine(fb_result):
                fb_result = await fb_result
            return fb_result, {
                "breaker": self.name,
                "state": self.state.value,
                "fallback_used": True,
                "reason": "circuit_open_fail_fast",
                "error": str(exc),
            }
        except Exception as exc:
            fb_result = fallback_fn(str(exc))
            if asyncio.iscoroutine(fb_result):
                fb_result = await fb_result
            return fb_result, {
                "breaker": self.name,
                "state": self.state.value,
                "fallback_used": True,
                "reason": "upstream_error",
                "error": str(exc),
            }

    def snapshot(self) -> dict[str, Any]:
        if (
            self.state == CircuitState.OPEN
            and self.opened_at is not None
            and (self.clock_fn() - self.opened_at) >= self.recovery_timeout
        ):
            self.state = CircuitState.HALF_OPEN
            self._half_open_in_flight = False
        return {
            "name": self.name,
            "state": self.state.value,
            "failure_count": self.failure_count,
            "failure_threshold": self.failure_threshold,
            "recovery_timeout_seconds": self.recovery_timeout,
            "total_failures": self.total_failures,
            "total_successes": self.total_successes,
            "total_short_circuits": self.total_short_circuits,
            "last_error": self.last_error,
        }


class CircuitBreakerRegistry:
    def __init__(self, failure_threshold: int = 3, recovery_timeout: float = 30.0) -> None:
        self.failure_threshold = failure_threshold
        self.recovery_timeout = recovery_timeout
        self.breakers: dict[str, CircuitBreaker] = {
            "gemini_vision": CircuitBreaker(
                name="gemini_vision",
                failure_threshold=failure_threshold,
                recovery_timeout=recovery_timeout,
            ),
            "polygon_rpc": CircuitBreaker(
                name="polygon_rpc",
                failure_threshold=failure_threshold,
                recovery_timeout=recovery_timeout,
            ),
            "ceir_api": CircuitBreaker(
                name="ceir_api",
                failure_threshold=failure_threshold,
                recovery_timeout=recovery_timeout,
            ),
        }

    def get(self, name: str) -> CircuitBreaker:
        if name not in self.breakers:
            self.breakers[name] = CircuitBreaker(
                name=name,
                failure_threshold=self.failure_threshold,
                recovery_timeout=self.recovery_timeout,
            )
        return self.breakers[name]

    async def reset_all(self) -> None:
        for breaker in self.breakers.values():
            await breaker.reset()

    def snapshot(self) -> dict[str, dict[str, Any]]:
        return {name: breaker.snapshot() for name, breaker in self.breakers.items()}
