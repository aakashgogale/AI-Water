import time
from typing import Dict, Optional, Tuple
from bson import ObjectId
from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from app.database import get_database
from app.modules.auth_tenancy.models import CustomerSessionInfo, StaffUserResponse, UserRole
from app.modules.auth_tenancy.security import decode_access_token, decode_customer_session_token
from app.modules.auth_tenancy.sessions import active_session_expiry
from app.logging import cafe_id_ctx, session_id_ctx
from app.timeutil import utcnow
from app.modules.admin_security.permissions import has_permission, normalize_role
from app.modules.auth_tenancy import permissions as staff_permissions

security_bearer = HTTPBearer(auto_error=False)

PLATFORM_TENANT_ID = "platform_admin"
_BLOCKED_CAFE_STATES = {"pending", "pending_approval", "rejected", "suspended", "inactive"}

# Short-lived per-process cache so revoking a user or suspending a cafe takes effect within seconds
# without a database round trip on every request.
_ACCOUNT_TTL_SECONDS = 15.0
_ACCOUNT_CACHE_MAX = 5000
_account_cache: Dict[str, Tuple[float, Optional[Dict]]] = {}


def invalidate_account_cache(user_id: Optional[str] = None) -> None:
    if user_id is None:
        _account_cache.clear()
    else:
        _account_cache.pop(user_id, None)


def _oid(value: str):
    return ObjectId(value) if ObjectId.is_valid(value) else value


async def _active_account(db, user_id: str, cafe_id: str, role: str) -> Optional[Dict]:
    """The account's live state ({admin_role, token_version}) when it may still act, else None."""
    now = time.monotonic()
    cached = _account_cache.get(user_id)
    if cached and cached[0] > now:
        return cached[1]

    user = await db.staff_users.find_one(
        {"_id": _oid(user_id)}, {"is_active": 1, "role": 1, "cafe_id": 1, "admin_role": 1, "token_version": 1, "permissions": 1}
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

    info = (
        {"admin_role": user.get("admin_role"), "token_version": int(user.get("token_version") or 0),
         "permissions": user.get("permissions")}
        if ok else None
    )
    if len(_account_cache) >= _ACCOUNT_CACHE_MAX:
        _account_cache.clear()
    _account_cache[user_id] = (now + _ACCOUNT_TTL_SECONDS, info)
    return info


# What a read-only support view may still send: its live-updates ticket, and ending itself.
_VIEW_AS_WRITES = {"/v1/ws-ticket", "/v1/support/view-as/end"}


async def _view_as_user(db, payload: Dict, request: Optional[Request]) -> StaffUserResponse:
    """
    A platform admin looking at a restaurant's panel ("View as restaurant"). It acts as the owner for reading,
    is refused every change, ends with its support session, and each request is counted on that session.
    """
    view = payload.get("view_as") or {}
    admin_id, session_id, cafe_id = payload.get("sub"), view.get("session"), payload.get("cafe_id")
    ended = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="This support view has ended. Open it again from the admin console.",
        headers={"WWW-Authenticate": "Bearer"},
    )
    account = await _active_account(db, admin_id, PLATFORM_TENANT_ID, UserRole.PLATFORM_ADMIN.value)
    if not account or int(payload.get("tv") or 0) != account["token_version"]:
        raise ended
    if not has_permission(account.get("admin_role"), "support.impersonate"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your admin role cannot view restaurants as they see them.")
    session = await db.support_view_sessions.find_one({"_id": session_id, "cafe_id": cafe_id, "admin_id": admin_id})
    if not session or session.get("ended_at"):
        raise ended
    path = request.url.path if request else ""
    if request is not None and request.method not in ("GET", "HEAD", "OPTIONS") and path not in _VIEW_AS_WRITES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Read-only support view: nothing can be changed here. Ask the restaurant to make the change, or use the admin console.",
        )
    if request is not None:
        await db.support_view_sessions.update_one(
            {"_id": session_id}, {"$inc": {"requests": 1}, "$set": {"last_path": path[:200], "last_seen_at": utcnow()}}
        )
    cafe_id_ctx.set(cafe_id)
    return StaffUserResponse(
        id=admin_id,
        email=payload.get("email"),
        name=payload.get("name", ""),
        role=UserRole.OWNER,
        cafe_id=cafe_id,
        is_active=True,
        read_only=True,
        view_as_session=session_id,
        admin_role=normalize_role(account.get("admin_role")).value,
    )


