from datetime import datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, EmailStr, Field
from pymongo.errors import DuplicateKeyError
from app.database import get_database
from app.modules.admin_security import totp
from app.modules.admin_security.permissions import PERMISSIONS, AdminRole, normalize_role, roles_catalog
from app.modules.admin_security.service import (
    PLATFORM_TENANT_ID,
    STEP_CHANGE_PASSWORD,
    STEP_SETUP_2FA,
    STEP_VERIFY_2FA,
    access_token_for,
    active_super_admins,
    admin_from_challenge,
    admin_identity,
    after_password,
    bump_token_version,
    complete_sign_in,
    ensure_not_locked,
    oid,
    public_admin,
    public_event,
    record_login_event,
    temporary_password,
    utcnow,
    validate_new_password,
)
from app.modules.auth_tenancy.dependencies import invalidate_account_cache, require_admin, require_platform_admin
from app.modules.auth_tenancy.models import StaffUserResponse, TokenResponse, UserRole
from app.modules.auth_tenancy.security import hash_password, verify_password
from app.modules.platform.service import audit, get_platform_settings
from app.ratelimit import admin_step_rate_limit

router = APIRouter(prefix="/v1", tags=["Admin accounts & security"])


class ChallengeRequest(BaseModel):
    challenge_token: str = Field(max_length=2048)


class ChallengePasswordRequest(ChallengeRequest):
    new_password: str = Field(min_length=1, max_length=128)


class ChallengeCodeRequest(ChallengeRequest):
    code: Optional[str] = Field(default=None, max_length=12)
    recovery_code: Optional[str] = Field(default=None, max_length=20)


class CodeRequest(BaseModel):
    code: str = Field(max_length=12)


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(max_length=128)
    new_password: str = Field(min_length=1, max_length=128)


class DisableTwoFactorRequest(BaseModel):
    password: str = Field(max_length=128)
    code: str = Field(max_length=12)


class AdminCreate(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    admin_role: AdminRole


class AdminUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    admin_role: Optional[AdminRole] = None
    is_active: Optional[bool] = None


async def _require_2fa(db) -> bool:
    return bool((await get_platform_settings(db)).get("require_admin_2fa", True))


def _issuer(platform: dict) -> str:
    return f"{platform.get('platform_name') or 'HelloTable'} Admin"


async def _setup_payload(db, admin: dict) -> dict:
    """
    The authenticator secret being set up, kept as pending until the admin proves their app shows the right
    code. Two setup requests can arrive together (React StrictMode runs the effect twice, or a double click),
    so a secret is stored only when none is pending yet, and the reply is always the stored one: the QR code
    on screen and the secret the activation checks against can never differ.
    """
    no_pending = {"$or": [{"mfa_pending_secret": {"$exists": False}}, {"mfa_pending_secret": None}]}
    await db.staff_users.update_one(
        {"_id": admin["_id"], **no_pending}, {"$set": {"mfa_pending_secret": totp.encrypt_secret(totp.new_secret())}}
    )
    stored = (await db.staff_users.find_one({"_id": admin["_id"]}, {"mfa_pending_secret": 1})) or {}
    secret = totp.decrypt_secret(stored.get("mfa_pending_secret"))
    if not secret:
        # Stored under an older SECRET_KEY and no longer readable: replace it.
        secret = totp.new_secret()
        await db.staff_users.update_one({"_id": admin["_id"]}, {"$set": {"mfa_pending_secret": totp.encrypt_secret(secret)}})
    issuer = _issuer(await get_platform_settings(db))
    return {
        "secret": secret,
        "otpauth_uri": totp.otpauth_uri(secret, admin["email"], issuer),
        "issuer": issuer,
        "account": admin["email"],
    }


async def _activate(db, admin: dict, code: str) -> List[str]:
    secret = totp.decrypt_secret(admin.get("mfa_pending_secret"))
    if not secret:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Start 2FA setup again: scan the new QR code first.")
    step = totp.verify_code(secret, code)
    if step is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That code is not right. Check the time on your phone and enter the newest code.")
    codes, hashes = totp.new_recovery_codes()
    await db.staff_users.update_one(
        {"_id": admin["_id"]},
        {
            "$set": {
                "mfa_enabled": True,
                "mfa_secret": totp.encrypt_secret(secret),
                "mfa_last_step": step,
                "mfa_enabled_at": utcnow(),
                "recovery_codes": hashes,
            },
            "$unset": {"mfa_pending_secret": ""},
        },
    )
    return codes


async def _check_second_factor(db, request: Optional[Request], admin: dict, code: Optional[str], recovery_code: Optional[str]) -> str:
    """'otp' or 'recovery' when the second factor is right; records a failure and raises otherwise."""
    if recovery_code:
        matched = totp.match_recovery_code(recovery_code, admin.get("recovery_codes") or [])
        if matched:
            await db.staff_users.update_one({"_id": admin["_id"]}, {"$pull": {"recovery_codes": matched}})
            return "recovery"
    elif code:
        secret = totp.decrypt_secret(admin.get("mfa_secret"))
        step = totp.verify_code(secret, code, admin.get("mfa_last_step")) if secret else None
        if step is not None:
            # Only move forward, so two requests racing with the same code cannot both pass.
            res = await db.staff_users.update_one(
                {"_id": admin["_id"], "$or": [{"mfa_last_step": {"$lt": step}}, {"mfa_last_step": {"$exists": False}}, {"mfa_last_step": None}]},
                {"$set": {"mfa_last_step": step}},
            )
            if res.modified_count:
                return "otp"
    await record_login_event(db, request, "wrong_2fa", admin=admin)
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "That code is not right. Enter the newest 6-digit code from your authenticator app.")


