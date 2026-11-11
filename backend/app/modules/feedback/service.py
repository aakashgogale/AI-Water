"""
Guest feedback after the meal.

A guest rates the order from their phone once the food has reached them. Low ratings (1-3) never leave the
restaurant: they become a complaint that rings the panel while the guest is still at the table. Ratings at or
above the restaurant's threshold are offered the restaurant's Google review link. Dish thumbs up / down from the
same form feed Dish insights.
"""
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from typing import Any, Dict, Iterable, List, Optional

from app.modules.cafes.models import FeedbackSettings
from app.timeutil import IST, as_utc, utcnow

COMPLAINT_MAX_RATING = 3
NEGATIVE_TAGS = {
    "cold": "Food was cold",
    "slow": "Took too long",
    "taste": "Didn't taste right",
    "portion": "Small portion",
    "wrong_item": "Wrong or missing item",
    "service": "Service",
    "hygiene": "Cleanliness",
    "price": "Bill or price",
}
POSITIVE_TAGS = {
    "tasty": "Tasty food",
    "quick": "Quick service",
    "staff": "Friendly staff",
    "ambience": "Nice place",
    "value": "Good value",
}
TAG_LABELS = {**NEGATIVE_TAGS, **POSITIVE_TAGS}
RATEABLE_STATUSES = {"served", "completed"}
PAID_STATUSES = {"paid", "verified"}
OPEN_STATUSES = ["open", "acknowledged"]


def feedback_settings(cafe: Optional[Dict[str, Any]]) -> FeedbackSettings:
    try:
        return FeedbackSettings(**((cafe or {}).get("feedback_settings") or {}))
    except Exception:
        return FeedbackSettings()


def can_rate(order: Dict[str, Any]) -> bool:
    """The food has reached the guest: served or completed, or ready and already paid for."""
    status = order.get("order_status")
    if status in RATEABLE_STATUSES:
        return True
    return status == "ready" and order.get("payment_status") in PAID_STATUSES


