from datetime import timedelta
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_admin
from app.modules.auth_tenancy.models import StaffUserResponse
from app.modules.platform.service import audit
from app.modules.restaurant_health.service import LEVELS, restaurant_health
from app.timeutil import utcnow

router = APIRouter(prefix="/v1", tags=["Restaurant health"])

OUTCOMES = ("called", "messaged", "visited", "fixed_together", "no_answer", "not_interested", "note")


class FollowUp(BaseModel):
    outcome: str = Field(pattern="^(" + "|".join(OUTCOMES) + ")$")
    note: str = Field(default="", max_length=1000)


@router.get("/admin/restaurant-health")
async def list_restaurant_health(user: StaffUserResponse = Depends(require_admin("restaurants.view")), db=Depends(get_database)):
    rows = await restaurant_health(db)
    for r in rows:
        r.pop("menu_issues", None)
    return {
        "counts": {lvl: sum(1 for r in rows if r["level"] == lvl) for lvl in LEVELS},
        "totals": {
            "restaurants": len(rows),
            "unpaid_served_paise": sum(r["metrics"]["unpaid_served_paise"] for r in rows),
            "orders_30d": sum(r["metrics"]["orders_30d"] for r in rows),
            "avg_menu_score": round(sum(r["menu"]["score"] for r in rows) / len(rows)) if rows else None,
        },
        "restaurants": rows,
        "computed_at": utcnow(),
    }


@router.get("/admin/restaurant-health/{cafe_id}")
async def restaurant_health_detail(cafe_id: str, user: StaffUserResponse = Depends(require_admin("restaurants.view")), db=Depends(get_database)):
    rows = await restaurant_health(db, cafe_id)
    if not rows:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Restaurant not found or not live")
    row = rows[0]
    unpaid = await db.orders.find(
        {"cafe_id": cafe_id, "order_status": {"$in": ["served", "completed"]}, "payment_status": {"$nin": ["paid", "verified"]},
         "created_at": {"$gte": utcnow() - timedelta(days=90)}},
        {"order_no": 1, "table_number": 1, "total_paise": 1, "payment_method": 1, "payment_status": 1, "created_at": 1, "customer_name": 1},
    ).sort("created_at", -1).to_list(length=50)
    followups = await db.restaurant_followups.find({"cafe_id": cafe_id}).sort("created_at", -1).to_list(length=50)
    issues = row.pop("menu_issues") or []
    return {
        **row,
        "menu_problems": [
            {"type": i["type"], "severity": i["severity"], "title": i["title"], "dish": (i.get("item") or {}).get("name"),
             "section": (i.get("item") or {}).get("category")}
            for i in issues if i["type"] in ("diet", "price", "section", "photo", "description", "duplicate")
        ][:200],
        "unpaid_orders": [{
            "order_no": o.get("order_no"), "table": o.get("table_number"), "total_paise": o.get("total_paise"),
            "method": o.get("payment_method"), "payment_status": o.get("payment_status"), "guest": o.get("customer_name"),
            "created_at": o.get("created_at"),
        } for o in unpaid],
        "followups": [{"id": str(f["_id"]), "outcome": f.get("outcome"), "note": f.get("note"), "by": f.get("by"), "at": f.get("created_at")} for f in followups],
    }


@router.post("/admin/restaurant-health/{cafe_id}/followups", status_code=status.HTTP_201_CREATED)
async def add_followup(cafe_id: str, data: FollowUp, user: StaffUserResponse = Depends(require_admin("restaurants.manage")), db=Depends(get_database)):
    """Support writes down what they did, so the next person knows (and the list shows the last contact)."""
    from bson import ObjectId

    if not ObjectId.is_valid(cafe_id) or not await db.cafes.find_one({"_id": ObjectId(cafe_id)}, {"_id": 1}):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Restaurant not found")
    doc = {"cafe_id": cafe_id, "outcome": data.outcome, "note": data.note.strip(), "by": user.email, "created_at": utcnow()}
    res = await db.restaurant_followups.insert_one(doc)
    await audit(db, user, "restaurant.followup", "cafe", cafe_id, {"outcome": data.outcome})
    return {"id": str(res.inserted_id), "outcome": doc["outcome"], "note": doc["note"], "by": doc["by"], "at": doc["created_at"]}