# =========================================================================== sign-in steps (no login yet)

@router.post("/auth/admin/password", response_model=TokenResponse, dependencies=[Depends(admin_step_rate_limit)])
async def challenge_change_password(data: ChallengePasswordRequest, request: Request, db=Depends(get_database)):
    """Step: replace the default or temporary password before going any further."""
    admin = await admin_from_challenge(db, data.challenge_token, STEP_CHANGE_PASSWORD)
    validate_new_password(data.new_password, admin["email"], admin.get("hashed_password"))
    updated = await bump_token_version(db, admin["_id"], {
        "hashed_password": hash_password(data.new_password),
        "must_change_password": False,
        "password_changed_at": utcnow(),
    })
    await record_login_event(db, request, "password_changed", admin=updated)
    return await after_password(db, request, updated, await _require_2fa(db))


@router.post("/auth/admin/2fa/setup", dependencies=[Depends(admin_step_rate_limit)])
async def challenge_setup_2fa(data: ChallengeRequest, db=Depends(get_database)):
    admin = await admin_from_challenge(db, data.challenge_token, STEP_SETUP_2FA)
    return await _setup_payload(db, admin)


@router.post("/auth/admin/2fa/activate", response_model=TokenResponse, dependencies=[Depends(admin_step_rate_limit)])
async def challenge_activate_2fa(data: ChallengeCodeRequest, request: Request, db=Depends(get_database)):
    admin = await admin_from_challenge(db, data.challenge_token, STEP_SETUP_2FA)
    await ensure_not_locked(db, request, admin)
    try:
        codes = await _activate(db, admin, data.code or "")
    except HTTPException:
        await record_login_event(db, request, "wrong_2fa", admin=admin, detail="during 2FA setup")
        raise
    admin = await db.staff_users.find_one({"_id": admin["_id"]})
    await record_login_event(db, request, "2fa_enabled", admin=admin)
    return await complete_sign_in(db, request, admin, ["pwd", "otp"], recovery_codes=codes)


@router.post("/auth/admin/2fa/verify", response_model=TokenResponse, dependencies=[Depends(admin_step_rate_limit)])
async def challenge_verify_2fa(data: ChallengeCodeRequest, request: Request, db=Depends(get_database)):
    admin = await admin_from_challenge(db, data.challenge_token, STEP_VERIFY_2FA)
    await ensure_not_locked(db, request, admin)
    method = await _check_second_factor(db, request, admin, data.code, data.recovery_code)
    admin = await db.staff_users.find_one({"_id": admin["_id"]})
    return await complete_sign_in(db, request, admin, ["pwd", method])