async def get_current_user(
    request: Request,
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

    if payload.get("view_as"):
        return await _view_as_user(db, payload, request)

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

    account = await _active_account(db, user_id, cafe_id, role)
    if not account:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="This account is no longer active. Please sign in again or contact support.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    admin_role = None
    if user_role == UserRole.PLATFORM_ADMIN:
        # A password change, a reset or "sign out everywhere" bumps the version and ends older admin logins.
        if int(payload.get("tv") or 0) != account["token_version"]:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="You were signed out because your account security changed. Please sign in again.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        admin_role = normalize_role(account.get("admin_role")).value

    cafe_id_ctx.set(cafe_id)

    granted = None
    if user_role == UserRole.STAFF:
        # What the owner ticked for this staff login, checked on every request (changes apply within seconds).
        granted = staff_permissions.effective(account.get("permissions"))
        problem = staff_permissions.refusal(request.method, request.url.path, granted)
        if problem:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=problem)

    return StaffUserResponse(
        id=user_id,
        email=email,
        name=name,
        role=user_role,
        cafe_id=cafe_id,
        is_active=True,
        admin_role=admin_role,
        permissions=granted,
    )


def _admin_denied(permission: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=f"Your admin role does not allow this (needs '{permission}'). Ask a super admin if you need it.",
    )


def check_admin_permission(user: StaffUserResponse, permission: str) -> None:
    if user.role != UserRole.PLATFORM_ADMIN or not has_permission(user.admin_role, permission):
        raise _admin_denied(permission)


def require_roles(*allowed_roles: UserRole, admin_permission: Optional[str] = None):
    """
    Restaurant roles listed may call the endpoint. Platform admins may too, subject to their admin role:
    `admin_permission` when given, otherwise reading needs tenant.view and changing needs tenant.operate.
    """
    def role_checker(request: Request, user: StaffUserResponse = Depends(get_current_user)) -> StaffUserResponse:
        if user.role == UserRole.PLATFORM_ADMIN:
            needed = admin_permission or ("tenant.view" if request.method in ("GET", "HEAD") else "tenant.operate")
            if not has_permission(user.admin_role, needed):
                raise _admin_denied(needed)
            return user
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Action requires one of roles: {[r.value for r in allowed_roles]}",
            )
        return user
    return role_checker


def require_admin(permission: str):
    """Platform admins whose role grants `permission`."""
    def checker(user: StaffUserResponse = Depends(get_current_user)) -> StaffUserResponse:
        check_admin_permission(user, permission)
        return user
    return checker


def require_platform_admin(user: StaffUserResponse = Depends(get_current_user)) -> StaffUserResponse:
    """Any signed-in platform admin, whatever their role (their own account and security pages)."""
    if user.role != UserRole.PLATFORM_ADMIN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Platform administrator access required")
    return user


SESSION_ENDED = "Your table session has ended. Please scan the QR code on your table again."


async def _customer_session_from_token(db, token: str) -> CustomerSessionInfo:
    try:
        payload = decode_customer_session_token(token)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=SESSION_ENDED)

    cafe_id = payload.get("cafe_id")
    session_id = payload.get("session_id")
    # The token alone is not enough: the stored session must still be open (fixed 4 hours from the scan).
    expires_at = await active_session_expiry(db, session_id) if session_id else None
    if not cafe_id or expires_at is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=SESSION_ENDED)

    cafe_id_ctx.set(cafe_id)
    session_id_ctx.set(session_id)

    return CustomerSessionInfo(
        session_id=session_id,
        cafe_id=cafe_id,
        table_id=payload.get("table_id"),
        table_number=payload.get("table_number"),
        expires_at=expires_at,
    )


async def get_customer_session(
    x_customer_session: Optional[str] = Header(None, alias="X-Customer-Session"),
    db=Depends(get_database),
) -> CustomerSessionInfo:
    """Authenticates a diner request: a valid session token whose stored session is still open."""
    if not x_customer_session:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="X-Customer-Session header is required for customer ordering operations",
        )
    return await _customer_session_from_token(db, x_customer_session)


async def get_optional_customer_session(
    x_customer_session: Optional[str] = Header(None, alias="X-Customer-Session"),
    db=Depends(get_database),
) -> Optional[CustomerSessionInfo]:
    """Same check for endpoints that also serve diners without a session; a header that is sent must be valid."""
    if not x_customer_session:
        return None
    return await _customer_session_from_token(db, x_customer_session)
