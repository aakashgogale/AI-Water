"""
Loyalty points and referrals (M8), per restaurant (points earned at one restaurant are spent there only).

    loyalty_accounts {cafe_id, phone (unique per restaurant), balance (projection of the ledger), referral_code (unique),
                      referred_by, referral_rewarded, last_visit_at, created_at}
    loyalty_ledger   {cafe_id, phone, kind: earn|earn_reversal|redeem|redeem_reversal|referral|expire|adjust,
                      points (signed), key (unique per restaurant), order_id, at, note}

* Earning follows the order like stock does: whenever an order changes, its target (points for a paid, live order;
  nothing once cancelled or expired) is compared with what the ledger holds for it, and only the difference is posted,
  keyed by the order's updated_at. Duplicate or stale events post nothing; a sweeper catches missed ones.
* Redeeming happens while the order is placed: the points are taken atomically (never below zero) before the order
  is saved and given back if saving fails or the order is later cancelled.
* Referral: a new guest gives a friend's code on their first order; when that order is paid, both are rewarded once
  (not your own code, not a guest who has ordered before, at most N rewarded referrals per referrer a month).
* Points lapse after `expiry_days` without a visit (a daily job; a WhatsApp reminder a week before, with consent).
"""
import asyncio
import hashlib
import secrets
import string
from datetime import timedelta
from typing import Any, Dict, Optional

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.logging import logger
from app.modules.loyalty.engine import LoyaltyError, earn_points, settings_of
from app.timeutil import IST, utcnow

PAID = ("paid", "verified")
LIVE = ("new", "preparing", "ready", "served", "completed")
CODE_CHARS = string.ascii_uppercase.replace("O", "").replace("I", "") + "23456789"
SWEEP_SECONDS = 60


def _oid(value):
    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


async def rules_for(db, cafe_id: str) -> Dict[str, Any]:
    cafe = await db.cafes.find_one({"_id": _oid(cafe_id)}, {"loyalty": 1})
    return settings_of(cafe or {})


async def program_on(db, cafe_id: str) -> bool:
    """The restaurant's switch, the platform flag and the plan must all allow it."""
    from app.core import flags
    from app.modules.platform.entitlements import feature_enabled

    return bool((await rules_for(db, cafe_id))["enabled"]) and await flags.flag_on(db, "loyalty.program", cafe_id) \
        and await feature_enabled(db, cafe_id, "loyalty")


async def account(db, cafe_id: str, phone: str) -> Dict[str, Any]:
    """The guest's account at this restaurant, created (with a referral code) on first use."""
    found = await db.loyalty_accounts.find_one({"cafe_id": cafe_id, "phone": phone})
    if found:
        return found
    for _ in range(8):
        code = "".join(secrets.choice(CODE_CHARS) for _ in range(6))
        try:
            doc = {"cafe_id": cafe_id, "phone": phone, "balance": 0, "referral_code": code, "created_at": utcnow()}
            doc["_id"] = (await db.loyalty_accounts.insert_one(doc)).inserted_id
            return doc
        except DuplicateKeyError:
            found = await db.loyalty_accounts.find_one({"cafe_id": cafe_id, "phone": phone})
            if found:  # made by a request running at the same time
                return found
    raise RuntimeError("Could not create a referral code")


async def post(db, cafe_id: str, phone: str, kind: str, points: int, key: str, *, order_id: Optional[str] = None, note: str = "") -> bool:
    """One ledger line and the balance moved by it; a key seen before posts nothing."""
    if not points:
        return False
    await account(db, cafe_id, phone)
    try:
        await db.loyalty_ledger.insert_one({"cafe_id": cafe_id, "phone": phone, "kind": kind, "points": int(points), "key": key,
                                            "order_id": order_id, "note": note, "at": utcnow()})
    except DuplicateKeyError:
        return False
    await db.loyalty_accounts.update_one({"cafe_id": cafe_id, "phone": phone}, {"$inc": {"balance": int(points)}})
    return True


# --------------------------------------------------------------------------- redeeming while placing an order

async def hold(db, cafe_id: str, phone: str, points: int, order_id: str) -> bool:
    """Takes `points` for this order, never below zero (one compare-and-set). False when the balance is short."""
    taken = await db.loyalty_accounts.find_one_and_update(
        {"cafe_id": cafe_id, "phone": phone, "balance": {"$gte": int(points)}}, {"$inc": {"balance": -int(points)}},
        return_document=ReturnDocument.AFTER)
    if not taken:
        return False
    try:
        await db.loyalty_ledger.insert_one({"cafe_id": cafe_id, "phone": phone, "kind": "redeem", "points": -int(points),
                                            "key": f"redeem:{order_id}", "order_id": order_id, "at": utcnow()})
    except DuplicateKeyError:  # already held for this order (a retried request): undo this second take
        await db.loyalty_accounts.update_one({"cafe_id": cafe_id, "phone": phone}, {"$inc": {"balance": int(points)}})
    return True