# =========================================================================== the signed-in admin

async def _me(db, user: StaffUserResponse) -> dict:
    doc = await db.staff_users.find_one({"_id": oid(user.id)})
    if not doc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Admin not found")
    return doc


@router.get("/admin/me")
async def get_me(user: StaffUserResponse = Depends(require_platform_admin), db=Depends(get_database)):
    doc = await _me(db, user)
    return {
        **public_admin(doc, user.id),
        **admin_identity(doc),
        "require_2fa": await _require_2fa(db),
    }


@router.get("/admin/roles")
async def list_roles(user: StaffUserResponse = Depends(require_platform_admin)):
    return {"roles": roles_catalog(), "permissions": PERMISSIONS}


@router.post("/admin/me/password", response_model=TokenResponse)
async def change_my_password(data: PasswordChangeRequest, request: Request, user: StaffUserResponse = Depends(require_platform_admin), db=Depends(get_database)):
    """Changes the password and signs out every other device; this device gets a fresh login."""
    doc = await _me(db, user)
    if not verify_password(data.current_password, doc.get("hashed_password") or ""):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Your current password is not right.")
    validate_new_password(data.new_password, doc["email"], doc.get("hashed_password"))
    updated = await bump_token_version(db, doc["_id"], {
        "hashed_password": hash_password(data.new_password),
        "must_change_password": False,
        "password_changed_at": utcnow(),
    })
    await record_login_event(db, request, "password_changed", admin=updated)
    await audit(db, user, "admin.password_changed", "admin", user.id)
    return TokenResponse(
        access_token=access_token_for(updated, ["pwd", "otp"] if updated.get("mfa_enabled") else ["pwd"]),
        role=UserRole.PLATFORM_ADMIN, cafe_id=PLATFORM_TENANT_ID, name=updated.get("name", ""), **admin_identity(updated),
    )


@router.post("/admin/me/2fa/setup")
async def setup_my_2fa(user: StaffUserResponse = Depends(require_platform_admin), db=Depends(get_database)):
    """Starts 2FA setup, or moving 2FA to a new phone (the old app keeps working until the new one is confirmed)."""
    return await _setup_payload(db, await _me(db, user))


@router.post("/admin/me/2fa/activate")
async def activate_my_2fa(data: CodeRequest, request: Request, user: StaffUserResponse = Depends(require_platform_admin), db=Depends(get_database)):
    codes = await _activate(db, await _me(db, user), data.code)
    await record_login_event(db, request, "2fa_enabled", admin=await _me(db, user))
    await audit(db, user, "admin.2fa_enabled", "admin", user.id)
    return {"recovery_codes": codes}


@router.post("/admin/me/2fa/recovery-codes")
async def regenerate_my_recovery_codes(data: CodeRequest, request: Request, user: StaffUserResponse = Depends(require_platform_admin), db=Depends(get_database)):
    doc = await _me(db, user)
    if not doc.get("mfa_enabled"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Turn on 2FA first.")
    await _check_second_factor(db, request, doc, data.code, None)
    codes, hashes = totp.new_recovery_codes()
    await db.staff_users.update_one({"_id": doc["_id"]}, {"$set": {"recovery_codes": hashes}})
    await audit(db, user, "admin.recovery_codes_regenerated", "admin", user.id)
    return {"recovery_codes": codes}


@router.post("/admin/me/2fa/disable")
async def disable_my_2fa(data: DisableTwoFactorRequest, request: Request, user: StaffUserResponse = Depends(require_platform_admin), db=Depends(get_database)):
    if await _require_2fa(db):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "2FA is required for every admin on this platform, so it cannot be turned off. You can move it to a new phone instead.")
    doc = await _me(db, user)
    if not verify_password(data.password, doc.get("hashed_password") or ""):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Your password is not right.")
    await _check_second_factor(db, request, doc, data.code, None)
    await db.staff_users.update_one(
        {"_id": doc["_id"]},
        {"$set": {"mfa_enabled": False}, "$unset": {"mfa_secret": "", "mfa_pending_secret": "", "recovery_codes": "", "mfa_last_step": ""}},
    )
    await audit(db, user, "admin.2fa_disabled", "admin", user.id)
    return {"mfa_enabled": False}


