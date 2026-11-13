from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator

from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.push import service

router = APIRouter(prefix="/v1/push", tags=["Phone alerts"])
STAFF = require_roles(UserRole.OWNER, UserRole.STAFF)


@router.get("/config")
async def push_config(current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """The public key the browser needs to subscribe, and the kinds of alert there are."""
    _, public_key = await service.vapid_keys(db)
    return {"public_key": public_key, "kinds": [{"key": k, "label": v} for k, v in service.KINDS.items()], "default_kinds": service.DEFAULT_KINDS}


class Keys(BaseModel):
    p256dh: str = Field(min_length=20, max_length=200)
    auth: str = Field(min_length=8, max_length=64)


class Subscribe(BaseModel):
    endpoint: str = Field(min_length=20, max_length=1000)
    keys: Keys
    kinds: List[str] = Field(default_factory=lambda: list(service.DEFAULT_KINDS), max_length=10)
    device_label: Optional[str] = Field(default=None, max_length=60)

    @field_validator("kinds")
    @classmethod
    def _kinds(cls, value: List[str]) -> List[str]:
        return [k for k in dict.fromkeys(value) if k in service.KINDS]


def _device(doc, me: str):
    return {
        "endpoint": doc["endpoint"], "device_label": doc.get("device_label"), "kinds": doc.get("kinds", []),
        "user_name": doc.get("user_name"), "mine": doc.get("user_id") == me,
        "created_at": doc.get("created_at"), "last_ok_at": doc.get("last_ok_at"),
    }


@router.post("/subscribe")
async def subscribe(data: Subscribe, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Turns alerts on for this phone (or updates which alerts it gets). One record per browser."""
    if not service.allowed_endpoint(data.endpoint):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This browser's push service is not supported.")
    now = datetime.now(timezone.utc)
    await db.push_subscriptions.update_one(
        {"endpoint": data.endpoint},
        {
            "$set": {
                "cafe_id": current_user.cafe_id, "user_id": current_user.id, "user_name": current_user.name or current_user.email,
                "role": current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role),
                "keys": data.keys.model_dump(), "kinds": data.kinds, "device_label": data.device_label, "updated_at": now, "fail_count": 0,
            },
            "$setOnInsert": {"created_at": now},
        },
        upsert=True,
    )
    doc = await db.push_subscriptions.find_one({"endpoint": data.endpoint})
    return _device(doc, current_user.id)


class EndpointOnly(BaseModel):
    endpoint: str = Field(min_length=20, max_length=1000)


@router.post("/unsubscribe")
async def unsubscribe(data: EndpointOnly, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    result = await db.push_subscriptions.delete_one({"endpoint": data.endpoint, "cafe_id": current_user.cafe_id})
    return {"removed": result.deleted_count}


@router.get("/devices")
async def devices(current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Phones getting this restaurant's alerts (staff see their own; the owner sees everyone's)."""
    query = {"cafe_id": current_user.cafe_id}
    if current_user.role == UserRole.STAFF:
        query["user_id"] = current_user.id
    docs = await db.push_subscriptions.find(query).sort("created_at", -1).to_list(length=100)
    return [_device(d, current_user.id) for d in docs]


class TestRequest(BaseModel):
    endpoint: Optional[str] = Field(default=None, max_length=1000)


@router.post("/test")
async def send_test(data: TestRequest, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Sends a test alert to this phone (or to all of my phones) right now."""
    query = {"cafe_id": current_user.cafe_id, "user_id": current_user.id}
    if data.endpoint:
        query["endpoint"] = data.endpoint
    subs = await db.push_subscriptions.find(query).to_list(length=20)
    if not subs:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alerts are not on for this device yet.")
    result = await service.send_to(db, subs, {
        "title": "Alerts are working", "body": "You'll get new orders and table requests here, even with the panel closed.",
        "url": "/restaurant/orders", "tag": "test", "urgent": True,
    })
    return result
