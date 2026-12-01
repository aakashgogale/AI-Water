"""Station kitchen screens and course firing (M10). See kds/service.py."""
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core import flags
from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.kds import service
from app.modules.platform.entitlements import gate

router = APIRouter(prefix="/v1/kds", tags=["Kitchen stations"])
STAFF = require_roles(UserRole.OWNER, UserRole.STAFF)


def _actor(user: StaffUserResponse):
    return {"id": user.id, "name": user.name or user.email}


async def _stations_on(db, user: StaffUserResponse) -> None:
    if not await flags.flag_on(db, "kds.stations", user.cafe_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Station screens are not switched on for this restaurant")
    await gate(db, user, "kds_stations")


@router.get("/stations")
async def list_stations(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _stations_on(db, user)
    return [{"id": str(s["_id"]), "name": s.get("name")} for s in await service.stations(db, user.cafe_id)]


@router.get("/board")
async def station_board(station_id: str = Query(min_length=1, max_length=40), user: StaffUserResponse = Depends(STAFF),
                        db=Depends(get_database)):
    await _stations_on(db, user)
    return await service.board(db, user.cafe_id, station_id)


class BumpRequest(BaseModel):
    station_id: str = Field(min_length=1, max_length=40)
    status: Literal["preparing", "ready"]


@router.post("/orders/{order_id}/bump")
async def bump(order_id: str, data: BumpRequest, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _stations_on(db, user)
    return await service.bump(db, user.cafe_id, order_id, data.station_id, data.status, _actor(user))


@router.get("/stats")
async def bump_times(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _stations_on(db, user)
    return await service.stats(db, user.cafe_id)


class FireRequest(BaseModel):
    course: Optional[int] = Field(default=None, ge=1, le=5, description="Fire one course; empty fires every held dish")


@router.post("/orders/{order_id}/fire")
async def fire(order_id: str, data: FireRequest, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    if not await flags.flag_on(db, "captain.mode", user.cafe_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Captain mode is not switched on for this restaurant")
    await gate(db, user, "captain_mode")
    from app.modules.pos.router import check_captain_table

    order = await db.orders.find_one({"_id": service._oid(order_id), "cafe_id": user.cafe_id}, {"table_number": 1})
    if order is not None:
        await check_captain_table(db, user, order.get("table_number"))  # a captain fires only at their own tables
    return await service.fire(db, user.cafe_id, order_id, data.course, _actor(user))
