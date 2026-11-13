"""
Error tracking. Every unhandled server error, and every crash a diner's phone or a panel reports, is grouped
by a fingerprint (same kind of error in the same place), so the health screen shows "this happened 37 times,
last 2 minutes ago" instead of 37 rows. Sentry is used as well when SENTRY_DSN is set.
"""
import hashlib
import re
import traceback
from typing import Any, Dict, Optional
from app.logging import logger
from app.timeutil import utcnow

SOURCES = ("server", "diner", "panel", "admin")


def _normalise(message: str) -> str:
    """Numbers and ids vary between occurrences of the same error; drop them for grouping."""
    text = re.sub(r"[0-9a-f]{24}", "<id>", message or "")
    text = re.sub(r"\d+", "<n>", text)
    return text[:200]


def fingerprint(source: str, kind: str, message: str, where: Optional[str]) -> str:
    raw = f"{source}|{kind}|{_normalise(message)}|{where or ''}"
    return hashlib.sha1(raw.encode()).hexdigest()[:16]


async def record_error(
    db,
    *,
    source: str,
    kind: str,
    message: str,
    where: Optional[str] = None,
    method: Optional[str] = None,
    stack: Optional[str] = None,
    user_agent: Optional[str] = None,
    cafe_id: Optional[str] = None,
) -> None:
    if db is None:
        return
    fp = fingerprint(source, kind, message, where)
    now = utcnow()
    try:
        await db.system_errors.update_one(
            {"_id": fp},
            {
                "$setOnInsert": {"source": source, "kind": kind, "where": where, "first_seen": now},
                "$set": {
                    "message": (message or "")[:500],
                    "method": method,
                    "last_seen": now,
                    "last_stack": (stack or "")[-4000:],
                    "last_user_agent": (user_agent or "")[:300],
                    "last_cafe_id": cafe_id,
                    "resolved": False,
                },
                "$inc": {"count": 1},
            },
            upsert=True,
        )
        await db.error_events.insert_one({"fingerprint": fp, "source": source, "created_at": now})
    except Exception as exc:  # error tracking must never cause a second error
        logger.warning(f"Could not record error: {exc}")


async def record_exception(db, exc: BaseException, *, path: str, method: str) -> None:
    stack = "".join(traceback.format_exception(type(exc), exc, exc.__traceback__))
    await record_error(db, source="server", kind=type(exc).__name__, message=str(exc), where=path, method=method, stack=stack)


def init_sentry(dsn: Optional[str], environment: str) -> bool:
    """Sends errors to Sentry too when a DSN is set and the sentry-sdk package is installed."""
    if not dsn:
        return False
    try:
        import sentry_sdk  # type: ignore

        sentry_sdk.init(dsn=dsn, environment=environment, traces_sample_rate=0.0, send_default_pii=False)
        logger.info("Sentry error reporting is on")
        return True
    except Exception as exc:
        logger.warning(f"SENTRY_DSN is set but Sentry could not start ({exc}). Install sentry-sdk to use it.")
        return False


def public_error(doc: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": doc["_id"], "source": doc.get("source"), "kind": doc.get("kind"), "message": doc.get("message"),
        "where": doc.get("where"), "method": doc.get("method"), "count": int(doc.get("count") or 0),
        "first_seen": doc.get("first_seen"), "last_seen": doc.get("last_seen"), "resolved": bool(doc.get("resolved")),
        "last_stack": doc.get("last_stack"), "last_user_agent": doc.get("last_user_agent"), "last_cafe_id": doc.get("last_cafe_id"),
    }
