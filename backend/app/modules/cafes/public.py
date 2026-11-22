from typing import Any, Dict, Optional
from urllib.parse import quote
from bson import ObjectId
from fastapi import HTTPException, status
from app.config import settings
from app.modules.cafes.hours import ordering_state

_BLOCKED_STATES = {"pending", "pending_approval", "rejected", "suspended", "inactive"}


def cafe_is_live(cafe: Dict[str, Any]) -> bool:
    """A cafe is visible to diners only when the platform has approved it and it is active."""
    state = str(cafe.get("platform_status") or cafe.get("status") or "approved").lower()
    return state not in _BLOCKED_STATES and bool(cafe.get("platform_is_active", True))


def public_storefront(cafe: Dict[str, Any], custom: bool = True) -> Dict[str, Any]:
    """
    The restaurant's diner-page look, with defaults filled in for cafes that never customised it. Without the
    storefront-design feature (`custom` False) diners see the standard look; the saved design is kept for later.
    """
    from app.modules.cafes.models import StorefrontConfig

    if not custom:
        look = StorefrontConfig().model_dump()
    else:
        try:
            look = StorefrontConfig(**(cafe.get("storefront") or {})).model_dump()
        except Exception:
            look = StorefrontConfig().model_dump()
    # The logo is the restaurant's identity, not part of the paid design: guests see it on every plan.
    look["logo_url"] = cafe_logo(cafe)
    # Pure veg / non-veg / both: decides the veg filter and the veg marks on the diner pages (every plan).
    look["food_type"] = cafe_food_type(cafe)
    return look


def cafe_food_type(cafe: Optional[Dict[str, Any]]) -> str:
    """"veg" (pure veg), "non_veg" or "both"."""
    value = str((cafe or {}).get("food_type") or "both")
    return value if value in ("veg", "non_veg", "both") else "both"


def cafe_logo(cafe: Dict[str, Any]) -> Optional[str]:
    """The restaurant's logo: the profile logo, else one set earlier only in the storefront designer."""
    return (cafe.get("logo_url") or (cafe.get("storefront") or {}).get("logo_url") or None) if cafe else None


def public_charges(cafe: Dict[str, Any]) -> Dict[str, float]:
    """The rates orders.service.compute_totals adds on top of the items, so the diner's cart can show the bill."""
    tax_config = cafe.get("tax_config") or {}
    return {
        "gst_percent": float(tax_config.get("gst_rate_percent", 5.0) or 0) if tax_config.get("gst_enabled") else 0.0,
        "service_charge_percent": float(tax_config.get("service_charge_percent", 0) or 0),
    }


def table_qr_url(slug: Optional[str], table_number: Any) -> str:
    base = settings.PUBLIC_APP_URL.rstrip("/")
    return f"{base}/user/welcome?cafe={quote(str(slug or ''))}&table={quote(str(table_number))}"


async def resolve_public_cafe(
    db,
    cafe_slug: Optional[str] = None,
    cafe_id: Optional[str] = None,
    *,
    for_orders: bool = False,
) -> Dict[str, Any]:
    """
    Resolves the cafe a diner is talking to. Unknown identifiers are a 404 (never silently another
    tenant). With no identifier, development falls back to the newest live cafe; production requires one.
    """
    cafe = None
    if cafe_slug:
        cafe = await db.cafes.find_one({"slug": cafe_slug.lower().strip()})
    elif cafe_id:
        cafe = await db.cafes.find_one({"_id": ObjectId(cafe_id) if ObjectId.is_valid(cafe_id) else cafe_id})
    elif not settings.is_production:
        cafe = await db.cafes.find_one(
            {"platform_is_active": {"$ne": False}, "platform_status": {"$nin": list(_BLOCKED_STATES)}},
            sort=[("created_at", -1)],
        )
    else:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="cafe_slug is required")

    if not cafe or not cafe_is_live(cafe):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Restaurant not found")
    if for_orders:
        state = ordering_state(cafe)
        if not state["open"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=state["message"] if state["reason"] == "closed" else "This restaurant is not accepting orders right now",
            )
    return cafe