@router.post("/admin/me/sign-out-others", response_model=TokenResponse)
async def sign_out_my_other_devices(user: StaffUserResponse = Depends(require_platform_admin), db=Depends(get_database)):
    updated = await bump_token_version(db, oid(user.id))
    await audit(db, user, "admin.signed_out_everywhere", "admin", user.id)
    return TokenResponse(
        access_token=access_token_for(updated, ["pwd", "otp"] if updated.get("mfa_enabled") else ["pwd"]),
        role=UserRole.PLATFORM_ADMIN, cafe_id=PLATFORM_TENANT_ID, name=updated.get("name", ""), **admin_identity(updated),
    )


async def _events(db, query: dict, before: Optional[datetime], limit: int) -> dict:
    if before:
        query["created_at"] = {"$lt": before}
    rows = await db.admin_login_events.find(query).sort("created_at", -1).to_list(length=limit + 1)
    return {
        "events": [public_event(e) for e in rows[:limit]],
        "next_before": rows[limit - 1]["created_at"] if len(rows) > limit else None,
    }


@router.get("/admin/me/logins")
async def my_login_history(
    before: Optional[datetime] = None,
    limit: int = Query(default=50, ge=1, le=200),
    user: StaffUserResponse = Depends(require_platform_admin),
    db=Depends(get_database),
):
    return await _events(db, {"admin_id": user.id}, before, limit)


# =========================================================================== managing admins (super admins)

@router.get("/admin/security/logins")
async def all_login_history(
    admin_id: Optional[str] = None,
    outcome: Optional[str] = Query(default=None, max_length=30),
    before: Optional[datetime] = None,
    limit: int = Query(default=100, ge=1, le=500),
    user: StaffUserResponse = Depends(require_admin("security.view")),
    db=Depends(get_database),
):
    query: dict = {}
    if admin_id:
        query["admin_id"] = admin_id
    if outcome == "failed":
        query["outcome"] = {"$in": ["wrong_password", "wrong_2fa", "locked", "inactive", "default_password_blocked"]}
    elif outcome:
        query["outcome"] = outcome
    return await _events(db, query, before, limit)


@router.get("/admin/admins")
async def list_admins(user: StaffUserResponse = Depends(require_admin("admins.manage")), db=Depends(get_database)):
    docs = await db.staff_users.find({"role": UserRole.PLATFORM_ADMIN.value}).sort("created_at", 1).to_list(length=500)
    return [public_admin(d, user.id) for d in docs]


@router.post("/admin/admins", status_code=status.HTTP_201_CREATED)
async def create_admin(data: AdminCreate, user: StaffUserResponse = Depends(require_admin("admins.manage")), db=Depends(get_database)):
    """Adds an admin with a one-time password; they choose their own password and set up 2FA at first sign-in."""
    if await db.staff_users.find_one({"email": data.email.lower().strip()}, {"_id": 1}):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "An account with this email already exists.")
    password = temporary_password()
    doc = {
        "email": data.email.lower().strip(),
        "name": data.name.strip(),
        "hashed_password": hash_password(password),
        "role": UserRole.PLATFORM_ADMIN.value,
        "admin_role": data.admin_role.value,
        "cafe_id": PLATFORM_TENANT_ID,
        "is_active": True,
        "must_change_password": True,
        "mfa_enabled": False,
        "token_version": 0,
        "created_by": user.id,
        "created_at": utcnow(),
    }
    try:
        res = await db.staff_users.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "An account with this email already exists.")
    doc["_id"] = res.inserted_id
    await audit(db, user, "admin.created", "admin", str(res.inserted_id), {"email": doc["email"], "admin_role": doc["admin_role"]})
    return {**public_admin(doc, user.id), "temporary_password": password}


