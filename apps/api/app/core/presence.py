from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple

from app.core.time import ensure_utc, utc_now

DEFAULT_LIVE_WINDOW_SECONDS = 45

# In-memory live presence tracker for AIRA hardware devices (Raspberry Pi nodes)
_device_presence: Dict[str, Dict[str, Any]] = {}


def record_heartbeat(
    elder_id: uuid.UUID | str,
    device_label: Optional[str] = None,
    source: str = "raspberry_pi",
    window_seconds: int = DEFAULT_LIVE_WINDOW_SECONDS,
) -> Tuple[bool, datetime]:
    """
    Records a live heartbeat from an AIRA hardware device.
    Returns (transitioned_online, seen_at).
    """
    key = str(elder_id)
    now = utc_now()
    prev = _device_presence.get(key)
    was_live = False
    if prev and prev.get("last_seen_at") is not None:
        prev_seen = ensure_utc(prev["last_seen_at"])
        if prev_seen and (now - prev_seen).total_seconds() <= window_seconds:
            was_live = True

    _device_presence[key] = {
        "last_seen_at": now,
        "device_label": device_label or (prev.get("device_label") if prev else None) or "AIRA Hardware Node",
        "source": source,
    }
    return (not was_live), now


def get_device_status(
    elder_id: uuid.UUID | str,
    db_last_seen_at: Optional[datetime] = None,
    db_label: Optional[str] = None,
    window_seconds: int = DEFAULT_LIVE_WINDOW_SECONDS,
) -> Dict[str, Any]:
    """
    Computes whether the elder's AIRA hardware node is currently live
    from the latest heartbeat (in-memory or DB session timestamp).
    """
    key = str(elder_id)
    now = utc_now()
    entry = _device_presence.get(key)

    mem_seen = ensure_utc(entry["last_seen_at"]) if entry and entry.get("last_seen_at") else None
    db_seen = ensure_utc(db_last_seen_at) if db_last_seen_at else None

    latest_seen: Optional[datetime] = mem_seen
    if db_seen and (latest_seen is None or db_seen > latest_seen):
        latest_seen = db_seen

    label = (entry.get("device_label") if entry else None) or db_label
    if latest_seen is None:
        return {
            "elder_id": elder_id,
            "is_live": False,
            "last_seen_at": None,
            "seconds_ago": None,
            "device_label": label,
        }

    elapsed = max(0, int((now - latest_seen).total_seconds()))
    return {
        "elder_id": elder_id,
        "is_live": elapsed <= window_seconds,
        "last_seen_at": latest_seen,
        "seconds_ago": elapsed,
        "device_label": label,
    }
