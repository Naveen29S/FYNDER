from __future__ import annotations

import argparse
import asyncio
import logging
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import init_db, open_session
from app.models import (
    ClaimVerification,
    EscrowTx,
    FoundPost,
    LockscreenChallenge,
    LostPost,
    Venue,
    VenueIntakeRecord,
    ensure_utc,
    utcnow,
)
from app.resilience.circuit_breaker import CircuitBreakerRegistry
from app.resilience.retry import RetryMetricsTracker
from app.services.cache_service import CacheService
from app.services.escrow_service import EscrowService
from app.services.service_registry import ServiceRegistry

logger = logging.getLogger("fynder.cron")


class CronScheduler:
    def __init__(
        self,
        escrow_service: EscrowService,
        cache: CacheService,
        registry: ServiceRegistry,
    ) -> None:
        self.escrow_service = escrow_service
        self.cache = cache
        self.registry = registry
        self.last_run_at: str | None = None
        self.last_summary: dict[str, Any] = {}
        self.total_runs: int = 0

    async def run_once(self, db: Session) -> dict[str, Any]:
        now = utcnow()
        refunded_ids: list[str] = []

        # 1. 14-Day Expired Escrow Auto-Refund Sweep
        locked_rows = db.execute(select(EscrowTx).where(EscrowTx.status == "locked")).scalars().all()
        for escrow in locked_rows:
            exp = ensure_utc(escrow.expires_at)
            if exp is not None and exp <= now:
                try:
                    await self.escrow_service.process_auto_refund(db, escrow=escrow, simulate_expiry=False)
                    refunded_ids.append(escrow.id)
                except Exception as exc:
                    db.rollback()
                    logger.warning("Auto-refund failed for escrow %s: %s", escrow.id, exc)

        if refunded_ids:
            await self.cache.invalidate_prefix("fynder:items:lost:public:")
            await self.cache.invalidate_prefix("fynder:items:found:public:")

        # 2. Venue Analytics Rollup
        venues = db.execute(select(Venue)).scalars().all()
        venues_updated = 0
        for venue in venues:
            recovered_cnt = int(
                db.execute(
                    select(func.count())
                    .select_from(FoundPost)
                    .where(FoundPost.venue_id == venue.id, FoundPost.status == "recovered")
                ).scalar_one()
            )
            fraud_cnt = int(
                db.execute(
                    select(func.count())
                    .select_from(VenueIntakeRecord)
                    .where(VenueIntakeRecord.venue_id == venue.id, VenueIntakeRecord.anti_theft_flagged.is_(True))
                ).scalar_one()
            )
            bounty_sum = float(
                db.execute(
                    select(func.coalesce(func.sum(EscrowTx.amount_inr), 0.0))
                    .select_from(EscrowTx)
                    .join(ClaimVerification, ClaimVerification.id == EscrowTx.claim_id)
                    .join(FoundPost, FoundPost.id == ClaimVerification.found_post_id)
                    .where(FoundPost.venue_id == venue.id)
                ).scalar_one()
                or 0.0
            )
            venue.monthly_recovered_count = max(venue.monthly_recovered_count, recovered_cnt)
            venue.fraud_alerts_count = max(venue.fraud_alerts_count, fraud_cnt)
            venue.bounty_volume_inr = max(venue.bounty_volume_inr, round(bounty_sum, 2))
            venues_updated += 1
        db.commit()
        await self.cache.invalidate_prefix("fynder:venue:analytics:")

        # 3. Stale Lockscreen OTP Challenge & Service Registry Hygiene
        expired_otps = 0
        pending_otps = db.execute(
            select(LockscreenChallenge).where(LockscreenChallenge.status == "pending")
        ).scalars().all()
        for ch in pending_otps:
            ch_exp = ensure_utc(ch.expires_at)
            if ch_exp is not None and ch_exp <= now:
                ch.status = "expired"
                lp = db.get(LostPost, ch.lost_post_id)
                if lp is not None and lp.lockscreen_otp == ch.otp_code:
                    lp.lockscreen_otp = None
                expired_otps += 1
        if expired_otps:
            db.commit()

        pruned_services = await self.registry.prune_expired()

        self.total_runs += 1
        self.last_run_at = now.isoformat()
        self.last_summary = {
            "run_at": self.last_run_at,
            "auto_refunded_count": len(refunded_ids),
            "auto_refunded_escrow_ids": refunded_ids,
            "venues_rolled_up": venues_updated,
            "expired_otps_pruned": expired_otps,
            "stale_services_pruned": pruned_services,
        }
        return self.last_summary

    def status(self) -> dict[str, Any]:
        return {
            "total_runs": self.total_runs,
            "last_run_at": self.last_run_at,
            "last_summary": self.last_summary,
        }


async def _cli_once() -> None:
    settings = get_settings()
    init_db()
    cache = CacheService(settings.REDIS_URL, settings.CACHE_MAX_ITEMS)
    await cache.connect()
    registry = ServiceRegistry(settings.REDIS_URL, settings.SERVICE_HEARTBEAT_TTL_SECONDS)
    await registry.connect()
    breakers = CircuitBreakerRegistry(settings.CB_FAILURE_THRESHOLD, settings.CB_RECOVERY_SECONDS)
    retry_tracker = RetryMetricsTracker()
    escrow = EscrowService(settings, breakers, retry_tracker)
    scheduler = CronScheduler(escrow, cache, registry)

    with open_session() as db:
        summary = await scheduler.run_once(db)
        print(summary)

    await registry.close()
    await cache.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="FYNDER Cron Scheduler")
    parser.add_argument("--once", action="store_true", help="Run one cron sweep and exit")
    args = parser.parse_args()
    if args.once:
        asyncio.run(_cli_once())
    else:
        asyncio.run(_cli_once())


if __name__ == "__main__":
    main()
