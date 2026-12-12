from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import signal
import time
import uuid
from typing import Any

from app.config import Settings, get_settings
from app.database import init_db, open_session
from app.models import AsyncJob, ClaimVerification, FoundPost, Venue, utcnow
from app.resilience.circuit_breaker import CircuitBreakerRegistry
from app.resilience.retry import RetryMetricsTracker, compute_full_jitter_delay
from app.services.ai_verification_service import AIVerificationService, run_deep_forensics_job
from app.services.cache_service import CacheService
from app.services.message_queue import MessageQueue
from app.services.service_registry import ServiceRegistry
from app.services.ws_hub import WebSocketHub

logger = logging.getLogger("fynder.worker")


class WorkerProcessor:
    def __init__(
        self,
        settings: Settings,
        queue: MessageQueue,
        cache: CacheService,
        ws_hub: WebSocketHub,
        ai_service: AIVerificationService,
    ) -> None:
        self.settings = settings
        self.queue = queue
        self.cache = cache
        self.ws_hub = ws_hub
        self.ai_service = ai_service

    async def process_envelope(self, envelope: dict[str, Any]) -> dict[str, Any]:
        job_id = envelope["job_id"]
        job_type = envelope["job_type"]
        payload = envelope.get("payload", {})
        max_attempts = int(envelope.get("max_attempts", 3))

        with open_session() as db:
            job_row = db.get(AsyncJob, job_id)
            if job_row is not None:
                job_row.status = "processing"
                job_row.attempts += 1
                job_row.updated_at = utcnow()
                db.commit()
                attempt_num = job_row.attempts
            else:
                attempt_num = 1

        try:
            result = await self._dispatch(job_type, payload, job_id)
        except Exception as exc:
            logger.warning("Worker job %s (%s) attempt %s failed: %s", job_id, job_type, attempt_num, exc)
            if attempt_num < max_attempts:
                delay = compute_full_jitter_delay(attempt_num - 1, base_delay=0.05, max_delay=0.5)
                await asyncio.sleep(delay)
                with open_session() as db:
                    job_row = db.get(AsyncJob, job_id)
                    if job_row is not None:
                        job_row.status = "queued"
                        job_row.error_message = str(exc)
                        job_row.updated_at = utcnow()
                        db.commit()
                await self.queue.push_raw(envelope)
                return {"job_id": job_id, "status": "requeued", "attempt": attempt_num}

            with open_session() as db:
                job_row = db.get(AsyncJob, job_id)
                if job_row is not None:
                    job_row.status = "dead_letter"
                    job_row.error_message = str(exc)
                    job_row.updated_at = utcnow()
                    db.commit()
            await self.queue.push_dlq(envelope, str(exc))
            return {"job_id": job_id, "status": "dead_letter", "error": str(exc)}

        with open_session() as db:
            job_row = db.get(AsyncJob, job_id)
            if job_row is not None:
                job_row.status = "completed"
                job_row.result_json = json.dumps(result, default=str)
                job_row.error_message = None
                job_row.updated_at = utcnow()
                db.commit()

        return {"job_id": job_id, "status": "completed", "result": result}

    async def _dispatch(self, job_type: str, payload: dict[str, Any], job_id: str) -> dict[str, Any]:
        if payload.get("force_fail"):
            raise RuntimeError("Forced worker failure for DLQ test")

        if job_type == "ai.deep_forensics":
            res = await run_deep_forensics_job(payload)
            claim_id = payload.get("claim_id")
            if claim_id:
                with open_session() as db:
                    claim = db.get(ClaimVerification, claim_id)
                    if claim is not None:
                        claim.deep_forensic_status = "completed"
                        claim.updated_at = utcnow()
                        db.commit()
                await self.ws_hub.broadcast(
                    f"claim:{claim_id}",
                    {
                        "type": "deep_forensics_completed",
                        "claim_id": claim_id,
                        "job_id": job_id,
                        "result": res,
                    },
                )
            return res

        if job_type == "security.anti_theft_scan":
            found_post_id = payload.get("found_post_id")
            serial = payload.get("serial_or_imei", "")
            anti_theft_status = "clear"
            ceir_meta: dict[str, Any] = {"status": "clear"}
            if serial:
                anti_theft_status, ceir_meta = await self.ai_service.check_ceir_status(serial)
            elif "tamper" in str(payload.get("found_location", "")).lower():
                anti_theft_status = "flagged"

            venue_id = payload.get("venue_id")
            if found_post_id:
                with open_session() as db:
                    fp = db.get(FoundPost, found_post_id)
                    prev_status = fp.anti_theft_status if fp is not None else None
                    if fp is not None:
                        fp.anti_theft_status = anti_theft_status
                    if venue_id and anti_theft_status == "stolen_ceir" and prev_status != "stolen_ceir":
                        venue = db.get(Venue, venue_id)
                        if venue is not None:
                            venue.fraud_alerts_count += 1
                    db.commit()
                await self.cache.invalidate_prefix("fynder:items:found:public:")
                if venue_id:
                    await self.cache.delete(f"fynder:venue:analytics:{venue_id}")

            event = {
                "type": "anti_theft_scan_completed",
                "found_post_id": found_post_id,
                "anti_theft_status": anti_theft_status,
                "job_id": job_id,
            }
            await self.ws_hub.broadcast("alerts:global", event)
            if venue_id:
                await self.ws_hub.broadcast(f"alerts:{venue_id}", event)
            return {"found_post_id": found_post_id, "anti_theft_status": anti_theft_status, "ceir": ceir_meta}

        if job_type == "smart_tag.scan_alert":
            channel = payload.get("masked_alert_channel", "global")
            event = {
                "type": "smart_tag_alert_processed",
                "tag_id": payload.get("tag_id"),
                "item_label": payload.get("item_label"),
                "scan_location": payload.get("scan_location", "Unknown location"),
                "scan_count": payload.get("scan_count", 1),
                "job_id": job_id,
            }
            await self.ws_hub.broadcast(f"alerts:{channel}", event)
            await self.ws_hub.broadcast("alerts:global", event)
            return event

        if job_type == "escrow.settlement_notify":
            claim_id = payload.get("claim_id")
            event = {
                "type": "escrow_settled",
                "claim_id": claim_id,
                "escrow_id": payload.get("escrow_id"),
                "status": payload.get("status"),
                "amount_inr": payload.get("amount_inr"),
                "finder_share_inr": payload.get("finder_share_inr"),
                "platform_fee_inr": payload.get("platform_fee_inr"),
                "handover_hash": payload.get("handover_hash"),
                "job_id": job_id,
            }
            if claim_id:
                await self.ws_hub.broadcast(f"claim:{claim_id}", event)
            await self.ws_hub.broadcast("alerts:global", event)
            return event

        raise ValueError(f"Unknown job_type: {job_type}")


