"""
"Your order is ready" on WhatsApp (add-on 3): when a pickup order (parcel, phone, kiosk, website) is marked ready and
the guest left a mobile number, one WhatsApp message with their token. Push alerts to guests who subscribed already
exist (push/guest.py). Off until the owner switches it on (each message costs); platform orders are left to the
platform. Sent through the job queue: retried, once per order (dedupe key), dead-lettered if WhatsApp keeps failing.
"""
from typing import Any, Dict

from bson import ObjectId

from app.core import jobs
from app.logging import logger

PICKUP = ("takeaway", "phone")


def _oid(value):
    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


async def enabled(db, cafe_id: str) -> bool:
    cafe = await db.cafes.find_one({"_id": _oid(cafe_id)}, {"order_ready_whatsapp": 1})
    return bool((cafe or {}).get("order_ready_whatsapp"))


async def queue_if_due(db, cafe_id: str, order_id: str) -> bool:
    if not await enabled(db, cafe_id):
        return False
    order = await db.orders.find_one({"_id": _oid(order_id), "cafe_id": cafe_id},
                                     {"order_type": 1, "customer_phone": 1, "channel": 1, "order_status": 1})
    if not order or order.get("order_type") not in PICKUP or (order.get("channel") or {}).get("key") or not order.get("customer_phone"):
        return False
    await jobs.enqueue(db, "notify.order_ready_whatsapp", {"order_id": str(order["_id"])}, cafe_id=cafe_id,
                       dedupe_key=f"order-ready-wa:{order['_id']}")
    return True


async def _send(db, job: Dict[str, Any]) -> None:
    from app.config import settings
    from app.modules.briefs.whatsapp import send_template

    order = await db.orders.find_one({"_id": _oid(job["payload"]["order_id"])})
    if not order or order.get("order_status") not in ("ready", "served", "completed"):
        return  # cancelled meanwhile: nothing to say
    if not settings.whatsapp_configured:
        return
    cafe = await db.cafes.find_one({"_id": _oid(order["cafe_id"])}, {"name": 1})
    token = f"#{order['token_no']}" if order.get("token_no") else order.get("order_no") or ""
    ok, why = await send_template(f"91{order['customer_phone'][-10:]}", [(cafe or {}).get("name") or "The restaurant", token],
                                  settings.WHATSAPP_ORDER_READY_TEMPLATE)
    if not ok:
        raise RuntimeError(f"WhatsApp: {why}")


jobs.register("notify.order_ready_whatsapp", _send, max_attempts=5, timeout_seconds=20.0, provider="whatsapp")


def on_domain_event(event):
    """EventBus subscriber: an order reached "ready"."""
    data = event.data or {}
    if event.event_type != "order.status_changed" or data.get("to_status") != "ready" or not data.get("order_id"):
        return None
    from app.database import get_database

    async def run():
        try:
            await queue_if_due(get_database(), event.cafe_id, str(data["order_id"]))
        except Exception as exc:
            logger.warning(f"Order-ready WhatsApp for {data.get('order_id')} not queued: {exc}")

    return run()
