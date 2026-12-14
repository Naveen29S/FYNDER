from __future__ import annotations

import hashlib
import io
import uuid
from typing import Literal

import qrcode
import qrcode.image.svg
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import SmartTag, ensure_utc, utcnow
from app.schemas import SmartTagCreate, SmartTagOut, SmartTagPublicInfoOut, SmartTagPublicScanOut
from app.services.cache_service import CacheService
from app.services.message_queue import MessageQueue
from app.services.ws_hub import WebSocketHub

router = APIRouter(prefix="/api/v1/tags", tags=["smart-tags"])


def _render_qr_svg(tag_id: str) -> str:
    qr = qrcode.QRCode(box_size=8, border=2)
    qr.add_data(f"https://fynder.app/api/v1/tags/scan/{tag_id}")
    qr.make(fit=True)
    img = qr.make_image(image_factory=qrcode.image.svg.SvgPathImage)
    buf = io.BytesIO()
    img.save(buf)
    return buf.getvalue().decode("utf-8")


def _to_smart_tag_out(tag: SmartTag) -> SmartTagOut:
    return SmartTagOut(
        tag_id=tag.tag_id,
        item_label=tag.item_label,
        category=tag.category,
        owner_hash=tag.owner_hash,
        masked_alert_channel=tag.masked_alert_channel,
        scan_count=tag.scan_count,
        last_scan_location=tag.last_scan_location,
        status=tag.status,
        finder_note=tag.finder_note,
        reward_offer=tag.reward_offer,
        qr_svg=_render_qr_svg(tag.tag_id),
        created_at=ensure_utc(tag.created_at) or tag.created_at,
    )


@router.get("", response_model=list[SmartTagOut])
async def list_smart_tags(db: Session = Depends(get_db)) -> list[SmartTagOut]:
    rows = db.execute(select(SmartTag).order_by(SmartTag.created_at.desc())).scalars().all()
    return [_to_smart_tag_out(t) for t in rows]


@router.post("/create", response_model=SmartTagOut, status_code=status.HTTP_201_CREATED)
async def create_smart_tag(
    request: Request,
    body: SmartTagCreate,
    db: Session = Depends(get_db),
) -> SmartTagOut:
    tag_id = (body.tag_id or f"FYN-TAG-{uuid.uuid4().hex[:6].upper()}").strip().upper()
    existing = db.get(SmartTag, tag_id)
    if existing is not None:
        raise HTTPException(status_code=409, detail=f"Smart tag '{tag_id}' already exists")

    owner_hash = hashlib.sha256(body.owner_id.encode("utf-8")).hexdigest()[:16]
    tag = SmartTag(
        tag_id=tag_id,
        owner_id=body.owner_id,
        item_label=body.item_label.strip(),
        category=body.category.strip().lower(),
        owner_hash=owner_hash,
        masked_alert_channel=f"tag-{owner_hash[:8]}",
        scan_count=0,
        status="active",
        finder_note=body.finder_note.strip()[:240] if body.finder_note else None,
        reward_offer=body.reward_offer,
        created_at=utcnow(),
    )
    db.add(tag)
    db.commit()
    db.refresh(tag)

    cache: CacheService = request.app.state.cache
    await cache.delete(f"fynder:tags:scan:{tag_id}")

    return _to_smart_tag_out(tag)


class SmartTagUpdateRequest(BaseModel):
    is_active: bool | None = None
    status: Literal["active", "lost", "disabled", "paused"] | None = None
    style_preset: Literal["keychain", "luggage", "sticker"] | None = None
    item_label: str | None = Field(default=None, min_length=2, max_length=160)
    finder_note: str | None = Field(default=None, max_length=240)
    reward_offer: int | None = Field(default=None, ge=0)


class SmartTagScanBody(BaseModel):
    location: str | None = Field(default=None, max_length=200)


@router.patch("/{tag_id}", response_model=SmartTagOut)
async def update_smart_tag(
    request: Request,
    tag_id: str,
    body: SmartTagUpdateRequest,
    db: Session = Depends(get_db),
) -> SmartTagOut:
    normalized = tag_id.strip().upper()
    tag = db.get(SmartTag, normalized)
    if tag is None:
        raise HTTPException(status_code=404, detail="FYNDER Smart QR Tag not found")

    if body.is_active is not None:
        tag.is_active = body.is_active
        tag.status = "active" if body.is_active else "disabled"
    if body.status is not None:
        tag.status = body.status
        tag.is_active = body.status in {"active", "lost"}
    if body.style_preset is not None:
        tag.style_preset = body.style_preset
    if body.item_label is not None:
        tag.item_label = body.item_label.strip()
    if body.finder_note is not None:
        tag.finder_note = body.finder_note.strip()[:240] or None
    if body.reward_offer is not None:
        tag.reward_offer = body.reward_offer

    db.commit()
    db.refresh(tag)

    cache: CacheService = request.app.state.cache
    await cache.delete(f"fynder:tags:scan:{normalized}")

    return _to_smart_tag_out(tag)


