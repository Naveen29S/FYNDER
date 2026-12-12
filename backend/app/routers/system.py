from __future__ import annotations

import hmac
import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import Settings
from app.database import get_db
from app.middleware.gateway import create_access_token
from app.middleware.rate_limiter import SlidingWindowRateLimiter
from app.models import AsyncJob, ensure_utc
from app.resilience.circuit_breaker import CircuitBreakerRegistry
from app.resilience.retry import RetryMetricsTracker
from app.schemas import (
    AsyncJobAcceptedOut,
    AsyncJobEnqueueRequest,
    AsyncJobOut,
    AuthTokenRequest,
    AuthTokenResponse,
    UserProfileOut,
)
from app.services.cache_service import CacheService
from app.services.cron_scheduler import CronScheduler
from app.services.message_queue import MessageQueue
from app.services.service_registry import ServiceRegistry
from app.services.ws_hub import WebSocketHub

router = APIRouter(tags=["system"])


@router.get("/health/live")
async def health_live(request: Request) -> dict[str, str]:
    settings: Settings = request.app.state.settings
    return {"status": "alive", "service": settings.SERVICE_NAME, "environment": settings.ENVIRONMENT}


@router.get("/health/ready")
async def health_ready(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    cache: CacheService = request.app.state.cache
    checks: dict[str, str] = {}
    ready = True

    try:
        db.execute(text("SELECT 1"))
        checks["database"] = "ok"
    except Exception as exc:
        checks["database"] = f"error: {exc}"
        ready = False

    if settings.redis_configured:
        if cache.backend_name == "redis":
            checks["redis"] = "ok"
        else:
            checks["redis"] = "degraded_memory_fallback"
            if settings.ENVIRONMENT.strip().lower() == "live":
                ready = False
    else:
        checks["redis"] = "sandbox_memory"

    if not ready:
        response.status_code = 503

    return {
        "status": "ready" if ready else "unready",
        "checks": checks,
    }


@router.post("/api/v1/auth/token", response_model=AuthTokenResponse)
async def issue_auth_token(request: Request, body: AuthTokenRequest) -> AuthTokenResponse:
    settings: Settings = request.app.state.settings
    if settings.ENVIRONMENT.strip().lower() == "live" and body.role != "citizen":
        api_key = request.headers.get("x-api-key", "")
        if not api_key or not hmac.compare_digest(api_key, settings.GATEWAY_API_SECRET):
            raise HTTPException(
                status_code=401,
                detail="Gateway API key required to mint staff/admin tokens in LIVE mode",
            )

    token = create_access_token(
        settings,
        user_id=body.user_id,
        role=body.role,
        venue_id=body.venue_id,
        display_alias=body.display_alias,
    )
    return AuthTokenResponse(
        access_token=token,
        user=UserProfileOut(
            id=body.user_id,
            role=body.role,
            display_alias=body.display_alias,
            digilocker_verified=True,
            venue_id=body.venue_id,
        ),
    )


@router.get("/api/v1/system/health")
async def system_health(request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    cache: CacheService = request.app.state.cache
    queue: MessageQueue = request.app.state.queue
    registry: ServiceRegistry = request.app.state.registry
    breakers: CircuitBreakerRegistry = request.app.state.breakers
    cron: CronScheduler = request.app.state.cron
    ws_hub: WebSocketHub = request.app.state.ws_hub

    services = await registry.query()
    return {
        "status": "ok",
        "environment": settings.ENVIRONMENT,
        "modes": {
            "ai_verification": settings.ai_mode,
            "web3_escrow": settings.web3_mode,
            "cache": cache.backend_name,
            "queue": queue.backend_name,
            "service_registry": registry.backend_name,
            "websocket_hub": ws_hub.stats()["backend"],
        },
        "active_services_count": len(services),
        "circuit_breakers": breakers.snapshot(),
        "queue": await queue.stats(db),
        "cron": cron.status(),
        "ws": ws_hub.stats(),
    }


@router.get("/api/v1/system/services")
async def list_discovered_services(
    request: Request,
    service_name: str | None = Query(default=None),
    include_stale: bool = Query(default=False),
) -> dict[str, Any]:
    registry: ServiceRegistry = request.app.state.registry
    instances = await registry.query(service_name=service_name, include_stale=include_stale)
    return {
        "backend": registry.backend_name,
        "count": len(instances),
        "services": instances,
    }


@router.get("/api/v1/system/resilience")
async def get_resilience_snapshot(request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    cache: CacheService = request.app.state.cache
    queue: MessageQueue = request.app.state.queue
    breakers: CircuitBreakerRegistry = request.app.state.breakers
    retry_tracker: RetryMetricsTracker = request.app.state.retry_tracker
    rate_limiter: SlidingWindowRateLimiter = request.app.state.rate_limiter
    cron: CronScheduler = request.app.state.cron

    return {
        "timeouts": {
            "request_timeout_seconds": settings.REQUEST_TIMEOUT_SECONDS,
            "upstream_timeout_seconds": settings.UPSTREAM_TIMEOUT_SECONDS,
        },
        "cache": cache.stats(),
        "rate_limiter": rate_limiter.stats(),
        "circuit_breakers": breakers.snapshot(),
        "retries": retry_tracker.snapshot(),
        "queue": await queue.stats(db),
        "cron": cron.status(),
    }


@router.post("/api/v1/system/cron/run")
async def run_cron_now(request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    cron: CronScheduler = request.app.state.cron
    summary = await cron.run_once(db)
    return {"status": "completed", "summary": summary}


@router.post("/api/v1/jobs", response_model=AsyncJobAcceptedOut, status_code=202)
async def enqueue_async_job(
    request: Request,
    body: AsyncJobEnqueueRequest,
    db: Session = Depends(get_db),
) -> AsyncJobAcceptedOut:
    queue: MessageQueue = request.app.state.queue
    job_id = await queue.enqueue(
        db,
        body.job_type,
        body.payload,
        max_attempts=body.max_attempts,
    )
    return AsyncJobAcceptedOut(job_id=job_id, job_type=body.job_type, status="queued")


@router.get("/api/v1/jobs/{job_id}", response_model=AsyncJobOut)
async def get_async_job(job_id: str, db: Session = Depends(get_db)) -> AsyncJobOut:
    job = db.get(AsyncJob, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")
    parsed_result = None
    if job.result_json:
        try:
            parsed_result = json.loads(job.result_json)
        except Exception:
            parsed_result = {"raw": job.result_json}
    return AsyncJobOut(
        job_id=job.job_id,
        job_type=job.job_type,
        status=job.status,
        attempts=job.attempts,
        max_attempts=job.max_attempts,
        result=parsed_result,
        error_message=job.error_message,
        created_at=ensure_utc(job.created_at) or job.created_at,
        updated_at=ensure_utc(job.updated_at) or job.updated_at,
    )
