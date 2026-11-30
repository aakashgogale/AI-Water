"""
Each restaurant's own payment gateway: guests pay by UPI, card or net banking inside the menu, and the money
goes straight to the restaurant's Razorpay account. HelloTable never holds it and takes no cut.

The owner connects it in Settings with the Key ID and Key Secret from their Razorpay Dashboard. The keys are
checked against Razorpay before they are saved, the secret is stored encrypted (never sent back to any
client), and a webhook secret is made for them to paste into Razorpay, so payments confirm on their own.

A payment confirms in three independent ways, so an order is never left "unpaid" after money moved:
  1. the guest's browser reports it right after checkout (signature checked),
  2. Razorpay's webhook to /v1/public/payments/razorpay/{cafe_id},
  3. the guest's order tracker asks Razorpay for the order's payments while it waits.
"""
import base64
import hashlib
import re
import secrets
from datetime import timedelta
from typing import Any, Dict, Optional
from cryptography.fernet import Fernet, InvalidToken
from app.config import settings
from app.logging import logger
from app.modules.billing import razorpay as rp
from app.modules.billing.razorpay import BillingProviderError, RazorpayProvider
from app.timeutil import utcnow

KEY_ID_RE = re.compile(r"^rzp_(test|live)_[A-Za-z0-9]{8,32}$")
WEBHOOK_PATH = "/v1/public/payments/razorpay/{cafe_id}"
# The order tracker asks Razorpay about a waiting payment at most this often.
RECHECK_SECONDS = 8
# Payments are looked for this long after the checkout was opened.
RECHECK_WINDOW = timedelta(hours=2)


