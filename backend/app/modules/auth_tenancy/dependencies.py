import time
from typing import Dict, Optional, Tuple
from bson import ObjectId
from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from app.database import get_database
from app.modules.auth_tenancy.models import CustomerSessionInfo, StaffUserResponse, UserRole
from app.modules.auth_tenancy.security import decode_access_token, decode_customer_session_token
from app.logging import cafe_id_ctx, session_id_ctx

security_bearer = HTTPBearer(auto_error=False)

PLATFORM_TENANT_ID = "platform_admin"
_BLOCKED_CAFE_STATES = {"pending", "pending_approval", "rejected", "suspended", "inactive"}

# Short-lived per-process cache so revoking a user or suspending a cafe takes effect within seconds
# without a database round trip on every request.
_ACCOUNT_TTL_SECONDS = 15.0
_ACCOUNT_CACHE_MAX = 5000
_account_cache: Dict[str, Tuple[float, bool]] = {}


def invalidate_account_cache(user_id: Optional[str] = None) -> None:
    if user_id is None:
        _account_cache.clear()
    else:
        _account_cache.pop(user_id, None)


def _oid(value: str):
    return ObjectId(value) if ObjectId.is_valid(value) else value


async def _account_is_active(db, user_id: str, cafe_id: str, role: str) -> bool:
    now = time.monotonic()
    cached = _account_cache.get(user_id)
    if cached and cached[0] > now:
        return cached[1]

    user = await db.staff_users.find_one(
        {"_id": _oid(user_id)}, {"is_active": 1, "role": 1, "cafe_id": 1}
    )
    ok = bool(
        user
        and user.get("is_active", True)
        and user.get("role") == role
        and str(user.get("cafe_id")) == cafe_id
    )
    if ok and cafe_id != PLATFORM_TENANT_ID:
        cafe = await db.cafes.find_one(
            {"_id": _oid(cafe_id)}, {"platform_is_active": 1, "platform_status": 1, "status": 1}
        )
        if not cafe:
            ok = False
        else:
            state = str(cafe.get("platform_status") or cafe.get("status") or "approved").lower()
            ok = bool(cafe.get("platform_is_active", True)) and state not in _BLOCKED_CAFE_STATES

    if len(_account_cache) >= _ACCOUNT_CACHE_MAX:
        _account_cache.clear()
    _account_cache[user_id] = (now + _ACCOUNT_TTL_SECONDS, ok)
    return ok


async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security_bearer),
    db=Depends(get_database),
) -> StaffUserResponse:
    if not credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authorization credentials were not provided",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        payload = decode_access_token(credentials.credentials)
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(e),
            headers={"WWW-Authenticate": "Bearer"},
        )

    cafe_id = payload.get("cafe_id")
    role = payload.get("role")
    user_id = payload.get("sub")
    email = payload.get("email")
    name = payload.get("name", "")

    if not cafe_id or not user_id or not role:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token payload is missing essential claims",
        )
    try:
        user_role = UserRole(role)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unknown role in token")

    if not await _account_is_active(db, user_id, cafe_id, role):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="This account is no longer active. Please sign in again or contact support.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    cafe_id_ctx.set(cafe_id)

    return StaffUserResponse(
        id=user_id,
        email=email,
        name=name,
        role=user_role,
        cafe_id=cafe_id,
        is_active=True,
    )


def require_roles(*allowed_roles: UserRole):
    def role_checker(user: StaffUserResponse = Depends(get_current_user)) -> StaffUserResponse:
        if user.role not in allowed_roles and user.role != UserRole.PLATFORM_ADMIN:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Action requires one of roles: {[r.value for r in allowed_roles]}",
            )
        return user
    return role_checker


def require_platform_admin(user: StaffUserResponse = Depends(get_current_user)) -> StaffUserResponse:
    if user.role != UserRole.PLATFORM_ADMIN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Platform administrator access required")
    return user


async def get_customer_session(
    x_customer_session: Optional[str] = Header(None, alias="X-Customer-Session"),
) -> CustomerSessionInfo:
    """Authenticates a customer request using the signed customer session token."""
    if not x_customer_session:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="X-Customer-Session header is required for customer ordering operations",
        )
    try:
        payload = decode_customer_session_token(x_customer_session)
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(e),
        )

    cafe_id = payload.get("cafe_id")
    session_id = payload.get("session_id")

    # Set contextvars for logging
    cafe_id_ctx.set(cafe_id)
    session_id_ctx.set(session_id)

    return CustomerSessionInfo(
        session_id=session_id,
        cafe_id=cafe_id,
        table_id=payload.get("table_id"),
        table_number=payload.get("table_number"),
    )
