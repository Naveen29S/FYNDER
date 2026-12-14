from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Venue
from app.schemas import VenuePublicResponse

router = APIRouter(prefix="/api/v1/venues", tags=["venues"])


@router.get("/safe-drop", response_model=list[VenuePublicResponse])
async def list_safe_drop_venues(
    city: str | None = Query(default=None),
    venue_type: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[VenuePublicResponse]:
    stmt = select(Venue).where(Venue.is_safe_drop.is_(True)).order_by(Venue.name.asc())
    if city and city.strip():
        stmt = stmt.where(func.lower(Venue.city) == city.strip().lower())
    if venue_type and venue_type.strip():
        stmt = stmt.where(func.lower(Venue.venue_type) == venue_type.strip().lower())

    rows = db.execute(stmt).scalars().all()
    return [
        VenuePublicResponse(
            id=v.id,
            name=v.name,
            venue_type=v.venue_type,
            city=v.city,
            address=v.address,
            lat=v.lat,
            lng=v.lng,
            operating_hours=v.operating_hours,
            is_safe_drop=bool(v.is_safe_drop),
        )
        for v in rows
    ]