async def release(db, cafe_id: str, order_id: str) -> bool:
    """Gives an order's redeemed points back (the order failed or was cancelled). Safe to call twice."""
    held = await db.loyalty_ledger.find_one({"cafe_id": cafe_id, "key": f"redeem:{order_id}"})
    if not held:
        return False
    return await post(db, cafe_id, held["phone"], "redeem_reversal", -int(held["points"]), f"redeem-back:{order_id}", order_id=order_id)


# --------------------------------------------------------------------------- following orders

async def reconcile_order(db, order_id: str) -> int:
    order = await db.orders.find_one({"_id": _oid(order_id)})
    if not order or not order.get("customer_phone"):
        return 0
    cafe_id, phone = order["cafe_id"], order["customer_phone"]
    if not await program_on(db, cafe_id):
        return 0
    rules = await rules_for(db, cafe_id)
    oid = str(order["_id"])
    live, paid = order.get("order_status") in LIVE, order.get("payment_status") in PAID
    target = earn_points(rules, order.get("items") or [], int(order.get("subtotal_paise") or 0),
                         int(order.get("discount_paise") or 0)) if live and paid else 0
    posted = 0
    async for row in db.loyalty_ledger.find({"cafe_id": cafe_id, "order_id": oid, "kind": {"$in": ["earn", "earn_reversal"]}}, {"points": 1}):
        posted += int(row["points"])
    stamp = (order.get("updated_at") or order.get("created_at")).isoformat()
    count = 0
    if target != posted:
        kind = "earn" if target > posted else "earn_reversal"
        count += await post(db, cafe_id, phone, kind, target - posted, f"earn:{oid}:{stamp}", order_id=oid, note=order.get("order_no") or "")
    if not live:
        count += await release(db, cafe_id, oid)
    if live and paid:
        await db.loyalty_accounts.update_one({"cafe_id": cafe_id, "phone": phone}, {"$max": {"last_visit_at": order.get("created_at") or utcnow()}})
        count += await _referral_reward(db, cafe_id, phone, rules)
    await db.orders.update_one({"_id": order["_id"], "updated_at": order.get("updated_at")},
                               {"$set": {"loyalty_synced_at": order.get("updated_at")}})
    return count


async def _referral_reward(db, cafe_id: str, phone: str, rules: Dict[str, Any]) -> int:
    """On a referred guest's first paid order: both rewarded, once, within the referrer's monthly cap."""
    acc = await db.loyalty_accounts.find_one({"cafe_id": cafe_id, "phone": phone})
    referrer = (acc or {}).get("referred_by")
    if not referrer or acc.get("referral_rewarded"):
        return 0
    month = utcnow().astimezone(IST).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    rewarded = await db.loyalty_ledger.count_documents({"cafe_id": cafe_id, "phone": referrer, "kind": "referral",
                                                         "note": {"$regex": "^referred "}, "at": {"$gte": month}})
    claimed = await db.loyalty_accounts.find_one_and_update({"_id": acc["_id"], "referral_rewarded": {"$ne": True}},
                                                            {"$set": {"referral_rewarded": True}})
    if not claimed:
        return 0
    n = await post(db, cafe_id, phone, "referral", int(rules["referee_points"]), f"ref:{phone}:referee", note="welcome reward")
    if rewarded < int(rules["referral_monthly_cap"]):
        n += await post(db, cafe_id, referrer, "referral", int(rules["referrer_points"]), f"ref:{phone}:referrer", note=f"referred {phone[-4:]}")
    return n


async def apply_referral(db, cafe_id: str, phone: str, code: str, visitor_id: Optional[str] = None) -> Optional[str]:
    """Links a new guest to a referrer's code. Returns why not, or None when linked."""
    code = (code or "").strip().upper()
    if not code:
        return None
    referrer = await db.loyalty_accounts.find_one({"cafe_id": cafe_id, "referral_code": code})
    if not referrer:
        return "Unknown referral code"
    if referrer["phone"] == phone:
        return "You cannot use your own code"
    if await db.orders.count_documents({"cafe_id": cafe_id, "customer_phone": phone, "order_status": {"$nin": ["cancelled", "expired"]}}) > 1:
        return "Referral codes are for a first visit"
    if visitor_id and await db.orders.find_one({"cafe_id": cafe_id, "customer_phone": referrer["phone"], "visitor_id": visitor_id}, {"_id": 1}):
        return "This code cannot be used from the referrer's own phone"
    acc = await account(db, cafe_id, phone)
    await db.loyalty_accounts.update_one({"_id": acc["_id"], "referred_by": {"$exists": False}}, {"$set": {"referred_by": referrer["phone"]}})
    return None


