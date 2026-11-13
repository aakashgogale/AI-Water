"""
Server-side recovery for platform admin accounts, for when nobody can sign in to the admin console
(the only super admin lost their phone and recovery codes, or a live server still has a default password).

    python -m app.reset_admin                      list platform admins
    python -m app.reset_admin admin@example.com    one-time password; a new password is chosen at next sign-in
    python -m app.reset_admin admin@example.com --reset-2fa   also clear 2FA, to be set up again at next sign-in
    python -m app.reset_admin admin@example.com --make-super  also make the account a super admin
    python -m app.reset_admin admin@example.com --unlock      only lift the block after too many wrong attempts

Run it on the server, with the same .env as the backend. Every existing login of that admin ends.
"""
import argparse
import asyncio
from datetime import datetime, timezone
from motor.motor_asyncio import AsyncIOMotorClient
from app.config import settings
from app.modules.admin_security.service import temporary_password
from app.modules.auth_tenancy.security import hash_password


async def main() -> None:
    parser = argparse.ArgumentParser(description="Reset a platform admin's password (and optionally 2FA).")
    parser.add_argument("email", nargs="?", help="admin email; leave out to list admins")
    parser.add_argument("--reset-2fa", action="store_true", help="also turn off 2FA so it is set up again")
    parser.add_argument("--make-super", action="store_true", help="also give the account the super admin role")
    parser.add_argument("--unlock", action="store_true", help="only lift the too-many-attempts block; nothing else changes")
    args = parser.parse_args()

    db = AsyncIOMotorClient(settings.MONGODB_URI)[settings.MONGODB_DB_NAME]
    if not args.email:
        async for a in db.staff_users.find({"role": "platform_admin"}).sort("created_at", 1):
            state = "on" if a.get("is_active", True) else "off"
            print(f"{a['email']:<40} {a.get('admin_role') or 'super_admin':<12} account {state:<4} 2FA {'on' if a.get('mfa_enabled') else 'off'}")
        return

    email = args.email.lower().strip()
    admin = await db.staff_users.find_one({"email": email, "role": "platform_admin"})
    if not admin:
        raise SystemExit(f"No platform admin with email {email}. Run without an email to list them.")

    if args.unlock:
        await db.admin_login_events.insert_one({
            "admin_id": str(admin["_id"]), "email": email, "name": admin.get("name"), "outcome": "unlocked",
            "detail": "unlocked from the server console", "ip": "server", "user_agent": "",
            "device": {"label": "Server console", "type": "other"}, "new_device": False, "created_at": datetime.now(timezone.utc),
        })
        print(f"{email} is unlocked. The password and 2FA are unchanged.")
        return

    password = temporary_password()
    changes = {
        "hashed_password": hash_password(password),
        "must_change_password": True,
        "is_active": True,
        "updated_at": datetime.now(timezone.utc),
    }
    unset = {}
    if args.reset_2fa:
        changes["mfa_enabled"] = False
        unset = {"mfa_secret": "", "mfa_pending_secret": "", "recovery_codes": "", "mfa_last_step": ""}
    if args.make_super:
        changes["admin_role"] = "super_admin"
    update = {"$set": changes, "$inc": {"token_version": 1}}
    if unset:
        update["$unset"] = unset
    await db.staff_users.update_one({"_id": admin["_id"]}, update)
    await db.admin_login_events.insert_one({
        "admin_id": str(admin["_id"]), "email": email, "name": admin.get("name"), "outcome": "unlocked",
        "detail": "reset from the server console", "ip": "server", "user_agent": "", "device": {"label": "Server console", "type": "other"},
        "new_device": False, "created_at": datetime.now(timezone.utc),
    })
    await db.audit_logs.insert_one({
        "actor_id": None, "actor_email": "server console", "actor_role": "server",
        "action": "admin.password_reset", "target_type": "admin", "target_id": str(admin["_id"]),
        "meta": {"reset_2fa": args.reset_2fa, "make_super": args.make_super, "via": "reset_admin script"},
        "created_at": datetime.now(timezone.utc),
    })
    print(f"One-time password for {email}: {password}")
    print("At the next sign-in they choose their own password" + (" and set up 2FA again." if args.reset_2fa else "."))


if __name__ == "__main__":
    asyncio.run(main())