async def run_worker_loop(
    processor: WorkerProcessor,
    stop_event: asyncio.Event,
    *,
    registry: ServiceRegistry | None = None,
    instance_id: str | None = None,
) -> None:
    inst_id = instance_id or f"worker-{uuid.uuid4().hex[:8]}"
    if registry is not None:
        await registry.register("ai-worker", inst_id, host="worker", port=8001)

    hb_interval = max(1.0, processor.settings.SERVICE_HEARTBEAT_TTL_SECONDS / 3.0)
    last_hb = time.monotonic()
    while not stop_event.is_set():
        envelope = await processor.queue.dequeue(timeout=0.2)
        if envelope is not None:
            await processor.process_envelope(envelope)
        if registry is not None and (time.monotonic() - last_hb) >= hb_interval:
            await registry.heartbeat("ai-worker", inst_id)
            last_hb = time.monotonic()

    if registry is not None:
        await registry.deregister("ai-worker", inst_id)


async def _standalone_main() -> None:
    settings = get_settings()
    init_db()
    cache = CacheService(settings.REDIS_URL, settings.CACHE_MAX_ITEMS)
    await cache.connect()
    queue = MessageQueue(settings.REDIS_URL)
    await queue.connect()
    registry = ServiceRegistry(settings.REDIS_URL, settings.SERVICE_HEARTBEAT_TTL_SECONDS)
    await registry.connect()
    ws_hub = WebSocketHub(settings.REDIS_URL)
    await ws_hub.start()
    breakers = CircuitBreakerRegistry(settings.CB_FAILURE_THRESHOLD, settings.CB_RECOVERY_SECONDS)
    retry_tracker = RetryMetricsTracker()
    ai_service = AIVerificationService(settings, cache, breakers, retry_tracker)

    processor = WorkerProcessor(settings, queue, cache, ws_hub, ai_service)
    stop_event = asyncio.Event()

    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        with contextlib.suppress(NotImplementedError):
            loop.add_signal_handler(sig, stop_event.set)

    logger.info("FYNDER Worker started (queue=%s)", queue.backend_name)
    try:
        await run_worker_loop(processor, stop_event, registry=registry)
    finally:
        await ws_hub.stop()
        await registry.close()
        await queue.close()
        await cache.close()


if __name__ == "__main__":
    asyncio.run(_standalone_main())
