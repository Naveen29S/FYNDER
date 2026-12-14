from __future__ import annotations

import json
import logging
import os
import threading
from pathlib import Path
from typing import Any

from app.config import get_settings

logger = logging.getLogger(__name__)

_init_lock = threading.Lock()
_initialized = False
_firestore_client: Any = None


def _resolve_credentials_source() -> tuple[str, Any] | None:
    """Returns ('json', dict) or ('path', str) if Firebase Admin credentials are configured."""
    settings = get_settings()
    raw = (settings.FIREBASE_SERVICE_ACCOUNT_JSON or "").strip()
    if raw:
        if raw.startswith("{"):
            try:
                return ("json", json.loads(raw))
            except json.JSONDecodeError:
                logger.warning("Invalid JSON in FIREBASE_SERVICE_ACCOUNT_JSON; Firestore disabled.")
                return None
        path = Path(raw)
        if path.is_file():
            return ("path", str(path))
        logger.warning("FIREBASE_SERVICE_ACCOUNT_JSON path not found; Firestore disabled.")
        return None

    gac = (os.environ.get("GOOGLE_APPLICATION_CREDENTIALS") or "").strip()
    if gac and Path(gac).is_file():
        return ("path", gac)
    return None


def _ensure_initialized() -> Any:
    """Lazily initializes Firebase Admin SDK + Firestore client if configured."""
    global _initialized, _firestore_client
    if _initialized:
        return _firestore_client

    with _init_lock:
        if _initialized:
            return _firestore_client
        _initialized = True

        source = _resolve_credentials_source()
        if source is None:
            _firestore_client = None
            return None

        try:
            import firebase_admin
            from firebase_admin import credentials, firestore

            if not firebase_admin._apps:
                kind, value = source
                cred = credentials.Certificate(value) if kind in ("json", "path") else None
                settings = get_settings()
                options = (
                    {"projectId": settings.FIREBASE_PROJECT_ID.strip()}
                    if settings.FIREBASE_PROJECT_ID.strip()
                    else None
                )
                firebase_admin.initialize_app(cred, options=options)

            _firestore_client = firestore.client()
        except Exception as exc:  # pragma: no cover - defensive fallback
            logger.warning("Firebase Admin initialization skipped (%s); running in local mode.", exc)
            _firestore_client = None

        return _firestore_client


def is_firestore_enabled() -> bool:
    """Returns True only when Firebase Admin credentials are configured and initialized."""
    return _ensure_initialized() is not None


def sync_document(collection_name: str, doc_id: str, payload: dict[str, Any]) -> bool:
    """Best-effort Firestore document upsert. No-ops cleanly when unconfigured."""
    client = _ensure_initialized()
    if client is None:
        return False
    try:
        client.collection(collection_name).document(doc_id).set(payload, merge=True)
        return True
    except Exception as exc:  # pragma: no cover - defensive fallback
        logger.warning("Firestore sync failed for %s/%s: %s", collection_name, doc_id, exc)
        return False


def verify_firebase_id_token(id_token: str) -> dict[str, Any] | None:
    """Verifies a Firebase ID token when Firebase Admin is enabled, else returns None."""
    if not id_token or not is_firestore_enabled():
        return None
    try:
        from firebase_admin import auth

        return auth.verify_id_token(id_token)
    except Exception as exc:  # pragma: no cover - defensive fallback
        logger.warning("Firebase ID token verification failed: %s", exc)
        return None
