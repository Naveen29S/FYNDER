from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import uuid
from datetime import timedelta
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session
from web3 import Web3

from app.config import Settings
from app.models import ClaimVerification, EscrowTx, FoundPost, LostPost, ensure_utc, utcnow
from app.resilience.circuit_breaker import CircuitBreakerRegistry
from app.resilience.retry import (
    NonRetryableUpstreamError,
    RetryMetricsTracker,
    TransientUpstreamError,
    retry_with_backoff,
)

logger = logging.getLogger("fynder.escrow")

ABI_PATH = Path(__file__).resolve().parent.parent / "data" / "fynder_escrow_abi.json"


def _load_abi() -> list[dict[str, Any]]:
    if ABI_PATH.exists():
        return json.loads(ABI_PATH.read_text(encoding="utf-8"))
    return []


def compute_item_bytes32(lost_post_id: str) -> str:
    return "0x" + hashlib.sha256(lost_post_id.encode("utf-8")).hexdigest()


def compute_handover_hash(claim_id: str, lost_post_id: str, found_post_id: str, token: str) -> str:
    raw = f"{claim_id}:{lost_post_id}:{found_post_id}:{token}"
    return "0x" + hashlib.sha256(raw.encode("utf-8")).hexdigest()


def compute_85_15_split(amount_inr: float) -> tuple[float, float]:
    platform_fee = round(amount_inr * 0.15, 2)
    finder_share = round(amount_inr - platform_fee, 2)
    return finder_share, platform_fee


