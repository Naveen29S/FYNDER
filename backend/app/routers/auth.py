from __future__ import annotations

import hashlib
import hmac
import os
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.database import get_db
from app.middleware.gateway import create_access_token
from app.models import AuditLog, User, utcnow
from app.schemas import AuthResponse, UserLoginRequest, UserProfileOut, UserRegisterRequest

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


def _hash_password(password: str) -> str:
    salt = os.urandom(16)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt${salt.hex()}${dk.hex()}"


def _verify_password(password: str, stored_hash: str | None) -> bool:
    if not stored_hash or not stored_hash.startswith("scrypt$"):
        return False
    parts = stored_hash.split("$")
    if len(parts) != 3:
        return False
    _, salt_hex, expected_hex = parts
    try:
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(expected_hex)
    except ValueError:
        return False
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return hmac.compare_digest(derived, expected)


def _mask_contact(contact: str) -> str:
    cleaned = contact.strip()
    if "@" in cleaned:
        local, domain = cleaned.split("@", 1)
        prefix = local[:2] if len(local) >= 2 else local[:1]
        return f"{prefix}***@{domain}"
    digits = "".join(ch for ch in cleaned if ch.isdigit())
    if len(digits) >= 4:
        return f"***-***-{digits[-4:]}"
    return cleaned[:2] + "***"


class DemoSwitchRequest(BaseModel):
    role: Literal["citizen", "venue_staff", "admin"] = "citizen"
    user_id: str | None = Field(default=None, max_length=64)
    venue_id: str | None = Field(default=None, max_length=64)


def _to_user_profile(user: User) -> UserProfileOut:
    role = user.role if user.role in {"citizen", "venue_staff", "admin"} else "citizen"
    return UserProfileOut(
        id=user.id,
        role=role,  # type: ignore[arg-type]
        display_alias=user.display_alias,
        digilocker_verified=bool(user.digilocker_verified),
        venue_id=user.venue_id,
    )


def _issue_auth_response(settings: Settings, user: User) -> AuthResponse:
    expires_minutes = max(1, int(settings.JWT_EXPIRE_MINUTES))
    expires_hours = max(1, (expires_minutes + 59) // 60)
    token = create_access_token(
        settings,
        user_id=user.id,
        role=user.role,
        venue_id=user.venue_id,
        display_alias=user.display_alias,
        expires_hours=expires_hours,
    )
    return AuthResponse(
        access_token=token,
        token_type="bearer",
        expires_in_minutes=expires_minutes,
        user=_to_user_profile(user),
    )


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def register_user(
    request: Request,
    body: UserRegisterRequest,
    db: Session = Depends(get_db),
) -> AuthResponse:
    settings: Settings = request.app.state.settings
    alias = body.display_alias.strip()
    contact_raw = body.contact.strip()
    masked = _mask_contact(contact_raw)

    # Check uniqueness against display_alias or masked contact (case-insensitive)
    existing = (
        db.execute(
            select(User).where(
                or_(
                    func.lower(User.display_alias) == alias.lower(),
                    func.lower(User.masked_contact) == contact_raw.lower(),
                )
            )
        )
        .scalars()
        .first()
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="An account with this alias or contact already exists")

    # Never allow self-escalation to admin via public registration in live/production
    assigned_role = body.role
    if assigned_role == "admin" and settings.ENVIRONMENT.strip().lower() == "live":
        assigned_role = "citizen"

    user = User(
        id=f"usr-{uuid.uuid4().hex[:12]}",
        role=assigned_role,
        display_alias=alias,
        masked_contact=contact_raw if "@" in contact_raw else masked,
        digilocker_verified=bool(body.digilocker_last4),
        digilocker_last4=body.digilocker_last4.strip()[-4:] if body.digilocker_last4 else None,
        venue_id=body.venue_id.strip() if body.venue_id else None,
        password_hash=_hash_password(body.password),
        upi_id_masked=body.upi_id_masked.strip() if body.upi_id_masked else None,
        is_verified=False,
        created_at=utcnow(),
    )
    db.add(user)
    db.add(
        AuditLog(
            id=f"aud-{uuid.uuid4().hex[:12]}",
            actor_id=user.id,
            action="auth.register",
            resource_type="user",
            resource_id=user.id,
            metadata_json='{"role": "' + user.role + '"}',
            created_at=utcnow(),
        )
    )
    db.commit()
    db.refresh(user)
    return _issue_auth_response(settings, user)


@router.post("/login", response_model=AuthResponse)
async def login_user(
    request: Request,
    body: UserLoginRequest,
    db: Session = Depends(get_db),
) -> AuthResponse:
    settings: Settings = request.app.state.settings
    identifier = body.identifier.strip().lower()

    user = (
        db.execute(
            select(User).where(
                or_(
                    func.lower(User.display_alias) == identifier,
                    func.lower(User.masked_contact) == identifier,
                    func.lower(User.id) == identifier,
                )
            )
        )
        .scalars()
        .first()
    )
    if user is None or not _verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid credentials")

    return _issue_auth_response(settings, user)


@router.get("/me", response_model=UserProfileOut)
async def get_me(request: Request, db: Session = Depends(get_db)) -> UserProfileOut:
    req_user = getattr(request.state, "user", None) or {}
    user_id = req_user.get("id") or request.headers.get("x-user-id")
    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required")

    user = db.get(User, user_id)
    if user is not None:
        return _to_user_profile(user)

    role = req_user.get("role", "citizen")
    if role not in {"citizen", "venue_staff", "admin"}:
        role = "citizen"
    return UserProfileOut(
        id=str(user_id),
        role=role,  # type: ignore[arg-type]
        display_alias=str(req_user.get("display_alias") or "FYNDER User"),
        digilocker_verified=False,
        venue_id=req_user.get("venue_id"),
    )


@router.post("/demo-switch", response_model=AuthResponse)
async def demo_switch(
    request: Request,
    body: DemoSwitchRequest,
    db: Session = Depends(get_db),
) -> AuthResponse:
    settings: Settings = request.app.state.settings
    if not settings.ENABLE_DEMO_SEED:
        raise HTTPException(status_code=403, detail="Demo role switching is disabled in this environment")

    default_by_role = {
        "citizen": ("usr-citizen-ananya", "Ananya R.", None),
        "venue_staff": ("usr-staff-cmrl", "CMRL Desk Staff", "venue-cmrl-central"),
        "admin": ("usr-admin-fynder", "FYNDER Admin", None),
    }
    target_id = body.user_id or default_by_role[body.role][0]
    user = db.get(User, target_id)
    if user is not None:
        return _issue_auth_response(settings, user)

    _, alias, default_venue = default_by_role[body.role]
    venue_id = body.venue_id if body.venue_id is not None else default_venue
    ephemeral = User(
        id=target_id,
        role=body.role,
        display_alias=alias,
        digilocker_verified=True,
        venue_id=venue_id,
        is_verified=True,
    )
    return _issue_auth_response(settings, ephemeral)
