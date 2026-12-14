from __future__ import annotations

import asyncio
import json
import uuid

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app.database import open_session
from app.models import ChatMessage, ClaimVerification, ensure_utc, utcnow
from app.services.ws_hub import WebSocketHub, mask_pii_in_chat

router = APIRouter(prefix="/api/v1/ws", tags=["websockets"])

ALLOWED_SENDER_ROLES = frozenset({"owner", "finder", "citizen", "venue_staff"})
WS_IDLE_HEARTBEAT_SECONDS = 30.0
VERIFIED_CLAIM_STATUSES = frozenset({"verified", "handed_over"})


def _is_ping_message(raw_text: str, parsed: dict | None = None) -> bool:
    if raw_text.strip().lower() in {"ping", "heartbeat"}:
        return True
    if parsed is not None:
        msg_type = str(parsed.get("type", "")).strip().lower()
        return msg_type in {"ping", "heartbeat"}
    return False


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
                "body": mask_pii_in_chat(m.body),
                "sent_at": (ensure_utc(m.sent_at) or m.sent_at).isoformat(),
            }
            for m in history_rows
        ]

    hub: WebSocketHub = websocket.app.state.ws_hub
    channel = f"claim:{claim_id}"
    await hub.connect(channel, websocket)
    try:
        await hub.send_personal(
            websocket,
            {"type": "chat_unlocked", "claim_id": claim_id, "history": history},
        )
        while True:
            try:
                raw_text = await asyncio.wait_for(
                    websocket.receive_text(),
                    timeout=WS_IDLE_HEARTBEAT_SECONDS,
                )
            except TimeoutError:
                ok = await hub.send_personal(
                    websocket,
                    {
                        "type": "pong",
                        "claim_id": claim_id,
                        "keepalive": True,
                        "ts": utcnow().isoformat(),
                    },
                )
                if not ok:
                    break
                continue

            if _is_ping_message(raw_text):
                await hub.send_personal(
                    websocket,
                    {"type": "pong", "claim_id": claim_id, "ts": utcnow().isoformat()},
                )
                continue

            try:
                data = json.loads(raw_text)
            except ValueError:
                await hub.send_personal(
                    websocket,
                    {"type": "error", "detail": "Invalid JSON message"},
                )
                continue
            if not isinstance(data, dict):
                continue
            if _is_ping_message(raw_text, data):
                await hub.send_personal(
                    websocket,
                    {"type": "pong", "claim_id": claim_id, "ts": utcnow().isoformat()},
                )
                continue

            raw_body = str(data.get("body", "")).strip()
            if not raw_body:
                continue

            with open_session() as db:
                current_claim = db.get(ClaimVerification, claim_id)
                if current_claim is None or not current_claim.chat_unlocked:
                    await websocket.close(code=4403)
                    break

                # Pre-Verification PII Redaction Guard + Zero-Leakage chat masking
                is_pre_verification = current_claim.status not in VERIFIED_CLAIM_STATUSES
                safe_body = mask_pii_in_chat(raw_body[:1000])
                raw_role = str(data.get("sender_role", "citizen")).strip().lower()[:32]
                sender_role = raw_role if raw_role in ALLOWED_SENDER_ROLES else "citizen"
                sender_alias = str(data.get("sender_alias", "Verified Member"))[:120]
                sender_id = str(data.get("sender_id", "usr-ws"))[:64]
                now = utcnow()
                msg_id = f"msg-{uuid.uuid4().hex[:12]}"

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
                    "pii_guarded": is_pre_verification,
                    "sent_at": now.isoformat(),
                },
            )
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        await hub.disconnect(channel, websocket)


@router.websocket("/alerts/{channel_id}")
async def alerts_ws(websocket: WebSocket, channel_id: str) -> None:
    hub: WebSocketHub = websocket.app.state.ws_hub
    channel = f"alerts:{channel_id}"
    await hub.connect(channel, websocket)
    try:
        await hub.send_personal(websocket, {"type": "subscribed", "channel": channel_id})
        while True:
            try:
                raw_text = await asyncio.wait_for(
                    websocket.receive_text(),
                    timeout=WS_IDLE_HEARTBEAT_SECONDS,
                )
            except TimeoutError:
                ok = await hub.send_personal(
                    websocket,
                    {
                        "type": "pong",
                        "channel": channel_id,
                        "keepalive": True,
                        "ts": utcnow().isoformat(),
                    },
                )
                if not ok:
                    break
                continue

            if _is_ping_message(raw_text):
                await hub.send_personal(
                    websocket,
                    {"type": "pong", "channel": channel_id, "ts": utcnow().isoformat()},
                )
                continue

            try:
                data = json.loads(raw_text)
            except ValueError:
                continue
            if isinstance(data, dict) and _is_ping_message(raw_text, data):
                await hub.send_personal(
                    websocket,
                    {"type": "pong", "channel": channel_id, "ts": utcnow().isoformat()},
                )
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        await hub.disconnect(channel, websocket)
