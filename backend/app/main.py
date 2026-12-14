from __future__ import annotations

import asyncio
import contextlib
import logging
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import Settings, get_settings
from app.data.seed import seed_demo_data
from app.database import init_db, open_session
from app.middleware.gateway import GatewayMiddleware
from app.middleware.rate_limiter import RateLimitMiddleware, SlidingWindowRateLimiter
from app.middleware.timeout import TimeoutMiddleware
from app.resilience.circuit_breaker import CircuitBreakerRegistry
from app.resilience.retry import RetryMetricsTracker
from app.routers import auth, claims, disputes, items, maps, saas, smart_tags, system, venue_saas, venues, ws
from app.services.ai_verification_service import AIVerificationService
from app.services.cache_service import CacheService
from app.services.cron_scheduler import CronScheduler
from app.services.escrow_service import EscrowService
from app.services.message_queue import MessageQueue
from app.services.service_registry import ServiceRegistry
from app.services.ws_hub import WebSocketHub
from app.worker import WorkerProcessor, run_worker_loop

logger = logging.getLogger("fynder.app")


def create_app(settings_override: Settings | None = None) -> FastAPI:
    settings = settings_override or get_settings()
    settings.blurred_path.mkdir(parents=True, exist_ok=True)
    settings.private_path.mkdir(parents=True, exist_ok=True)

    cache = CacheService(settings.REDIS_URL, settings.CACHE_MAX_ITEMS)
    queue = MessageQueue(settings.REDIS_URL)
    registry = ServiceRegistry(settings.REDIS_URL, settings.SERVICE_HEARTBEAT_TTL_SECONDS)
    ws_hub = WebSocketHub(settings.REDIS_URL)
    breakers = CircuitBreakerRegistry(settings.CB_FAILURE_THRESHOLD, settings.CB_RECOVERY_SECONDS)
    retry_tracker = RetryMetricsTracker()
    rate_limiter = SlidingWindowRateLimiter(settings)
    quota_limiter = SlidingWindowRateLimiter(settings)

    ai_service = AIVerificationService(settings, cache, breakers, retry_tracker)
    escrow_service = EscrowService(settings, breakers, retry_tracker)
    cron_scheduler = CronScheduler(escrow_service, cache, registry)
    worker_processor = WorkerProcessor(settings, queue, cache, ws_hub, ai_service)

    @asynccontextmanager
    async def lifespan(app_instance: FastAPI) -> AsyncIterator[None]:
        init_db()
        if settings.SEED_ON_STARTUP:
            with open_session() as db:
                seed_demo_data(db, settings)

        await cache.connect()
        await queue.connect()
        await registry.connect()
        await rate_limiter.connect()
        await quota_limiter.connect()
        await ws_hub.start()

        instance_id = f"{settings.SERVICE_NAME}-{uuid.uuid4().hex[:8]}"
        await registry.register(
            settings.SERVICE_NAME,
            instance_id,
            host="127.0.0.1",
            port=settings.SERVICE_PORT,
            metadata={"environment": settings.ENVIRONMENT, "ai_mode": settings.ai_mode},
        )

        stop_event = asyncio.Event()
        tasks: list[asyncio.Task[None]] = []

        async def _heartbeat_loop() -> None:
            interval = max(1.0, settings.SERVICE_HEARTBEAT_TTL_SECONDS / 3.0)
            while not stop_event.is_set():
                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=interval)
                except TimeoutError:
                    await registry.heartbeat(settings.SERVICE_NAME, instance_id)

        async def _cron_loop() -> None:
            interval = max(5.0, settings.CRON_INTERVAL_SECONDS)
            while not stop_event.is_set():
                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=interval)
                except TimeoutError:
                    try:
                        with open_session() as db:
                            await cron_scheduler.run_once(db)
                    except Exception as exc:
                        logger.warning("Cron background tick error: %s", exc)

        tasks.append(asyncio.create_task(_heartbeat_loop()))
        tasks.append(asyncio.create_task(_cron_loop()))

        # In single-process sandbox mode (or when Redis isn't used), run inline queue worker
        if queue.backend_name == "asyncio_queue":
            tasks.append(asyncio.create_task(run_worker_loop(worker_processor, stop_event)))

        try:
            yield
        finally:
            stop_event.set()
            for t in tasks:
                t.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await t
            await registry.deregister(settings.SERVICE_NAME, instance_id)
            await ws_hub.stop()
            await quota_limiter.close()
            await rate_limiter.close()
            await registry.close()
            await queue.close()
            await cache.close()

    app_instance = FastAPI(
        title="FYNDER API",
        version="2.0.0",
        description="Zero-Leakage AI Verification & Escrow-Protected Lost & Found Network",
        lifespan=lifespan,
    )

    app_instance.state.settings = settings
    app_instance.state.cache = cache
    app_instance.state.queue = queue
    app_instance.state.registry = registry
    app_instance.state.ws_hub = ws_hub
    app_instance.state.breakers = breakers
    app_instance.state.retry_tracker = retry_tracker
    app_instance.state.rate_limiter = rate_limiter
    app_instance.state.quota_limiter = quota_limiter
    app_instance.state.ai_service = ai_service
    app_instance.state.escrow_service = escrow_service
    app_instance.state.cron = cron_scheduler
    app_instance.state.worker_processor = worker_processor

    # Middleware stack (last added = outermost)
    app_instance.add_middleware(TimeoutMiddleware, settings=settings)
    app_instance.add_middleware(RateLimitMiddleware, limiter=rate_limiter)
    app_instance.add_middleware(GatewayMiddleware, settings=settings, quota_limiter=quota_limiter)
    app_instance.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Zero-Leakage Guard: explicitly block /uploads/private even if accessed directly without Nginx
    @app_instance.api_route("/uploads/private", methods=["GET", "HEAD"])
    @app_instance.api_route("/uploads/private/{file_path:path}", methods=["GET", "HEAD"])
    async def block_private_uploads(file_path: str = "") -> None:
        raise HTTPException(status_code=403, detail="Zero-leakage privacy guard: raw uploads are private")

    app_instance.mount(
        "/uploads/blurred",
        StaticFiles(directory=str(settings.blurred_path)),
        name="blurred_uploads",
    )

    app_instance.include_router(system.router)
    app_instance.include_router(auth.router)
    app_instance.include_router(venues.router)
    app_instance.include_router(maps.router)
    app_instance.include_router(saas.router)
    app_instance.include_router(disputes.router)
    app_instance.include_router(items.router)
    app_instance.include_router(claims.router)
    app_instance.include_router(smart_tags.router)
    app_instance.include_router(venue_saas.router)
    app_instance.include_router(ws.router)

    @app_instance.get("/healthz", tags=["system"])
    async def healthz_alias() -> dict[str, str]:
        return {"status": "alive", "service": settings.SERVICE_NAME, "environment": settings.ENVIRONMENT}

    @app_instance.get("/readyz", tags=["system"])
    async def readyz_alias() -> dict[str, str]:
        return {"status": "ready", "service": settings.SERVICE_NAME}

    # Ensure DB tables exist even if TestClient is instantiated without a context manager
    init_db()
    if settings.SEED_ON_STARTUP:
        with open_session() as db:
            seed_demo_data(db, settings)

    return app_instance


app = create_app()
