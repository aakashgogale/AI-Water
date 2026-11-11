from datetime import timedelta
from typing import List, Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from app.database import get_database
from app.modules.admin.scope import require_cafe_scope
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.cafes.repository import CafeRepository
from app.modules.feedback.service import (
    NEGATIVE_TAGS,
    OPEN_STATUSES,
    POSITIVE_TAGS,
    can_rate,
    feedback_settings,
    feedback_summary,
    sentiment_of,
    serialize,
)
from app.modules.orders.router import _load_public_order
from app.modules.realtime.event_bus import EventBus
from app.ratelimit import public_write_rate_limit
from app.timeutil import utcnow

router = APIRouter(prefix="/v1", tags=["Guest feedback"])


class FeedbackCreate(BaseModel):
    token: str = Field(min_length=8, max_length=64)
    rating: int = Field(ge=1, le=5)
    tags: List[str] = Field(default_factory=list, max_length=10)
    comment: Optional[str] = Field(default=None, max_length=500)
    liked_item_ids: List[str] = Field(default_factory=list, max_length=30)
    disliked_item_ids: List[str] = Field(default_factory=list, max_length=30)
    wants_manager: bool = False


class GoogleClick(BaseModel):
    token: str = Field(min_length=8, max_length=64)


class FeedbackAction(BaseModel):
    action: Literal["acknowledge", "resolve", "reopen"]
    note: Optional[str] = Field(default=None, max_length=300)


# ----------------------------------------------------------------------------- diner


@router.post("/public/orders/{order_id}/feedback", dependencies=[Depends(public_write_rate_limit)])
async def submit_feedback(order_id: str, data: FeedbackCreate, db=Depends(get_database)):
    """The guest rates their order once; a low rating alerts the staff at once, a high one is offered Google."""
    order = await _load_public_order(db, order_id, data.token)
    cafe = await CafeRepository(db).get_by_id(order["cafe_id"]) or {}
    fs = feedback_settings(cafe)
    if not fs.enabled:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This restaurant is not collecting ratings right now.")
    if not can_rate(order):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="You can rate your order once it has been served.")
    if order.get("feedback_rating") is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="You have already rated this order. Thank you!")

    sentiment = sentiment_of(data.rating, fs.google_threshold)
    allowed_tags = NEGATIVE_TAGS if sentiment == "negative" else POSITIVE_TAGS
    tags = list(dict.fromkeys(t for t in data.tags if t in allowed_tags))
    names = {str(i.get("item_id")): i.get("name") for i in order.get("items", [])}
    liked = [i for i in dict.fromkeys(data.liked_item_ids) if i in names]
    disliked = [i for i in dict.fromkeys(data.disliked_item_ids) if i in names and i not in liked]
    dishes = [{"item_id": i, "name": names[i], "vote": 1} for i in liked] + [{"item_id": i, "name": names[i], "vote": -1} for i in disliked]
    google_prompted = bool(fs.google_review_url and sentiment == "positive")
    now = utcnow()

    doc = {
        "cafe_id": order["cafe_id"],
        "order_id": str(order["_id"]),
        "order_no": order.get("order_no"),
        "table_number": order.get("table_number"),
        "rating": data.rating,
        "sentiment": sentiment,
        "tags": tags,
        "comment": (data.comment or "").strip() or None,
        "dishes": dishes,
        "wants_manager": bool(data.wants_manager and sentiment == "negative"),
        "customer_name": order.get("customer_name"),
        "customer_phone": order.get("customer_phone"),
        "order_total_paise": order.get("total_paise"),
        # Only complaints need someone to act on them.
        "status": "open" if sentiment == "negative" else "none",
        "google_prompted": google_prompted,
        "created_at": now,
        "updated_at": now,
    }
    # The rating is claimed on the order first, so two taps (or two phones) cannot file it twice.
    claimed = await db.orders.update_one(
        {"_id": order["_id"], "feedback_rating": None}, {"$set": {"feedback_rating": data.rating, "updated_at": now}}
    )
    if not claimed.modified_count:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="You have already rated this order. Thank you!")
    try:
        result = await db.feedback.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="You have already rated this order. Thank you!")

    await EventBus(db).publish(
        cafe_id=order["cafe_id"],
        event_type="feedback.created",
        data={
            "feedback_id": str(result.inserted_id),
            "order_id": str(order["_id"]),
            "table_number": doc["table_number"],
            "rating": data.rating,
            "sentiment": sentiment,
            "tags": tags,
            "wants_manager": doc["wants_manager"],
            "customer_name": doc["customer_name"],
        },
    )
    return {
        "rating": data.rating,
        "sentiment": sentiment,
        "google_review_url": fs.google_review_url if google_prompted else None,
        "manager_called": doc["wants_manager"],
    }