async def _target_admin(db, admin_id: str) -> dict:
    doc = await db.staff_users.find_one({"_id": oid(admin_id), "role": UserRole.PLATFORM_ADMIN.value})
    if not doc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Admin not found")
    return doc


@router.patch("/admin/admins/{admin_id}")
async def update_admin(admin_id: str, data: AdminUpdate, user: StaffUserResponse = Depends(require_admin("admins.manage")), db=Depends(get_database)):
    target = await _target_admin(db, admin_id)
    changes = data.model_dump(exclude_unset=True, mode="json")
    if not changes:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Nothing to change.")
    is_self = str(target["_id"]) == user.id
    role_change = "admin_role" in changes and changes["admin_role"] != normalize_role(target.get("admin_role")).value
    if is_self and (role_change or changes.get("is_active") is False):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You cannot change your own role or switch off your own account.")
    loses_super = normalize_role(target.get("admin_role")) == AdminRole.SUPER_ADMIN and target.get("is_active", True) and (
        (role_change and changes["admin_role"] != AdminRole.SUPER_ADMIN.value) or changes.get("is_active") is False
    )
    if loses_super and await active_super_admins(db, exclude_id=target["_id"]) == 0:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The platform must keep at least one active super admin.")
    if "name" in changes:
        changes["name"] = changes["name"].strip()

    if role_change or changes.get("is_active") is False:
        # A narrower role or a switched-off account takes effect now, not when the old login expires.
        updated = await bump_token_version(db, target["_id"], changes)
    else:
        updated = await db.staff_users.find_one_and_update(
            {"_id": target["_id"]}, {"$set": {**changes, "updated_at": utcnow()}}, return_document=True
        )
        invalidate_account_cache(str(target["_id"]))
    await audit(db, user, "admin.updated", "admin", admin_id, changes)
    return public_admin(updated, user.id)


@router.post("/admin/admins/{admin_id}/reset-password")
async def reset_admin_password(admin_id: str, user: StaffUserResponse = Depends(require_admin("admins.manage")), db=Depends(get_database)):
    target = await _target_admin(db, admin_id)
    if str(target["_id"]) == user.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Change your own password from Security instead.")
    password = temporary_password()
    updated = await bump_token_version(db, target["_id"], {"hashed_password": hash_password(password), "must_change_password": True})
    await record_login_event(db, None, "unlocked", admin=updated, detail=f"password reset by {user.email}")
    await audit(db, user, "admin.password_reset", "admin", admin_id)
    return {**public_admin(updated, user.id), "temporary_password": password}


@router.post("/admin/admins/{admin_id}/reset-2fa")
async def reset_admin_2fa(admin_id: str, user: StaffUserResponse = Depends(require_admin("admins.manage")), db=Depends(get_database)):
    """For an admin who lost their phone and recovery codes: they set up 2FA again at their next sign-in."""
    target = await _target_admin(db, admin_id)
    if str(target["_id"]) == user.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Move your own 2FA from Security instead.")
    await db.staff_users.update_one(
        {"_id": target["_id"]},
        {"$set": {"mfa_enabled": False}, "$unset": {"mfa_secret": "", "mfa_pending_secret": "", "recovery_codes": "", "mfa_last_step": ""}},
    )
    updated = await bump_token_version(db, target["_id"])
    await record_login_event(db, None, "unlocked", admin=updated, detail=f"2FA reset by {user.email}")
    await audit(db, user, "admin.2fa_reset", "admin", admin_id)
    return public_admin(updated, user.id)


@router.post("/admin/admins/{admin_id}/sign-out")
async def sign_out_admin(admin_id: str, user: StaffUserResponse = Depends(require_admin("admins.manage")), db=Depends(get_database)):
    target = await _target_admin(db, admin_id)
    updated = await bump_token_version(db, target["_id"])
    await audit(db, user, "admin.signed_out", "admin", admin_id)
    return public_admin(updated, user.id)
