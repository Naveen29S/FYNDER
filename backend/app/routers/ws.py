from __future__ import annotations

import json
import re
import uuid

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app.database import open_session
from app.models import ChatMessage, ClaimVerification, ensure_utc, utcnow
from app.services.ws_hub import WebSocketHub

router = APIRouter(prefix="/api/v1/ws", tags=["websockets"])

PHONE_MASK_RE = re.compile(r"(?<!\w)(?:\+?\d[\d\s-]{7,}\d)(?!\w)")
ISO_DATE_RE = re.compile(r"\d{4}[-/]\d{2}[-/]\d{2}")
EMAIL_MASK_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
ALLOWED_SENDER_ROLES = frozenset({"owner", "finder", "citizen", "venue_staff"})


def _mask_phone_match(match: re.Match[str]) -> str:
    candidate = match.group(0)
    if ISO_DATE_RE.fullmatch(candidate):
        return candidate
    digits = sum(ch.isdigit() for ch in candidate)
    return "[masked-phone]" if digits >= 8 else candidate


def mask_pii_in_chat(text: str) -> str:
    masked = PHONE_MASK_RE.sub(_mask_phone_match, text)
    return EMAIL_MASK_RE.sub("[masked-email]", masked)


@router.websocket("/claims/{claim_id}")
async def claim_masked_chat_ws(websocket: WebSocket, claim_id: str) -> None:
    with open_session() as db:
        claim = db.get(ClaimVerification, claim_id)
        if claim is None:
            await websocket.close(code=4404)
            return
        if not claim.chat_unlocked:
            await websocket.close(code=4403)
            return
        history_rows = (
            db.execute(
                select(ChatMessage)
                .where(ChatMessage.claim_id == claim_id)
                .order_by(ChatMessage.sent_at.asc())
            )
            .scalars()
            .all()
        )
        history = [
            {
                "id": m.id,
                "claim_id": m.claim_id,
                "sender_role": m.sender_role,
                "sender_alias": m.sender_alias,
                "body": m.body,
                "sent_at": (ensure_utc(m.sent_at) or m.sent_at).isoformat(),
            }
            for m in history_rows
        ]

    hub: WebSocketHub = websocket.app.state.ws_hub
    channel = f"claim:{claim_id}"
    await hub.connect(channel, websocket)
    try:
        await websocket.send_json({"type": "chat_unlocked", "claim_id": claim_id, "history": history})
        while True:
            raw_text = await websocket.receive_text()
            try:
                data = json.loads(raw_text)
            except ValueError:
                await websocket.send_json({"type": "error", "detail": "Invalid JSON message"})
                continue
            if not isinstance(data, dict):
                continue
            raw_body = str(data.get("body", "")).strip()
            if not raw_body:
                continue
            safe_body = mask_pii_in_chat(raw_body[:1000])
            raw_role = str(data.get("sender_role", "citizen")).strip().lower()[:32]
            sender_role = raw_role if raw_role in ALLOWED_SENDER_ROLES else "citizen"
            sender_alias = str(data.get("sender_alias", "Verified Member"))[:120]
            sender_id = str(data.get("sender_id", "usr-ws"))[:64]
            now = utcnow()
            msg_id = f"msg-{uuid.uuid4().hex[:12]}"

            with open_session() as db:
                db.add(
                    ChatMessage(
                        id=msg_id,
                        claim_id=claim_id,
                        sender_id=sender_id,
                        sender_role=sender_role,
                        sender_alias=sender_alias,
                        body=safe_body,
                        sent_at=now,
                    )
                )
                db.commit()

            await hub.broadcast(
                channel,
                {
                    "type": "chat_message",
                    "id": msg_id,
                    "claim_id": claim_id,
                    "sender_role": sender_role,
                    "sender_alias": sender_alias,
                    "body": safe_body,
                    "sent_at": now.isoformat(),
                },
            )
    except WebSocketDisconnect:
        pass
    finally:
        await hub.disconnect(channel, websocket)


@router.websocket("/alerts/{channel_id}")
async def alerts_ws(websocket: WebSocket, channel_id: str) -> None:
    hub: WebSocketHub = websocket.app.state.ws_hub
    channel = f"alerts:{channel_id}"
    await hub.connect(channel, websocket)
    try:
        await websocket.send_json({"type": "subscribed", "channel": channel_id})
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        await hub.disconnect(channel, websocket)
