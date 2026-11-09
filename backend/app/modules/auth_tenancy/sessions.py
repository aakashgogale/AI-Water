"""
Diner table sessions. A QR scan (or table link) opens one session that lasts a fixed time from the scan
(CUSTOMER_SESSION_EXPIRE_MINUTES, 4 hours). The signed token says who the diner is; the stored record decides
whether the session is still open, and holds the AI waiter's conversation. Mongo's TTL index on `expires_at`
removes the record once it has expired.
"""
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional, Tuple
from app.config import settings
from app.timeutil import as_utc

# Most diner requests come in bursts (cart taps, chat turns); a short cache avoids a lookup per request
# while an expired session is still refused within seconds.
_CACHE_TTL_SECONDS = 15.0
_CACHE_MAX = 10000
_cache: Dict[str, Tuple[float, Optional[datetime]]] = {}


def invalidate_session_cache(session_id: Optional[str] = None) -> None:
    if session_id is None:
        _cache.clear()
    else:
        _cache.pop(session_id, None)


async def open_session(db, cafe_id: str, table_id: str, table_number: str) -> Dict[str, Any]:
    now = datetime.now(timezone.utc)
    doc = {
        "session_id": str(uuid.uuid4()),
        "cafe_id": cafe_id,
        "table_id": table_id,
        "table_number": str(table_number),
        "created_at": now,
        "expires_at": now + timedelta(minutes=settings.CUSTOMER_SESSION_EXPIRE_MINUTES),
        "chat": [],
    }
    await db.sessions.insert_one(dict(doc))
    return doc


async def active_session_expiry(db, session_id: str) -> Optional[datetime]:
    """When the session ends, or None if it does not exist or has already ended."""
    now_mono = time.monotonic()
    cached = _cache.get(session_id)
    if cached and cached[0] > now_mono:
        expires_at = cached[1]
    else:
        doc = await db.sessions.find_one({"session_id": session_id}, {"expires_at": 1})
        expires_at = as_utc(doc.get("expires_at")) if doc else None
        if len(_cache) >= _CACHE_MAX:
            _cache.clear()
        _cache[session_id] = (now_mono + _CACHE_TTL_SECONDS, expires_at)
    if expires_at is None or expires_at <= datetime.now(timezone.utc):
        return None
    return expires_at
