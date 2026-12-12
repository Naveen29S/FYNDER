from __future__ import annotations

import json
import math
import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import EscrowTx, FoundPost, LostPost, Venue, ensure_utc, utcnow
from app.schemas import FoundPostCreatedOut, FoundPostPublicOut, LostPostPublicOut
from app.services.ai_verification_service import MAX_UPLOAD_BYTES, AIVerificationService, sha256_normalized
from app.services.cache_service import CacheService
from app.services.escrow_service import EscrowService
from app.services.message_queue import MessageQueue

router = APIRouter(prefix="/api/v1/items", tags=["items"])

FORBIDDEN_FINDER_FIELDS = frozenset(
    {
        "description",
        "finder_description",
        "notes",
        "finder_notes",
        "question",
        "questions",
        "finder_question",
        "comments",
        "comment",
        "message",
        "finder_comment",
        "item_description",
    }
)


def _parse_dt(raw: str | None) -> datetime:
    if not raw:
        return utcnow()
    cleaned = raw.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    dt = datetime.fromisoformat(cleaned)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _etag_matches(if_none_match: str | None, etag: str | None) -> bool:
    if not if_none_match or not etag:
        return False
    for raw_tag in if_none_match.split(","):
        candidate = raw_tag.strip()
        if candidate == "*" or candidate.removeprefix("W/") == etag:
            return True
    return False


def _attach_cache_headers(response: Response, hit: bool, ttl: int, etag: str | None) -> None:
    response.headers["X-Cache"] = "HIT" if hit else "MISS"
    response.headers["X-Cache-TTL"] = str(ttl)
    response.headers["Cache-Control"] = f"public, max-age={ttl}"
    if etag:
        response.headers["ETag"] = etag


async def _read_bounded_upload(upload: Any, max_bytes: int = MAX_UPLOAD_BYTES) -> bytes:
    declared_size = getattr(upload, "size", None)
    if declared_size is not None and declared_size > max_bytes:
        raise HTTPException(
            status_code=400,
            detail=f"Uploaded file exceeds max size of {max_bytes // (1024 * 1024)} MB",
        )
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=400,
                detail=f"Uploaded file exceeds max size of {max_bytes // (1024 * 1024)} MB",
            )
        chunks.append(chunk)
    return b"".join(chunks)


def _clean_opt(val: Any) -> str | None:
    if val is None:
        return None
    s = str(val).strip()
    return s or None


