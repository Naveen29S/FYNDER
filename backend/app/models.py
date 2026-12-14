from datetime import UTC, datetime

from sqlalchemy import Boolean, DateTime, Float, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(UTC)


def ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    role: Mapped[str] = mapped_column(String(32), default="citizen", index=True)
    display_alias: Mapped[str] = mapped_column(String(120))
    masked_contact: Mapped[str] = mapped_column(String(120), default="***-***-0000")
    digilocker_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    digilocker_last4: Mapped[str | None] = mapped_column(String(16), nullable=True)
    wallet_address: Mapped[str | None] = mapped_column(String(64), nullable=True)
    venue_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    upi_id_masked: Mapped[str | None] = mapped_column(String(120), nullable=True)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class LostPost(Base):
    __tablename__ = "lost_posts"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    owner_id: Mapped[str] = mapped_column(String(64), index=True)
    title: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(64), index=True)
    description: Mapped[str] = mapped_column(Text, default="")
    lost_location: Mapped[str] = mapped_column(String(200))
    lost_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    reward_inr: Mapped[float] = mapped_column(Float, default=0.0)
    escrow_mode: Mapped[str] = mapped_column(String(32), default="upi_escrow")

    serial_hash_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    lockscreen_otp: Mapped[str | None] = mapped_column(String(32), nullable=True)
    id_last4_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    id_holder_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    declared_contents: Mapped[str | None] = mapped_column(Text, nullable=True)

    travel_proof_path: Mapped[str | None] = mapped_column(String(300), nullable=True)
    travel_proof_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    prior_photo_path: Mapped[str | None] = mapped_column(String(300), nullable=True)
    prior_photo_phash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    receipt_path: Mapped[str | None] = mapped_column(String(300), nullable=True)
    receipt_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    smart_tag_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)

    status: Mapped[str] = mapped_column(String(32), default="open", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FoundPost(Base):
    __tablename__ = "found_posts"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    finder_id: Mapped[str] = mapped_column(String(64), index=True)
    venue_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    category: Mapped[str] = mapped_column(String(64), index=True)
    found_location: Mapped[str] = mapped_column(String(200))
    blurred_exterior_url: Mapped[str] = mapped_column(String(300))

    private_exterior_path: Mapped[str] = mapped_column(String(300))
    private_interior_path: Mapped[str | None] = mapped_column(String(300), nullable=True)
    found_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    exif_datetime_original: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    exif_metadata_json: Mapped[str] = mapped_column(Text, default="{}")

    private_serial_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    private_lockscreen_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    private_id_last4_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    private_interior_tokens: Mapped[str | None] = mapped_column(Text, nullable=True)
    private_visual_phash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    private_smart_tag_id: Mapped[str | None] = mapped_column(String(64), nullable=True)

    anti_theft_status: Mapped[str] = mapped_column(String(32), default="queued")
    anti_theft_job_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    city: Mapped[str | None] = mapped_column(String(80), nullable=True, index=True)
    internal_exif_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    custody_receipt_hash: Mapped[str | None] = mapped_column(String(128), nullable=True)
    anti_theft_risk_score: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(32), default="unclaimed", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ClaimVerification(Base):
    __tablename__ = "claim_verifications"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    lost_post_id: Mapped[str] = mapped_column(String(64), index=True)
    found_post_id: Mapped[str] = mapped_column(String(64), index=True)
    claimant_id: Mapped[str] = mapped_column(String(64), index=True)

    verification_tier: Mapped[str] = mapped_column(String(16))
    tier_a_method: Mapped[str | None] = mapped_column(String(64), nullable=True)
    tier_a_passed: Mapped[bool] = mapped_column(Boolean, default=False)

    temporal_gate_passed: Mapped[bool] = mapped_column(Boolean, default=False)
    interior_score: Mapped[float] = mapped_column(Float, default=0.0)
    visual_twin_score: Mapped[float] = mapped_column(Float, default=0.0)
    travel_ocr_score: Mapped[float] = mapped_column(Float, default=0.0)
    receipt_ocr_score: Mapped[float] = mapped_column(Float, default=0.0)
    total_score: Mapped[float] = mapped_column(Float, default=0.0)
    scorecard_json: Mapped[str] = mapped_column(Text, default="{}")

    chat_unlocked: Mapped[bool] = mapped_column(Boolean, default=False)
    handover_token: Mapped[str | None] = mapped_column(String(128), nullable=True)
    dual_qr_owner_scanned: Mapped[bool] = mapped_column(Boolean, default=False)
    dual_qr_finder_scanned: Mapped[bool] = mapped_column(Boolean, default=False)

    execution_mode: Mapped[str] = mapped_column(String(32), default="sandbox")
    deep_forensic_job_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    deep_forensic_status: Mapped[str] = mapped_column(String(32), default="queued")
    explainable_breakdown_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    proxy_qr_token: Mapped[str | None] = mapped_column(String(128), nullable=True)
    proxy_delegate_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    proxy_delegate_last4: Mapped[str | None] = mapped_column(String(16), nullable=True)
    proxy_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    attempt_count: Mapped[int] = mapped_column(Integer, default=1)
    status: Mapped[str] = mapped_column(String(32), default="pending", index=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class EscrowTx(Base):
    __tablename__ = "escrow_txs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    claim_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    lost_post_id: Mapped[str] = mapped_column(String(64), index=True)
    escrow_mode: Mapped[str] = mapped_column(String(32), default="upi_escrow")
    item_id_bytes32: Mapped[str] = mapped_column(String(66))
    amount_inr: Mapped[float] = mapped_column(Float, default=0.0)
    amount_wei: Mapped[str] = mapped_column(String(64), default="0")
    finder_share_inr: Mapped[float] = mapped_column(Float, default=0.0)
    platform_fee_inr: Mapped[float] = mapped_column(Float, default=0.0)
    tx_hash: Mapped[str | None] = mapped_column(String(128), nullable=True)
    handover_hash: Mapped[str | None] = mapped_column(String(128), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="locked", index=True)
    locked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    settled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    auto_expired: Mapped[bool] = mapped_column(Boolean, default=False)
    execution_mode: Mapped[str] = mapped_column(String(32), default="sandbox")


class SmartTag(Base):
    __tablename__ = "smart_tags"

    tag_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    owner_id: Mapped[str] = mapped_column(String(64), index=True)
    item_label: Mapped[str] = mapped_column(String(160))
    category: Mapped[str] = mapped_column(String(64))
    owner_hash: Mapped[str] = mapped_column(String(64))
    masked_alert_channel: Mapped[str] = mapped_column(String(64))
    scan_count: Mapped[int] = mapped_column(Integer, default=0)
    last_scan_location: Mapped[str | None] = mapped_column(String(200), nullable=True)
    style_preset: Mapped[str] = mapped_column(String(32), default="keychain")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    last_scanned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="active")
    finder_note: Mapped[str | None] = mapped_column(String(240), nullable=True)
    reward_offer: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Venue(Base):
    __tablename__ = "venues"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    venue_type: Mapped[str] = mapped_column(String(32))
    city: Mapped[str | None] = mapped_column(String(80), nullable=True)
    address: Mapped[str | None] = mapped_column(String(255), nullable=True)
    lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    lng: Mapped[float | None] = mapped_column(Float, nullable=True)
    operating_hours: Mapped[str | None] = mapped_column(String(120), nullable=True)
    is_safe_drop: Mapped[bool] = mapped_column(Boolean, default=True)
    api_quota_rpm: Mapped[int] = mapped_column(Integer, default=100)
    monthly_recovered_count: Mapped[int] = mapped_column(Integer, default=0)
    bounty_volume_inr: Mapped[float] = mapped_column(Float, default=0.0)
    fraud_alerts_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class VenueIntakeRecord(Base):
    __tablename__ = "venue_intake_records"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    venue_id: Mapped[str] = mapped_column(String(64), index=True)
    staff_id: Mapped[str] = mapped_column(String(64))
    found_post_id: Mapped[str] = mapped_column(String(64), index=True)
    station_bay: Mapped[str] = mapped_column(String(160))
    category: Mapped[str] = mapped_column(String(64))
    anti_theft_flagged: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AsyncJob(Base):
    __tablename__ = "async_jobs"

    job_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    job_type: Mapped[str] = mapped_column(String(64), index=True)
    status: Mapped[str] = mapped_column(String(32), default="queued", index=True)
    payload_json: Mapped[str] = mapped_column(Text, default="{}")
    result_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, default=3)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    claim_id: Mapped[str] = mapped_column(String(64), index=True)
    sender_id: Mapped[str] = mapped_column(String(64))
    sender_role: Mapped[str] = mapped_column(String(32))
    sender_alias: Mapped[str] = mapped_column(String(120))
    body: Mapped[str] = mapped_column(Text)
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class LockscreenChallenge(Base):
    __tablename__ = "lockscreen_challenges"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    lost_post_id: Mapped[str] = mapped_column(String(64), index=True)
    found_post_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    owner_id: Mapped[str] = mapped_column(String(64))
    otp_code: Mapped[str] = mapped_column(String(32), index=True)
    status: Mapped[str] = mapped_column(String(32), default="pending", index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Dispute(Base):
    __tablename__ = "disputes"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    claim_id: Mapped[str] = mapped_column(String(64), index=True)
    opened_by_id: Mapped[str] = mapped_column(String(64), index=True)
    reason: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(32), default="open", index=True)
    moderator_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolved_by_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    actor_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    action: Mapped[str] = mapped_column(String(80), index=True)
    resource_type: Mapped[str] = mapped_column(String(64), index=True)
    resource_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    metadata_json: Mapped[str] = mapped_column(Text, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class VenueSubscription(Base):
    __tablename__ = "venue_subscriptions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    venue_id: Mapped[str] = mapped_column(String(64), index=True)
    venue_name: Mapped[str] = mapped_column(String(160))
    city: Mapped[str] = mapped_column(String(80), index=True)
    plan_tier: Mapped[str] = mapped_column(String(32), default="starter", index=True)
    monthly_inr: Mapped[float] = mapped_column(Float, default=0.0)
    tag_quota: Mapped[int] = mapped_column(Integer, default=100)
    status: Mapped[str] = mapped_column(String(32), default="active", index=True)
    billing_ref: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
