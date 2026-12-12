from __future__ import annotations

import asyncio
import random
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, TypeVar

import httpx

from app.resilience.circuit_breaker import CircuitBreakerOpenError

T = TypeVar("T")

RETRYABLE_STATUS_CODES = frozenset({429, 502, 503, 504})


class TransientUpstreamError(Exception):
    def __init__(self, message: str, status_code: int = 503) -> None:
        self.status_code = status_code
        super().__init__(message)


class NonRetryableUpstreamError(Exception):
    trip_breaker = False

    def __init__(self, message: str, status_code: int = 400) -> None:
        self.status_code = status_code
        super().__init__(message)


def is_retryable_error(exc: BaseException) -> bool:
    if isinstance(exc, (NonRetryableUpstreamError, CircuitBreakerOpenError, ValueError, TypeError)):
        return False
    if isinstance(exc, TransientUpstreamError):
        return exc.status_code in RETRYABLE_STATUS_CODES
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code in RETRYABLE_STATUS_CODES
    return isinstance(
        exc,
        (
            TimeoutError,
            ConnectionError,
            httpx.TimeoutException,
            httpx.ConnectError,
            httpx.NetworkError,
        ),
    )


def compute_full_jitter_delay(
    attempt: int,
    base_delay: float = 0.2,
    max_delay: float = 8.0,
    rng: random.Random | None = None,
) -> float:
    generator = rng or random
    capped_exp = min(max(0, attempt), 30)
    cap = min(max_delay, base_delay * (2**capped_exp))
    return generator.uniform(0.0, cap)


@dataclass
class RetryMetricsTracker:
    total_calls: int = 0
    total_retries: int = 0
    non_retryable_short_circuits: int = 0
    last_delays: list[float] = field(default_factory=list)

    def record_retry(self, delay: float) -> None:
        self.total_retries += 1
        self.last_delays.append(round(delay, 4))
        if len(self.last_delays) > 30:
            self.last_delays = self.last_delays[-30:]

    def snapshot(self) -> dict[str, Any]:
        return {
            "total_calls": self.total_calls,
            "total_retries": self.total_retries,
            "non_retryable_short_circuits": self.non_retryable_short_circuits,
            "recent_jitter_delays_seconds": list(self.last_delays),
        }


async def retry_with_backoff[T](
    fn: Callable[[], Awaitable[T]],
    *,
    max_attempts: int = 3,
    base_delay: float = 0.2,
    max_delay: float = 8.0,
    sleep_fn: Callable[[float], Awaitable[Any]] = asyncio.sleep,
    tracker: RetryMetricsTracker | None = None,
    rng: random.Random | None = None,
) -> T:
    if max_attempts < 1:
        raise ValueError("max_attempts must be >= 1")

    if tracker is not None:
        tracker.total_calls += 1

    for attempt in range(max_attempts):
        try:
            return await fn()
        except Exception as exc:
            if not is_retryable_error(exc):
                if tracker is not None:
                    tracker.non_retryable_short_circuits += 1
                raise
            if attempt >= max_attempts - 1:
                raise
            delay = compute_full_jitter_delay(
                attempt=attempt,
                base_delay=base_delay,
                max_delay=max_delay,
                rng=rng,
            )
            if tracker is not None:
                tracker.record_retry(delay)
            await sleep_fn(delay)

    raise RuntimeError("Unreachable retry loop termination")
