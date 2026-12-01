"""
Phone orders and delivery (Hub PR 4).

    customer_addresses {cafe_id, phone, label, address, landmark, consent_at, created_at}   only with the guest's OK (H6)
    riders             {cafe_id, name, phone, active, token_hash, created_at}             own delivery riders
    orders.delivery    {address, landmark, rider_id, rider_name, assigned_at, picked_at, delivered_at, cash_collected_paise,
                        partner: {provider, booking_id, status, quote_paise}}

Rider link: /rider/<token> (no login); the token is stored hashed, and removing a rider revokes it. A rider sees only
the orders given to them and can mark picked up / delivered (with the guest's last 4 digits for COD, or a photo later).
Third-party delivery (Dunzo / Porter / Shadowfax style) goes through an adapter; a mock until partner access.
"""
import hashlib
import secrets
from collections import Counter
from typing import Any, Dict, List, Optional

from bson import ObjectId

from app.core import jobs
from app.modules.customers.phone import clean_phone
from app.timeutil import utcnow

DELIVERY_PROVIDERS = {"mock_delivery": {"label": "Delivery partner (mock)"}}


class DeliveryError(ValueError):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code, self.detail = status_code, detail


def _oid(value):
    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


def _hash(token: str) -> str:
    return hashlib.sha256((token or "").encode()).hexdigest()


# --------------------------------------------------------------------------- caller lookup

async def caller(db, cafe_id: str, raw_phone: str) -> Dict[str, Any]:
    phone = clean_phone(raw_phone)
    if not phone:
        raise DeliveryError(400, "Enter a 10-digit mobile number")
    guest = await db.customers.find_one({"cafe_id": cafe_id, "phone": phone}) or {}
    orders = await db.orders.find({"cafe_id": cafe_id, "customer_phone": phone, "order_status": {"$nin": ["cancelled", "expired"]}},
                                  {"order_no": 1, "items": 1, "total_paise": 1, "created_at": 1, "order_type": 1, "delivery": 1}
                                  ).sort("created_at", -1).limit(20).to_list(20)
    fav: Counter = Counter()
    for o in orders:
        for i in o.get("items") or []:
            fav[i.get("name")] += int(i.get("quantity") or 1)
    addresses = await db.customer_addresses.find({"cafe_id": cafe_id, "phone": phone}).sort("created_at", -1).to_list(10)
    return {"phone": phone, "name": guest.get("name") or (orders[0].get("customer_name") if orders else None), "known": bool(guest or orders),
            "orders_count": len(orders), "favourites": [{"name": n, "quantity": q} for n, q in fav.most_common(5)],
            "orders": [{"id": str(o["_id"]), "order_no": o.get("order_no"), "created_at": o.get("created_at"), "total_paise": o.get("total_paise"),
                        "items": [{"item_id": i.get("item_id"), "variant_id": i.get("variant_id"), "name": i.get("name"), "quantity": i.get("quantity"),
                                   "add_on_ids": [str(a.get("id")) for a in i.get("selected_add_ons") or [] if a.get("id")]}
                                  for i in o.get("items") or []]} for o in orders[:10]],
            "addresses": [{"id": str(a["_id"]), "label": a.get("label"), "address": a["address"], "landmark": a.get("landmark") or ""} for a in addresses]}


async def save_address(db, cafe_id: str, raw_phone: str, label: str, address: str, landmark: str, consent: bool) -> Dict[str, Any]:
    if not consent:
        raise DeliveryError(400, "Ask the guest first: addresses are saved only with their OK")
    phone = clean_phone(raw_phone)
    if not phone:
        raise DeliveryError(400, "Enter a 10-digit mobile number")
    if await db.customer_addresses.count_documents({"cafe_id": cafe_id, "phone": phone}) >= 5:
        raise DeliveryError(400, "Up to 5 addresses per guest: remove one first")
    now = utcnow()
    doc = {"cafe_id": cafe_id, "phone": phone, "label": label.strip()[:30] or "Home", "address": address.strip()[:300],
           "landmark": landmark.strip()[:120], "consent_at": now, "created_at": now}
    res = await db.customer_addresses.insert_one(doc)
    return {"id": str(res.inserted_id), **{k: doc[k] for k in ("label", "address", "landmark")}}


# --------------------------------------------------------------------------- riders

async def add_rider(db, cafe_id: str, name: str, phone: str) -> Dict[str, Any]:
    token = secrets.token_urlsafe(24)
    doc = {"cafe_id": cafe_id, "name": name.strip()[:60], "phone": clean_phone(phone), "active": True, "token_hash": _hash(token), "created_at": utcnow()}
    res = await db.riders.insert_one(doc)
    return {"id": str(res.inserted_id), "name": doc["name"], "phone": doc["phone"], "active": True, "token": token}


async def rider_by_token(db, token: str) -> Dict[str, Any]:
    rider = await db.riders.find_one({"token_hash": _hash(token), "active": True})
    if not rider:
        raise DeliveryError(404, "This rider link isn't valid any more")
    return rider