@router.post("/lost", response_model=LostPostPublicOut, status_code=status.HTTP_201_CREATED)
async def create_lost_post(request: Request, db: Session = Depends(get_db)) -> LostPostPublicOut:
    content_type = request.headers.get("content-type", "").lower()
    ai_service: AIVerificationService = request.app.state.ai_service
    escrow_service: EscrowService = request.app.state.escrow_service
    cache: CacheService = request.app.state.cache

    data: dict[str, Any]
    prior_photo_path: str | None = None
    prior_photo_phash: str | None = None
    travel_proof_path: str | None = None
    receipt_path: str | None = None

    if "application/json" in content_type:
        try:
            raw_json = await request.json()
        except Exception as exc:
            raise HTTPException(status_code=422, detail=f"Invalid JSON payload: {exc}") from exc
        if not isinstance(raw_json, dict):
            raise HTTPException(status_code=422, detail="JSON body must be an object")
        data = raw_json
    else:
        form = await request.form()
        data = {}
        for k, v in form.multi_items():
            if hasattr(v, "read"):
                raw_bytes = await _read_bounded_upload(v, MAX_UPLOAD_BYTES)
                if not raw_bytes:
                    continue
                if k == "prior_photo_file":
                    try:
                        proc = ai_service.process_upload_in_ram(raw_bytes, kind="prior", apply_blur=False)
                        prior_photo_path = proc.private_path
                        prior_photo_phash = proc.phash
                    except ValueError as exc:
                        raise HTTPException(status_code=400, detail=str(exc)) from exc
                elif k in {"travel_proof_file", "receipt_file"}:
                    kind = "travel" if k == "travel_proof_file" else "receipt"
                    if raw_bytes.startswith(b"%PDF-"):
                        ai_service.settings.private_path.mkdir(parents=True, exist_ok=True)
                        pdf_path = ai_service.settings.private_path / f"{uuid.uuid4().hex[:14]}_{kind}.pdf"
                        pdf_path.write_bytes(raw_bytes)
                        saved_path = str(pdf_path)
                    else:
                        try:
                            proc = ai_service.process_upload_in_ram(raw_bytes, kind=kind, apply_blur=False)
                            saved_path = proc.private_path
                        except ValueError as exc:
                            raise HTTPException(status_code=400, detail=f"Invalid {k}: {exc}") from exc
                    if k == "travel_proof_file":
                        travel_proof_path = saved_path
                    else:
                        receipt_path = saved_path
            else:
                data[k] = v

    title = str(data.get("title", "")).strip()
    lost_location = str(data.get("lost_location", "")).strip()
    if len(title) < 2 or len(title) > 200 or len(lost_location) < 2 or len(lost_location) > 200:
        raise HTTPException(status_code=422, detail="title and lost_location must be 2..200 characters")

    category = str(data.get("category") or "other").strip().lower()
    if len(category) > 64:
        raise HTTPException(status_code=422, detail="category must be <= 64 characters")

    raw_otp = _clean_opt(data.get("lockscreen_otp"))
    lockscreen_otp = raw_otp.upper() if raw_otp else None
    if lockscreen_otp and len(lockscreen_otp) > 32:
        raise HTTPException(status_code=422, detail="lockscreen_otp must be <= 32 characters")

    try:
        lost_at = _parse_dt(data.get("lost_at"))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=f"Invalid lost_at datetime: {exc}") from exc

    raw_reward = data.get("reward_inr")
    try:
        reward_inr = float(0.0 if raw_reward in (None, "") else raw_reward)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail="reward_inr must be a valid number") from exc
    if not math.isfinite(reward_inr) or reward_inr < 0:
        raise HTTPException(status_code=422, detail="reward_inr must be a finite number >= 0")

    escrow_mode = str(data.get("escrow_mode") or "upi_escrow")
    if escrow_mode not in {"web3", "upi_escrow"}:
        raise HTTPException(status_code=422, detail="escrow_mode must be 'web3' or 'upi_escrow'")

    user = getattr(request.state, "user", None) or {}
    owner_id = str(data.get("owner_id") or user.get("id") or "usr-citizen-ananya")[:64]

    serial_raw = _clean_opt(data.get("serial_or_imei"))
    id_last4_raw = _clean_opt(data.get("id_last4"))
    id_holder_name = _clean_opt(data.get("id_holder_name"))
    declared_contents = _clean_opt(data.get("declared_contents"))
    travel_proof_text = _clean_opt(data.get("travel_proof_text"))
    receipt_text = _clean_opt(data.get("receipt_text"))
    smart_tag_raw = _clean_opt(data.get("smart_tag_id"))

    post = LostPost(
        id=f"lost-{uuid.uuid4().hex[:12]}",
        owner_id=owner_id,
        title=title,
        category=category,
        description=str(data.get("description") or "").strip(),
        lost_location=lost_location,
        lost_at=lost_at,
        reward_inr=reward_inr,
        escrow_mode=escrow_mode,
        serial_hash_sha256=sha256_normalized(serial_raw) if serial_raw else None,
        lockscreen_otp=lockscreen_otp,
        id_last4_hash=sha256_normalized(id_last4_raw) if id_last4_raw else None,
        id_holder_name=id_holder_name[:120] if id_holder_name else None,
        declared_contents=declared_contents,
        travel_proof_path=travel_proof_path,
        travel_proof_text=travel_proof_text,
        prior_photo_path=prior_photo_path,
        prior_photo_phash=prior_photo_phash,
        receipt_path=receipt_path,
        receipt_text=receipt_text,
        smart_tag_id=smart_tag_raw.upper()[:64] if smart_tag_raw else None,
        status="open",
        created_at=utcnow(),
    )
    db.add(post)
    db.flush()

    escrow_status = None
    escrow_expires = None
    if post.reward_inr > 0:
        try:
            escrow = await escrow_service.lock_bounty(db, lost_post=post)
        except Exception:
            db.rollback()
            raise
        escrow_status = escrow.status
        escrow_expires = escrow.expires_at
    else:
        db.commit()
    db.refresh(post)

    await cache.invalidate_prefix("fynder:items:lost:public:")

    return LostPostPublicOut(
        id=post.id,
        owner_id=post.owner_id,
        title=post.title,
        category=post.category,
        description=post.description,
        lost_location=post.lost_location,
        lost_at=ensure_utc(post.lost_at) or post.lost_at,
        reward_inr=post.reward_inr,
        escrow_mode=post.escrow_mode,
        smart_tag_id=post.smart_tag_id,
        status=post.status,
        escrow_status=escrow_status,
        escrow_expires_at=ensure_utc(escrow_expires),
        created_at=ensure_utc(post.created_at) or post.created_at,
    )


