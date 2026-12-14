from __future__ import annotations

import hashlib
import io
import json
import secrets
import uuid
from datetime import timedelta

import jwt
import qrcode
import qrcode.image.svg
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from web3 import Web3

from app.database import get_db
from app.models import (
    ChatMessage,
    ClaimVerification,
    EscrowTx,
    FoundPost,
    LockscreenChallenge,
    LostPost,
    User,
    Venue,
    ensure_utc,
    utcnow,
)
from app.routers.ws import mask_pii_in_chat
from app.schemas import (
    AutoRefundRequest,
    ChatMessageCreate,
    ChatMessageOut,
    ClaimScorecardOut,
    DualQrHandoverRequest,
    EscrowStatusOut,
    HandoverOut,
    LockscreenChallengeOut,
    LockscreenChallengeRequest,
    ProxyQrRequest,
    ProxyQrResponse,
    TierAResultOut,
    TierBBreakdownOut,
    VerifyLockscreenRequest,
    VerifyMatchRequest,
)
from app.services.ai_verification_service import AIVerificationService, sha256_normalized
from app.services.cache_service import CacheService
from app.services.escrow_service import EscrowService
from app.services.message_queue import MessageQueue
from app.services.ws_hub import WebSocketHub

router = APIRouter(prefix="/api/v1/claims", tags=["claims"])

MAX_FAILED_CLAIM_ATTEMPTS = 3
CLAIM_COOLDOWN_SECONDS = 900


def _claim_to_scorecard(claim: ClaimVerification, resilience_meta: dict | None = None) -> ClaimScorecardOut:
    meta = json.loads(claim.scorecard_json or "{}")
    tier_a_result = None
    tier_b_breakdown = None
    if claim.verification_tier == "tier_a":
        tier_a_result = TierAResultOut(
            method=claim.tier_a_method,
            passed=claim.tier_a_passed,
            ceir_status=meta.get("ceir_status", "clear"),
            details=meta.get("details", ""),
        )
    else:
        tier_b_breakdown = TierBBreakdownOut(
            temporal_gate_passed=claim.temporal_gate_passed,
            temporal_reason=meta.get("temporal_reason", ""),
            interior_score=claim.interior_score,
            visual_twin_score=claim.visual_twin_score,
            travel_ocr_score=claim.travel_ocr_score,
            receipt_ocr_score=claim.receipt_ocr_score,
            total_score=claim.total_score,
            threshold=75.0,
        )
    return ClaimScorecardOut(
        id=claim.id,
        lost_post_id=claim.lost_post_id,
        found_post_id=claim.found_post_id,
        claimant_id=claim.claimant_id,
        verification_tier=claim.verification_tier,  # type: ignore[arg-type]
        execution_mode=claim.execution_mode,
        tier_a_result=tier_a_result,
        tier_b_breakdown=tier_b_breakdown,
        total_score=claim.total_score,
        chat_unlocked=claim.chat_unlocked,
        handover_ready=claim.chat_unlocked and claim.status != "handed_over",
        handover_token=claim.handover_token if claim.chat_unlocked else None,
        deep_forensic_job_id=claim.deep_forensic_job_id,
        deep_forensic_status=claim.deep_forensic_status,
        status=claim.status,
        resilience_meta=resilience_meta or meta.get("resilience_meta", {}),
    )


@router.get("", response_model=list[ClaimScorecardOut])
async def list_claims(db: Session = Depends(get_db)) -> list[ClaimScorecardOut]:
    claims = db.execute(select(ClaimVerification).order_by(ClaimVerification.created_at.desc())).scalars().all()
    return [_claim_to_scorecard(c) for c in claims]