def on_domain_event(event):
    if event.event_type not in ("order.created", "order.status_changed", "payment.approved", "order.items_unavailable") \
            or not (event.data or {}).get("order_id"):
        return None
    from app.database import get_database

    async def run():
        try:
            await reconcile_order(get_database(), str(event.data["order_id"]))
        except Exception as exc:
            logger.warning(f"Loyalty update for order {event.data.get('order_id')} failed: {exc}")

    return run()


async def sweep_once(db) -> int:
    """Missed events, and points that lapse after `expiry_days` without a visit (with a reminder a week before)."""
    since = utcnow() - timedelta(days=2)
    done = 0
    async for cafe in db.cafes.find({"loyalty.enabled": True}, {"_id": 1, "loyalty": 1, "name": 1}):
        cafe_id = str(cafe["_id"])
        async for o in db.orders.find({"cafe_id": cafe_id, "updated_at": {"$gte": since}, "customer_phone": {"$nin": [None, ""]}},
                                      {"updated_at": 1, "loyalty_synced_at": 1}).limit(2000):
            if o.get("loyalty_synced_at") != o.get("updated_at"):
                done += await reconcile_order(db, str(o["_id"]))
        done += await expire_points(db, cafe_id, settings_of(cafe), cafe.get("name") or "")
    return done


async def expire_points(db, cafe_id: str, rules: Dict[str, Any], cafe_name: str) -> int:
    days = int(rules.get("expiry_days") or 0)
    if not days:
        return 0
    now = utcnow()
    n = 0
    async for acc in db.loyalty_accounts.find({"cafe_id": cafe_id, "balance": {"$gt": 0}, "last_visit_at": {"$lt": now - timedelta(days=days - 7)}}):
        last = acc["last_visit_at"]
        if last < now - timedelta(days=days):
            n += await post(db, cafe_id, acc["phone"], "expire", -int(acc["balance"]), f"expire:{acc['phone']}:{last.isoformat()}",
                            note=f"no visit for {days} days")
        elif not acc.get("reminded_for") == last.isoformat():
            await db.loyalty_accounts.update_one({"_id": acc["_id"]}, {"$set": {"reminded_for": last.isoformat()}})
            await remind(db, cafe_id, acc, cafe_name, rules)
    return n


async def remind(db, cafe_id: str, acc: Dict[str, Any], cafe_name: str, rules: Dict[str, Any]) -> bool:
    """WhatsApp 'your points lapse soon', only to guests who said yes to messages, inside the sending hours."""
    from app.config import settings
    from app.modules.briefs.whatsapp import send_template
    from app.modules.campaigns.service import campaign_settings, in_send_window

    consent = await db.consents.find_one({"cafe_id": cafe_id, "phone": acc["phone"]}, sort=[("timestamp", -1)])
    if not consent or not consent.get("marketing_consent") or not settings.whatsapp_configured:
        return False
    if not in_send_window(utcnow(), await campaign_settings(db)):
        return False
    value = int(acc["balance"]) * int(rules["point_value_paise"]) // 100
    ok, _ = await send_template(f"91{acc['phone'][-10:]}", [cafe_name, str(acc["balance"]), f"₹{value}"], settings.WHATSAPP_LOYALTY_TEMPLATE)
    return ok


async def run_sweeper(db) -> None:
    while True:
        try:
            await sweep_once(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning(f"Loyalty sweeper failed: {exc}")
        await asyncio.sleep(SWEEP_SECONDS)


# --------------------------------------------------------------------------- guest sign-in by OTP

async def redemption_quote(db, cafe_id: str, phone: Optional[str], points: int, payable_paise: int):
    """(points used, discount paise, problem) for using `points` on a bill of `payable_paise`. Nothing is taken."""
    from app.modules.customers.phone import clean_phone
    from app.modules.loyalty.engine import redeem

    if not points:
        return 0, 0, None
    if not await program_on(db, cafe_id):
        return 0, 0, "Loyalty points are not available here"
    phone = clean_phone(phone)
    if not phone:
        return 0, 0, "Enter the guest's mobile number to use points"
    acc = await db.loyalty_accounts.find_one({"cafe_id": cafe_id, "phone": phone}) or {}
    try:
        used, discount = redeem(await rules_for(db, cafe_id), points, int(acc.get("balance") or 0), payable_paise)
    except LoyaltyError as exc:
        return 0, 0, str(exc)
    return used, discount, None


def otp_hash(cafe_id: str, phone: str, code: str) -> str:
    from app.config import settings

    return hashlib.sha256(f"{settings.SECRET_KEY}:{cafe_id}:{phone}:{code}".encode()).hexdigest()


__all__ = ["LoyaltyError", "account", "post", "hold", "release", "reconcile_order", "apply_referral", "sweep_once", "run_sweeper"]
