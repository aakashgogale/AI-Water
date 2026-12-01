import asyncio
from datetime import timedelta
from typing import Dict
from app.logging import logger
from app.modules.orders.models import OrderStatus
from app.modules.orders.repository import OrderRepository
from app.modules.platform.service import get_platform_settings, oid
from app.modules.realtime import outbox
from app.timeutil import as_utc, utcnow

SWEEP_INTERVAL_SECONDS = 60
# An order whose online checkout was opened this recently is not expired yet: the guest may be paying in their
# UPI app right now, and expiring it would leave the money taken with the order closed.
CHECKOUT_GRACE = timedelta(minutes=10)


async def expire_unpaid_orders(db) -> int:
    """
    Expires orders that stayed unpaid longer than the cafe's (or platform default) limit.
    Each expiry is an atomic compare-and-set, so concurrent workers or a staff click can never
    double-process an order. Returns the number of orders expired.
    """
    repo = OrderRepository(db)
    now = utcnow()
    platform_default = int((await get_platform_settings(db))["auto_expire_unpaid_mins"])

    candidates = await repo.find_expirable_unpaid(older_than=now - timedelta(minutes=1))
    if not candidates:
        return 0

    cafe_ids = list({c["cafe_id"] for c in candidates})
    cafes = await db.cafes.find(
        {"_id": {"$in": [oid(c) for c in cafe_ids]}}, {"auto_expire_unpaid_minutes": 1}
    ).to_list(length=len(cafe_ids))
    limits: Dict[str, int] = {
        str(c["_id"]): int(c.get("auto_expire_unpaid_minutes") or platform_default) for c in cafes
    }

    expired = 0
    for order in candidates:
        limit = limits.get(order["cafe_id"], platform_default)
        created = as_utc(order["created_at"])
        if created is None or created > now - timedelta(minutes=limit):
            continue
        paying = await db.gateway_payments.find_one(
            {"order_id": str(order["_id"]), "status": "created", "$or": [
                {"opened_at": {"$gte": now - CHECKOUT_GRACE}}, {"created_at": {"$gte": now - CHECKOUT_GRACE}}]},
            {"_id": 1})
        if paying:
            continue
        entry = outbox.new_entry("order.status_changed", {"order_id": str(order["_id"]), "to_status": OrderStatus.EXPIRED.value})
        updated = await repo.atomic_transition_order(
            cafe_id=order["cafe_id"],
            order_id=str(order["_id"]),
            allowed_from_statuses=[OrderStatus.AWAITING_PAYMENT],
            to_status=OrderStatus.EXPIRED,
            actor_type="sweeper",
            notes=f"Auto-expired after {limit} minutes without payment",
            outbox_entry=entry,
        )
        if not updated:
            continue
        expired += 1
        await outbox.dispatch(
            db,
            order["cafe_id"],
            order["_id"],
            entry,
            event_type="order.status_changed",
            data={
                "order_id": str(order["_id"]),
                "session_id": updated.get("session_id"),
                "order_status": OrderStatus.EXPIRED.value,
                "to_status": OrderStatus.EXPIRED.value,
            },
        )
    if expired:
        logger.info(f"Sweeper expired {expired} unpaid order(s)")
    return expired


async def run_sweeper(db) -> None:
    while True:
        try:
            await expire_unpaid_orders(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.error(f"Order sweeper iteration failed: {exc}")
        await asyncio.sleep(SWEEP_INTERVAL_SECONDS)
