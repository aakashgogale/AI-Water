from typing import List, Literal, Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.floor import service
from app.modules.platform.service import audit
from app.modules.realtime.event_bus import EventBus

router = APIRouter(prefix="/v1/floor", tags=["Floor"])
STAFF = require_roles(UserRole.OWNER, UserRole.STAFF)


def _actor(user: StaffUserResponse):
    return {"id": user.id, "name": user.name or user.email}


@router.get("/tables/{number}/bill")
async def get_table_bill(number: str, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Everything the table has ordered and not finished, as one bill, with each dish's share."""
    return await service.table_bill(db, current_user.cafe_id, number)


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
    result = await service.settle_table(db, current_user.cafe_id, number, [p.model_dump() for p in data.payments], _actor(current_user))
    bus = EventBus(db)
    for order in result["settled"]:
        await bus.publish(cafe_id=current_user.cafe_id, event_type="payment.approved", data={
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