@router.post("/lockscreen-challenge", response_model=LockscreenChallengeOut, status_code=status.HTTP_201_CREATED)
async def create_lockscreen_challenge(
    body: LockscreenChallengeRequest,
    db: Session = Depends(get_db),
) -> LockscreenChallengeOut:
    lost_post = db.get(LostPost, body.lost_post_id)
    if lost_post is None:
        raise HTTPException(status_code=404, detail="Lost post not found")
    if lost_post.status in {"recovered", "refunded"}:
        raise HTTPException(status_code=409, detail="Item has already been recovered or refunded")

    otp_code = f"FYN-{secrets.randbelow(9000) + 1000}"
    now = utcnow()
    expires_at = now + timedelta(minutes=15)
    prior_pending = (
        db.execute(
            select(LockscreenChallenge).where(
                LockscreenChallenge.lost_post_id == lost_post.id,
                LockscreenChallenge.status == "pending",
            )
        )
        .scalars()
        .all()
    )
    for prev in prior_pending:
        prev.status = "superseded"

    challenge = LockscreenChallenge(
        id=f"lck-{uuid.uuid4().hex[:10]}",
        lost_post_id=lost_post.id,
        found_post_id=body.found_post_id,
        owner_id=body.owner_id or lost_post.owner_id,
        otp_code=otp_code,
        status="pending",
        expires_at=expires_at,
        created_at=now,
    )
    lost_post.lockscreen_otp = otp_code
    db.add(challenge)
    db.commit()
    db.refresh(challenge)

    return LockscreenChallengeOut(
        challenge_id=challenge.id,
        lost_post_id=challenge.lost_post_id,
        found_post_id=challenge.found_post_id,
        otp_code=challenge.otp_code,
        status=challenge.status,
        expires_at=ensure_utc(challenge.expires_at) or challenge.expires_at,
    )


@router.post("/verify-lockscreen", response_model=ClaimScorecardOut)
async def verify_lockscreen(
    request: Request,
    body: VerifyLockscreenRequest,
    db: Session = Depends(get_db),
) -> ClaimScorecardOut:
    lost_post = db.get(LostPost, body.lost_post_id)
    found_post = db.get(FoundPost, body.found_post_id)
    if lost_post is None or found_post is None:
        raise HTTPException(status_code=404, detail="Lost or found post not found")
    if lost_post.status in {"recovered", "refunded"} or found_post.status == "recovered":
        raise HTTPException(status_code=409, detail="Item has already been recovered or refunded")

    now = utcnow()
    challenge = (
        db.execute(
            select(LockscreenChallenge)
            .where(
                LockscreenChallenge.lost_post_id == lost_post.id,
                LockscreenChallenge.status != "superseded",
            )
            .order_by(LockscreenChallenge.created_at.desc(), LockscreenChallenge.id.desc())
        )
        .scalars()
        .first()
    )

    expected_otp: str | None = None
    if challenge is not None:
        ch_exp = ensure_utc(challenge.expires_at)
        if challenge.status == "pending":
            if ch_exp is not None and ch_exp <= now:
                challenge.status = "expired"
                if lost_post.lockscreen_otp == challenge.otp_code:
                    lost_post.lockscreen_otp = None
                db.commit()
            else:
                expected_otp = challenge.otp_code
        # If latest challenge is already verified or expired, do NOT fall back to lost_post.lockscreen_otp
    else:
        expected_otp = lost_post.lockscreen_otp

    submitted = body.submitted_otp.strip().upper()
    cat_ok = AIVerificationService._categories_compatible(lost_post.category, found_post.category)
    ceir_blocked = found_post.anti_theft_status == "stolen_ceir"
    passed = (not ceir_blocked) and cat_ok and bool(expected_otp and submitted == expected_otp.strip().upper())

    if passed:
        if challenge is not None:
            challenge.status = "verified"
            if lost_post.lockscreen_otp == challenge.otp_code:
                lost_post.lockscreen_otp = None
        else:
            lost_post.lockscreen_otp = None

    if ceir_blocked:
        detail_msg = "CEIR stolen-device alert triggered; verification blocked."
    elif not cat_ok:
        detail_msg = "Item category mismatch for lockscreen OTP proof."
    elif passed:
        detail_msg = f"Lockscreen OTP {submitted} verified (100% deterministic ownership proof)."
    else:
        detail_msg = "Lockscreen OTP challenge mismatch or expired."

    handover_token = f"QR-{secrets.token_hex(8).upper()}" if passed else None
    claim = ClaimVerification(
        id=f"clm-{uuid.uuid4().hex[:12]}",
        lost_post_id=lost_post.id,
        found_post_id=found_post.id,
        claimant_id=body.claimant_id,
        verification_tier="tier_a",
        tier_a_method="lockscreen_otp",
        tier_a_passed=passed,
        temporal_gate_passed=True,
        total_score=100.0 if passed else 0.0,
        scorecard_json=json.dumps(
            {
                "ceir_status": "stolen_ceir" if ceir_blocked else "not_applicable",
                "details": detail_msg,
            }
        ),
        chat_unlocked=passed,
        handover_token=handover_token,
        execution_mode="sandbox",
        status="verified" if passed else "rejected",
        created_at=now,
        updated_at=now,
    )
    if passed:
        lost_post.status = "matched"
        found_post.status = "in_claim"
        escrow = db.execute(select(EscrowTx).where(EscrowTx.lost_post_id == lost_post.id)).scalars().first()
        if escrow is not None and escrow.claim_id is None:
            escrow.claim_id = claim.id

    db.add(claim)
    db.commit()
    db.refresh(claim)

    if passed:
        cache: CacheService = request.app.state.cache
        await cache.invalidate_prefix("fynder:items:found:public:")
        await cache.invalidate_prefix("fynder:items:lost:public:")
        if found_post.venue_id:
            await cache.delete(f"fynder:venue:analytics:{found_post.venue_id}")

    queue: MessageQueue = request.app.state.queue
    job_id = await queue.enqueue(
        db,
        "ai.deep_forensics",
        {"claim_id": claim.id, "lost_post_id": lost_post.id, "found_post_id": found_post.id},
    )
    claim.deep_forensic_job_id = job_id
    db.commit()
    db.refresh(claim)

    return _claim_to_scorecard(claim)


