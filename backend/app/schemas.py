from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class UserProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: str
    role: Literal["citizen", "venue_staff", "admin"]
    display_alias: str
    digilocker_verified: bool
    venue_id: str | None = None


class AuthTokenRequest(BaseModel):
    user_id: str = "usr-citizen-ananya"
    role: Literal["citizen", "venue_staff", "admin"] = "citizen"
    venue_id: str | None = None
    display_alias: str = "Demo User"


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserProfileOut


class LostPostCreate(BaseModel):
    owner_id: str = "usr-citizen-ananya"
    title: str = Field(min_length=2, max_length=200)
    category: str = "other"
    description: str = ""
    lost_location: str = Field(min_length=2, max_length=200)
    lost_at: datetime
    reward_inr: float = Field(default=0.0, ge=0.0)
    escrow_mode: Literal["web3", "upi_escrow"] = "upi_escrow"
    serial_or_imei: str | None = None
    lockscreen_otp: str | None = None
    id_last4: str | None = None
    id_holder_name: str | None = None
    declared_contents: str | None = None
    travel_proof_text: str | None = None
    receipt_text: str | None = None
    smart_tag_id: str | None = None


class LostPostPublicOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: str
    owner_id: str
    title: str
    category: str
    description: str
    lost_location: str
    lost_at: datetime
    reward_inr: float
    escrow_mode: str
    smart_tag_id: str | None = None
    status: str
    escrow_status: str | None = None
    escrow_expires_at: datetime | None = None
    created_at: datetime


class FoundPostPublicOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: str
    category: str
    found_location: str
    blurred_exterior_url: str
    venue_id: str | None = None
    status: str
    anti_theft_status: str


class FoundPostCreatedOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: str
    category: str
    found_location: str
    blurred_exterior_url: str
    venue_id: str | None = None
    status: str
    anti_theft_status: str
    anti_theft_job_id: str | None = None
    exif_temporal_recorded: bool = False


class LockscreenChallengeRequest(BaseModel):
    lost_post_id: str
    found_post_id: str | None = None
    owner_id: str | None = None


class LockscreenChallengeOut(BaseModel):
    challenge_id: str
    lost_post_id: str
    found_post_id: str | None = None
    otp_code: str
    status: str
    expires_at: datetime


class VerifyLockscreenRequest(BaseModel):
    lost_post_id: str
    found_post_id: str
    submitted_otp: str
    claimant_id: str = "usr-citizen-ananya"


class VerifyMatchRequest(BaseModel):
    lost_post_id: str
    found_post_id: str
    claimant_id: str = "usr-citizen-ananya"
    serial_or_imei: str | None = None
    id_last4: str | None = None
    digilocker_verified: bool | None = None
    smart_tag_id: str | None = None
    declared_contents: str | None = None
    travel_proof_text: str | None = None
    receipt_text: str | None = None
    simulate_upstream_failure: bool = False


class TierAResultOut(BaseModel):
    method: str | None = None
    passed: bool = False
    ceir_status: str = "not_checked"
    details: str = ""


class TierBBreakdownOut(BaseModel):
    temporal_gate_passed: bool = False
    temporal_reason: str = ""
    interior_score: float = 0.0
    visual_twin_score: float = 0.0
    travel_ocr_score: float = 0.0
    receipt_ocr_score: float = 0.0
    total_score: float = 0.0
    threshold: float = 75.0


class ClaimScorecardOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    lost_post_id: str
    found_post_id: str
    claimant_id: str
    verification_tier: Literal["tier_a", "tier_b"]
    execution_mode: str
    tier_a_result: TierAResultOut | None = None
    tier_b_breakdown: TierBBreakdownOut | None = None
    total_score: float
    chat_unlocked: bool
    handover_ready: bool
    handover_token: str | None = None
    deep_forensic_job_id: str | None = None
    deep_forensic_status: str = "queued"
    status: str
    resilience_meta: dict[str, Any] = Field(default_factory=dict)


