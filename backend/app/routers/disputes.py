from __future__ import annotations

import json
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import AuditLog, ClaimVerification, Dispute, ensure_utc, utcnow
from app.schemas import DisputeCreateRequest, DisputeResolveRequest, DisputeResponse

router = APIRouter(prefix="/api/v1/disputes", tags=["disputes"])


def _to_response(dispute: Dispute) -> DisputeResponse:
    return DisputeResponse(
        id=dispute.id,
        claim_id=dispute.claim_id,
        opened_by_id=dispute.opened_by_id,
        reason=dispute.reason,
        status=dispute.status,
        moderator_notes=dispute.moderator_notes,
        resolved_by_id=dispute.resolved_by_id,
        created_at=ensure_utc(dispute.created_at) or dispute.created_at,
        resolved_at=ensure_utc(dispute.resolved_at),
    )


@router.post("", response_model=DisputeResponse, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=DisputeResponse, status_code=status.HTTP_201_CREATED, include_in_schema=False)
async def open_dispute(
    request: Request,
    body: DisputeCreateRequest,
    db: Session = Depends(get_db),
) -> DisputeResponse:
    claim = db.get(ClaimVerification, body.claim_id)
    if claim is None:
        raise HTTPException(status_code=404, detail="Claim not found")

    req_user = getattr(request.state, "user", None) or {}
    actor_id = str(req_user.get("id") or request.headers.get("x-user-id") or "usr-citizen-ananya")
    now = utcnow()

    dispute = Dispute(
        id=f"dsp-{uuid.uuid4().hex[:12]}",
        claim_id=claim.id,
        opened_by_id=actor_id,
        reason=body.reason.strip(),
        status="open",
        created_at=now,
    )
    db.add(dispute)
    db.add(
        AuditLog(
            id=f"aud-{uuid.uuid4().hex[:12]}",
            actor_id=actor_id,
            action="dispute.open",
            resource_type="dispute",
            resource_id=dispute.id,
            metadata_json=json.dumps({"claim_id": claim.id}),
            created_at=now,
        )
    )
    db.commit()
    db.refresh(dispute)
    return _to_response(dispute)


@router.get("", response_model=list[DisputeResponse])
@router.get("/", response_model=list[DisputeResponse], include_in_schema=False)
async def list_disputes(
    request: Request,
    status_filter: str | None = None,
    db: Session = Depends(get_db),
) -> list[DisputeResponse]:
    req_user = getattr(request.state, "user", None) or {}
    role = str(req_user.get("role") or "citizen")
    actor_id = str(req_user.get("id") or request.headers.get("x-user-id") or "")

    stmt = select(Dispute).order_by(Dispute.created_at.desc())
    if role not in {"venue_staff", "admin"}:
        my_claim_ids = select(ClaimVerification.id).where(ClaimVerification.claimant_id == actor_id)
        stmt = stmt.where(
            or_(
                Dispute.opened_by_id == actor_id,
                Dispute.claim_id.in_(my_claim_ids),
            )
        )
    if status_filter and status_filter.strip():
        stmt = stmt.where(Dispute.status == status_filter.strip().lower())

    rows = db.execute(stmt).scalars().all()
    return [_to_response(d) for d in rows]


@router.patch("/{dispute_id}/resolve", response_model=DisputeResponse)
async def resolve_dispute(
    request: Request,
    dispute_id: str,
    body: DisputeResolveRequest,
    db: Session = Depends(get_db),
) -> DisputeResponse:
    req_user = getattr(request.state, "user", None) or {}
    role = str(req_user.get("role") or "citizen")
    if role not in {"venue_staff", "admin"}:
        raise HTTPException(
            status_code=403,
            detail="Only venue_staff or admin may resolve disputes",
        )

    dispute = db.get(Dispute, dispute_id)
    if dispute is None:
        raise HTTPException(status_code=404, detail="Dispute not found")
    if dispute.status != "open":
        raise HTTPException(status_code=409, detail=f"Dispute is already '{dispute.status}'")

    actor_id = str(req_user.get("id") or request.headers.get("x-user-id") or "usr-staff-cmrl")
    now = utcnow()
    dispute.status = body.status
    dispute.moderator_notes = body.moderator_notes.strip()
    dispute.resolved_by_id = actor_id
    dispute.resolved_at = now

    db.add(
        AuditLog(
            id=f"aud-{uuid.uuid4().hex[:12]}",
            actor_id=actor_id,
            action="dispute.resolve",
            resource_type="dispute",
            resource_id=dispute.id,
            metadata_json=json.dumps({"claim_id": dispute.claim_id, "resolution": body.status}),
            created_at=now,
        )
    )
    db.commit()
    db.refresh(dispute)
    return _to_response(dispute)
