"""
Diner personal data: a phone number and a name, given when ordering, and the orders, consents and feedback
tied to them.

Masking      Platform admins see diner phone numbers masked (98••••••10). Seeing one in full needs the
             privacy.reveal permission and a reason, and is logged.
Access log   Every look at diner data by an admin or a restaurant (lists, reveals, exports, erasures) is
             written to `pii_access_log`, so anyone can be asked later why they looked.
Requests     Diners (or a restaurant on their behalf) ask to see, correct or erase their data, or to withdraw
             marketing consent. Each request has a deadline; an admin verifies the person and acts on it.
Erasure      Removes the person's identity everywhere but keeps the money records (orders, bills) the law
             requires, now anonymous. Consent proofs keep only a one-way hash of the number.
Retention    Optional automatic clean-up: identities on orders older than N months, inactive guests, AI chat
             text older than N days. Rules are platform settings; nothing runs until it is switched on.
"""
import hashlib
import re
from datetime import timedelta
from typing import Any, Dict, List, Optional
from bson import ObjectId
from app.logging import logger
from app.modules.platform.service import get_platform_settings
from app.timeutil import utcnow

ERASED_NAME = "Erased guest"
REQUEST_TYPES = {
    "access": "Get a copy of my data",
    "erasure": "Delete my data",
    "correction": "Correct my data",
    "withdraw_consent": "Stop marketing messages",
    "grievance": "A complaint about my data",
}


def oid(value: str):
    return ObjectId(value) if ObjectId.is_valid(str(value)) else value


def clean_phone(raw: Optional[str]) -> str:
    digits = re.sub(r"\D", "", raw or "")
    return digits[-10:] if len(digits) >= 10 else ""


def mask_phone(phone: Optional[str]) -> Optional[str]:
    """98••••••10: enough to tell guests apart, not enough to call them."""
    p = re.sub(r"\D", "", phone or "")
    if not p:
        return phone or None
    if len(p) <= 4:
        return "•" * len(p)
    return f"{p[:2]}{'•' * (len(p) - 4)}{p[-2:]}"


def mask_email(email: Optional[str]) -> Optional[str]:
    if not email or "@" not in email:
        return email
    local, domain = email.split("@", 1)
    return f"{local[:1]}{'•' * max(1, len(local) - 1)}@{domain}"


def phone_hash(phone: str) -> str:
    return "erased:" + hashlib.sha256(f"hellotable-phone:{phone}".encode()).hexdigest()[:20]


async def privacy_settings(db) -> Dict[str, Any]:
    s = await get_platform_settings(db)
    return {k: v for k, v in s.items() if k.startswith("privacy_") or k.startswith("retention_")}


async def log_access(db, actor, action: str, *, cafe_id: Optional[str] = None, subject: Optional[str] = None,
                     count: Optional[int] = None, reason: Optional[str] = None, detail: Optional[str] = None) -> None:
    """Who looked at diner data, when and why. Never blocks the request."""
    try:
        await db.pii_access_log.insert_one({
            "actor_id": getattr(actor, "id", None), "actor_email": getattr(actor, "email", None),
            "actor_name": getattr(actor, "name", None),
            "actor_role": getattr(getattr(actor, "role", None), "value", None) or "system",
            "support_view": bool(getattr(actor, "read_only", False)),
            "action": action, "cafe_id": cafe_id, "subject": mask_phone(subject) if subject else None,
            "count": count, "reason": reason, "detail": detail, "created_at": utcnow(),
        })
    except Exception as exc:
        logger.warning(f"PII access log write failed: {exc}")


# --------------------------------------------------------------------------- one person's data

def _scope(phone: str, cafe_id: Optional[str], field: str = "customer_phone") -> Dict[str, Any]:
    q: Dict[str, Any] = {field: phone}
    if cafe_id:
        q["cafe_id"] = cafe_id
    return q


