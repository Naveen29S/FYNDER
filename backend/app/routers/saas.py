from __future__ import annotations

import re
import uuid

from fastapi import APIRouter, Depends, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import EscrowTx, FoundPost, Venue, VenueSubscription, ensure_utc, utcnow
from app.schemas import (
    PlatformRevenueResponse,
    SaasOnboardRequest,
    SaasPlanResponse,
    SaasSubscriptionResponse,
)
from app.services.firestore_service import sync_document

router = APIRouter(prefix="/api/v1/saas", tags=["saas"])

PLAN_CATALOG: dict[str, dict] = {
    "starter": {
        "tier": "starter",
        "name": "Starter Safe-Drop",
        "monthly_inr": 0.0,
        "tag_quota": 25,
        "api_quota_rpm": 60,
        "features": [
            "Up to 25 Smart QR tags / month",
            "Public Safe-Drop map listing",
            "Good-Samaritan PDF custody receipts",
        ],
    },
    "pro": {
        "tier": "pro",
        "name": "Transit Hub Pro",
        "monthly_inr": 2499.0,
        "tag_quota": 500,
        "api_quota_rpm": 300,
        "features": [
            "Up to 500 Smart QR tags / month",
            "15s Bulk Venue Intake & CEIR checks",
            "Zero-PII CSV Audit Exports & Dispute Desk",
        ],
    },
    "enterprise": {
        "tier": "enterprise",
        "name": "Enterprise Airport & Metro",
        "monthly_inr": 9999.0,
        "tag_quota": 10000,
        "api_quota_rpm": 1200,
        "features": [
            "Unlimited terminals & multi-bay RBAC",
            "Dedicated SLA & custom webhook alerts",
            "On-chain Polygon escrow audit trail",
        ],
    },
}


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.strip().lower()).strip("-")
    return slug[:36] or uuid.uuid4().hex[:8]


@router.get("/plans", response_model=list[SaasPlanResponse])
async def list_saas_plans() -> list[SaasPlanResponse]:
    return [SaasPlanResponse(**PLAN_CATALOG[key]) for key in ("starter", "pro", "enterprise")]


@router.post("/onboard", response_model=SaasSubscriptionResponse, status_code=status.HTTP_201_CREATED)
async def onboard_venue_saas(
    body: SaasOnboardRequest,
    db: Session = Depends(get_db),
) -> SaasSubscriptionResponse:
    plan = PLAN_CATALOG[body.plan_tier]
    venue_name = body.venue_name.strip()
    city = body.city.strip()
    venue_type = body.venue_type.strip().lower()
    venue_id = f"venue-{_slugify(venue_name)}"

    venue = db.get(Venue, venue_id)
    now = utcnow()
    if venue is None:
        venue = Venue(
            id=venue_id,
            name=venue_name,
            venue_type=venue_type,
            city=city,
            address=(body.address or f"{venue_name}, {city}").strip(),
            operating_hours=(body.operating_hours or "06:00 - 23:00").strip(),
            is_safe_drop=True,
            api_quota_rpm=plan["api_quota_rpm"],
            created_at=now,
        )
        db.add(venue)
    else:
        venue.name = venue_name
        venue.venue_type = venue_type
        venue.city = city
        if body.address:
            venue.address = body.address.strip()
        if body.operating_hours:
            venue.operating_hours = body.operating_hours.strip()
        venue.is_safe_drop = True
        venue.api_quota_rpm = plan["api_quota_rpm"]

    sub = VenueSubscription(
        id=f"sub-{uuid.uuid4().hex[:12]}",
        venue_id=venue_id,
        venue_name=venue_name,
        city=city,
        plan_tier=body.plan_tier,
        monthly_inr=float(plan["monthly_inr"]),
        tag_quota=int(plan["tag_quota"]),
        status="active",
        billing_ref=f"FYNDER-B2B-{uuid.uuid4().hex[:8].upper()}",
        created_at=now,
    )
    db.add(sub)
    db.commit()
    db.refresh(sub)

    sync_document(
        "venue_subscriptions",
        sub.id,
        {
            "id": sub.id,
            "venue_id": sub.venue_id,
            "venue_name": sub.venue_name,
            "city": sub.city,
            "plan_tier": sub.plan_tier,
            "monthly_inr": sub.monthly_inr,
            "tag_quota": sub.tag_quota,
            "status": sub.status,
        },
    )

    return SaasSubscriptionResponse(
        id=sub.id,
        venue_id=sub.venue_id,
        venue_name=sub.venue_name,
        city=sub.city,
        plan_tier=sub.plan_tier,
        monthly_inr=sub.monthly_inr,
        tag_quota=sub.tag_quota,
        status=sub.status,
        billing_ref=sub.billing_ref,
        created_at=ensure_utc(sub.created_at) or sub.created_at,
    )


@router.get("/revenue", response_model=PlatformRevenueResponse)
async def get_platform_revenue(db: Session = Depends(get_db)) -> PlatformRevenueResponse:
    released_volume = float(
        db.execute(
            select(func.coalesce(func.sum(EscrowTx.amount_inr), 0.0)).where(EscrowTx.status == "released")
        ).scalar_one()
        or 0.0
    )
    commission = round(released_volume * 0.15, 2)

    active_subs_count = int(
        db.execute(
            select(func.count()).select_from(VenueSubscription).where(VenueSubscription.status == "active")
        ).scalar_one()
    )
    monthly_mrr = float(
        db.execute(
            select(func.coalesce(func.sum(VenueSubscription.monthly_inr), 0.0)).where(
                VenueSubscription.status == "active"
            )
        ).scalar_one()
        or 0.0
    )
    total_recovered = int(
        db.execute(select(func.count()).select_from(FoundPost).where(FoundPost.status == "recovered")).scalar_one()
    )
    safe_drop_venues = int(
        db.execute(select(func.count()).select_from(Venue).where(Venue.is_safe_drop.is_(True))).scalar_one()
    )

    return PlatformRevenueResponse(
        total_escrow_volume_inr=round(released_volume, 2),
        platform_commission_inr=commission,
        active_subscriptions_count=active_subs_count,
        monthly_saas_mrr_inr=round(monthly_mrr, 2),
        total_recovered_items=total_recovered,
        active_safe_drop_venues=safe_drop_venues,
    )
