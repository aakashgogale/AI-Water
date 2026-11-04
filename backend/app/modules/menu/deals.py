from datetime import datetime
from typing import Any, Dict, Optional
from app.timeutil import as_utc, utcnow


def deal_is_current(deal: Dict[str, Any], now: Optional[datetime] = None) -> bool:
    """Active and inside its optional validity window."""
    if not deal.get("is_active", True):
        return False
    now = now or utcnow()
    start, end = as_utc(deal.get("valid_from")), as_utc(deal.get("valid_until"))
    return (start is None or start <= now) and (end is None or end >= now)


def deal_min_total(deal: Dict[str, Any]) -> int:
    return int((deal.get("condition") or {}).get("min_cart_total_paise", 0) or 0)


def deal_discount(deal: Dict[str, Any], subtotal_paise: int) -> int:
    """Discount in paise for a cart subtotal; 0 when the minimum order is not met."""
    if subtotal_paise < deal_min_total(deal):
        return 0
    if deal.get("discount_type") == "percentage":
        discount = (subtotal_paise * int(deal["discount_value"])) // 100
    else:
        discount = int(deal["discount_value"])
    cap = deal.get("max_discount_paise")
    if cap:
        discount = min(discount, int(cap))
    return max(0, min(discount, subtotal_paise))
