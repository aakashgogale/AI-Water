from typing import List, Literal, Optional

from bson import ObjectId

from fastapi import APIRouter, Depends, Query, Response, status
from pydantic import BaseModel, Field

from app.modules.platform.entitlements import gate
from app.database import get_database
from app.modules.admin.scope import require_cafe_scope
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.cafes.public import resolve_public_cafe
from app.modules.cafes.repository import CafeRepository
from app.modules.growth.dishes import dish_insights, record_dish_events
from app.modules.growth.service import growth_summary, record_event
from app.modules.platform.service import audit
from app.ratelimit import public_events_rate_limit
from app.timeutil import utcnow

router = APIRouter(prefix="/v1", tags=["Growth"])


class BaselineUpdate(BaseModel):
    """What the restaurant took in a month before using HelloTable, as the owner remembers it."""
    monthly_sales_rupees: float = Field(ge=0, le=100_000_000)
    monthly_orders: int = Field(ge=0, le=10_000_000)


class DinerEvent(BaseModel):
    cafe_slug: str = Field(min_length=1, max_length=80)
    type: Literal["scan", "menu_view", "add_to_cart"]
    # A random id the diner app keeps on the phone; nothing personal.
    visitor_id: str = Field(pattern=r"^[A-Za-z0-9_-]{8,64}$")
    table_number: Optional[str] = Field(default=None, max_length=10)


class DishEvents(BaseModel):
    """Dishes one guest had on screen, and dishes they added to the cart, since the last report."""
    cafe_slug: str = Field(min_length=1, max_length=80)
    visitor_id: str = Field(pattern=r"^[A-Za-z0-9_-]{8,64}$")
    views: List[str] = Field(default_factory=list, max_length=120)
    adds: List[str] = Field(default_factory=list, max_length=60)


@router.get("/growth")
async def get_growth(
    months: int = Query(6, ge=2, le=24),
    cafe_id: Optional[str] = Query(None, description="Platform admins: the cafe to look at"),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """Sales and growth since the restaurant started HelloTable, against its own figures from before."""
    await gate(db, current_user, "advanced_analytics", "Growth")
    return await growth_summary(db, require_cafe_scope(current_user, cafe_id), months)


@router.put("/growth/baseline")
async def set_baseline(
    data: BaselineUpdate,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)),
    db=Depends(get_database),
):
    baseline = {
        "monthly_sales_paise": round(data.monthly_sales_rupees * 100),
        "monthly_orders": data.monthly_orders,
        "recorded_at": utcnow(),
        "recorded_by": current_user.email,
    }
    await CafeRepository(db).update(current_user.cafe_id, {"growth_baseline": baseline})
    await audit(db, current_user, "cafe.growth_baseline", "cafe", current_user.cafe_id,
                {"monthly_sales_paise": baseline["monthly_sales_paise"], "monthly_orders": data.monthly_orders})
    return {"baseline": baseline}


@router.delete("/growth/baseline", status_code=status.HTTP_204_NO_CONTENT)
async def clear_baseline(
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)),
    db=Depends(get_database),
):
    cid = current_user.cafe_id
    await db.cafes.update_one({"_id": ObjectId(cid) if ObjectId.is_valid(cid) else cid}, {"$unset": {"growth_baseline": ""}})
    await audit(db, current_user, "cafe.growth_baseline_cleared", "cafe", current_user.cafe_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/public/events", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(public_events_rate_limit)])
async def track_diner_event(data: DinerEvent, db=Depends(get_database)):
    """The diner app reports a step of a visit (link opened, menu browsed, dish added) for the Growth funnel."""
    cafe = await resolve_public_cafe(db, data.cafe_slug)
    await record_event(db, str(cafe["_id"]), data.type, data.visitor_id, (data.table_number or "").strip() or None)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/growth/dishes")
async def get_dish_insights(
    days: int = Query(30, ge=7, le=90),
    cafe_id: Optional[str] = Query(None, description="Platform admins: the cafe to look at"),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """Every dish from seen to ordered to ordered again, with a verdict and what to do about it."""
    await gate(db, current_user, "advanced_analytics", "Dish insights")
    return await dish_insights(db, require_cafe_scope(current_user, cafe_id), days)


@router.post("/public/dish-events", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(public_events_rate_limit)])
async def track_dish_events(data: DishEvents, db=Depends(get_database)):
    """The diner app reports, in batches, which dish cards a guest looked at and which they added."""
    cafe = await resolve_public_cafe(db, data.cafe_slug)
    await record_dish_events(db, str(cafe["_id"]), data.visitor_id, data.views, data.adds)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
