from fastapi import APIRouter, Depends, HTTPException, status

from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.cafes.repository import CafeRepository
from app.modules.orders.models import OrderResponse
from app.modules.platform.service import audit
from app.modules.pos.service import StaffOrderCreate, StaffOrderQuote, create_staff_order, event_data, price_ticket
from app.modules.realtime import outbox

router = APIRouter(prefix="/v1/pos", tags=["POS"])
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