async def subject_summary(db, phone: str, cafe_id: Optional[str] = None) -> Dict[str, Any]:
    """What the platform holds about this number (counts per restaurant), for verifying a request."""
    phone = clean_phone(phone)
    rows = await db.orders.aggregate([
        {"$match": _scope(phone, cafe_id)},
        {"$group": {"_id": "$cafe_id", "orders": {"$sum": 1}, "first": {"$min": "$created_at"}, "last": {"$max": "$created_at"},
                    "names": {"$addToSet": "$customer_name"}}},
    ]).to_list(length=None)
    names = {}
    if rows:
        cafes = await db.cafes.find({"_id": {"$in": [oid(r["_id"]) for r in rows]}}, {"name": 1}).to_list(length=len(rows))
        names = {str(c["_id"]): c.get("name") for c in cafes}
    return {
        "phone_masked": mask_phone(phone),
        "restaurants": [{"cafe_id": r["_id"], "name": names.get(r["_id"]), "orders": r["orders"], "first": r["first"], "last": r["last"],
                         "names_used": [n for n in r["names"] if n][:5]} for r in rows],
        "guest_records": await db.customers.count_documents(_scope(phone, cafe_id, "phone")),
        "consent_records": await db.consents.count_documents(_scope(phone, cafe_id, "phone")),
        "feedback": await db.feedback.count_documents(_scope(phone, cafe_id)),
    }


async def export_subject(db, phone: str, cafe_id: Optional[str] = None) -> Dict[str, Any]:
    """Everything held about this number, in a form the person can read."""
    phone = clean_phone(phone)
    cafes = {str(c["_id"]): c.get("name") async for c in db.cafes.find({}, {"name": 1})}
    orders = await db.orders.find(_scope(phone, cafe_id), {"status_history": 0, "public_token": 0, "payments": 0, "stock_lines": 0}).sort("created_at", 1).to_list(length=5000)
    guests = await db.customers.find(_scope(phone, cafe_id, "phone")).to_list(length=200)
    consents = await db.consents.find(_scope(phone, cafe_id, "phone")).sort("timestamp", 1).to_list(length=1000)
    feedback = await db.feedback.find(_scope(phone, cafe_id)).to_list(length=1000)
    addresses = await db.customer_addresses.find(_scope(phone, cafe_id, "phone")).to_list(length=100)
    iso = lambda d: d.isoformat() if hasattr(d, "isoformat") else d  # noqa: E731
    return {
        "generated_at": utcnow().isoformat(),
        "phone": phone,
        "about": "Data held by the HelloTable platform for the restaurants you ordered from with this number.",
        "restaurants": sorted({cafes.get(o["cafe_id"], "Restaurant") for o in orders} | {cafes.get(g["cafe_id"], "Restaurant") for g in guests}),
        "guest_profiles": [{"restaurant": cafes.get(g.get("cafe_id")), "name": g.get("name"), "status": g.get("status"),
                            "first_seen": iso(g.get("created_at"))} for g in guests],
        "orders": [{
            "restaurant": cafes.get(o.get("cafe_id")), "order_no": o.get("order_no"), "date": iso(o.get("created_at")), "table": o.get("table_number"),
            "name_given": o.get("customer_name"), "items": [{"name": i.get("name"), "quantity": i.get("quantity")} for i in o.get("items") or []],
            "total_rupees": round((o.get("total_paise") or 0) / 100, 2), "status": o.get("order_status"), "payment": o.get("payment_status"),
            "notes": o.get("special_instructions"),
        } for o in orders],
        "marketing_consent": [{"restaurant": cafes.get(c.get("cafe_id")), "given": c.get("marketing_consent"), "at": iso(c.get("timestamp")),
                               "source": c.get("source") or "order"} for c in consents],
        "feedback": [{"restaurant": cafes.get(f.get("cafe_id")), "rating": f.get("rating"), "comment": f.get("comment"),
                      "at": iso(f.get("created_at"))} for f in feedback],
        "saved_addresses": [{"restaurant": cafes.get(a.get("cafe_id")), "label": a.get("label"), "address": a.get("address"),
                             "landmark": a.get("landmark"), "saved_with_consent_at": iso(a.get("consent_at"))} for a in addresses],
    }


async def erase_subject(db, phone: str, cafe_id: Optional[str] = None) -> Dict[str, int]:
    """Removes the person's identity; orders and bills stay (the law requires them) without it."""
    phone = clean_phone(phone)
    if not phone:
        return {}
    now = utcnow()
    orders = await db.orders.update_many(_scope(phone, cafe_id), {"$set": {
        "customer_phone": None, "customer_name": ERASED_NAME, "visitor_id": None, "pii_erased_at": now},
        "$unset": {"delivery.address": "", "delivery.landmark": ""}})  # a delivery address is personal data too
    bills = await db.bills.update_many(_scope(phone, cafe_id), {"$set": {"customer_phone": None, "customer_name": ERASED_NAME}})
    feedback = await db.feedback.update_many(_scope(phone, cafe_id), {"$set": {"customer_phone": None, "customer_name": None, "pii_erased_at": now}})
    guests = await db.customers.delete_many(_scope(phone, cafe_id, "phone"))
    addresses = await db.customer_addresses.delete_many(_scope(phone, cafe_id, "phone"))
    consents = await db.consents.update_many(_scope(phone, cafe_id, "phone"), {"$set": {"phone": phone_hash(phone), "erased_at": now}})
    return {"orders": orders.modified_count, "bills": bills.modified_count, "feedback": feedback.modified_count,
            "guest_records": guests.deleted_count, "consent_records": consents.modified_count, "saved_addresses": addresses.deleted_count}


