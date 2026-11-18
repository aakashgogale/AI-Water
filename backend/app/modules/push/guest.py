"""
Guest order alerts (Web Push): "Your order is being prepared" and "Your order is ready", on the guest's phone
even when the menu is closed or the screen is locked.

The guest taps "Notify me" on their order tracker; the browser's push subscription is tied to that one order
(proved by its tracking token) and is forgotten a few hours later. Nothing else is ever sent to it: no
marketing, no other orders. Same keys and sending as the staff alerts (push.service).
"""
from datetime import timedelta
from typing import Any, Dict, Optional
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from app.database import get_database
from app.logging import logger
from app.modules.push import service
from app.ratelimit import public_write_rate_limit
from app.timeutil import utcnow

COLLECTION = "guest_push_subscriptions"
KEEP_FOR = timedelta(hours=6)
MAX_DEVICES_PER_ORDER = 5
ALERT_STATUSES = ("preparing", "ready")

router = APIRouter(prefix="/v1/public", tags=["Guest order alerts"])


class Keys(BaseModel):
    p256dh: str = Field(min_length=20, max_length=200)
    auth: str = Field(min_length=8, max_length=64)


class GuestSubscribe(BaseModel):
    token: str = Field(min_length=8, max_length=64)
    endpoint: str = Field(min_length=20, max_length=1000)
    keys: Keys


class GuestUnsubscribe(BaseModel):
    token: str = Field(min_length=8, max_length=64)
    endpoint: str = Field(min_length=20, max_length=1000)


async def _order(db, order_id: str, token: str) -> Dict[str, Any]:
    from app.modules.orders.router import _load_public_order

    return await _load_public_order(db, order_id, token)


@router.get("/push/config")
async def guest_push_config(db=Depends(get_database)):
    """The public key a guest's browser needs to subscribe."""
    _, public_key = await service.vapid_keys(db)
    return {"public_key": public_key}


@router.post("/orders/{order_id}/alerts", dependencies=[Depends(public_write_rate_limit)])
async def subscribe_order_alerts(order_id: str, data: GuestSubscribe, db=Depends(get_database)):
    order = await _order(db, order_id, data.token)
    if not service.allowed_endpoint(data.endpoint):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This browser's notification service is not supported.")
    now = utcnow()
    if await db[COLLECTION].count_documents({"order_id": order_id}) >= MAX_DEVICES_PER_ORDER:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Alerts are already on for this order.")
    await db[COLLECTION].update_one(
        {"order_id": order_id, "endpoint": data.endpoint},
        {"$set": {"keys": data.keys.model_dump(), "cafe_id": order.get("cafe_id"), "expires_at": now + KEEP_FOR, "updated_at": now},
         "$setOnInsert": {"created_at": now, "sent": []}},
        upsert=True,
    )
    return {"ok": True, "status": order.get("order_status")}


@router.post("/orders/{order_id}/alerts/off")
async def unsubscribe_order_alerts(order_id: str, data: GuestUnsubscribe, db=Depends(get_database)):
    await _order(db, order_id, data.token)
    await db[COLLECTION].delete_many({"order_id": order_id, "endpoint": data.endpoint})
    return {"ok": True}


def message_for_guest(order: Dict[str, Any], status_name: str, cafe_name: Optional[str]) -> Optional[Dict[str, Any]]:
    place = cafe_name or "The restaurant"
    order_no = order.get("order_no") or ""
    url = "/user/orders"
    if status_name == "preparing":
        minutes = (order.get("prep_estimate") or {}).get("minutes")
        return {
            "title": "Your order is being prepared",
            "body": f"{place} has started on order {order_no}" + (f" · ready in about {minutes} min" if minutes else ""),
            "url": url, "tag": f"guest-order-{order['_id']}", "urgent": False,
        }
    if status_name == "ready":
        table = order.get("table_number")
        return {
            "title": "Your order is ready!",
            "body": f"Order {order_no} at {place}" + (f" · coming to Table {table}" if table else " · please collect it"),
            "url": url, "tag": f"guest-order-{order['_id']}", "urgent": True,
        }
    return None


async def notify_guest(db, cafe_id: str, data: Dict[str, Any]) -> Optional[Dict[str, int]]:
    """Called when an order changes stage: alerts the guest's phones once per stage."""
    status_name = data.get("order_status")
    order_id = str(data.get("order_id") or "")
    if status_name not in ALERT_STATUSES or not order_id:
        return None

    async def build(order, cafe_name):
        return message_for_guest(order, status_name, cafe_name)

    return await _send_once(db, cafe_id, order_id, status_name, build)


async def notify_guest_change(db, cafe_id: str, order_id: str, key: str, message: Dict[str, str]) -> Optional[Dict[str, int]]:
    """
    Tells the guest about a change staff made to their order (a dish not available, a refund), once per `key`.
    `message` is {title, body}; it is urgent, since it may change what the guest wants to do.
    """
    async def build(order, cafe_name):
        return {**message, "url": "/user/orders", "tag": f"guest-order-{order['_id']}-change", "urgent": True}

    return await _send_once(db, cafe_id, order_id, key, build)


async def _send_once(db, cafe_id: str, order_id: str, key: str, build) -> Optional[Dict[str, int]]:
    """Sends `build(order, cafe name)` to the order's subscribed phones that have not had `key` yet."""
    try:
        subs = await db[COLLECTION].find({"order_id": order_id, "sent": {"$ne": key}, "expires_at": {"$gt": utcnow()}}).to_list(length=MAX_DEVICES_PER_ORDER)
        if not subs:
            return None
        order = await db.orders.find_one({"_id": ObjectId(order_id)}) if ObjectId.is_valid(order_id) else None
        if not order or order.get("cafe_id") != cafe_id:
            return None
        cafe = await db.cafes.find_one({"_id": ObjectId(cafe_id)}, {"name": 1}) if ObjectId.is_valid(cafe_id) else None
        note = await build(order, (cafe or {}).get("name"))
        if not note:
            return None
        await db[COLLECTION].update_many({"_id": {"$in": [s["_id"] for s in subs]}}, {"$addToSet": {"sent": key}})
        return await service.send_to(db, subs, note, collection=COLLECTION)
    except Exception as exc:  # an alert must never break the request that changed the order
        logger.warning(f"Guest alert for order {order_id} failed: {exc}")
        return None
