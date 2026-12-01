from typing import List, Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.database import get_database
from app.modules.auth_tenancy.dependencies import get_customer_session, require_roles
from app.modules.auth_tenancy.models import CustomerSessionInfo, StaffUserResponse, UserRole
from app.modules.bills.share import build_bill_share
from app.modules.cafes.repository import CafeRepository
from app.modules.floor import service
from app.modules.platform.service import audit
from app.modules.realtime.event_bus import EventBus
from app.modules.realtime import outbox
from app.ratelimit import public_write_rate_limit

router = APIRouter(prefix="/v1/floor", tags=["Floor"])
public_router = APIRouter(prefix="/v1/public", tags=["Table bill"])
STAFF = require_roles(UserRole.OWNER, UserRole.STAFF)


def _actor(user: StaffUserResponse):
    return {"id": user.id, "name": user.name or user.email}


@router.get("/tables/{number}/bill")
async def get_table_bill(number: str, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Everything the table has ordered and not finished, as one bill, with each dish's share."""
    return await service.table_bill(db, current_user.cafe_id, number)


@router.get("/tables/{number}/bill/share")
async def share_table_bill(number: str, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """The table's open bill as a WhatsApp message (and the guest's number), for the WhatsApp button."""
    table = await service.get_table(db, current_user.cafe_id, number)
    orders = await service.open_orders(db, current_user.cafe_id, number)
    if not orders:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Table {table['number']} has no open orders to bill.")
    cafe = await CafeRepository(db).get_by_id(current_user.cafe_id)
    return await build_bill_share(db, cafe or {}, orders, str(table["number"]))


@router.get("/orders/{order_id}/bill/share")
async def share_order_bill(order_id: str, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """One order's bill as a WhatsApp message (and the guest's number)."""
    order = await db.orders.find_one({"_id": ObjectId(order_id), "cafe_id": current_user.cafe_id}) if ObjectId.is_valid(order_id) else None
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    if order.get("order_status") in ("cancelled", "expired"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="No bill is available for a cancelled or expired order")
    cafe = await CafeRepository(db).get_by_id(current_user.cafe_id)
    at_table = order.get("order_type") not in ("takeaway", "phone")
    return await build_bill_share(db, cafe or {}, [order], str(order.get("table_number") or "") if at_table else None)


class MoveRequest(BaseModel):
    from_table: str = Field(min_length=1, max_length=10)
    to_table: str = Field(min_length=1, max_length=10)
    merge: bool = False


@router.post("/move")
async def move_or_merge(data: MoveRequest, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Guests changed tables (move), or two groups now share one bill (merge)."""
    result = await service.move_table(db, current_user.cafe_id, data.from_table, data.to_table, merge=data.merge, actor=_actor(current_user))
    await audit(db, current_user, "table.merged" if result["merged"] else "table.moved", "table", data.from_table, result)
    await EventBus(db).publish(cafe_id=current_user.cafe_id, event_type="table.moved", data=result)
    return result


class TablePayment(BaseModel):
    method: Literal["cash", "manual_upi", "card"]
    amount_paise: int = Field(gt=0, le=100_000_000)
    utr: Optional[str] = Field(default=None, max_length=30)
    label: Optional[str] = Field(default=None, max_length=40)  # "Ravi", "Guest 2"


class SettleRequest(BaseModel):
    payments: List[TablePayment] = Field(min_length=1, max_length=20)


@router.post("/tables/{number}/settle")
async def settle(number: str, data: SettleRequest, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Pays everything due at the table: one payment, or the bill split between guests and methods."""
    from app.modules.pos.router import check_captain_table

    await check_captain_table(db, current_user, number)
    result = await service.settle_table(db, current_user.cafe_id, number, [p.model_dump() for p in data.payments], _actor(current_user))
    for order in result["settled"]:
        await outbox.dispatch(db, current_user.cafe_id, order["_id"], result["outbox"].get(str(order["_id"])),
                              event_type="payment.approved", data={
            "order_id": str(order["_id"]), "session_id": order.get("session_id"),
            "order_status": order.get("order_status"), "payment_status": order.get("payment_status"),
        })
    await audit(db, current_user, "table.settled", "table", number, {"paid_paise": result["paid_paise"], "payments": len(data.payments)})
    return await service.table_bill(db, current_user.cafe_id, number)


@router.post("/tables/{number}/clear")
async def clear(number: str, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Guests have left: closes the paid, served orders so the table shows Free."""
    result = await service.clear_table(db, current_user.cafe_id, number, _actor(current_user))
    bus = EventBus(db)
    for order in result["closed"]:
        await bus.publish(cafe_id=current_user.cafe_id, event_type="order.status_changed", data={
            "order_id": str(order["_id"]), "session_id": order.get("session_id"), "order_status": "completed", "to_status": "completed",
        })
    await audit(db, current_user, "table.cleared", "table", number, {"orders": len(result["closed"])})
    return {"orders_closed": len(result["closed"]), "calls_resolved": result["calls_resolved"]}


# ----------------------------------------------------------------------------- guests: one running bill per visit

async def _session_cafe(db, session: CustomerSessionInfo):
    cafe = await CafeRepository(db).get_by_id(session.cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Restaurant not found")
    return cafe


class GuestBillRequest(BaseModel):
    method: Literal["counter", "cash", "card", "upi"] = "counter"
    utr: Optional[str] = Field(default=None, max_length=30)


@public_router.get("/table-bill")
async def get_guest_table_bill(session: CustomerSessionInfo = Depends(get_customer_session), db=Depends(get_database)):
    """Everything ordered at the guest's table this visit, from every phone, as one bill: paid, and left to pay."""
    return await service.guest_table_bill(db, await _session_cafe(db, session), session)


@public_router.post("/table-bill/request", dependencies=[Depends(public_write_rate_limit)])
async def request_guest_table_bill(
    data: GuestBillRequest,
    session: CustomerSessionInfo = Depends(get_customer_session),
    db=Depends(get_database),
):
    """'Ask for the bill': staff get the table's total and how the guest will pay (with the UPI reference if paid)."""
    return await service.request_table_bill(db, await _session_cafe(db, session), session, data.method, data.utr)