@router.get("/public/{tag_id}", response_model=SmartTagPublicInfoOut)
async def get_smart_tag_public_info(
    tag_id: str,
    db: Session = Depends(get_db),
) -> SmartTagPublicInfoOut:
    """Zero-leakage public Smart QR info for ?tag= landing page without incrementing scan_count."""
    normalized = tag_id.strip().upper()
    tag = db.get(SmartTag, normalized)
    if tag is None:
        raise HTTPException(status_code=404, detail="FYNDER Smart QR Tag not found")

    return SmartTagPublicInfoOut(
        tag_id=tag.tag_id,
        item_label=tag.item_label,
        category=tag.category,
        status=tag.status,
        finder_note=tag.finder_note,
        reward_offer=tag.reward_offer,
        masked_alert_channel=tag.masked_alert_channel,
    )


async def _dispatch_scan_alert(
    request: Request,
    tag: SmartTag,
    location: str,
    db: Session,
) -> bool:
    if tag.status in {"disabled", "paused"}:
        return False

    now = utcnow()
    tag.scan_count += 1
    tag.last_scan_location = location.strip()[:200]
    tag.last_scanned_at = now
    db.commit()
    db.refresh(tag)

    queue: MessageQueue = request.app.state.queue
    ws_hub: WebSocketHub = request.app.state.ws_hub
    alert_payload = {
        "tag_id": tag.tag_id,
        "item_label": tag.item_label,
        "masked_alert_channel": tag.masked_alert_channel,
        "scan_location": tag.last_scan_location,
        "scan_count": tag.scan_count,
    }
    await queue.enqueue(db, "smart_tag.scan_alert", alert_payload)
    await ws_hub.broadcast(
        f"alerts:{tag.masked_alert_channel}",
        {"type": "smart_tag_scanned", **alert_payload},
    )
    await ws_hub.broadcast(
        "alerts:global",
        {"type": "smart_tag_scanned", **alert_payload},
    )
    return True


@router.post("/scan/{tag_id}", response_model=SmartTagPublicScanOut)
async def submit_smart_tag_scan(
    request: Request,
    tag_id: str,
    location: str = Query(default="Transit Corridor Scan"),
    body: SmartTagScanBody | None = None,
    db: Session = Depends(get_db),
) -> SmartTagPublicScanOut:
    normalized = tag_id.strip().upper()
    tag = db.get(SmartTag, normalized)
    if tag is None:
        raise HTTPException(status_code=404, detail="FYNDER Smart QR Tag not found")

    resolved_loc = (body.location.strip() if body and body.location else location.strip()) or "Transit Corridor Scan"
    dispatched = await _dispatch_scan_alert(request, tag, resolved_loc, db)

    return SmartTagPublicScanOut(
        tag_id=tag.tag_id,
        item_label=tag.item_label,
        category=tag.category,
        masked_alert_channel=tag.masked_alert_channel,
        scan_count=tag.scan_count,
        last_scan_location=tag.last_scan_location,
        status=tag.status,
        finder_note=tag.finder_note,
        reward_offer=tag.reward_offer,
        alert_dispatched=dispatched,
    )


@router.get("/scan/{tag_id}", response_model=SmartTagPublicScanOut)
async def scan_smart_tag(
    request: Request,
    response: Response,
    tag_id: str,
    location: str = Query(default="Transit Corridor Scan"),
    notify: bool = Query(default=True),
    db: Session = Depends(get_db),
) -> SmartTagPublicScanOut:
    normalized = tag_id.strip().upper()
    cache: CacheService = request.app.state.cache
    cache_key = f"fynder:tags:scan:{normalized}"

    tag = db.get(SmartTag, normalized)
    if tag is None:
        raise HTTPException(status_code=404, detail="FYNDER Smart QR Tag not found")

    cached = await cache.get(cache_key)
    if cached.hit and isinstance(cached.value, dict):
        response.headers["X-Cache"] = "HIT"
        response.headers["X-Cache-TTL"] = str(cached.ttl_remaining)
        if cached.etag:
            response.headers["ETag"] = cached.etag
    else:
        meta_payload = {
            "tag_id": tag.tag_id,
            "item_label": tag.item_label,
            "category": tag.category,
            "masked_alert_channel": tag.masked_alert_channel,
            "status": tag.status,
        }
        etag = await cache.set(cache_key, meta_payload, ttl_seconds=300)
        response.headers["X-Cache"] = "MISS"
        response.headers["X-Cache-TTL"] = "300"
        response.headers["ETag"] = etag

    dispatched = False
    if notify:
        dispatched = await _dispatch_scan_alert(request, tag, location, db)

    return SmartTagPublicScanOut(
        tag_id=tag.tag_id,
        item_label=tag.item_label,
        category=tag.category,
        masked_alert_channel=tag.masked_alert_channel,
        scan_count=tag.scan_count,
        last_scan_location=tag.last_scan_location,
        status=tag.status,
        finder_note=tag.finder_note,
        reward_offer=tag.reward_offer,
        alert_dispatched=dispatched,
    )