class EscrowService:
    def __init__(
        self,
        settings: Settings,
        breakers: CircuitBreakerRegistry,
        retry_tracker: RetryMetricsTracker,
    ) -> None:
        self.settings = settings
        self.breakers = breakers
        self.retry_tracker = retry_tracker
        self.abi = _load_abi()

    def _inr_to_wei(self, amount_inr: float) -> int:
        try:
            amt = Decimal(str(amount_inr))
            rate = max(Decimal("1"), Decimal(str(self.settings.INR_PER_MATIC)))
            return int((amt * Decimal(10**18)) // rate)
        except (InvalidOperation, ValueError):
            return 0

    def _execute_web3_sync(self, action: str, item_id_bytes32: str, **kwargs: Any) -> dict[str, str]:
        w3 = Web3(
            Web3.HTTPProvider(
                self.settings.POLYGON_AMOY_RPC_URL,
                request_kwargs={"timeout": self.settings.UPSTREAM_TIMEOUT_SECONDS},
            )
        )
        try:
            if not w3.is_connected():
                raise TransientUpstreamError("Polygon Amoy RPC unreachable", 503)
        except TransientUpstreamError:
            raise
        except Exception as exc:
            raise TransientUpstreamError(f"Polygon Amoy RPC connection error: {exc}", 503) from exc

        try:
            contract_addr = Web3.to_checksum_address(self.settings.FYNDER_ESCROW_CONTRACT_ADDRESS)
            contract = w3.eth.contract(address=contract_addr, abi=self.abi)
            acct = w3.eth.account.from_key(self.settings.DEPLOYER_PRIVATE_KEY)
            item_bytes = Web3.to_bytes(hexstr=item_id_bytes32)
        except Exception as exc:
            raise NonRetryableUpstreamError(f"Invalid Web3 contract/key config: {exc}", 400) from exc

        tx_value = 0
        if action == "lockBounty":
            tx_value = int(kwargs.get("amount_wei", 0))
            if tx_value <= 0:
                raise NonRetryableUpstreamError("lockBounty requires amount_wei > 0", 400)
            fn = contract.functions.lockBounty(item_bytes)
        elif action == "releaseBounty":
            finder_addr = kwargs.get("finder_wallet")
            if not finder_addr or not Web3.is_address(finder_addr):
                raise NonRetryableUpstreamError("Valid finder wallet address required for releaseBounty", 400)
            finder_checksum = Web3.to_checksum_address(finder_addr)
            if finder_checksum == "0x0000000000000000000000000000000000000000":
                raise NonRetryableUpstreamError("Finder wallet cannot be zero address", 400)
            handover_hash = str(kwargs.get("handover_hash") or "")
            if not handover_hash:
                raise NonRetryableUpstreamError("handover_hash required for releaseBounty", 400)
            fn = contract.functions.releaseBounty(
                item_bytes,
                finder_checksum,
                Web3.to_bytes(hexstr=handover_hash),
            )
        elif action == "claimExpiredRefund":
            fn = contract.functions.claimExpiredRefund(item_bytes)
        elif action == "refundBounty":
            fn = contract.functions.refundBounty(item_bytes)
        else:
            raise NonRetryableUpstreamError(f"Unsupported Web3 action: {action}", 400)

        try:
            nonce = w3.eth.get_transaction_count(acct.address, "pending")
            tx_params: dict[str, Any] = {
                "from": acct.address,
                "nonce": nonce,
                "value": tx_value,
                "chainId": w3.eth.chain_id,
                "gasPrice": w3.eth.gas_price,
            }
            built_tx = fn.build_transaction(tx_params)
            signed = acct.sign_transaction(built_tx)
            tx_hash_bytes = w3.eth.send_raw_transaction(signed.raw_transaction)
            receipt = w3.eth.wait_for_transaction_receipt(
                tx_hash_bytes,
                timeout=max(2.0, float(self.settings.UPSTREAM_TIMEOUT_SECONDS)),
            )
        except Exception as exc:
            msg = str(exc).lower()
            if (
                isinstance(exc, (TimeoutError, ConnectionError, OSError))
                or "timeout" in msg
                or "connection" in msg
                or "503" in msg
                or "429" in msg
            ):
                raise TransientUpstreamError(f"Web3 RPC transient failure: {exc}", 503) from exc
            raise NonRetryableUpstreamError(f"Web3 transaction error: {exc}", 400) from exc

        if int(receipt.get("status", 0)) != 1:
            raise NonRetryableUpstreamError(f"Web3 transaction reverted for {action}", 400)

        hex_hash = tx_hash_bytes.hex()
        normalized_hash = hex_hash if hex_hash.startswith("0x") else f"0x{hex_hash}"
        return {"tx_hash": normalized_hash, "mode": "live"}

    async def _attempt_web3_action(self, action: str, item_id_bytes32: str, **kwargs: Any) -> tuple[str, str]:
        """
        Attempts Polygon Amoy contract call under Circuit Breaker + Retry/Backoff.
        In sandbox mode (keys unconfigured), returns deterministic UPI-Escrow without tripping polygon_rpc breaker.
        """
        if self.settings.web3_mode != "live":
            seed = f"upi-escrow:{action}:{item_id_bytes32}:{uuid.uuid4().hex[:8]}"
            return "0x" + hashlib.sha256(seed.encode("utf-8")).hexdigest(), "sandbox"

        breaker = self.breakers.get("polygon_rpc")

        async def _primary() -> dict[str, str]:
            return await asyncio.wait_for(
                asyncio.to_thread(self._execute_web3_sync, action, item_id_bytes32, **kwargs),
                timeout=max(1.0, float(self.settings.UPSTREAM_TIMEOUT_SECONDS) + 1.0),
            )

        async def _with_retry() -> dict[str, str]:
            return await retry_with_backoff(
                _primary,
                max_attempts=2,
                base_delay=0.05,
                max_delay=0.3,
                tracker=self.retry_tracker,
            )

        def _fallback(_err: str) -> dict[str, str]:
            seed = f"upi-escrow:{action}:{item_id_bytes32}:{uuid.uuid4().hex[:8]}"
            return {
                "tx_hash": "0x" + hashlib.sha256(seed.encode("utf-8")).hexdigest(),
                "mode": "sandbox_fallback",
            }

        res, _ = await breaker.call_with_fallback(_with_retry, _fallback)
        return res["tx_hash"], res["mode"]

    async def lock_bounty(
        self,
        db: Session,
        *,
        lost_post: LostPost,
    ) -> EscrowTx:
        now = utcnow()
        expires_at = now + timedelta(days=self.settings.AUTO_REFUND_WINDOW_DAYS)
        finder_share, platform_fee = compute_85_15_split(lost_post.reward_inr)
        item_bytes32 = compute_item_bytes32(lost_post.id)
        amount_wei = self._inr_to_wei(lost_post.reward_inr)

        if lost_post.escrow_mode == "web3":
            tx_hash, exec_mode = await self._attempt_web3_action(
                "lockBounty",
                item_bytes32,
                amount_wei=amount_wei,
            )
        else:
            tx_hash = "UPI-LOCK-" + uuid.uuid4().hex[:12].upper()
            exec_mode = "sandbox"

        escrow = EscrowTx(
            id=f"esc-{uuid.uuid4().hex[:12]}",
            lost_post_id=lost_post.id,
            escrow_mode=lost_post.escrow_mode,
            item_id_bytes32=item_bytes32,
            amount_inr=lost_post.reward_inr,
            amount_wei=str(amount_wei),
            finder_share_inr=finder_share,
            platform_fee_inr=platform_fee,
            tx_hash=tx_hash,
            status="locked",
            locked_at=now,
            expires_at=expires_at,
            auto_expired=False,
            execution_mode=exec_mode,
        )
        db.add(escrow)
        db.commit()
        db.refresh(escrow)
        return escrow

    async def release_on_handover(
        self,
        db: Session,
        *,
        claim: ClaimVerification,
        lost_post: LostPost,
        found_post: FoundPost,
        escrow: EscrowTx | None,
        handover_token: str,
        finder_wallet: str | None = None,
    ) -> tuple[EscrowTx | None, str, str, str]:
        handover_hash = compute_handover_hash(
            claim.id,
            lost_post.id,
            found_post.id,
            handover_token,
        )
        now = utcnow()
        exec_mode = "sandbox"
        tx_hash = "UPI-REL-" + uuid.uuid4().hex[:12].upper()

        if escrow is not None:
            if escrow.escrow_mode == "web3" and escrow.execution_mode == "live":
                tx_hash, exec_mode = await self._attempt_web3_action(
                    "releaseBounty",
                    escrow.item_id_bytes32,
                    handover_hash=handover_hash,
                    finder_wallet=finder_wallet,
                )
            elif escrow.escrow_mode == "web3":
                exec_mode = escrow.execution_mode
                tx_hash = "0x" + hashlib.sha256(
                    f"upi-escrow:releaseBounty:{escrow.item_id_bytes32}:{uuid.uuid4().hex[:8]}".encode()
                ).hexdigest()
            else:
                exec_mode = "sandbox"
            escrow.claim_id = claim.id
            escrow.status = "released"
            escrow.handover_hash = handover_hash
            escrow.tx_hash = tx_hash
            escrow.settled_at = now
            escrow.execution_mode = exec_mode

        claim.dual_qr_owner_scanned = True
        claim.dual_qr_finder_scanned = True
        claim.status = "handed_over"
        claim.updated_at = now

        lost_post.status = "recovered"
        found_post.status = "recovered"
        db.commit()
        if escrow is not None:
            db.refresh(escrow)
        return escrow, handover_hash, tx_hash, exec_mode

    async def process_auto_refund(
        self,
        db: Session,
        *,
        escrow: EscrowTx,
        simulate_expiry: bool = False,
    ) -> EscrowTx:
        now = utcnow()
        expires_at = ensure_utc(escrow.expires_at)
        if not simulate_expiry and expires_at is not None and now < expires_at:
            raise ValueError("14-day escrow window has not expired yet")

        if escrow.escrow_mode == "web3" and escrow.execution_mode == "live":
            is_early_sim = simulate_expiry and (expires_at is None or now < expires_at)
            action = "refundBounty" if is_early_sim else "claimExpiredRefund"
            tx_hash, exec_mode = await self._attempt_web3_action(
                action,
                escrow.item_id_bytes32,
            )
        elif escrow.escrow_mode == "web3":
            exec_mode = escrow.execution_mode
            tx_hash = "0x" + hashlib.sha256(
                f"upi-escrow:refund:{escrow.item_id_bytes32}:{uuid.uuid4().hex[:8]}".encode()
            ).hexdigest()
        else:
            tx_hash = "UPI-REFUND-" + uuid.uuid4().hex[:12].upper()
            exec_mode = "sandbox"

        escrow.status = "refunded"
        escrow.auto_expired = True
        escrow.settled_at = now
        escrow.tx_hash = tx_hash
        escrow.execution_mode = exec_mode
        if simulate_expiry and expires_at is not None and now < expires_at:
            escrow.expires_at = now

        lost_post = db.get(LostPost, escrow.lost_post_id)
        if lost_post is not None:
            lost_post.status = "refunded"

        # Expire linked claims and revert in_claim FoundPosts that have no other active verified claim
        linked_claims = (
            db.execute(select(ClaimVerification).where(ClaimVerification.lost_post_id == escrow.lost_post_id))
            .scalars()
            .all()
        )
        affected_found_ids: set[str] = set()
        for lc in linked_claims:
            if lc.status in {"pending", "verified"}:
                lc.status = "expired"
                lc.chat_unlocked = False
                lc.updated_at = now
            affected_found_ids.add(lc.found_post_id)

        for fp_id in affected_found_ids:
            fp = db.get(FoundPost, fp_id)
            if fp is not None and fp.status == "in_claim":
                other_active = (
                    db.execute(
                        select(ClaimVerification.id).where(
                            ClaimVerification.found_post_id == fp_id,
                            ClaimVerification.lost_post_id != escrow.lost_post_id,
                            ClaimVerification.status == "verified",
                        )
                    )
                    .scalars()
                    .first()
                )
                if other_active is None:
                    fp.status = "unclaimed"

        db.commit()
        db.refresh(escrow)
        return escrow