class DualQrHandoverRequest(BaseModel):
    owner_qr_token: str | None = None
    finder_qr_confirmed: bool = True
    finder_wallet: str | None = None
    payment_method: Literal["escrow", "upi_qr", "cash"] = "escrow"


class HandoverOut(BaseModel):
    claim_id: str
    escrow_id: str | None = None
    status: str
    amount_inr: float
    finder_share_inr: float
    platform_fee_inr: float
    handover_hash: str
    tx_hash: str
    execution_mode: str
    payment_method: str = "escrow"


class AutoRefundRequest(BaseModel):
    simulate_expiry: bool = False


class EscrowStatusOut(BaseModel):
    id: str
    lost_post_id: str
    claim_id: str | None = None
    mode: str
    status: str
    amount_inr: float
    amount_wei: str
    finder_share_inr: float
    platform_fee_inr: float
    locked_at: datetime
    expires_at: datetime
    seconds_remaining: int
    settled_at: datetime | None = None
    tx_hash: str | None = None
    handover_hash: str | None = None
    auto_expired: bool = False
    execution_mode: str = "sandbox"


class SmartTagCreate(BaseModel):
    owner_id: str = Field(default="usr-citizen-ananya", min_length=1, max_length=64)
    item_label: str = Field(min_length=2, max_length=160)
    category: str = Field(default="other", min_length=1, max_length=64)
    tag_id: str | None = Field(default=None, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    finder_note: str | None = Field(default=None, max_length=240)
    reward_offer: int | None = Field(default=None, ge=0)


class SmartTagOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    tag_id: str
    item_label: str
    category: str
    owner_hash: str
    masked_alert_channel: str
    scan_count: int
    last_scan_location: str | None = None
    status: str
    finder_note: str | None = None
    reward_offer: int | None = None
    qr_svg: str | None = None
    created_at: datetime


class SmartTagPublicInfoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    tag_id: str
    item_label: str
    category: str
    status: str
    finder_note: str | None = None
    reward_offer: int | None = None
    masked_alert_channel: str


class SmartTagPublicScanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    tag_id: str
    item_label: str
    category: str
    masked_alert_channel: str
    scan_count: int
    last_scan_location: str | None = None
    status: str
    finder_note: str | None = None
    reward_offer: int | None = None
    alert_dispatched: bool = True


class VenueIntakeOut(BaseModel):
    intake_id: str
    venue_id: str
    found_post: FoundPostCreatedOut
    station_bay: str
    anti_theft_flagged: bool


class VenueAnalyticsOut(BaseModel):
    venue_id: str
    venue_name: str
    venue_type: str
    monthly_recovered_count: int
    bounty_volume_inr: float
    fraud_alerts_count: int
    total_found_items: int
    active_claims: int
    api_quota_rpm: int
    daily_series: list[dict[str, Any]]


class AsyncJobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    job_id: str
    job_type: str
    status: str
    attempts: int
    max_attempts: int
    result: dict[str, Any] | None = None
    error_message: str | None = None
    created_at: datetime
    updated_at: datetime


class ChatMessageCreate(BaseModel):
    sender_id: str = Field(default="usr-citizen-ananya", min_length=1, max_length=64)
    sender_role: Literal["owner", "finder", "citizen", "venue_staff"] = "owner"
    sender_alias: str = Field(default="Verified Owner", min_length=1, max_length=120)
    body: str = Field(min_length=1, max_length=1000)


class AsyncJobEnqueueRequest(BaseModel):
    job_type: Literal[
        "ai.deep_forensics",
        "security.anti_theft_scan",
        "smart_tag.scan_alert",
        "escrow.settlement_notify",
    ]
    payload: dict[str, Any] = Field(default_factory=dict)
    max_attempts: int = Field(default=3, ge=1, le=10)


class AsyncJobAcceptedOut(BaseModel):
    job_id: str
    job_type: str
    status: str = "queued"


class ChatMessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    claim_id: str
    sender_role: str
    sender_alias: str
    body: str
    sent_at: datetime


# ---------------------------------------------------------------------------
# FYNDER v2.0 Schemas (Additive — zero breaking changes to v1.0 contracts)
# ---------------------------------------------------------------------------


class UserRegisterRequest(BaseModel):
    display_alias: str = Field(min_length=2, max_length=120)
    contact: str = Field(min_length=3, max_length=120)
    password: str = Field(min_length=8, max_length=128)
    role: Literal["citizen", "venue_staff", "admin"] = "citizen"
    upi_id_masked: str | None = Field(default=None, max_length=120)
    digilocker_last4: str | None = Field(default=None, max_length=16)
    venue_id: str | None = Field(default=None, max_length=64)


class UserLoginRequest(BaseModel):
    identifier: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=1, max_length=128)


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in_minutes: int = 1440
    user: UserProfileOut