@router.get("/lost", response_model=list[LostPostPublicOut])
async def list_lost_posts(
    request: Request,
    response: Response,
    category: str | None = None,
    status_filter: str | None = None,
    db: Session = Depends(get_db),
) -> list[LostPostPublicOut] | Response:
    cache: CacheService = request.app.state.cache
    query_hash = cache.make_query_hash({"category": category, "status": status_filter})
    cache_key = f"fynder:items:lost:public:{query_hash}"

    cached = await cache.get(cache_key)
    if cached.hit and isinstance(cached.value, list):
        if _etag_matches(request.headers.get("if-none-match"), cached.etag):
            resp = Response(status_code=status.HTTP_304_NOT_MODIFIED)
            _attach_cache_headers(resp, True, cached.ttl_remaining, cached.etag)
            return resp
        _attach_cache_headers(response, True, cached.ttl_remaining, cached.etag)
        return [LostPostPublicOut(**row) for row in cached.value]

    stmt = select(LostPost).order_by(LostPost.created_at.desc())
    if category:
        stmt = stmt.where(LostPost.category == category.lower())
    if status_filter:
        stmt = stmt.where(LostPost.status == status_filter.lower())
    posts = db.execute(stmt).scalars().all()

    escrow_by_lost: dict[str, EscrowTx] = {}
    if posts:
        lost_ids = [p.id for p in posts]
        escrows = (
            db.execute(
                select(EscrowTx)
                .where(EscrowTx.lost_post_id.in_(lost_ids))
                .order_by(EscrowTx.locked_at.asc())
            )
            .scalars()
            .all()
        )
        escrow_by_lost = {e.lost_post_id: e for e in escrows}

    payload = []
    for p in posts:
        esc = escrow_by_lost.get(p.id)
        item = LostPostPublicOut(
            id=p.id,
            owner_id=p.owner_id,
            title=p.title,
            category=p.category,
            description=p.description,
            lost_location=p.lost_location,
            lost_at=ensure_utc(p.lost_at) or p.lost_at,
            reward_inr=p.reward_inr,
            escrow_mode=p.escrow_mode,
            smart_tag_id=p.smart_tag_id,
            status=p.status,
            escrow_status=esc.status if esc else None,
            escrow_expires_at=ensure_utc(esc.expires_at) if esc else None,
            created_at=ensure_utc(p.created_at) or p.created_at,
        )
        payload.append(item.model_dump(mode="json"))

    etag = await cache.set(cache_key, payload, ttl_seconds=30)
    _attach_cache_headers(response, False, 30, etag)
    return [LostPostPublicOut(**row) for row in payload]


