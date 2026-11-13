import time
from collections import defaultdict, deque
from typing import Deque, Dict, Optional
from fastapi import HTTPException, Request, status
from app.config import settings

_BUCKETS: Dict[str, Deque[float]] = defaultdict(deque)
_MAX_BUCKETS = 20000


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def reset_rate_limits() -> None:
    _BUCKETS.clear()


def check_rate_limit(key: str, limit: int, window_seconds: int) -> Optional[int]:
    """Sliding-window limiter. Returns seconds to wait when the limit is exceeded, otherwise None."""
    if not settings.RATE_LIMIT_ENABLED or limit <= 0:
        return None
    now = time.monotonic()
    if len(_BUCKETS) > _MAX_BUCKETS:
        _BUCKETS.clear()
    bucket = _BUCKETS[key]
    cutoff = now - window_seconds
    while bucket and bucket[0] <= cutoff:
        bucket.popleft()
    if len(bucket) >= limit:
        return max(1, int(bucket[0] + window_seconds - now) + 1)
    bucket.append(now)
    return None


def rate_limit(scope: str, limit_attr: str, window_seconds: int):
    """FastAPI dependency factory. `limit_attr` names the Settings field holding the limit."""

    async def dependency(request: Request) -> None:
        limit = getattr(settings, limit_attr)
        retry_after = check_rate_limit(f"{scope}:{client_ip(request)}", limit, window_seconds)
        if retry_after is not None:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests. Please slow down and try again shortly.",
                headers={"Retry-After": str(retry_after)},
            )

    return dependency


login_rate_limit = rate_limit("login", "RATE_LIMIT_LOGIN_PER_MINUTE", 60)
admin_step_rate_limit = rate_limit("admin-step", "RATE_LIMIT_LOGIN_PER_MINUTE", 60)
register_rate_limit = rate_limit("register", "RATE_LIMIT_REGISTER_PER_HOUR", 3600)
public_write_rate_limit = rate_limit("public-write", "RATE_LIMIT_PUBLIC_WRITE_PER_MINUTE", 60)
public_events_rate_limit = rate_limit("public-events", "RATE_LIMIT_PUBLIC_EVENTS_PER_MINUTE", 60)