@router.post("/verify-match", response_model=ClaimScorecardOut)
async def verify_match(
    request: Request,
    body: VerifyMatchRequest,
    db: Session = Depends(get_db),
) -> ClaimScorecardOut:
    lost_post = db.get(LostPost, body.lost_post_id)
    found_post = db.get(FoundPost, body.found_post_id)
    if lost_post is None or found_post is None:
        raise HTTPException(status_code=404, detail="Lost or found post not found")
    if lost_post.status in {"recovered", "refunded"} or found_post.status == "recovered":
        raise HTTPException(status_code=409, detail="Item has already been recovered or refunded")

    ai_service: AIVerificationService = request.app.state.ai_service
    queue: MessageQueue = request.app.state.queue
    now = utcnow()

    existing_claims = (
        db.execute(
            select(ClaimVerification)
            .where(
                ClaimVerification.lost_post_id == lost_post.id,
                ClaimVerification.found_post_id == found_post.id,
                ClaimVerification.claimant_id == body.claimant_id,
            )
            .order_by(ClaimVerification.created_at.desc(), ClaimVerification.id.desc())
        )
        .scalars()
        .all()
    )
    cutoff = now - timedelta(seconds=CLAIM_COOLDOWN_SECONDS)
    recent_failed: list[ClaimVerification] = []
    for existing in existing_claims:
        if existing.chat_unlocked or existing.status in {"verified", "handed_over"}:
            break
        created = ensure_utc(existing.created_at)
        if existing.status == "rejected" and (created is None or created >= cutoff):
            recent_failed.append(existing)

    prior_failed_attempts = max(
        len(recent_failed),
        max((int(c.attempt_count or 1) for c in recent_failed), default=0),
    )
    if prior_failed_attempts >= MAX_FAILED_CLAIM_ATTEMPTS:
        latest_ts = ensure_utc(recent_failed[0].created_at) or now
        elapsed = max(0, int((now - latest_ts).total_seconds()))
        retry_after = max(1, CLAIM_COOLDOWN_SECONDS - elapsed)
        raise HTTPException(
            status_code=429,
            detail=(
                f"Anti-probing cooldown active: {prior_failed_attempts}/{MAX_FAILED_CLAIM_ATTEMPTS} "
                f"failed verification attempts reached for this item pair. Please wait {retry_after}s before retrying."
            ),
            headers={"Retry-After": str(retry_after)},
        )

    claimant_user = db.get(User, body.claimant_id)
    resolved_digilocker = (
        body.digilocker_verified
        if body.digilocker_verified is not None
        else (bool(claimant_user.digilocker_verified) if claimant_user is not None else False)
    )

    serial_val = (body.serial_or_imei or "").strip() or None
    id_last4_val = (body.id_last4 or "").strip() or None
    smart_tag_val = (body.smart_tag_id or "").strip() or None
    use_tier_a = bool(serial_val or id_last4_val or smart_tag_val)
    ceir_flagged_now = False
    if found_post.anti_theft_status == "stolen_ceir":
        claim = ClaimVerification(
            id=f"clm-{uuid.uuid4().hex[:12]}",
            lost_post_id=lost_post.id,
            found_post_id=found_post.id,
            claimant_id=body.claimant_id,
            verification_tier="tier_a" if use_tier_a else "tier_b",
            tier_a_method="serial_imei" if use_tier_a else None,
            tier_a_passed=False,
            temporal_gate_passed=False,
            total_score=0.0,
            scorecard_json=json.dumps(
                {
                    "ceir_status": "stolen_ceir",
                    "temporal_reason": "Blocked by CEIR stolen-device alert.",
                    "details": "CEIR stolen-device alert triggered; verification blocked.",
                }
            ),
            chat_unlocked=False,
            handover_token=None,
            execution_mode=request.app.state.settings.ai_mode,
            attempt_count=prior_failed_attempts + 1,
            status="rejected",
            created_at=now,
            updated_at=now,
        )
        resilience_meta = {"ceir_status": "stolen_ceir"}
    elif use_tier_a:
        passed, method, ceir_status, details = await ai_service.evaluate_tier_a(
            lost_post=lost_post,
            found_post=found_post,
            serial_or_imei=serial_val,
            id_last4=id_last4_val,
            digilocker_verified=resolved_digilocker,
            smart_tag_id=smart_tag_val,
        )
        if (
            ceir_status == "stolen_ceir"
            and serial_val
            and found_post.private_serial_hash == sha256_normalized(serial_val)
            and found_post.anti_theft_status != "stolen_ceir"
        ):
            found_post.anti_theft_status = "stolen_ceir"
            ceir_flagged_now = True

        handover_token = f"QR-{secrets.token_hex(8).upper()}" if passed else None
        claim = ClaimVerification(
            id=f"clm-{uuid.uuid4().hex[:12]}",
            lost_post_id=lost_post.id,
            found_post_id=found_post.id,
            claimant_id=body.claimant_id,
            verification_tier="tier_a",
            tier_a_method=method,
            tier_a_passed=passed,
            temporal_gate_passed=True,
            total_score=100.0 if passed else 0.0,
            scorecard_json=json.dumps({"ceir_status": ceir_status, "details": details}),
            chat_unlocked=passed,
            handover_token=handover_token,
            execution_mode=request.app.state.settings.ai_mode,
            attempt_count=1 if passed else (prior_failed_attempts + 1),
            status="verified" if passed else "rejected",
            created_at=now,
            updated_at=now,
        )
        resilience_meta = {"ceir_status": ceir_status}
    else:
        breakdown, exec_mode, resilience_meta = await ai_service.evaluate_tier_b(
            lost_post=lost_post,
            found_post=found_post,
            declared_contents=body.declared_contents,
            travel_proof_text=body.travel_proof_text,
            receipt_text=body.receipt_text,
            simulate_upstream_failure=body.simulate_upstream_failure,
        )
        category_compatible = bool(breakdown.get("category_compatible", True))
        temporal_passed = bool(breakdown["temporal_gate_passed"])
        total_score = float(breakdown["total_score"])
        any_signal_matched = any(
            float(breakdown.get(k, 0) or 0) > 0
            for k in ("interior_score", "visual_twin_score", "travel_ocr_score", "receipt_ocr_score")
        )
        passed = category_compatible and temporal_passed and any_signal_matched
        handover_token = f"QR-{secrets.token_hex(8).upper()}" if passed else None
        explainable_breakdown = {
            "verification_tier": "tier_b",
            "execution_mode": exec_mode,
            "category_compatible": category_compatible,
            "temporal_gate_passed": temporal_passed,
            "temporal_reason": breakdown["temporal_reason"],
            "threshold": 75.0,
            "total_score": total_score,
            "passed": passed,
            "signals": [
                {
                    "name": "temporal_causality",
                    "passed": temporal_passed,
                    "reason": breakdown["temporal_reason"],
                },
                {
                    "name": "interior_vision",
                    "score": float(breakdown["interior_score"]),
                    "max": 35.0,
                },
                {
                    "name": "visual_twin",
                    "score": float(breakdown["visual_twin_score"]),
                    "max": 25.0,
                },
                {
                    "name": "travel_ocr",
                    "score": float(breakdown["travel_ocr_score"]),
                    "max": 20.0,
                },
                {
                    "name": "receipt_ocr",
                    "score": float(breakdown["receipt_ocr_score"]),
                    "max": 20.0,
                },
            ],
        }

        claim = ClaimVerification(
            id=f"clm-{uuid.uuid4().hex[:12]}",
            lost_post_id=lost_post.id,
            found_post_id=found_post.id,
            claimant_id=body.claimant_id,
            verification_tier="tier_b",
            temporal_gate_passed=temporal_passed,
            interior_score=float(breakdown["interior_score"]),
            visual_twin_score=float(breakdown["visual_twin_score"]),
            travel_ocr_score=float(breakdown["travel_ocr_score"]),
            receipt_ocr_score=float(breakdown["receipt_ocr_score"]),
            total_score=total_score,
            scorecard_json=json.dumps(
                {
                    "category_compatible": category_compatible,
                    "temporal_reason": breakdown["temporal_reason"],
                    "resilience_meta": resilience_meta,
                }
            ),
            explainable_breakdown_json=json.dumps(explainable_breakdown),
            chat_unlocked=passed,
            handover_token=handover_token,
            execution_mode=exec_mode,
            attempt_count=1 if passed else (prior_failed_attempts + 1),
            status="verified" if passed else "rejected",
            created_at=now,
            updated_at=now,
        )

    if claim.chat_unlocked:
        lost_post.status = "matched"
        found_post.status = "in_claim"
        escrow = db.execute(select(EscrowTx).where(EscrowTx.lost_post_id == lost_post.id)).scalars().first()
        if escrow is not None and escrow.claim_id is None:
            escrow.claim_id = claim.id

    db.add(claim)
    db.commit()
    db.refresh(claim)

    if claim.chat_unlocked or ceir_flagged_now:
        cache: CacheService = request.app.state.cache
        await cache.invalidate_prefix("fynder:items:found:public:")
        await cache.invalidate_prefix("fynder:items:lost:public:")
        if found_post.venue_id:
            await cache.delete(f"fynder:venue:analytics:{found_post.venue_id}")

    job_id = await queue.enqueue(
        db,
        "ai.deep_forensics",
        {"claim_id": claim.id, "lost_post_id": lost_post.id, "found_post_id": found_post.id},
    )
    claim.deep_forensic_job_id = job_id
    db.commit()
    db.refresh(claim)

    return _claim_to_scorecard(claim, resilience_meta=resilience_meta)