class FoundPostPublicResponse(BaseModel):
    """Strict Zero-Leakage public view for found posts (v2.0).

    Explicitly omits `found_at`, `internal_found_at`, `internal_exif_at`,
    `created_at`, `private_exterior_path`, `private_interior_path`, and `photo_path`.
    """

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: str
    category: str
    found_location: str
    city: str | None = None
    blurred_exterior_url: str
    venue_id: str | None = None
    status: str
    anti_theft_status: str


class VenuePublicResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: str
    name: str
    venue_type: str
    city: str | None = None
    address: str | None = None
    lat: float | None = None
    lng: float | None = None
    operating_hours: str | None = None
    is_safe_drop: bool = True


class DisputeCreateRequest(BaseModel):
    claim_id: str = Field(min_length=1, max_length=64)
    reason: str = Field(min_length=5, max_length=2000)


class DisputeResolveRequest(BaseModel):
    status: Literal["resolved_release", "resolved_refund", "dismissed"]
    moderator_notes: str = Field(default="", max_length=2000)


class DisputeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: str
    claim_id: str
    opened_by_id: str
    reason: str
    status: str
    moderator_notes: str | None = None
    resolved_by_id: str | None = None
    created_at: datetime
    resolved_at: datetime | None = None


class ProxyQrRequest(BaseModel):
    delegate_name: str = Field(min_length=2, max_length=120)
    delegate_last4: str = Field(min_length=4, max_length=16)
    expires_in_hours: int = Field(default=24, ge=1, le=168)


class ProxyQrResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    claim_id: str
    proxy_qr_token: str
    proxy_auth_hash: str
    delegate_name: str
    delegate_last4: str
    expires_at: datetime
    qr_svg: str | None = None


# ---------------------------------------------------------------------------
# FYNDER Wave 6 — Commercial SaaS & AI Match Schemas
# ---------------------------------------------------------------------------


class SaasPlanResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tier: Literal["starter", "pro", "enterprise"]
    name: str
    monthly_inr: float
    tag_quota: int
    api_quota_rpm: int
    features: list[str] = Field(default_factory=list)


class SaasOnboardRequest(BaseModel):
    venue_name: str = Field(min_length=2, max_length=160)
    city: str = Field(min_length=2, max_length=80)
    venue_type: str = Field(default="mall", min_length=2, max_length=32)
    plan_tier: Literal["starter", "pro", "enterprise"] = "starter"
    address: str | None = Field(default=None, max_length=255)
    operating_hours: str | None = Field(default=None, max_length=120)


class SaasSubscriptionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: str
    venue_id: str
    venue_name: str
    city: str
    plan_tier: str
    monthly_inr: float
    tag_quota: int
    status: str
    billing_ref: str | None = None
    created_at: datetime


class PlatformRevenueResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    total_escrow_volume_inr: float
    platform_commission_inr: float
    active_subscriptions_count: int
    monthly_saas_mrr_inr: float
    total_recovered_items: int
    active_safe_drop_venues: int


class AiMatchCandidateResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    found_post_id: str
    category: str
    found_location: str
    city: str | None = None
    blurred_exterior_url: str
    confidence_score: float
    match_reasons: list[str] = Field(default_factory=list)
    venue_id: str | None = None