@router.post("/public/orders/{order_id}/feedback/google-click", status_code=status.HTTP_204_NO_CONTENT)
async def record_google_click(order_id: str, data: GoogleClick, db=Depends(get_database)):
    """The guest opened the Google review link (counted for the restaurant; Google does not tell us if they posted)."""
    order = await _load_public_order(db, order_id, data.token)
    await db.feedback.update_one(
        {"cafe_id": order["cafe_id"], "order_id": str(order["_id"]), "google_clicked_at": None},
        {"$set": {"google_clicked_at": utcnow()}},
    )


# ----------------------------------------------------------------------------- panel

PANEL_ROLES = require_roles(UserRole.OWNER, UserRole.STAFF, UserRole.PLATFORM_ADMIN)


@router.get("/feedback/summary")
async def get_feedback_summary(
    days: int = Query(30, ge=1, le=365),
    cafe_id: Optional[str] = Query(None),
    current_user: StaffUserResponse = Depends(PANEL_ROLES),
    db=Depends(get_database),
):
    return await feedback_summary(db, require_cafe_scope(current_user, cafe_id), days)


@router.get("/feedback")
async def list_feedback(
    status_filter: Optional[Literal["open", "resolved", "complaints", "positive", "all"]] = Query("all", alias="status"),
    days: int = Query(30, ge=1, le=365),
    limit: int = Query(200, ge=1, le=500),
    cafe_id: Optional[str] = Query(None),
    current_user: StaffUserResponse = Depends(PANEL_ROLES),
    db=Depends(get_database),
):
    scope = require_cafe_scope(current_user, cafe_id)
    query = {"cafe_id": scope}
    if status_filter == "open":
        # Open complaints are shown however old they are: nobody has dealt with them yet.
        query["status"] = {"$in": OPEN_STATUSES}
    else:
        query["created_at"] = {"$gte": utcnow() - timedelta(days=days)}
        if status_filter == "resolved":
            query["status"] = "resolved"
        elif status_filter == "complaints":
            query["sentiment"] = "negative"
        elif status_filter == "positive":
            query["sentiment"] = "positive"
    docs = await db.feedback.find(query).sort("created_at", -1).to_list(length=limit)
    return [serialize(d) for d in docs]


@router.post("/feedback/{feedback_id}/action")
async def act_on_feedback(
    feedback_id: str,
    data: FeedbackAction,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.STAFF)),
    db=Depends(get_database),
):
    if not ObjectId.is_valid(feedback_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Feedback not found")
    doc = await db.feedback.find_one({"_id": ObjectId(feedback_id), "cafe_id": current_user.cafe_id})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Feedback not found")
    if doc.get("sentiment") != "negative":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only complaints are followed up")

    now = utcnow()
    who = current_user.name or current_user.email
    if data.action == "acknowledge":
        if doc.get("status") != "open":
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Someone is already on it")
        update = {"status": "acknowledged", "acknowledged_by": who, "acknowledged_at": now}
        allowed_from = ["open"]
    elif data.action == "resolve":
        update = {"status": "resolved", "resolved_by": who, "resolved_at": now, "resolution_note": (data.note or "").strip() or None}
        allowed_from = OPEN_STATUSES
        if not doc.get("acknowledged_at"):
            update.update({"acknowledged_by": who, "acknowledged_at": now})
    else:
        update = {"status": "open", "resolved_by": None, "resolved_at": None, "resolution_note": None}
        allowed_from = ["resolved"]
    update["updated_at"] = now
    result = await db.feedback.update_one({"_id": doc["_id"], "status": {"$in": allowed_from}}, {"$set": update})
    if not result.modified_count:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This complaint was just updated by someone else. Refresh to see it.")

    await EventBus(db).publish(
        cafe_id=current_user.cafe_id,
        event_type="feedback.updated",
        data={"feedback_id": feedback_id, "status": update["status"], "by": who, "table_number": doc.get("table_number")},
    )
    return serialize(await db.feedback.find_one({"_id": doc["_id"]}))
