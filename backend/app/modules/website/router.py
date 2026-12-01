"""
The restaurant's own website (add-on 7): one public page per restaurant at /s/<slug>, built from the menu and the
storefront design: home, menu, about, hours, map, reviews, book a table. Direct ordering (pickup, zero commission)
opens a pickup session in the diner app, so it is the same cart, AI waiter and checkout as the QR menu, and the order
lands in the POS, kitchen and online-orders inbox as a parcel with a token.

Only listed fields are public (never e.g. the Wi-Fi password kept with the storefront design).
"""
import math
from datetime import timedelta
from typing import Any, Dict, Optional
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.core import flags
from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.cafes.public import cafe_logo, resolve_public_cafe
from app.modules.platform.entitlements import feature_enabled, gate
from app.modules.platform.service import audit
from app.ratelimit import check_rate_limit, client_ip
from app.timeutil import utcnow

public_router = APIRouter(prefix="/v1/public/site", tags=["Restaurant website"])
router = APIRouter(prefix="/v1/website", tags=["Restaurant website"])
OWNER = require_roles(UserRole.OWNER)


class DeliverySettings(BaseModel):
    """Own delivery from the website (A4): a flat fee inside a radius around the restaurant."""
    enabled: bool = False
    fee_paise: int = Field(default=0, ge=0, le=50_000)
    radius_km: float = Field(default=3.0, gt=0, le=25)
    min_order_paise: int = Field(default=0, ge=0, le=1_000_000)
    lat: Optional[float] = Field(default=None, ge=-90, le=90)
    lng: Optional[float] = Field(default=None, ge=-180, le=180)


class WebsiteSettings(BaseModel):
    delivery: DeliverySettings = Field(default_factory=DeliverySettings)


class OrderStart(BaseModel):
    mode: str = Field(default="pickup", pattern="^(pickup|delivery)$")
    address: Optional[str] = Field(default=None, max_length=300)
    landmark: Optional[str] = Field(default=None, max_length=120)
    lat: Optional[float] = Field(default=None, ge=-90, le=90)
    lng: Optional[float] = Field(default=None, ge=-180, le=180)


def delivery_of(cafe: Dict[str, Any]) -> DeliverySettings:
    return DeliverySettings(**(((cafe.get("website") or {}).get("delivery")) or {}))


def distance_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Straight-line (haversine) distance; the radius is a simple promise, not a road route."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(a))


def delivery_ready(d: DeliverySettings) -> bool:
    return d.enabled and d.lat is not None and d.lng is not None