def feedback_block(order: Dict[str, Any], cafe: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """What the diner app needs to show (or not) the rating card on an order."""
    fs = feedback_settings(cafe)
    rating = order.get("feedback_rating")
    return {
        "enabled": fs.enabled,
        "canRate": bool(fs.enabled and rating is None and can_rate(order)),
        "rating": rating,
        "threshold": fs.google_threshold,
        "googleReview": bool(fs.google_review_url),
    }


def sentiment_of(rating: int, threshold: int) -> str:
    if rating <= COMPLAINT_MAX_RATING:
        return "negative"
    return "positive" if rating >= threshold else "neutral"


def serialize(doc: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": str(doc["_id"]),
        "order_id": doc.get("order_id"),
        "order_no": doc.get("order_no"),
        "table_number": doc.get("table_number"),
        "rating": doc.get("rating"),
        "sentiment": doc.get("sentiment"),
        "tags": [{"key": t, "label": TAG_LABELS.get(t, t)} for t in doc.get("tags") or []],
        "comment": doc.get("comment"),
        "dishes": doc.get("dishes") or [],
        "wants_manager": bool(doc.get("wants_manager")),
        "customer_name": doc.get("customer_name"),
        "customer_phone": doc.get("customer_phone"),
        "order_total_paise": doc.get("order_total_paise"),
        "status": doc.get("status"),
        "acknowledged_by": doc.get("acknowledged_by"),
        "acknowledged_at": as_utc(doc.get("acknowledged_at")),
        "resolved_by": doc.get("resolved_by"),
        "resolved_at": as_utc(doc.get("resolved_at")),
        "resolution_note": doc.get("resolution_note"),
        "google_prompted": bool(doc.get("google_prompted")),
        "google_clicked_at": as_utc(doc.get("google_clicked_at")),
        "created_at": as_utc(doc.get("created_at")),
    }


def _minutes(start: Optional[datetime], end: Optional[datetime]) -> Optional[float]:
    if not start or not end:
        return None
    return max(0.0, (as_utc(end) - as_utc(start)).total_seconds() / 60)


def dish_votes(docs: Iterable[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    """item_id -> {name, likes, dislikes} from the thumbs guests gave dishes."""
    votes: Dict[str, Dict[str, Any]] = {}
    for doc in docs:
        for d in doc.get("dishes") or []:
            entry = votes.setdefault(str(d.get("item_id")), {"name": d.get("name"), "likes": 0, "dislikes": 0})
            entry["likes" if d.get("vote", 0) > 0 else "dislikes"] += 1
    return votes


async def feedback_since(db, cafe_id: str, since: datetime, until: Optional[datetime] = None) -> List[Dict[str, Any]]:
    query: Dict[str, Any] = {"cafe_id": cafe_id, "created_at": {"$gte": since}}
    if until:
        query["created_at"]["$lt"] = until
    return await db.feedback.find(query).sort("created_at", -1).to_list(length=20_000)


async def feedback_summary(db, cafe_id: str, days: int) -> Dict[str, Any]:
    now = utcnow()
    since = now - timedelta(days=days)
    docs = await feedback_since(db, cafe_id, since)
    prev = await feedback_since(db, cafe_id, since - timedelta(days=days), since)

    ratings = [int(d["rating"]) for d in docs]
    prev_ratings = [int(d["rating"]) for d in prev]
    distribution = Counter(ratings)
    complaints = [d for d in docs if d.get("sentiment") == "negative"]
    resolve_times = [m for m in (_minutes(d.get("created_at"), d.get("resolved_at")) for d in complaints) if m is not None]
    first_response = [
        m for m in (_minutes(d.get("created_at"), d.get("acknowledged_at") or d.get("resolved_at")) for d in complaints) if m is not None
    ]

    # Orders whose guests could have rated them in this period, for the share of guests who answered.
    rateable = await db.orders.count_documents({
        "cafe_id": cafe_id, "created_at": {"$gte": since}, "order_status": {"$in": list(RATEABLE_STATUSES)},
    })

    tags = Counter(t for d in docs for t in d.get("tags") or [])
    by_day: Dict[str, List[int]] = defaultdict(list)
    for d in docs:
        by_day[as_utc(d["created_at"]).astimezone(IST).date().isoformat()].append(int(d["rating"]))
    today = now.astimezone(IST).date()
    trend = []
    for back in range(days - 1, -1, -1):
        day = (today - timedelta(days=back)).isoformat()
        rs = by_day.get(day, [])
        trend.append({"date": day, "count": len(rs), "avg": round(sum(rs) / len(rs), 2) if rs else None})

    votes = dish_votes(docs)
    dishes = sorted(
        ({"item_id": k, **v} for k, v in votes.items()),
        key=lambda d: (-(d["dislikes"]), -(d["likes"]), d["name"] or ""),
    )
    open_count = await db.feedback.count_documents({"cafe_id": cafe_id, "status": {"$in": OPEN_STATUSES}})

    def avg(values: List[int]) -> Optional[float]:
        return round(sum(values) / len(values), 2) if values else None

    return {
        "days": days,
        "count": len(docs),
        "avg_rating": avg(ratings),
        "prev_avg_rating": avg(prev_ratings),
        "distribution": {str(star): distribution.get(star, 0) for star in range(1, 6)},
        "happy_pct": round(sum(1 for r in ratings if r >= 4) / len(ratings) * 100, 1) if ratings else None,
        "complaints": len(complaints),
        "open_complaints": open_count,
        "avg_first_response_minutes": round(sum(first_response) / len(first_response), 1) if first_response else None,
        "avg_resolve_minutes": round(sum(resolve_times) / len(resolve_times), 1) if resolve_times else None,
        "google_prompted": sum(1 for d in docs if d.get("google_prompted")),
        "google_clicks": sum(1 for d in docs if d.get("google_clicked_at")),
        "response_rate_pct": round(len(docs) / rateable * 100, 1) if rateable else None,
        "tags": [
            {"key": k, "label": TAG_LABELS.get(k, k), "count": c, "negative": k in NEGATIVE_TAGS}
            for k, c in tags.most_common()
        ],
        "dishes": dishes[:20],
        "trend": trend,
    }
