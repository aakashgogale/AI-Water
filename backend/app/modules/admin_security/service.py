"""
Platform admin sign-in, in steps:

  1. email + password (the usual /v1/auth/login)
  2. change_password  - the seeded default account, a password an admin reset, or a known default password
  3. setup_2fa        - when the platform requires 2FA and this admin has not set up an authenticator app
  4. verify_2fa       - a 6-digit authenticator code, or a one-time recovery code

Each step hands the browser a short-lived challenge token (proof the password was right) instead of a
login. Only the last step returns the real access token. Every attempt goes to the admin sign-in history.
"""
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from bson import ObjectId
from fastapi import HTTPException, Request, status
from jose import JWTError, jwt
from app.config import settings
from app.modules.admin_security.devices import describe_device
from app.modules.admin_security.permissions import normalize_role, permissions_for
from app.modules.auth_tenancy.dependencies import invalidate_account_cache
from app.modules.auth_tenancy.models import TokenResponse, UserRole
from app.modules.auth_tenancy.security import create_access_token, verify_password
from app.ratelimit import client_ip

PLATFORM_TENANT_ID = "platform_admin"
CHALLENGE_MINUTES = 10
LOCK_AFTER_FAILURES = 5
LOCK_WINDOW_MINUTES = 15
FAILED_OUTCOMES = ("wrong_password", "wrong_2fa")

# Passwords this codebase has shipped with. An admin still using one must replace it before anything else.
KNOWN_DEFAULT_PASSWORDS = {"adminpassword123", "admin", "admin123", "password", "password123", "changeme"}

STEP_CHANGE_PASSWORD = "change_password"
STEP_SETUP_2FA = "setup_2fa"
STEP_VERIFY_2FA = "verify_2fa"


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def oid(value: str):
    return ObjectId(value) if ObjectId.is_valid(value) else value


# --------------------------------------------------------------------------- passwords

