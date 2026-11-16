"""
Who a campaign can reach. Only guests whose latest choice was "yes, send me offers" (recorded at checkout, with
the wording shown) and who are not blocked by the restaurant; a "STOP" reply records a "no" and removes them.
Segments are worked out from the restaurant's own orders every time, so they are always current.
"""

import re
from datetime import timedelta
from typing import Any, Dict, List, Optional

from app.modules.admin.analytics import customer_directory
from app.timeutil import as_utc, utcnow

DIRECTORY_LIMIT = 10_000

SEGMENTS: Dict[str, Dict[str, str]] = {
    "all": {"label": "Everyone who opted in", "description": "Every guest who said yes to offers."},
    "regulars": {"label": "Regulars", "description": "Guests with 3 or more orders."},
    "lapsed": {"label": "Haven't come back", "description": "Guests whose last order was a while ago."},
    "new": {"label": "First-timers", "description": "Guests who have ordered once: bring them back for a second visit."},
    "vip": {"label": "Big spenders", "description": "Your VIP guests (high total spend or 10+ orders)."},
    "dish": {"label": "Fans of a dish", "description": "Guests who have ordered a particular dish."},
}
LAPSED_DAYS_DEFAULT = 30


def clean_params(segment: str, params: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Only the parameters a segment uses, validated."""
    params = params or {}
    if segment == "lapsed":
        try:
            days = int(params.get("days") or LAPSED_DAYS_DEFAULT)
        except (TypeError, ValueError):
            days = LAPSED_DAYS_DEFAULT
        return {"days": max(7, min(days, 365))}
    if segment == "dish":
        dish = " ".join(str(params.get("dish") or "").split())[:120]
        if not dish:
            raise ValueError("Choose the dish whose fans should get this offer.")
        return {"dish": dish}
    return {}


def describe(segment: str, params: Dict[str, Any]) -> str:
    """'Haven't come back in 30 days', 'Fans of Paneer Tikka': how the audience reads in lists."""
    if segment == "lapsed":
        return f"Haven't come back in {params.get('days', LAPSED_DAYS_DEFAULT)} days"
    if segment == "dish":
        return f"Fans of {params.get('dish')}"
    return SEGMENTS.get(segment, {}).get("label", segment)


async def _dish_fans(db, cafe_id: str, dish: str) -> set:
    rows = await db.orders.aggregate([
        {"$match": {"cafe_id": cafe_id, "customer_phone": {"$nin": [None, ""]}, "order_status": {"$nin": ["cancelled", "expired"]},
                    "items.name": {"$regex": f"^{re.escape(dish)}( \\(.*\\))?$", "$options": "i"}}},
        {"$group": {"_id": "$customer_phone"}},
    ]).to_list(length=None)
    return {r["_id"] for r in rows}


async def opted_in_guests(db, cafe_id: str) -> List[Dict[str, Any]]:
    """Every guest this restaurant may message: latest consent is yes and the guest is not blocked."""
    rows = await customer_directory(db, cafe_id, None, True, DIRECTORY_LIMIT)
    return [r for r in rows if r.get("phone") and r.get("status", "active") != "inactive"]


async def audience(db, cafe_id: str, segment: str, params: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    """The guests in a segment, as {phone, name, orders, spend_paise, last_order_at}."""
    if segment not in SEGMENTS:
        raise ValueError("Unknown audience.")
    params = clean_params(segment, params)
    guests = await opted_in_guests(db, cafe_id)
    if segment == "regulars":
        guests = [g for g in guests if g["orders"] >= 3]
    elif segment == "new":
        guests = [g for g in guests if g["orders"] == 1]
    elif segment == "vip":
        guests = [g for g in guests if g.get("tier") == "VIP"]
    elif segment == "lapsed":
        cutoff = utcnow() - timedelta(days=params["days"])
        guests = [g for g in guests if g.get("last_order_at") and as_utc(g["last_order_at"]) < cutoff]
    elif segment == "dish":
        fans = await _dish_fans(db, cafe_id, params["dish"])
        guests = [g for g in guests if g["phone"] in fans]
    return [
        {"phone": g["phone"], "name": g.get("name") or "", "orders": g["orders"], "spend_paise": g["total_spend_paise"],
         "last_order_at": g.get("last_order_at")}
        for g in guests
    ]


def first_name(name: str) -> str:
    """'Ravi Kumar' -> 'Ravi'; a missing or placeholder name reads as 'there' ("Hi there")."""
    word = (name or "").strip().split(" ")[0] if name else ""
    return word[:30] if word and word.lower() not in ("guest", "na", "n/a", "-") else "there"


def masked(phone: str) -> str:
    """Owners see who is in a segment without the full number on screen: '••••••3210'."""
    return f"••••••{phone[-4:]}" if phone else ""