@router.get("/{claim_id}/chat", response_model=list[ChatMessageOut])
async def get_claim_chat(claim_id: str, db: Session = Depends(get_db)) -> list[ChatMessageOut]:
    claim = db.get(ClaimVerification, claim_id)
    if claim is None:
        raise HTTPException(status_code=404, detail="Claim not found")
    if not claim.chat_unlocked:
        raise HTTPException(status_code=403, detail="Masked chat is locked until verification passes")
    rows = (
        db.execute(
            select(ChatMessage)
            .where(ChatMessage.claim_id == claim_id)
            .order_by(ChatMessage.sent_at.asc())
        )
        .scalars()
        .all()
    )
    return [ChatMessageOut.model_validate(r) for r in rows]


@router.post("/{claim_id}/chat", response_model=ChatMessageOut, status_code=status.HTTP_201_CREATED)
async def post_claim_chat(
    request: Request,
    claim_id: str,
    body: ChatMessageCreate,
    db: Session = Depends(get_db),
) -> ChatMessageOut:
    claim = db.get(ClaimVerification, claim_id)
    if claim is None:
        raise HTTPException(status_code=404, detail="Claim not found")
    if not claim.chat_unlocked:
        raise HTTPException(status_code=403, detail="Masked chat is locked until verification passes")

    now = utcnow()
    safe_body = mask_pii_in_chat(body.body.strip())
    msg = ChatMessage(
        id=f"msg-{uuid.uuid4().hex[:12]}",
        claim_id=claim_id,
        sender_id=body.sender_id,
        sender_role=body.sender_role,
        sender_alias=body.sender_alias,
        body=safe_body,
        sent_at=now,
    )
    db.add(msg)
    db.commit()
    db.refresh(msg)

    ws_hub: WebSocketHub = request.app.state.ws_hub
    await ws_hub.broadcast(
        f"claim:{claim_id}",
        {
            "type": "chat_message",
            "id": msg.id,
            "claim_id": claim_id,
            "sender_role": msg.sender_role,
            "sender_alias": msg.sender_alias,
            "body": msg.body,
            "sent_at": now.isoformat(),
        },
    )
    return ChatMessageOut.model_validate(msg)