def _fernet(secret_key: Optional[str] = None) -> Fernet:
    key = hashlib.sha256(f"cafe-gateway:{secret_key or settings.SECRET_KEY}".encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def _readers() -> list:
    """Current key first; during a SECRET_KEY rotation also the previous one (see scripts/rotate_secret_key.py)."""
    return [_fernet()] + ([_fernet(settings.SECRET_KEY_PREVIOUS)] if settings.SECRET_KEY_PREVIOUS else [])


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(token: Optional[str]) -> Optional[str]:
    if not token:
        return None
    for reader in _readers():
        try:
            return reader.decrypt(token.encode()).decode()
        except (InvalidToken, ValueError):
            continue
    # SECRET_KEY changed since the keys were saved (and the old key is not set): the owner has to connect again.
    return None


def gateway_of(cafe: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    return (cafe or {}).get("payment_gateway") or {}


def gateway_connected(cafe: Optional[Dict[str, Any]]) -> bool:
    """Keys saved, checked with Razorpay, and switched on by the owner."""
    g = gateway_of(cafe)
    return bool(g.get("key_id") and g.get("key_secret_enc") and g.get("status") == "connected" and g.get("enabled", True))


def cafe_provider(cafe: Optional[Dict[str, Any]]) -> Optional[Any]:
    """The Razorpay client that charges guests on this restaurant's own account (None when not connected)."""
    if not gateway_connected(cafe):
        return None
    if rp._override is not None:  # tests
        return rp._override
    g = gateway_of(cafe)
    secret = decrypt(g.get("key_secret_enc"))
    if not secret:
        return None
    return RazorpayProvider(g["key_id"], secret, decrypt(g.get("webhook_secret_enc")) or "")


def saved_provider(cafe: Optional[Dict[str, Any]]) -> Optional[Any]:
    """
    The Razorpay client for the restaurant's saved keys, even when online payments are switched off or the last
    key check failed: a payment already made must still be confirmed (and captured), or the guest's money is
    taken with the order left unpaid. Only for confirming payments, never for starting new ones.
    """
    g = gateway_of(cafe)
    if not g.get("key_id"):
        return None
    if rp._override is not None:  # tests
        return rp._override
    secret = decrypt(g.get("key_secret_enc"))
    if not secret:
        return None
    return RazorpayProvider(g["key_id"], secret, decrypt(g.get("webhook_secret_enc")) or "")


def auto_refund_late(cafe: Optional[Dict[str, Any]]) -> bool:
    """
    Whether a payment that lands after its order expired or was cancelled goes straight back to the guest.
    On unless the owner switched it off: anything but an explicit False (missing, None, junk) means on, so a bad
    or partial write can never leave guests' money held without a refund.
    """
    return gateway_of(cafe).get("auto_refund_late") is not False


def mode_of(key_id: str) -> str:
    return "live" if key_id.startswith("rzp_live_") else "test"


def gateway_view(cafe: Dict[str, Any], reveal_webhook_secret: bool = False) -> Dict[str, Any]:
    """What the owner's Settings page shows. The key secret never leaves the server."""
    g = gateway_of(cafe)
    key_id = g.get("key_id")
    view = {
        "provider": "razorpay",
        "connected": bool(key_id and g.get("status") == "connected"),
        "enabled": bool(g.get("enabled", True)) if key_id else False,
        "active": gateway_connected(cafe),
        "status": g.get("status") or "not_connected",
        "mode": mode_of(key_id) if key_id else None,
        "key_id": key_id,
        "error": g.get("error"),
        "checked_at": g.get("checked_at"),
        "connected_at": g.get("connected_at"),
        "webhook_path": WEBHOOK_PATH.format(cafe_id=str(cafe["_id"])),
        "webhook_events": ["payment.captured", "payment.failed", "order.paid"],
        "last_webhook_at": g.get("last_webhook_at"),
        "auto_refund_late": auto_refund_late(cafe),
    }
    if reveal_webhook_secret and key_id:
        view["webhook_secret"] = decrypt(g.get("webhook_secret_enc"))
    return view


async def check_keys(key_id: str, key_secret: str) -> None:
    """Raises ValueError with a message for the owner when Razorpay does not accept the keys."""
    if not KEY_ID_RE.match(key_id):
        raise ValueError("A Razorpay Key ID looks like rzp_live_XXXXXXXXXXXXXX (or rzp_test_… for testing).")
    if len(key_secret) < 12:
        raise ValueError("Paste the full Key Secret from Razorpay Dashboard → Account & Settings → API Keys.")
    if rp._override is not None:  # tests
        return
    try:
        await RazorpayProvider(key_id, key_secret, "").ping()
    except BillingProviderError as exc:
        text = str(exc)
        if "401" in text or "Authentication" in text or "authentication" in text:
            raise ValueError("Razorpay did not accept these keys. Check the Key ID and Key Secret and try again.")
        raise ValueError(text)


async def connect(db, cafe: Dict[str, Any], key_id: str, key_secret: str) -> Dict[str, Any]:
    key_id, key_secret = key_id.strip(), key_secret.strip()
    await check_keys(key_id, key_secret)
    old = gateway_of(cafe)
    now = utcnow()
    # Keep the webhook secret across re-connects so the one pasted in Razorpay keeps working.
    webhook_enc = old.get("webhook_secret_enc") if decrypt(old.get("webhook_secret_enc")) else encrypt(secrets.token_urlsafe(24))
    gateway = {
        "provider": "razorpay",
        "key_id": key_id,
        "key_secret_enc": encrypt(key_secret),
        "webhook_secret_enc": webhook_enc,
        "status": "connected",
        "enabled": True,
        "error": None,
        "checked_at": now,
        "connected_at": old.get("connected_at") if old.get("key_id") == key_id else now,
        "last_webhook_at": old.get("last_webhook_at"),
        # The owner's choice survives reconnecting (new keys, test -> live).
        "auto_refund_late": auto_refund_late(cafe),
    }
    await db.cafes.update_one({"_id": cafe["_id"]}, {"$set": {"payment_gateway": gateway}})
    cafe["payment_gateway"] = gateway
    return cafe


async def recheck(db, cafe: Dict[str, Any]) -> Dict[str, Any]:
    """Tries the saved keys again (they may have been regenerated or revoked in Razorpay)."""
    g = gateway_of(cafe)
    secret = decrypt(g.get("key_secret_enc"))
    if not g.get("key_id"):
        raise ValueError("No payment gateway is connected.")
    status, error = "connected", None
    if not secret:
        status, error = "failed", "The saved keys can no longer be read. Please connect again."
    else:
        try:
            await check_keys(g["key_id"], secret)
        except ValueError as exc:
            status, error = "failed", str(exc)
    await db.cafes.update_one({"_id": cafe["_id"]}, {"$set": {
        "payment_gateway.status": status, "payment_gateway.error": error, "payment_gateway.checked_at": utcnow()}})
    cafe["payment_gateway"] = {**g, "status": status, "error": error, "checked_at": utcnow()}
    return cafe


async def reconcile(db, order: Dict[str, Any], cafe: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """
    For an order whose online payment hasn't been confirmed yet: ask Razorpay whether the guest paid, and
    record it if so. Throttled per checkout; returns the updated order when it became paid.
    """
    if order.get("payment_status") in ("paid", "verified") or not gateway_connected(cafe):
        return None
    now = utcnow()
    ledger = await db.gateway_payments.find_one(
        {"order_id": str(order["_id"]), "status": "created", "created_at": {"$gte": now - RECHECK_WINDOW}},
        sort=[("created_at", -1)],
    )
    if not ledger:
        return None
    # Claim this check, so several trackers of one order don't all ask Razorpay at once.
    claimed = await db.gateway_payments.update_one(
        {"_id": ledger["_id"], "$or": [{"checked_at": {"$exists": False}}, {"checked_at": {"$lt": now - timedelta(seconds=RECHECK_SECONDS)}}]},
        {"$set": {"checked_at": now}},
    )
    if not claimed.modified_count:
        return None
    provider = cafe_provider(cafe)
    if provider is None:
        return None
    try:
        payments = (await provider.fetch_order_payments(ledger["_id"])).get("items") or []
    except BillingProviderError as exc:
        logger.warning(f"Payment check for order {order.get('order_no')} failed: {exc}")
        return None
    from app.modules.money.service import record_capture

    for payment in payments:
        payment = await settle(provider, payment)
        if payment.get("status") == "captured":
            return await record_capture(db, payment, cafe_id=str(cafe["_id"]))
    return None


async def settle(provider, payment: Dict[str, Any]) -> Dict[str, Any]:
    """An authorised payment (the account doesn't auto-capture) is captured, so the restaurant gets the money."""
    if payment.get("status") != "authorized":
        return payment
    try:
        return await provider.capture_payment(payment["id"], int(payment.get("amount") or 0))
    except BillingProviderError as exc:
        logger.warning(f"Capturing payment {payment.get('id')} failed: {exc}")
    # Often it was captured meanwhile (auto-capture, or another confirmation path): use its current state.
    try:
        return await provider.fetch_payment(payment["id"])
    except BillingProviderError:
        return payment
