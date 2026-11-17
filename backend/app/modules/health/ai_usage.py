"""
Every call to the AI provider is written to `ai_calls`: which restaurant and feature, which model, tokens in and
out, how long it took, and whether it failed (and whether the failure was a used-up quota). The health screen
turns this into usage and cost per restaurant, and the alert check spots a quota running out before diners do.

Callers that know the restaurant open a scope (`ai_scope`); the low-level AI code then reports each attempt
with `note_ai_call` without having to pass the restaurant around.
"""
import time
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any, Dict, Optional
from app.logging import logger
from app.timeutil import utcnow

_scope: ContextVar[Optional[Dict[str, Any]]] = ContextVar("ai_scope", default=None)


@contextmanager
def ai_scope(db, feature: str, cafe_id: Optional[str] = None):
    token = _scope.set({"db": db, "feature": feature, "cafe_id": cafe_id})
    try:
        yield
    finally:
        _scope.reset(token)


def is_quota_error(exc: BaseException) -> bool:
    text = str(exc).lower()
    return getattr(exc, "status_code", None) == 429 or "resource_exhausted" in text or "quota" in text


def usage_of(response: Any) -> Dict[str, int]:
    """Token counts from an OpenAI-style response or usage object (0 when the provider sent none)."""
    usage = getattr(response, "usage", response)
    if usage is None:
        return {}
    get = (lambda k: usage.get(k)) if isinstance(usage, dict) else (lambda k: getattr(usage, k, None))
    return {"prompt_tokens": int(get("prompt_tokens") or 0), "completion_tokens": int(get("completion_tokens") or 0)}


def estimate_tokens(chars: int) -> int:
    """About four characters a token, for providers that do not report usage on a stream."""
    return max(0, round(chars / 4))


async def note_ai_call(
    model: str,
    *,
    started: float,
    usage: Optional[Dict[str, int]] = None,
    error: Optional[BaseException] = None,
    estimated: bool = False,
    db=None,
    feature: Optional[str] = None,
    cafe_id: Optional[str] = None,
) -> None:
    """Records one AI call. Never raises: usage tracking must not break the AI feature it measures."""
    try:
        scope = _scope.get() or {}
        # Database objects refuse bool() (PyMongo raises NotImplementedError), so compare with None.
        if db is None:
            db = scope.get("db")
        if db is None:
            from app.database import get_database

            db = get_database()
        usage = usage or {}
        doc = {
            "feature": feature or scope.get("feature") or "other",
            "cafe_id": cafe_id or scope.get("cafe_id"),
            "model": model,
            "ok": error is None,
            "quota": bool(error is not None and is_quota_error(error)),
            "error": f"{type(error).__name__}: {str(error)[:300]}" if error is not None else None,
            "prompt_tokens": int(usage.get("prompt_tokens") or 0),
            "completion_tokens": int(usage.get("completion_tokens") or 0),
            "estimated": estimated,
            "latency_ms": int((time.monotonic() - started) * 1000),
            "created_at": utcnow(),
        }
        await db.ai_calls.insert_one(doc)
    except Exception as exc:
        logger.warning(f"Could not record AI usage: {type(exc).__name__}: {exc}")
