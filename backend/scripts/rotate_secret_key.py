"""
Re-encrypts the secrets stored in the database under a new SECRET_KEY.

What SECRET_KEY protects, and what happens when it changes:
  * staff, owner and admin logins, admin sign-in steps, diner sessions, live-update tickets: signed with it, so they
    all end. Everyone signs in again; diners rescan the table QR. (This is the point of rotating a leaked key: a
    token forged with the old key no longer works.)
  * table QR codes: signed with it, but printed on tables. With SECRET_KEY_PREVIOUS set they keep working (each must
    still match its table's stored token), so nothing needs reprinting.
  * stored secrets, encrypted with it: each restaurant's Razorpay key secret and webhook secret, and platform
    admins' 2FA secrets. Readable with SECRET_KEY_PREVIOUS set; this script re-encrypts them under the new key.

Steps:
  1. Generate a new key:  python -c "import secrets; print(secrets.token_urlsafe(48))"
  2. On the server set SECRET_KEY=<new key> and SECRET_KEY_PREVIOUS=<old key>, and redeploy.
  3. Run, with the same two values in the environment, from backend/:
        python -m scripts.rotate_secret_key            (dry run: counts only, changes nothing)
        python -m scripts.rotate_secret_key --apply    (re-encrypts)
  4. Keep SECRET_KEY_PREVIOUS set so printed table QR codes keep working.
"""
import argparse
import asyncio
import sys
from typing import Any, Dict, List, Tuple

from cryptography.fernet import InvalidToken

from app.config import settings
from app.database import close_mongodb_connection, connect_to_mongodb
from app.modules.admin_security import totp
from app.modules.money import cafe_gateway

# (collection, encrypted field, module whose _fernet derives the key)
FIELDS: List[Tuple[str, str, Any]] = [
    ("cafes", "payment_gateway.key_secret_enc", cafe_gateway),
    ("cafes", "payment_gateway.webhook_secret_enc", cafe_gateway),
    ("staff_users", "mfa_secret", totp),
    ("staff_users", "mfa_pending_secret", totp),
]


def _get(doc: Dict[str, Any], dotted: str):
    for part in dotted.split("."):
        doc = (doc or {}).get(part) if isinstance(doc, dict) else None
    return doc


def _readable(module, key: str, token: str) -> bool:
    try:
        module._fernet(key).decrypt(token.encode())
        return True
    except (InvalidToken, ValueError):
        return False


async def rotate(db, apply: bool) -> Dict[str, Dict[str, int]]:
    new, old = settings.SECRET_KEY, settings.SECRET_KEY_PREVIOUS
    report: Dict[str, Dict[str, int]] = {}
    for collection, field, module in FIELDS:
        counts = {"already_new": 0, "re_encrypted": 0, "would_re_encrypt": 0, "unreadable": 0}
        async for doc in db[collection].find({field: {"$type": "string", "$ne": ""}}, {field: 1}):
            token = _get(doc, field)
            if _readable(module, new, token):
                counts["already_new"] += 1
            elif _readable(module, old, token):
                if apply:
                    plain = module._fernet(old).decrypt(token.encode()).decode()
                    fresh = module._fernet(new).encrypt(plain.encode()).decode()
                    # Only if nobody changed it meanwhile (compare-and-set on the old value).
                    res = await db[collection].update_one({"_id": doc["_id"], field: token}, {"$set": {field: fresh}})
                    counts["re_encrypted"] += res.modified_count
                else:
                    counts["would_re_encrypt"] += 1
            else:
                counts["unreadable"] += 1  # saved under some even older key: the owner/admin must set it up again
        report[f"{collection}.{field}"] = counts
    return report


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="re-encrypt (without it: dry run, nothing changes)")
    args = parser.parse_args()
    if not settings.SECRET_KEY_PREVIOUS:
        print("Set SECRET_KEY_PREVIOUS to the old key (and SECRET_KEY to the new one) first.")
        return 2
    if settings.SECRET_KEY_PREVIOUS == settings.SECRET_KEY:
        print("SECRET_KEY and SECRET_KEY_PREVIOUS are the same: set SECRET_KEY to the NEW key.")
        return 2
    db = await connect_to_mongodb()
    try:
        report = await rotate(db, args.apply)
    finally:
        await close_mongodb_connection()
    print(("APPLIED" if args.apply else "DRY RUN (nothing changed; add --apply)") + "\n")
    for field, counts in report.items():
        print(f"  {field}: " + ", ".join(f"{k}={v}" for k, v in counts.items() if v or k in ("already_new",)))
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
