"""
Platform operations for admins: the job queue (what is waiting, what failed), dead jobs to replay or discard,
background-loop leases and provider circuit breakers. Every change is audit-logged; guests' personal details in job
payloads are masked.
"""
from datetime import datetime
from typing import Any, Dict, List, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core import breaker, jobs, leases
from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_admin
from app.modules.auth_tenancy.models import StaffUserResponse
from app.modules.platform.service import audit

router = APIRouter(prefix="/v1/ops", tags=["Platform operations"])

PII_KEYS = {"customer_name", "customer_phone", "phone", "name", "email", "utr", "address", "guest", "notes", "note"}
MAX_TEXT = 200


def _mask(value: Any, key: str = "") -> Any:
    if key.lower() in PII_KEYS and value not in (None, ""):
        return "•••"
    if isinstance(value, dict):
        return {k: _mask(v, k) for k, v in value.items()}
    if isinstance(value, list):
        return [_mask(v) for v in value[:20]]
    if isinstance(value, str) and len(value) > MAX_TEXT:
        return value[:MAX_TEXT] + "…"
    if isinstance(value, (ObjectId, datetime)):
        return str(value) if isinstance(value, ObjectId) else value.isoformat()
    return value


def _view(doc: Dict[str, Any]) -> Dict[str, Any]:
    out = {k: _mask(v, k) for k, v in doc.items() if k not in ("payload", "_id")}
    out["id"] = str(doc["_id"])
    out["payload"] = _mask(doc.get("payload") or {})
    return out


def _cursor_filter(cursor: Optional[str]) -> Dict[str, Any]:
    if not cursor:
        return {}
    if not ObjectId.is_valid(cursor):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid cursor")
    return {"_id": {"$lt": ObjectId(cursor)}}


@router.get("/jobs/stats")
async def job_stats(_: StaffUserResponse = Depends(require_admin("ops.view")), db=Depends(get_database)):
    return {**await jobs.stats(db), "breakers": breaker.states()}


@router.get("/jobs")
async def list_jobs(
    status_: Optional[str] = Query(default=None, alias="status", pattern="^(queued|running|succeeded)$"),
    type_: Optional[str] = Query(default=None, alias="type", max_length=60),
    cafe_id: Optional[str] = Query(default=None, max_length=40),
    cursor: Optional[str] = None,
    limit: int = Query(default=50, ge=1, le=200),
    _: StaffUserResponse = Depends(require_admin("ops.view")),
    db=Depends(get_database),
):
    """Newest first, cursor-paginated (pass the last id as `cursor` for the next page)."""
    query: Dict[str, Any] = _cursor_filter(cursor)
    for field, value in (("status", status_), ("type", type_), ("cafe_id", cafe_id)):
        if value:
            query[field] = value
    rows = await db.jobs.find(query).sort("_id", -1).limit(limit).to_list(limit)
    return {"items": [_view(r) for r in rows], "next_cursor": str(rows[-1]["_id"]) if len(rows) == limit else None}


@router.get("/dead-jobs")
async def list_dead_jobs(
    state: str = Query(default="open", pattern="^(open|replayed|discarded|all)$"),
    type_: Optional[str] = Query(default=None, alias="type", max_length=60),
    cursor: Optional[str] = None,
    limit: int = Query(default=50, ge=1, le=200),
    _: StaffUserResponse = Depends(require_admin("ops.view")),
    db=Depends(get_database),
):
    query: Dict[str, Any] = _cursor_filter(cursor)
    if state == "open":
        query.update({"replayed_at": {"$exists": False}, "discarded_at": {"$exists": False}})
    elif state == "replayed":
        query["replayed_at"] = {"$exists": True}
    elif state == "discarded":
        query["discarded_at"] = {"$exists": True}
    if type_:
        query["type"] = type_
    rows = await db.dead_jobs.find(query).sort("_id", -1).limit(limit).to_list(limit)
    return {"items": [_view(r) for r in rows], "next_cursor": str(rows[-1]["_id"]) if len(rows) == limit else None}


@router.post("/dead-jobs/{dead_id}/replay")
async def replay_dead_job(dead_id: str, user: StaffUserResponse = Depends(require_admin("ops.manage")), db=Depends(get_database)):
    new_id = await jobs.replay(db, dead_id, user.email or user.id)
    if not new_id:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This job was already replayed or discarded, or does not exist.")
    await audit(db, user, "ops.job_replayed", "job", dead_id, {"new_job_id": new_id})
    return {"replayed_as": new_id}


class DiscardRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


@router.post("/dead-jobs/{dead_id}/discard")
async def discard_dead_job(dead_id: str, data: DiscardRequest, user: StaffUserResponse = Depends(require_admin("ops.manage")), db=Depends(get_database)):
    if not await jobs.discard(db, dead_id, user.email or user.id, data.reason):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This job was already replayed or discarded, or does not exist.")
    await audit(db, user, "ops.job_discarded", "job", dead_id, {"reason": data.reason})
    return {"discarded": True}


@router.get("/leases")
async def list_leases(_: StaffUserResponse = Depends(require_admin("ops.view")), db=Depends(get_database)) -> List[Dict[str, Any]]:
    return [{"name": r["_id"], "holder": r.get("holder"), "expires_at": r.get("expires_at"), "acquired_at": r.get("acquired_at")}
            for r in await leases.holders(db)]