def validate_new_password(password: str, email: str = "", current_hash: Optional[str] = None) -> None:
    problems = []
    if len(password) < 10:
        problems.append("at least 10 characters")
    if not any(c.isalpha() for c in password) or not any(c.isdigit() for c in password):
        problems.append("letters and numbers")
    if problems:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Admin passwords need {' and '.join(problems)}.")
    lowered = password.lower()
    local = (email or "").split("@")[0].lower()
    if lowered in KNOWN_DEFAULT_PASSWORDS or (local and len(local) >= 3 and local in lowered):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That password is too easy to guess. Pick a different one.")
    if current_hash and verify_password(password, current_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The new password must be different from the current one.")


def temporary_password() -> str:
    """Readable one-time password for a new or reset admin; they must replace it at first sign-in."""
    alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ"
    letters = "".join(secrets.choice(alphabet) for _ in range(8))
    digits = "".join(secrets.choice("23456789") for _ in range(4))
    return f"{letters[:4]}-{letters[4:]}-{digits}"


# --------------------------------------------------------------------------- sign-in history

async def record_login_event(
    db,
    request: Optional[Request],
    outcome: str,
    admin: Optional[Dict[str, Any]] = None,
    email: Optional[str] = None,
    detail: Optional[str] = None,
    method: Optional[str] = None,
) -> Dict[str, Any]:
    user_agent = request.headers.get("user-agent", "")[:400] if request else ""
    ip = client_ip(request) if request else "unknown"
    device = describe_device(user_agent)
    admin_id = str(admin["_id"]) if admin else None
    new_device = False
    if admin_id and outcome == "success":
        seen = await db.admin_login_events.find_one(
            {"admin_id": admin_id, "outcome": "success", "device.label": device["label"], "ip": ip}, {"_id": 1}
        )
        new_device = seen is None
    event = {
        "admin_id": admin_id,
        "email": (admin or {}).get("email") or email,
        "name": (admin or {}).get("name"),
        "outcome": outcome,
        "detail": detail,
        "method": method,
        "ip": ip,
        "user_agent": user_agent,
        "device": device,
        "new_device": new_device,
        "created_at": utcnow(),
    }
    await db.admin_login_events.insert_one(dict(event))
    return event


async def lock_minutes_left(db, admin_id: str) -> Optional[int]:
    """Minutes until the account unlocks after repeated failures, or None when it is not locked."""
    since = utcnow() - timedelta(minutes=LOCK_WINDOW_MINUTES)
    # A successful sign-in, or an unlock by a super admin or the server console, starts the count again.
    last_success = await db.admin_login_events.find_one(
        {"admin_id": admin_id, "outcome": {"$in": ["success", "unlocked"]}, "created_at": {"$gte": since}}, sort=[("created_at", -1)]
    )
    if last_success:
        since = last_success["created_at"]
    failures = await db.admin_login_events.find(
        {"admin_id": admin_id, "outcome": {"$in": list(FAILED_OUTCOMES)}, "created_at": {"$gt": since}},
        {"created_at": 1},
    ).sort("created_at", -1).to_list(length=LOCK_AFTER_FAILURES)
    if len(failures) < LOCK_AFTER_FAILURES:
        return None
    newest = failures[0]["created_at"]
    if newest.tzinfo is None:
        newest = newest.replace(tzinfo=timezone.utc)
    unlock_at = newest + timedelta(minutes=LOCK_WINDOW_MINUTES)
    left = (unlock_at - utcnow()).total_seconds()
    return max(1, int(left // 60) + 1) if left > 0 else None


async def ensure_not_locked(db, request: Optional[Request], admin: Dict[str, Any]) -> None:
    minutes = await lock_minutes_left(db, str(admin["_id"]))
    if minutes:
        await record_login_event(db, request, "locked", admin=admin)
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            f"Too many wrong attempts on this admin account. Try again in {minutes} minute{'s' if minutes != 1 else ''}.",
        )


# --------------------------------------------------------------------------- challenge tokens

def create_challenge(admin: Dict[str, Any], step: str) -> str:
    now = utcnow()
    return jwt.encode(
        {
            "type": "admin_challenge",
            "sub": str(admin["_id"]),
            "step": step,
            "tv": int(admin.get("token_version") or 0),
            "jti": str(uuid.uuid4()),
            "iat": now,
            "exp": now + timedelta(minutes=CHALLENGE_MINUTES),
        },
        settings.SECRET_KEY,
        algorithm=settings.JWT_ALGORITHM,
    )


async def admin_from_challenge(db, token: str, step: str) -> Dict[str, Any]:
    expired = HTTPException(status.HTTP_401_UNAUTHORIZED, "This sign-in has expired. Please enter your email and password again.")
    try:
        payload = jwt.decode(token or "", settings.SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
    except JWTError:
        raise expired
    if payload.get("type") != "admin_challenge":
        raise expired
    admin = await db.staff_users.find_one({"_id": oid(payload.get("sub", "")), "role": UserRole.PLATFORM_ADMIN.value})
    if not admin or not admin.get("is_active", True) or int(admin.get("token_version") or 0) != int(payload.get("tv") or 0):
        raise expired
    if payload.get("step") != step:
        raise HTTPException(status.HTTP_409_CONFLICT, "Please finish the current sign-in step first.")
    return admin


# --------------------------------------------------------------------------- steps and sessions

def next_step(admin: Dict[str, Any], require_2fa: bool, password: Optional[str] = None) -> Optional[str]:
    if admin.get("must_change_password") or (password is not None and password.lower() in KNOWN_DEFAULT_PASSWORDS):
        return STEP_CHANGE_PASSWORD
    if admin.get("mfa_enabled"):
        return STEP_VERIFY_2FA
    if require_2fa:
        return STEP_SETUP_2FA
    return None


def admin_identity(admin: Dict[str, Any]) -> Dict[str, Any]:
    role = normalize_role(admin.get("admin_role"))
    return {
        "email": admin.get("email"),
        "admin_role": role.value,
        "permissions": sorted(permissions_for(role.value)),
        "mfa_enabled": bool(admin.get("mfa_enabled")),
    }


def challenge_response(admin: Dict[str, Any], step: str) -> TokenResponse:
    return TokenResponse(
        access_token="",
        role=UserRole.PLATFORM_ADMIN,
        cafe_id=PLATFORM_TENANT_ID,
        name=admin.get("name", ""),
        next_step=step,
        challenge_token=create_challenge(admin, step),
        **admin_identity(admin),
    )


def access_token_for(admin: Dict[str, Any], methods: List[str]) -> str:
    return create_access_token({
        "sub": str(admin["_id"]),
        "email": admin["email"],
        "name": admin.get("name", ""),
        "role": UserRole.PLATFORM_ADMIN.value,
        "cafe_id": PLATFORM_TENANT_ID,
        "tv": int(admin.get("token_version") or 0),
        "amr": methods,
    })


async def complete_sign_in(
    db, request: Optional[Request], admin: Dict[str, Any], methods: List[str], recovery_codes: Optional[List[str]] = None
) -> TokenResponse:
    now = utcnow()
    await db.staff_users.update_one(
        {"_id": admin["_id"]},
        {"$set": {"last_login_at": now, "last_login_ip": client_ip(request) if request else None}},
    )
    await record_login_event(db, request, "success", admin=admin, method="+".join(methods))
    return TokenResponse(
        access_token=access_token_for(admin, methods),
        role=UserRole.PLATFORM_ADMIN,
        cafe_id=PLATFORM_TENANT_ID,
        name=admin.get("name", ""),
        recovery_codes=recovery_codes,
        **admin_identity(admin),
    )


async def after_password(db, request: Optional[Request], admin: Dict[str, Any], require_2fa: bool, password: Optional[str] = None) -> TokenResponse:
    step = next_step(admin, require_2fa, password)
    if step:
        return challenge_response(admin, step)
    return await complete_sign_in(db, request, admin, ["pwd"])


async def bump_token_version(db, admin_id: Any, extra: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Ends every existing login of this admin (and applies `extra` changes in the same write)."""
    updated = await db.staff_users.find_one_and_update(
        {"_id": oid(str(admin_id))},
        {"$inc": {"token_version": 1}, "$set": {**(extra or {}), "updated_at": utcnow()}},
        return_document=True,
    )
    invalidate_account_cache(str(admin_id))
    return updated


async def password_sign_in(db, request: Request, admin: Dict[str, Any], password_ok: bool, password: str, require_2fa: bool) -> TokenResponse:
    """Step 1 for a platform admin, called by /v1/auth/login once the account is known to be an admin."""
    await ensure_not_locked(db, request, admin)
    if not password_ok:
        await record_login_event(db, request, "wrong_password", admin=admin)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Incorrect email or password")
    if not admin.get("is_active", True):
        await record_login_event(db, request, "inactive", admin=admin)
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This admin account has been switched off. Ask a super admin.")
    if settings.is_production and password.lower() in KNOWN_DEFAULT_PASSWORDS:
        # On a live server, whoever knows a published default password must not be the one to pick the new one.
        await record_login_event(db, request, "default_password_blocked", admin=admin)
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "This admin account still uses a publicly known default password, so it is locked. Reset it on the server "
            "with: python -m app.reset_admin <email>",
        )
    return await after_password(db, request, admin, require_2fa, password)


async def active_super_admins(db, exclude_id: Optional[Any] = None) -> int:
    query: Dict[str, Any] = {
        "role": UserRole.PLATFORM_ADMIN.value,
        "is_active": {"$ne": False},
        "$or": [{"admin_role": "super_admin"}, {"admin_role": {"$exists": False}}, {"admin_role": None}],
    }
    if exclude_id is not None:
        query["_id"] = {"$ne": exclude_id}
    return await db.staff_users.count_documents(query)


def public_admin(doc: Dict[str, Any], me_id: Optional[str] = None) -> Dict[str, Any]:
    role = normalize_role(doc.get("admin_role"))
    return {
        "id": str(doc["_id"]),
        "email": doc.get("email"),
        "name": doc.get("name", ""),
        "admin_role": role.value,
        "is_active": doc.get("is_active", True),
        "mfa_enabled": bool(doc.get("mfa_enabled")),
        "must_change_password": bool(doc.get("must_change_password")),
        "recovery_codes_left": len(doc.get("recovery_codes") or []),
        "last_login_at": doc.get("last_login_at"),
        "last_login_ip": doc.get("last_login_ip"),
        "password_changed_at": doc.get("password_changed_at"),
        "created_at": doc.get("created_at"),
        "is_you": me_id is not None and str(doc["_id"]) == me_id,
    }


def public_event(e: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": str(e["_id"]),
        "admin_id": e.get("admin_id"),
        "email": e.get("email"),
        "name": e.get("name"),
        "outcome": e.get("outcome"),
        "detail": e.get("detail"),
        "method": e.get("method"),
        "ip": e.get("ip"),
        "device": e.get("device") or {},
        "user_agent": e.get("user_agent"),
        "new_device": bool(e.get("new_device")),
        "created_at": e.get("created_at"),
    }