@router.post("/{claim_id}/handover", response_model=HandoverOut)
async def dual_qr_handover(
    request: Request,
    claim_id: str,
    body: DualQrHandoverRequest | None = None,
    db: Session = Depends(get_db),
) -> HandoverOut:
    claim = db.get(ClaimVerification, claim_id)
    if claim is None:
        raise HTTPException(status_code=404, detail="Claim not found")
    if not claim.chat_unlocked:
        raise HTTPException(status_code=403, detail="Cannot execute Dual-QR handover before verification passes")

    req_body = body or DualQrHandoverRequest()
    if not claim.handover_token or req_body.owner_qr_token != claim.handover_token:
        raise HTTPException(status_code=400, detail="Invalid or missing owner handover QR token")
    if not req_body.finder_qr_confirmed:
        raise HTTPException(status_code=400, detail="Both owner and finder QR confirmations are required")

    lost_post = db.get(LostPost, claim.lost_post_id)
    found_post = db.get(FoundPost, claim.found_post_id)
    if lost_post is None or found_post is None:
        raise HTTPException(status_code=404, detail="Associated lost or found item missing")

    escrow = (
        db.execute(
            select(EscrowTx).where(
                (EscrowTx.claim_id == claim.id) | (EscrowTx.lost_post_id == lost_post.id)
            )
        )
        .scalars()
        .first()
    )
    if (
        claim.status == "handed_over"
        or lost_post.status in {"recovered", "refunded"}
        or found_post.status == "recovered"
        or (escrow is not None and escrow.status in {"released", "refunded"})
    ):
        raise HTTPException(status_code=409, detail="Claim or escrow is already settled")

    escrow_service: EscrowService = request.app.state.escrow_service
    cache: CacheService = request.app.state.cache
    queue: MessageQueue = request.app.state.queue

    finder_user = db.get(User, found_post.finder_id)
    finder_wallet = req_body.finder_wallet or (finder_user.wallet_address if finder_user is not None else None)
    if (
        escrow is not None
        and escrow.escrow_mode == "web3"
        and escrow.execution_mode == "live"
        and (
            not finder_wallet
            or not Web3.is_address(finder_wallet)
            or Web3.to_checksum_address(finder_wallet) == "0x0000000000000000000000000000000000000000"
        )
    ):
        raise HTTPException(
            status_code=400,
            detail="Valid non-zero finder wallet address is required for live Web3 bounty release",
        )
    token = req_body.owner_qr_token or claim.handover_token or f"QR-{claim.id[-8:].upper()}"
    settled_escrow, handover_hash, tx_hash, exec_mode = await escrow_service.release_on_handover(
        db,
        claim=claim,
        lost_post=lost_post,
        found_post=found_post,
        escrow=escrow,
        handover_token=token,
        finder_wallet=finder_wallet,
    )

    amount_inr = settled_escrow.amount_inr if settled_escrow else 0.0
    finder_share = settled_escrow.finder_share_inr if settled_escrow else 0.0
    platform_fee = settled_escrow.platform_fee_inr if settled_escrow else 0.0

    if found_post.venue_id:
        venue = db.get(Venue, found_post.venue_id)
        if venue is not None:
            venue.monthly_recovered_count += 1
            venue.bounty_volume_inr = round(venue.bounty_volume_inr + amount_inr, 2)
            db.commit()

    await cache.invalidate_prefix("fynder:items:found:public:")
    await cache.invalidate_prefix("fynder:items:lost:public:")
    await cache.invalidate_prefix("fynder:venue:analytics:")

    ws_hub: WebSocketHub = request.app.state.ws_hub
    await ws_hub.broadcast(
        f"claim:{claim.id}",
        {
            "type": "handover_completed",
            "claim_id": claim.id,
            "escrow_id": settled_escrow.id if settled_escrow else None,
            "status": "released",
            "amount_inr": amount_inr,
            "finder_share_inr": finder_share,
            "platform_fee_inr": platform_fee,
            "handover_hash": handover_hash,
            "tx_hash": tx_hash,
        },
    )

    await queue.enqueue(
        db,
        "escrow.settlement_notify",
        {
            "claim_id": claim.id,
            "escrow_id": settled_escrow.id if settled_escrow else None,
            "status": "released",
            "amount_inr": amount_inr,
            "finder_share_inr": finder_share,
            "platform_fee_inr": platform_fee,
            "handover_hash": handover_hash,
        },
    )

    return HandoverOut(
        claim_id=claim.id,
        escrow_id=settled_escrow.id if settled_escrow else None,
        status="released",
        amount_inr=amount_inr,
        finder_share_inr=finder_share,
        platform_fee_inr=platform_fee,
        handover_hash=handover_hash,
        tx_hash=tx_hash,
        execution_mode=exec_mode,
        payment_method=req_body.payment_method,
    )