async def withdraw_consent(db, phone: str, cafe_id: Optional[str] = None, source: str = "privacy_request") -> int:
    """Records 'no marketing' for every restaurant this number gave consent to (or just one)."""
    phone = clean_phone(phone)
    cafes = await db.consents.distinct("cafe_id", _scope(phone, cafe_id, "phone"))
    now = utcnow()
    for cid in cafes:
        await db.consents.insert_one({"cafe_id": cid, "phone": phone, "marketing_consent": False, "source": source,
                                      "wording_version": "withdrawal", "timestamp": now})
    return len(cafes)


async def correct_subject(db, phone: str, name: str, cafe_id: Optional[str] = None) -> int:
    phone = clean_phone(phone)
    res = await db.customers.update_many(_scope(phone, cafe_id, "phone"), {"$set": {"name": name.strip(), "updated_at": utcnow()}})
    return res.modified_count


# --------------------------------------------------------------------------- retention

async def retention_preview(db) -> Dict[str, Any]:
    s = await privacy_settings(db)
    now = utcnow()
    orders_cut = now - timedelta(days=30 * int(s["retention_personal_months"]))
    guests_cut = now - timedelta(days=30 * int(s["retention_inactive_customer_months"]))
    chats_cut = now - timedelta(days=int(s["retention_ai_chat_days"]))
    return {
        "orders_to_anonymize": await db.orders.count_documents({"created_at": {"$lt": orders_cut}, "customer_phone": {"$nin": [None, ""]}}),
        "feedback_to_anonymize": await db.feedback.count_documents({"created_at": {"$lt": orders_cut}, "customer_phone": {"$nin": [None, ""]}}),
        "guests_to_delete": await db.customers.count_documents({"$or": [{"updated_at": {"$lt": guests_cut}},
                                                                          {"updated_at": {"$exists": False}, "created_at": {"$lt": guests_cut}}]}),
        "ai_chats_to_delete": await db.ai_conversations.count_documents({"created_at": {"$lt": chats_cut}}),
        "cutoffs": {"orders_before": orders_cut, "guests_inactive_since": guests_cut, "chats_before": chats_cut},
    }


async def run_retention(db, by: str = "schedule", force: bool = False) -> Optional[Dict[str, Any]]:
    """Applies the retention rules (only when switched on, unless an admin runs it by hand)."""
    s = await privacy_settings(db)
    if not s.get("retention_enabled") and not force:
        return None
    preview = await retention_preview(db)
    cut = preview["cutoffs"]
    now = utcnow()
    orders = await db.orders.update_many({"created_at": {"$lt": cut["orders_before"]}, "customer_phone": {"$nin": [None, ""]}},
                                         {"$set": {"customer_phone": None, "customer_name": ERASED_NAME, "visitor_id": None, "pii_erased_at": now}})
    feedback = await db.feedback.update_many({"created_at": {"$lt": cut["orders_before"]}, "customer_phone": {"$nin": [None, ""]}},
                                             {"$set": {"customer_phone": None, "customer_name": None, "pii_erased_at": now}})
    guests = await db.customers.delete_many({"$or": [{"updated_at": {"$lt": cut["guests_inactive_since"]}},
                                                     {"updated_at": {"$exists": False}, "created_at": {"$lt": cut["guests_inactive_since"]}}]})
    chats = await db.ai_conversations.delete_many({"created_at": {"$lt": cut["chats_before"]}})
    result = {"orders_anonymized": orders.modified_count, "feedback_anonymized": feedback.modified_count,
              "guests_deleted": guests.deleted_count, "ai_chats_deleted": chats.deleted_count}
    await db.privacy_retention_runs.insert_one({"at": now, "by": by, **result})
    return result


async def run_retention_daily(db) -> None:
    import asyncio

    await asyncio.sleep(120)
    while True:
        try:
            await run_retention(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.error(f"Retention run failed: {exc}")
        await asyncio.sleep(24 * 3600)