async def assign(db, cafe_id: str, order_id: str, rider_id: str) -> Dict[str, Any]:
    rider = await db.riders.find_one({"_id": _oid(rider_id), "cafe_id": cafe_id, "active": True})
    if not rider:
        raise DeliveryError(404, "Rider not found")
    order = await db.orders.find_one_and_update(
        {"_id": _oid(order_id), "cafe_id": cafe_id, "order_status": {"$in": ["new", "preparing", "ready"]}},
        {"$set": {"delivery.rider_id": str(rider["_id"]), "delivery.rider_name": rider["name"], "delivery.assigned_at": utcnow(), "updated_at": utcnow()}},
        return_document=True)
    if not order:
        raise DeliveryError(409, "Only open orders can be given to a rider")
    return order


def rider_view(o: Dict[str, Any]) -> Dict[str, Any]:
    d = o.get("delivery") or {}
    cod = o.get("payment_status") not in ("paid", "verified")
    return {"id": str(o["_id"]), "token_no": o.get("token_no"), "customer_name": o.get("customer_name"),
            "phone": o.get("customer_phone"), "address": d.get("address"), "landmark": d.get("landmark"),
            "items": [f"{i.get('quantity')} × {i.get('name')}" for i in o.get("items") or []], "status": o.get("order_status"),
            "collect_paise": int(o.get("total_paise") or 0) if cod else 0, "picked_at": d.get("picked_at"), "delivered_at": d.get("delivered_at")}


async def rider_orders(db, rider: Dict[str, Any]) -> List[Dict[str, Any]]:
    rows = await db.orders.find({"cafe_id": rider["cafe_id"], "delivery.rider_id": str(rider["_id"]),
                                 "order_status": {"$in": ["new", "preparing", "ready", "served"]}}).sort("created_at", 1).to_list(50)
    return [rider_view(o) for o in rows]


async def rider_step(db, rider: Dict[str, Any], order_id: str, step: str, code: Optional[str] = None) -> Dict[str, Any]:
    """picked_up (order must be ready) → delivered (COD: the guest's last 4 digits, and the cash is recorded)."""
    from app.modules.hub import inbox

    order = await db.orders.find_one({"_id": _oid(order_id), "cafe_id": rider["cafe_id"], "delivery.rider_id": str(rider["_id"])})
    if not order:
        raise DeliveryError(404, "Not one of your orders")
    actor = {"type": "rider", "id": str(rider["_id"]), "name": rider["name"]}
    if step == "picked_up":
        if order["order_status"] != "ready":
            raise DeliveryError(409, "It isn't ready yet")
        await inbox._transition(db, rider["cafe_id"], order_id, "served", actor, f"Picked up by {rider['name']}")
        await db.orders.update_one({"_id": order["_id"]}, {"$set": {"delivery.picked_at": utcnow()}})
    elif step == "delivered":
        if order["order_status"] != "served":
            raise DeliveryError(409, "Mark it picked up first")
        cod = order.get("payment_status") not in ("paid", "verified")
        if cod and (code or "") != (order.get("customer_phone") or "")[-4:]:
            raise DeliveryError(400, "Ask the guest for the last 4 digits of their mobile")
        await inbox._transition(db, rider["cafe_id"], order_id, "completed", actor, f"Delivered by {rider['name']}")
        sets = {"delivery.delivered_at": utcnow()}
        if cod:
            sets["delivery.cash_collected_paise"] = int(order.get("total_paise") or 0)
        await db.orders.update_one({"_id": order["_id"]}, {"$set": sets})
    else:
        raise DeliveryError(400, "Unknown step")
    return rider_view(await db.orders.find_one({"_id": order["_id"]}))


# --------------------------------------------------------------------------- third-party delivery (mock)

class MockDelivery:
    """quote / book / track / cancel. Real partners: TODO(verify) every field once access is given."""

    async def call(self, action: str, order: Dict[str, Any], data: Dict[str, Any]) -> Dict[str, Any]:
        if data.get("fail"):
            raise ConnectionError("Delivery partner not answering (mock)")
        if action == "book":
            return {"booking_id": f"DLV-{str(order['_id'])[-6:].upper()}", "status": "booked", "quote_paise": 4_500, "eta_minutes": 25}
        if action == "cancel":
            return {"status": "cancelled"}
        return {"status": "booked"}


PARTNERS = {"mock_delivery": MockDelivery()}


async def book_partner(db, cafe_id: str, order_id: str, provider: str, fail: bool = False) -> str:
    if provider not in PARTNERS:
        raise DeliveryError(400, "Unknown delivery partner")
    order = await db.orders.find_one({"_id": _oid(order_id), "cafe_id": cafe_id})
    if not order:
        raise DeliveryError(404, "Order not found")
    return await jobs.enqueue(db, f"hub.delivery.{provider}", {"order_id": order_id, "action": "book", "fail": fail}, cafe_id=cafe_id,
                              dedupe_key=f"hub-delivery:{order_id}:{provider}:book")


async def _delivery_job(db, job: Dict[str, Any]) -> None:
    provider = job["type"].rsplit(".", 1)[1]
    p = job["payload"]
    order = await db.orders.find_one({"_id": _oid(p["order_id"])})
    if not order:
        raise jobs.PermanentError("Order gone")
    result = await PARTNERS[provider].call(p["action"], order, {"fail": p.get("fail")})
    await db.orders.update_one({"_id": order["_id"]}, {"$set": {"delivery.partner": {"provider": provider, **result, "at": utcnow()}}})


def register_jobs() -> None:
    for provider in PARTNERS:
        jobs.register(f"hub.delivery.{provider}", _delivery_job, max_attempts=6, timeout_seconds=20.0, provider=f"delivery:{provider}")


register_jobs()
