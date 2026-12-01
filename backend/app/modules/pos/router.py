from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.cafes.repository import CafeRepository
from app.modules.orders.models import OrderResponse
from app.modules.platform.service import audit
from app.modules.pos.service import StaffOrderCreate, StaffOrderQuote, create_staff_order, event_data, price_ticket
from app.modules.realtime import outbox
from app.modules.realtime.event_bus import EventBus

router = APIRouter(prefix="/v1/pos", tags=["POS"])


async def check_captain_table(db, user: StaffUserResponse, table_number) -> None:
    """A captain-only login may order only for a table, and only one of the tables the owner gave them."""
    from app.modules.auth_tenancy.permissions import captain_only

    if user.role != UserRole.STAFF or not captain_only(user.permissions):
        return
    if not table_number:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Captains take orders for a table.")
    me = await db.staff_users.find_one({"cafe_id": user.cafe_id, "email": user.email}, {"assigned_tables": 1}) or {}
    tables = [str(t) for t in me.get("assigned_tables") or []]
    if tables and str(table_number).strip() not in tables:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Table {table_number} is not one of your tables.")
STAFF = require_roles(UserRole.OWNER, UserRole.STAFF)


async def _cafe(db, cafe_id: str):
    cafe = await CafeRepository(db).get_by_id(cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")
    return cafe


@router.post("/quote")
async def quote(data: StaffOrderQuote, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Live price of the ticket being built: lines, deal, GST, service charge and total. Nothing is saved."""
    return await price_ticket(db, await _cafe(db, current_user.cafe_id), data, strict=False)


@router.post("/orders", response_model=OrderResponse)
async def place_order(data: StaffOrderCreate, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """A parcel, phone, walk-in or waiter-taken order. It goes straight to the kitchen (Preparing)."""
    cafe = await _cafe(db, current_user.cafe_id)
    await check_captain_table(db, current_user, data.table_number if data.order_type == "dine_in" else None)
    already = data.idempotency_key and await db.orders.find_one(
        {"cafe_id": current_user.cafe_id, "idempotency_key": data.idempotency_key, "source": "staff"}, {"_id": 1}
    )
    doc = await create_staff_order(db, cafe, data, {"id": current_user.id, "name": current_user.name or current_user.email})
    entry = outbox.entry_of(doc, "order.created")
    if not already and outbox.should_publish(entry):
        await outbox.dispatch(db, current_user.cafe_id, doc["_id"], entry, event_type="order.created", data=event_data(doc))
    if not already:
        await audit(db, current_user, "order.staff_created", "order", str(doc["_id"]), {
            "order_type": doc.get("order_type"), "total_paise": doc.get("total_paise"), "paid": doc.get("payment_status") == "paid",
        })
    doc["id"] = str(doc["_id"])
    return OrderResponse(**doc)


class ManualDiscountIn(BaseModel):
    kind: Literal["percent", "amount"]
    value: int = Field(ge=0, le=100_000_000)  # basis points (1000 = 10%) or paise
    reason: str = Field(min_length=3, max_length=120)


@router.post("/orders/{order_id}/discount", response_model=OrderResponse)
async def manual_discount(order_id: str, data: ManualDiscountIn, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """A discount on an unpaid order with a reason (Discounts right; staff up to 20%). Value 0 removes it."""
    from app.modules.bills.service import BillService
    from app.modules.cafes.repository import CafeRepository
    from app.modules.orders import discount
    from app.modules.orders.repository import OrderRepository

    actor = {"id": current_user.id, "name": current_user.name or current_user.email}
    try:
        updated = await discount.apply(db, current_user.cafe_id, order_id, kind=data.kind, value=data.value, reason=data.reason.strip(),
                                       actor=actor, is_owner=current_user.role == UserRole.OWNER)
    except discount.DiscountError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail)
    try:
        await BillService(db=db, order_repo=OrderRepository(db), cafe_repo=CafeRepository(db)).refresh_bill(current_user.cafe_id, order_id)
    except Exception:  # a printed bill is re-made the next time it opens
        pass
    await EventBus(db).publish(cafe_id=current_user.cafe_id, event_type="order.updated", data=event_data(updated))
    await audit(db, current_user, "order.manual_discount", "order", order_id,
                {"kind": data.kind, "value": data.value, "paise": (updated.get("manual_discount") or {}).get("paise", 0),
                 "reason": data.reason, "total_paise": updated.get("total_paise")})
    updated["id"] = str(updated["_id"])
    return OrderResponse(**updated)


@router.get("/pairs")
async def often_ordered_with(ids: str, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Upsell hint for the ticket: the dishes most often ordered with these in the last 30 days (up to 3, available)."""
    from collections import Counter
    from datetime import timedelta

    from bson import ObjectId

    from app.timeutil import utcnow

    wanted = [i for i in ids.split(",") if i][:20]
    if not wanted:
        return []
    counts: Counter = Counter()
    async for o in db.orders.find({"cafe_id": current_user.cafe_id, "created_at": {"$gte": utcnow() - timedelta(days=30)},
                                   "items.item_id": {"$in": wanted}, "order_status": {"$nin": ["cancelled", "expired"]}},
                                  {"items.item_id": 1}).sort("created_at", -1).limit(2000):
        for item_id in {str(i.get("item_id")) for i in o.get("items") or []}:
            if item_id not in wanted:
                counts[item_id] += 1
    ids_top = [i for i, _ in counts.most_common(10) if ObjectId.is_valid(i)]
    items = {str(m["_id"]): m async for m in db.menu_items.find({"_id": {"$in": [ObjectId(i) for i in ids_top]}, "cafe_id": current_user.cafe_id,
                                                                 "is_available": {"$ne": False}}, {"name": 1, "price_paise": 1})}
    return [{"id": i, "name": items[i]["name"], "price_paise": items[i].get("price_paise"), "orders_together": counts[i]}
            for i in ids_top if i in items][:3]
