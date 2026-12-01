"""
Feature flags over HTTP: the restaurant panel reads which features are on for its restaurant; platform admins see
and change every flag (audit-logged). See app/core/flags.py.
"""
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.core import flags
from app.database import get_database
from app.modules.auth_tenancy.dependencies import get_current_user, require_admin
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.platform.service import audit

router = APIRouter(prefix="/v1", tags=["Feature flags"])


@router.get("/flags")
async def my_flags(user: StaffUserResponse = Depends(get_current_user), db=Depends(get_database)):
    """{flag: on/off} for the signed-in restaurant (a platform admin without a restaurant gets the defaults)."""
    cafe_id = user.cafe_id if user.role != UserRole.PLATFORM_ADMIN or user.view_as_session else None
    return await flags.flags_for(db, cafe_id)


@router.get("/admin/flags")
async def list_flags(_: StaffUserResponse = Depends(require_admin("settings.view")), db=Depends(get_database)):
    out = []
    for key, meta in flags.FLAGS.items():
        doc = await db.feature_flags.find_one({"_id": key}) or {}
        out.append({
            "key": key, "label": meta["label"], "default": meta["default"],
            "enabled": doc.get("enabled", meta["default"]), "percent": doc.get("percent"),
            "cafes_on": doc.get("cafes_on", []), "cafes_off": doc.get("cafes_off", []),
            "updated_at": doc.get("updated_at"), "updated_by": doc.get("updated_by"),
        })
    return out


class FlagUpdate(BaseModel):
    enabled: Optional[bool] = None
    percent: Optional[int] = Field(default=None, ge=-1, le=100, description="0-100 rollout; -1 removes the percentage")
    cafes_on: Optional[List[str]] = Field(default=None, max_length=5000)
    cafes_off: Optional[List[str]] = Field(default=None, max_length=5000)


@router.put("/admin/flags/{key}")
async def update_flag(key: str, data: FlagUpdate, user: StaffUserResponse = Depends(require_admin("settings.manage")),
                      db=Depends(get_database)):
    if key not in flags.FLAGS:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown feature flag")
    doc = await flags.set_flag(db, key, enabled=data.enabled, cafes_on=data.cafes_on, cafes_off=data.cafes_off,
                               percent=data.percent, actor=user.email or user.id)
    await audit(db, user, "flag.updated", "flag", key, data.model_dump(exclude_none=True))
    return {"key": key, "enabled": doc.get("enabled"), "percent": doc.get("percent"),
            "cafes_on": doc.get("cafes_on", []), "cafes_off": doc.get("cafes_off", [])}