@router.post("/{item_id}/auto-refund", response_model=EscrowStatusOut)
async def trigger_auto_refund(
    request: Request,
    item_id: str,
    simulate_expiry: bool = Query(default=False),
    body: AutoRefundRequest | None = None,
    db: Session = Depends(get_db),
) -> EscrowStatusOut:
    escrow = (
        db.execute(
            select(EscrowTx).where(
                (EscrowTx.lost_post_id == item_id)
                | (EscrowTx.id == item_id)
                | (EscrowTx.claim_id == item_id)
            )
        )
        .scalars()
        .first()
    )
    if escrow is None:
        raise HTTPException(status_code=404, detail="Escrow transaction not found for item")
    if escrow.status != "locked":
        raise HTTPException(status_code=409, detail=f"Escrow already settled with status '{escrow.status}'")

    sim_flag = simulate_expiry or bool(body.simulate_expiry if body else False)
    escrow_service: EscrowService = request.app.state.escrow_service
    cache: CacheService = request.app.state.cache
    queue: MessageQueue = request.app.state.queue

    try:
        updated = await escrow_service.process_auto_refund(db, escrow=escrow, simulate_expiry=sim_flag)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    await cache.invalidate_prefix("fynder:items:lost:public:")
    await cache.invalidate_prefix("fynder:items:found:public:")
    await cache.invalidate_prefix("fynder:venue:analytics:")
    await queue.enqueue(
        db,
        "escrow.settlement_notify",
        {
            "claim_id": updated.claim_id,
            "escrow_id": updated.id,
            "status": "refunded",
            "amount_inr": updated.amount_inr,
            "auto_expired": True,
        },
    )

    return _escrow_to_out(updated)


