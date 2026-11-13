from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, model_validator

from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.menu.serializers import normalize_item
from app.modules.menu.stock import DEFAULT_LOW_AT, apply_daily_restock, is_low, is_sold_out, set_stock, stock_left
from app.modules.platform.service import audit

router = APIRouter(prefix="/v1/stock", tags=["Stock"])
# Staff restock during service (the kitchen just made 10 more); owners configure tracking in the dish editor.
STAFF = require_roles(UserRole.OWNER, UserRole.STAFF)


def _row(item):
    item = normalize_item(item)
    left = stock_left(item)
    return {
        "id": item["id"],
        "name": item.get("name"),
        "category": item.get("category"),
        "image_url": item.get("image_url"),
        "is_available": item.get("is_available", True),
        "track_stock": bool(item.get("track_stock")),
        "stock": left,
        "stock_low_at": int(item.get("stock_low_at") or DEFAULT_LOW_AT),
        "stock_daily": item.get("stock_daily"),
        "state": "sold_out" if is_sold_out(item) else "low" if is_low(item) else "ok" if left is not None else "untracked",
    }


@router.get("")
async def list_stock(current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Every dish with its count; tracked dishes first (sold out, then low), the rest after."""
    await apply_daily_restock(db, current_user.cafe_id)
    docs = await db.menu_items.find({"cafe_id": current_user.cafe_id, "status": {"$ne": "rejected"}}).to_list(length=1000)
    rows = [_row(d) for d in docs]
    order = {"sold_out": 0, "low": 1, "ok": 2, "untracked": 3}
    rows.sort(key=lambda r: (order[r["state"]], (r["category"] or "").lower(), (r["name"] or "").lower()))
    return rows


class StockChange(BaseModel):
    set: Optional[int] = Field(default=None, ge=0, le=100_000)
    add: Optional[int] = Field(default=None, ge=-100_000, le=100_000)

    @model_validator(mode="after")
    def _one(self) -> "StockChange":
        if (self.set is None) == (self.add is None):
            raise ValueError("Send either set or add")
        return self


@router.post("/{item_id}")
async def change_stock(item_id: str, data: StockChange, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Restock or correct one dish (turns tracking on if it was off)."""
    after = await set_stock(db, current_user.cafe_id, item_id, value=data.set, add=data.add)
    if not after:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Menu item not found")
    await audit(db, current_user, "menu.stock", "menu_item", item_id, {"set": data.set, "add": data.add, "now": stock_left(after)})
    return _row(after)
