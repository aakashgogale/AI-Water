"""
Loyalty rules with no database: how many points an order earns and how much a guest may redeem. All integers.

Settings (per restaurant, `cafes.loyalty`, editable by the owner):
    enabled              off until the owner switches it on
    points_per_100       points per ₹100 spent (on the bill after discounts, before tax)      default 10
    visit_bonus          extra points per paid visit                                          default 0
    multipliers          {item id: 2} double (3 triple ...) points on chosen dishes
    point_value_paise    what 1 point is worth                                                default 10 (₹0.10)
    min_redeem           smallest redemption, in points                                       default 100
    max_redeem_bp        at most this share of the bill can be paid with points (bp)          default 2000 (20%)
    expiry_days          points lapse after this many days without a visit (0 = never)        default 180
    referrer_points / referee_points   rewards when a new guest's first paid order is made with a referral code
    referral_monthly_cap at most this many rewarded referrals per referrer per month          default 10
"""
from typing import Any, Dict, Iterable, Tuple

DEFAULTS: Dict[str, Any] = {
    "enabled": False, "points_per_100": 10, "visit_bonus": 0, "multipliers": {}, "point_value_paise": 10,
    "min_redeem": 100, "max_redeem_bp": 2000, "expiry_days": 180, "referrer_points": 100, "referee_points": 50,
    "referral_monthly_cap": 10,
}
LIMITS = {"points_per_100": (0, 10_000), "visit_bonus": (0, 100_000), "point_value_paise": (1, 10_000), "min_redeem": (0, 1_000_000),
          "max_redeem_bp": (0, 10_000), "expiry_days": (0, 3650), "referrer_points": (0, 1_000_000), "referee_points": (0, 1_000_000),
          "referral_monthly_cap": (0, 1000)}


class LoyaltyError(ValueError):
    pass


def settings_of(cafe: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(DEFAULTS)
    out.update({k: v for k, v in ((cafe or {}).get("loyalty") or {}).items() if k in DEFAULTS})
    return out


def clean_settings(changes: Dict[str, Any]) -> Dict[str, Any]:
    """Validates an owner's change to the rules (integers within sensible bounds)."""
    out: Dict[str, Any] = {}
    for key, value in changes.items():
        if key == "enabled":
            out[key] = bool(value)
        elif key == "multipliers":
            out[key] = {str(k): max(1, min(10, int(v))) for k, v in (value or {}).items()}
        elif key in LIMITS:
            lo, hi = LIMITS[key]
            v = int(value)
            if not lo <= v <= hi:
                raise LoyaltyError(f"{key.replace('_', ' ')} must be between {lo} and {hi}")
            out[key] = v
    return out


def earn_points(rules: Dict[str, Any], lines: Iterable[Dict[str, Any]], subtotal_paise: int, discount_paise: int) -> int:
    """Points for a paid order: the rate on what was paid for the food (after discounts), the visit bonus, and the
    extra for dishes with a multiplier (on their share of the discounted bill)."""
    net = max(0, int(subtotal_paise) - int(discount_paise))
    rate = int(rules["points_per_100"])
    points = net * rate // 10_000 + int(rules["visit_bonus"])
    multipliers = rules.get("multipliers") or {}
    if multipliers and subtotal_paise > 0:
        for line in lines:
            extra = int(multipliers.get(str(line.get("item_id")), 1)) - 1
            if extra > 0:
                share = int(line.get("line_total_paise") or 0) * net // int(subtotal_paise)
                points += share * rate * extra // 10_000
    return max(0, points)


def redeem(rules: Dict[str, Any], wanted_points: int, balance: int, payable_paise: int) -> Tuple[int, int]:
    """(points used, discount in paise) for a redemption, capped by the bill share; raises when not allowed."""
    wanted = int(wanted_points)
    if wanted <= 0:
        return 0, 0
    if wanted > balance:
        raise LoyaltyError(f"Only {balance} points available")
    if wanted < int(rules["min_redeem"]):
        raise LoyaltyError(f"Redeem at least {rules['min_redeem']} points")
    value = int(rules["point_value_paise"])
    cap_paise = max(0, int(payable_paise)) * int(rules["max_redeem_bp"]) // 10_000
    used = min(wanted, cap_paise // value)
    if used < int(rules["min_redeem"]):
        raise LoyaltyError("This bill is too small to use points on")
    return used, used * value