@router.get("/{item_id}/escrow", response_model=EscrowStatusOut)
async def get_escrow_status(item_id: str, db: Session = Depends(get_db)) -> EscrowStatusOut:
    escrow = (
        db.execute(
            select(EscrowTx).where(
                (EscrowTx.lost_post_id == item_id)
                | (EscrowTx.id == item_id)
                | (EscrowTx.claim_id == item_id)
            )
        )
        .scalars()
        .first()
    )
    if escrow is None:
        raise HTTPException(status_code=404, detail="Escrow not found")
    return _escrow_to_out(escrow)


@router.post("/{claim_id}/proxy-qr", response_model=ProxyQrResponse)
async def generate_proxy_qr(
    request: Request,
    claim_id: str,
    body: ProxyQrRequest,
    db: Session = Depends(get_db),
) -> ProxyQrResponse:
    claim = db.get(ClaimVerification, claim_id)
    if claim is None:
        raise HTTPException(status_code=404, detail="Claim not found")
    if not claim.chat_unlocked:
        raise HTTPException(status_code=403, detail="Proxy QR requires a verified claim")

    settings = request.app.state.settings
    now = utcnow()
    expires_at = now + timedelta(hours=body.expires_in_hours)
    delegate_name = body.delegate_name.strip()
    delegate_last4 = body.delegate_last4.strip()[-4:]

    payload = {
        "typ": "proxy_handover",
        "claim_id": claim.id,
        "delegate_last4": delegate_last4,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
        "nonce": secrets.token_hex(6),
    }
    proxy_token = jwt.encode(payload, settings.JWT_SIGNING_KEY, algorithm="HS256")
    proxy_auth_hash = "0x" + hashlib.sha256(
        f"{claim.id}|{proxy_token}|{delegate_last4}".encode()
    ).hexdigest()

    claim.proxy_qr_token = proxy_token
    claim.proxy_delegate_name = delegate_name
    claim.proxy_delegate_last4 = delegate_last4
    claim.proxy_expires_at = expires_at
    claim.updated_at = now
    db.commit()
    db.refresh(claim)

    qr = qrcode.QRCode(box_size=6, border=2)
    qr.add_data(f"FYNDER-PROXY:{claim.id}:{proxy_auth_hash[:18]}")
    qr.make(fit=True)
    img = qr.make_image(image_factory=qrcode.image.svg.SvgPathImage)
    buf = io.BytesIO()
    img.save(buf)

    return ProxyQrResponse(
        claim_id=claim.id,
        proxy_qr_token=proxy_token,
        proxy_auth_hash=proxy_auth_hash,
        delegate_name=delegate_name,
        delegate_last4=delegate_last4,
        expires_at=expires_at,
        qr_svg=buf.getvalue().decode("utf-8"),
    )


def _escrow_to_out(escrow: EscrowTx) -> EscrowStatusOut:
    now = utcnow()
    exp = ensure_utc(escrow.expires_at) or now
    remaining = max(0, int((exp - now).total_seconds())) if escrow.status == "locked" else 0
    return EscrowStatusOut(
        id=escrow.id,
        lost_post_id=escrow.lost_post_id,
        claim_id=escrow.claim_id,
        mode=escrow.escrow_mode,
        status=escrow.status,
        amount_inr=escrow.amount_inr,
        amount_wei=escrow.amount_wei,
        finder_share_inr=escrow.finder_share_inr,
        platform_fee_inr=escrow.platform_fee_inr,
        locked_at=ensure_utc(escrow.locked_at) or escrow.locked_at,
        expires_at=exp,
        seconds_remaining=remaining,
        settled_at=ensure_utc(escrow.settled_at),
        tx_hash=escrow.tx_hash,
        handover_hash=escrow.handover_hash,
        auto_expired=escrow.auto_expired,
        execution_mode=escrow.execution_mode,
    )