@router.get("/settings")
async def get_settings(user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    cafe = await db.cafes.find_one({"_id": _oid(user.cafe_id)}, {"website": 1, "slug": 1})
    return {"settings": WebsiteSettings(delivery=delivery_of(cafe or {})).model_dump(), "slug": (cafe or {}).get("slug"),
            "ordering_included": await feature_enabled(db, user.cafe_id, "website_ordering")}


@router.put("/settings")
async def put_settings(body: WebsiteSettings, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    if body.delivery.enabled:
        await gate(db, user, "website_ordering", "Delivery from your website")
        if body.delivery.lat is None or body.delivery.lng is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Set the restaurant's location for the delivery radius")
    await db.cafes.update_one({"_id": _oid(user.cafe_id)}, {"$set": {"website": body.model_dump()}})
    await audit(db, user, "website.settings", "cafe", user.cafe_id, body.model_dump())
    return {"settings": body.model_dump()}


def _oid(cafe_id: str):
    from bson import ObjectId

    return ObjectId(cafe_id)


async def _ordering_on(db, cafe_id: str) -> bool:
    return await flags.flag_on(db, "website.ordering", cafe_id) and await feature_enabled(db, cafe_id, "website_ordering")


@public_router.get("/{slug}")
async def site(slug: str, db=Depends(get_database)) -> Dict[str, Any]:
    from app.modules.cafes.hours import clock12, ordering_state
    from app.modules.menu.router import public_ordering
    from app.modules.reservations import service as reservations

    cafe = await resolve_public_cafe(db, slug, None)
    cafe_id = str(cafe["_id"])
    look = cafe.get("storefront") or {}
    address = ", ".join(x for x in (cafe.get("address"), cafe.get("city"), cafe.get("pincode")) if x)
    since = utcnow() - timedelta(days=365)
    ratings = [f async for f in db.feedback.find({"cafe_id": cafe_id, "created_at": {"$gte": since}, "rating": {"$gte": 1}},
                                                  {"rating": 1, "comment": 1, "customer_name": 1, "created_at": 1}).sort("created_at", -1).limit(500)]
    good = [f for f in ratings if (f.get("rating") or 0) >= 4 and (f.get("comment") or "").strip()][:6]
    hours = cafe.get("ordering_hours") or {}
    week = [{"day": d, "time": "Closed" if i in (hours.get("closed_days") or []) else f"{clock12(hours.get('open') or '10:00')} – {clock12(hours.get('close') or '23:00')}"}
            for i, d in enumerate(("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"))] if hours.get("enabled") else None
    return {
        "slug": cafe.get("slug"), "name": cafe.get("name"), "tagline": cafe.get("tagline") or "", "about": cafe.get("description") or "",
        "logo_url": cafe_logo(cafe), "cover_url": look.get("cover_image_url"), "theme_color": look.get("theme_color") or "amber",
        "welcome": look.get("welcome_message") or "", "announcement": look.get("announcement") or "",
        "address": address, "phone": cafe.get("phone"),
        "map_url": f"https://www.google.com/maps/search/?api=1&query={quote(address)}" if address else None,
        "hours": week,
        "ordering": public_ordering(ordering_state(cafe)), "order_online": await _ordering_on(db, cafe_id),
        "book_table": await reservations.program_on(db, cafe_id),
        "delivery": ({"fee_paise": d.fee_paise, "radius_km": d.radius_km, "min_order_paise": d.min_order_paise}
                     if (d := delivery_of(cafe)) and delivery_ready(d) else None),
        "rating": {"average": round(sum(f["rating"] for f in ratings) / len(ratings), 1) if ratings else None, "count": len(ratings)},
        "reviews": [{"rating": f["rating"], "comment": f["comment"].strip()[:280],
                     "name": ((f.get("customer_name") or "Guest").strip().split(" ")[0] or "Guest")[:20], "at": f.get("created_at")} for f in good],
    }


@public_router.post("/{slug}/order-session")
async def order_session(slug: str, request: Request, body: Optional[OrderStart] = None, db=Depends(get_database)):
    """Starts direct ordering from the website: a pickup (or own-delivery) session, no table, in the diner app.
    Zero commission. Delivery is checked against the radius here; the flat fee is added when the order is placed."""
    from app.modules.auth_tenancy.security import create_customer_session_token
    from app.modules.auth_tenancy.sessions import open_session

    wait = check_rate_limit(f"site-order:{client_ip(request)}", 30, 600)
    if wait is not None:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many tries", headers={"Retry-After": str(wait)})
    cafe = await resolve_public_cafe(db, slug, None, for_orders=True)
    cafe_id = str(cafe["_id"])
    if not await _ordering_on(db, cafe_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="This restaurant doesn't take online orders yet")
    body = body or OrderStart()
    delivery = None
    if body.mode == "delivery":
        d = delivery_of(cafe)
        if not delivery_ready(d):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This restaurant doesn't deliver from its website yet")
        if not (body.address or "").strip() or body.lat is None or body.lng is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Share your address and location for delivery")
        km = distance_km(d.lat, d.lng, body.lat, body.lng)
        if km > d.radius_km:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                                detail=f"Sorry, you're {km:.1f} km away: we deliver within {d.radius_km:g} km. Pickup is open.")
        delivery = {"address": body.address.strip(), "landmark": (body.landmark or "").strip(), "lat": body.lat, "lng": body.lng,
                    "km": round(km, 2), "fee_paise": d.fee_paise, "min_order_paise": d.min_order_paise}
    stored = await open_session(db, cafe_id, "pickup:website:delivery" if delivery else "pickup:website", "")
    if delivery:
        await db.sessions.update_one({"session_id": stored["session_id"]}, {"$set": {"delivery": delivery}})
    token = create_customer_session_token(session_id=stored["session_id"], cafe_id=cafe_id, table_id=stored["table_id"], table_number="")
    return {"session_token": token, "session_id": stored["session_id"], "expires_at": stored["expires_at"], "cafe_slug": cafe.get("slug"),
            "cafe_name": cafe.get("name"), "mode": body.mode,
            "delivery": {k: delivery[k] for k in ("fee_paise", "min_order_paise", "km")} if delivery else None}