@router.post("/found", response_model=FoundPostCreatedOut, status_code=status.HTTP_201_CREATED)
async def create_found_post(request: Request, db: Session = Depends(get_db)) -> FoundPostCreatedOut:
    form = await request.form()

    # Enforce strict Zero-Leakage finder input constraint (case-insensitive)
    for key, val in form.multi_items():
        norm_key = key.strip().lower()
        if norm_key in FORBIDDEN_FINDER_FIELDS and (hasattr(val, "read") or str(val or "").strip()):
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Zero-leakage rule violation: field '{key}' is forbidden on found uploads. "
                    "Submit only photo(s), found_location, and category."
                ),
            )

    ext_file = form.get("exterior_photo")
    if ext_file is None or not hasattr(ext_file, "read"):
        raise HTTPException(status_code=422, detail="exterior_photo image file is required")

    found_location = str(form.get("found_location") or "").strip()
    if len(found_location) < 2 or len(found_location) > 200:
        raise HTTPException(status_code=422, detail="found_location must be 2..200 characters")

    category = str(form.get("category") or "other").strip().lower()
    if len(category) > 64:
        raise HTTPException(status_code=422, detail="category must be <= 64 characters")
    venue_id = (str(form.get("venue_id") or "").strip()[:64]) or None
    user = getattr(request.state, "user", None) or {}
    finder_id = str(form.get("finder_id") or user.get("id") or "usr-finder-priya")[:64]

    ai_service: AIVerificationService = request.app.state.ai_service
    queue: MessageQueue = request.app.state.queue
    cache: CacheService = request.app.state.cache

    ext_bytes = await _read_bounded_upload(ext_file, MAX_UPLOAD_BYTES)
    try:
        ext_proc = ai_service.process_upload_in_ram(ext_bytes, kind="exterior", apply_blur=True)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    interior_path: str | None = None
    int_file = form.get("interior_photo")
    if int_file is not None and hasattr(int_file, "read"):
        int_bytes = await _read_bounded_upload(int_file, MAX_UPLOAD_BYTES)
        if int_bytes:
            try:
                int_proc = ai_service.process_upload_in_ram(int_bytes, kind="interior", apply_blur=False)
                interior_path = int_proc.private_path
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=f"Invalid interior_photo: {exc}") from exc

    raw_found_at = form.get("found_at")
    if raw_found_at and str(raw_found_at).strip():
        try:
            internal_found_at = _parse_dt(str(raw_found_at))
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=f"Invalid found_at: {exc}") from exc
    elif ext_proc.exif_datetime_original is not None:
        internal_found_at = ext_proc.exif_datetime_original
    else:
        internal_found_at = utcnow()

    serial_raw = _clean_opt(form.get("serial_or_imei"))
    id_last4_raw = _clean_opt(form.get("id_last4"))
    interior_tokens = _clean_opt(form.get("interior_tokens"))
    smart_tag_raw = _clean_opt(form.get("smart_tag_id"))
    smart_tag_id = smart_tag_raw.upper() if smart_tag_raw else None

    initial_anti_theft = "queued"
    if serial_raw:
        ceir_status, _ = await ai_service.check_ceir_status(serial_raw)
        if ceir_status == "stolen_ceir":
            initial_anti_theft = "stolen_ceir"
            if venue_id:
                venue = db.get(Venue, venue_id)
                if venue is not None:
                    venue.fraud_alerts_count += 1

    found = FoundPost(
        id=f"found-{uuid.uuid4().hex[:12]}",
        finder_id=finder_id,
        venue_id=venue_id,
        category=category,
        found_location=found_location,
        blurred_exterior_url=ext_proc.blurred_url,
        private_exterior_path=ext_proc.private_path,
        private_interior_path=interior_path,
        found_at=internal_found_at,
        exif_datetime_original=ext_proc.exif_datetime_original,
        exif_metadata_json=json.dumps(ext_proc.exif_metadata),
        private_serial_hash=sha256_normalized(serial_raw) if serial_raw else None,
        private_id_last4_hash=sha256_normalized(id_last4_raw) if id_last4_raw else None,
        private_interior_tokens=interior_tokens,
        private_visual_phash=ext_proc.phash,
        private_smart_tag_id=smart_tag_id,
        anti_theft_status=initial_anti_theft,
        status="unclaimed",
        created_at=utcnow(),
    )
    db.add(found)
    db.commit()
    db.refresh(found)

    job_id = await queue.enqueue(
        db,
        "security.anti_theft_scan",
        {
            "found_post_id": found.id,
            "found_location": found.found_location,
            "venue_id": found.venue_id,
            "serial_or_imei": serial_raw or "",
        },
    )
    found.anti_theft_job_id = job_id
    db.commit()

    await cache.invalidate_prefix("fynder:items:found:public:")
    if venue_id:
        await cache.delete(f"fynder:venue:analytics:{venue_id}")

    return FoundPostCreatedOut(
        id=found.id,
        category=found.category,
        found_location=found.found_location,
        blurred_exterior_url=found.blurred_exterior_url,
        venue_id=found.venue_id,
        status=found.status,
        anti_theft_status=found.anti_theft_status,
        anti_theft_job_id=job_id,
        exif_temporal_recorded=True,
    )


@router.get("/found", response_model=list[FoundPostPublicOut])
async def list_found_posts(
    request: Request,
    response: Response,
    category: str | None = None,
    venue_id: str | None = None,
    status_filter: str | None = None,
    db: Session = Depends(get_db),
) -> list[FoundPostPublicOut] | Response:
    """Zero-Leakage Public Feed: NEVER exposes found_at, created_at, EXIF dates, or unblurred paths."""
    cache: CacheService = request.app.state.cache
    query_hash = cache.make_query_hash({"category": category, "venue_id": venue_id, "status": status_filter})
    cache_key = f"fynder:items:found:public:{query_hash}"

    cached = await cache.get(cache_key)
    if cached.hit and isinstance(cached.value, list):
        if _etag_matches(request.headers.get("if-none-match"), cached.etag):
            resp = Response(status_code=status.HTTP_304_NOT_MODIFIED)
            _attach_cache_headers(resp, True, cached.ttl_remaining, cached.etag)
            return resp
        _attach_cache_headers(response, True, cached.ttl_remaining, cached.etag)
        return [FoundPostPublicOut(**row) for row in cached.value]

    stmt = select(FoundPost).order_by(FoundPost.created_at.desc())
    if category:
        stmt = stmt.where(FoundPost.category == category.lower())
    if venue_id:
        stmt = stmt.where(FoundPost.venue_id == venue_id)
    if status_filter:
        stmt = stmt.where(FoundPost.status == status_filter.lower())
    rows = db.execute(stmt).scalars().all()

    public_dicts = [FoundPostPublicOut.model_validate(r).model_dump(mode="json") for r in rows]
    etag = await cache.set(cache_key, public_dicts, ttl_seconds=30)
    _attach_cache_headers(response, False, 30, etag)
    return [FoundPostPublicOut(**row) for row in public_dicts]
