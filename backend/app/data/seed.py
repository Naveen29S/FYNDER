from __future__ import annotations

import hashlib
import json
from datetime import timedelta
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import Settings
from app.models import EscrowTx, FoundPost, LostPost, SmartTag, User, Venue, utcnow
from app.services.ai_verification_service import generate_seed_image_pair, sha256_normalized
from app.services.escrow_service import compute_85_15_split, compute_item_bytes32

SEED_PATH = Path(__file__).resolve().parent / "items_seed.json"


def seed_demo_data(db: Session, settings: Settings) -> bool:
    """Idempotently seeds Chennai/India demo data when database is empty."""
    existing_users = int(db.execute(select(func.count()).select_from(User)).scalar_one())
    if existing_users > 0:
        # Ensure seed preview images still exist if running with a fresh uploads volume
        raw_seed = json.loads(SEED_PATH.read_text(encoding="utf-8"))
        generate_seed_image_pair(
            settings,
            "lost-iitm-backpack-002-prior",
            "Wildcraft Bag IITM",
            accent_rgb=(99, 102, 241),
        )
        for fp in raw_seed.get("found_posts", []):
            rgb = tuple(fp.get("accent_rgb", [37, 99, 235]))
            generate_seed_image_pair(settings, fp["id"], fp["label"], accent_rgb=(rgb[0], rgb[1], rgb[2]))
        return False

    raw_seed = json.loads(SEED_PATH.read_text(encoding="utf-8"))
    now = utcnow()

    for u in raw_seed.get("users", []):
        db.add(
            User(
                id=u["id"],
                role=u["role"],
                display_alias=u["display_alias"],
                masked_contact=u.get("masked_contact", "***"),
                digilocker_verified=bool(u.get("digilocker_verified", False)),
                digilocker_last4=u.get("digilocker_last4"),
                wallet_address=u.get("wallet_address"),
                venue_id=u.get("venue_id"),
                created_at=now,
            )
        )

    for v in raw_seed.get("venues", []):
        db.add(
            Venue(
                id=v["id"],
                name=v["name"],
                venue_type=v["venue_type"],
                api_quota_rpm=int(v.get("api_quota_rpm", 100)),
                monthly_recovered_count=int(v.get("monthly_recovered_count", 0)),
                bounty_volume_inr=float(v.get("bounty_volume_inr", 0.0)),
                fraud_alerts_count=int(v.get("fraud_alerts_count", 0)),
                created_at=now,
            )
        )

    for t in raw_seed.get("smart_tags", []):
        owner_hash = hashlib.sha256(t["owner_id"].encode("utf-8")).hexdigest()[:16]
        db.add(
            SmartTag(
                tag_id=t["tag_id"],
                owner_id=t["owner_id"],
                item_label=t["item_label"],
                category=t["category"],
                owner_hash=owner_hash,
                masked_alert_channel=f"tag-{owner_hash[:8]}",
                scan_count=int(t.get("scan_count", 0)),
                last_scan_location=t.get("last_scan_location"),
                status=t.get("status", "active"),
                created_at=now,
            )
        )

    # Pre-generate bag prior photo hash so Visual Twin matches seeded bag seamlessly
    _, bag_priv_path, bag_phash = generate_seed_image_pair(
        settings,
        "lost-iitm-backpack-002-prior",
        "Wildcraft Bag IITM",
        accent_rgb=(99, 102, 241),
    )

    for lp in raw_seed.get("lost_posts", []):
        lost_at = now - timedelta(hours=int(lp.get("hours_ago", 6)))
        serial_hash = sha256_normalized(lp["serial_or_imei"]) if lp.get("serial_or_imei") else None
        id_hash = sha256_normalized(lp["id_last4"]) if lp.get("id_last4") else None
        is_bag = lp["id"] == "lost-iitm-backpack-002"
        post = LostPost(
            id=lp["id"],
            owner_id=lp["owner_id"],
            title=lp["title"],
            category=lp["category"],
            description=lp.get("description", ""),
            lost_location=lp["lost_location"],
            lost_at=lost_at,
            reward_inr=float(lp.get("reward_inr", 0.0)),
            escrow_mode=lp.get("escrow_mode", "upi_escrow"),
            serial_hash_sha256=serial_hash,
            lockscreen_otp=lp.get("lockscreen_otp"),
            id_last4_hash=id_hash,
            id_holder_name=lp.get("id_holder_name"),
            declared_contents=lp.get("declared_contents"),
            travel_proof_text=lp.get("travel_proof_text"),
            receipt_text=lp.get("receipt_text"),
            prior_photo_path=bag_priv_path if is_bag else None,
            prior_photo_phash=bag_phash if is_bag else None,
            smart_tag_id=lp.get("smart_tag_id"),
            status="open",
            created_at=now,
        )
        db.add(post)

        if post.reward_inr > 0:
            finder_share, platform_fee = compute_85_15_split(post.reward_inr)
            wei = int((post.reward_inr / max(1.0, settings.INR_PER_MATIC)) * (10**18))
            db.add(
                EscrowTx(
                    id=f"esc-{post.id[-3:]}",
                    lost_post_id=post.id,
                    escrow_mode=post.escrow_mode,
                    item_id_bytes32=compute_item_bytes32(post.id),
                    amount_inr=post.reward_inr,
                    amount_wei=str(wei),
                    finder_share_inr=finder_share,
                    platform_fee_inr=platform_fee,
                    tx_hash=f"SEED-LOCK-{post.id[-3:].upper()}",
                    status="locked",
                    locked_at=lost_at,
                    expires_at=lost_at + timedelta(days=settings.AUTO_REFUND_WINDOW_DAYS),
                    auto_expired=False,
                    execution_mode="sandbox",
                )
            )

    for fp in raw_seed.get("found_posts", []):
        rgb = tuple(fp.get("accent_rgb", [37, 99, 235]))
        blur_url, priv_path, phash = generate_seed_image_pair(
            settings,
            fp["id"],
            fp["label"],
            accent_rgb=(rgb[0], rgb[1], rgb[2]),
        )
        found_at = now - timedelta(hours=int(fp.get("hours_ago", 2)))
        db.add(
            FoundPost(
                id=fp["id"],
                finder_id=fp["finder_id"],
                venue_id=fp.get("venue_id"),
                category=fp["category"],
                found_location=fp["found_location"],
                blurred_exterior_url=blur_url,
                private_exterior_path=priv_path,
                found_at=found_at,
                exif_datetime_original=found_at,
                exif_metadata_json=json.dumps({"DateTimeOriginal": found_at.strftime("%Y:%m:%d %H:%M:%S")}),
                private_serial_hash=sha256_normalized(fp["serial_or_imei"]) if fp.get("serial_or_imei") else None,
                private_id_last4_hash=sha256_normalized(fp["id_last4"]) if fp.get("id_last4") else None,
                private_interior_tokens=fp.get("interior_tokens"),
                private_visual_phash=phash,
                private_smart_tag_id=fp.get("smart_tag_id"),
                anti_theft_status=fp.get("anti_theft_status", "clear"),
                status="unclaimed",
                created_at=now,
            )
        )

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return False
    return True
