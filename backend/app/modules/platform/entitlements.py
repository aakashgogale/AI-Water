"""
What each plan includes. Every plan has these entitlements (editable by platform admins on the Plans page);
the server checks them wherever the feature is used, and the restaurant panel shows a lock with an "upgrade"
prompt naming the cheapest plan that has it.

  max_tables               active tables (0 = no limit); stored as the plan's max_tables
  max_staff                staff logins besides the owner (0 = no limit)
  ai_waiter                the AI waiter for guests
  ai_messages_per_month    AI waiter replies per calendar month (0 = no limit)
  ai_menu_tools            menu import from photos, AI photos and descriptions, AI menu review
  storefront_design        own colours, logo, banner and welcome text on the diner pages
  deals                    promo codes and deals (diners stop seeing them on a plan without)
  combos                   combo meals: several dishes sold together at one price (each restaurant can also switch them off)
  guest_crm                guest list with phone numbers and marketing consent
  advanced_analytics       Growth and dish insights
  whatsapp_daily_report    the daily report sent to WhatsApp automatically
  whatsapp_campaigns       WhatsApp offers to guests who opted in (Campaigns)
  campaign_messages_per_month  campaign messages per calendar month (0 = no limit)
"""
import time
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple
from bson import ObjectId
from fastapi import HTTPException, status
from app.timeutil import IST, utcnow

FEATURES: Dict[str, Dict[str, Any]] = {
    "max_tables": {"label": "Tables", "type": "int"},
    "max_staff": {"label": "Staff logins", "type": "int"},
    "ai_waiter": {"label": "AI waiter for guests", "type": "bool"},
    "ai_messages_per_month": {"label": "AI waiter replies per month", "type": "int"},
    "ai_menu_tools": {"label": "AI menu tools (photo import, AI photos and descriptions, AI review)", "type": "bool"},
    "storefront_design": {"label": "Custom storefront design", "type": "bool"},
    "deals": {"label": "Deals and promo codes", "type": "bool"},
    "combos": {"label": "Combo meals", "type": "bool"},
    "guest_crm": {"label": "Guest list and marketing", "type": "bool"},
    "advanced_analytics": {"label": "Growth and dish insights", "type": "bool"},
    "whatsapp_daily_report": {"label": "Daily report on WhatsApp", "type": "bool"},
    "whatsapp_campaigns": {"label": "WhatsApp campaigns to guests", "type": "bool"},
    "campaign_messages_per_month": {"label": "Campaign messages per month", "type": "int"},
    "pos_fast_billing": {"label": "Fast counter billing (short codes, quick search, quick settle)", "type": "bool"},
    "kds_stations": {"label": "Station kitchen screens (bar, tandoor ...), pass screen and bump times", "type": "bool"},
    "captain_mode": {"label": "Captain mode: table-side orders with courses", "type": "bool"},
    "inventory_advanced": {"label": "Advanced inventory: raw materials, recipes, stock ledger, food cost", "type": "bool"},
    "loyalty": {"label": "Loyalty points and referrals", "type": "bool"},
    "reservations": {"label": "Table reservations and waitlist", "type": "bool"},
    "screens": {"label": "Token display, menu board, kiosk and table buttons", "type": "bool"},
    "expenses": {"label": "Expenses and profit & loss", "type": "bool"},
    "aggregator_hub": {"label": "Online orders hub (Swiggy, Zomato, ONDC …), menu sync, payout reconciliation", "type": "bool"},
    "max_channels": {"label": "Online channels (0 = no limit)", "type": "int"},
    "website_ordering": {"label": "Direct online ordering on the restaurant's own website (zero commission)", "type": "bool"},
}

# Matches what each plan's card promises; platform admins change them on the Plans page.
DEFAULTS: Dict[str, Dict[str, Any]] = {
    "free": {"max_tables": 8, "max_staff": 3, "ai_waiter": False, "ai_messages_per_month": 0, "ai_menu_tools": False,
             "storefront_design": False, "deals": False, "combos": True, "guest_crm": False, "advanced_analytics": False, "whatsapp_daily_report": False,
             "whatsapp_campaigns": False, "campaign_messages_per_month": 0, "pos_fast_billing": True, "kds_stations": False, "captain_mode": False, "inventory_advanced": False, "loyalty": False, "reservations": False, "screens": False, "expenses": False, "aggregator_hub": False, "max_channels": 1, "website_ordering": False},
    "pro": {"max_tables": 25, "max_staff": 15, "ai_waiter": True, "ai_messages_per_month": 3000, "ai_menu_tools": True,
            "storefront_design": True, "deals": True, "combos": True, "guest_crm": True, "advanced_analytics": True, "whatsapp_daily_report": True,
            "whatsapp_campaigns": True, "campaign_messages_per_month": 1000, "pos_fast_billing": True, "kds_stations": True, "captain_mode": True, "inventory_advanced": True, "loyalty": True, "reservations": True, "screens": True, "expenses": True, "aggregator_hub": True, "max_channels": 2, "website_ordering": True},
    "enterprise": {"max_tables": 100, "max_staff": 0, "ai_waiter": True, "ai_messages_per_month": 0, "ai_menu_tools": True,
                   "storefront_design": True, "deals": True, "combos": True, "guest_crm": True, "advanced_analytics": True, "whatsapp_daily_report": True,
                   "whatsapp_campaigns": True, "campaign_messages_per_month": 0, "pos_fast_billing": True, "kds_stations": True, "captain_mode": True, "inventory_advanced": True, "loyalty": True, "reservations": True, "screens": True, "expenses": True, "aggregator_hub": True, "max_channels": 0, "website_ordering": True},
}
_UNKNOWN_PLAN = DEFAULTS["free"]
_TTL = 15.0
_cache: Dict[str, Tuple[float, Any]] = {}


def invalidate_entitlements(cafe_id: Optional[str] = None) -> None:
    if cafe_id is None:
        _cache.clear()
    else:
        _cache.pop(f"cafe:{cafe_id}", None)
    _cache.pop("plans", None)


def plan_entitlements(plan: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """A plan's entitlements: its own settings over the defaults for its key; max_tables follows the plan field."""
    plan = plan or {}
    base = dict(DEFAULTS.get(plan.get("key") or "free", _UNKNOWN_PLAN))
    base.update({k: v for k, v in (plan.get("entitlements") or {}).items() if k in FEATURES})
    if plan.get("max_tables") is not None:
        base["max_tables"] = int(plan["max_tables"])
    return base


async def _plans(db) -> List[Dict[str, Any]]:
    now = time.monotonic()
    hit = _cache.get("plans")
    if hit and hit[0] > now:
        return hit[1]
    plans = await db.plans.find({}).to_list(length=50)
    _cache["plans"] = (now + _TTL, plans)
    return plans


async def entitlements_for(db, cafe_id: str) -> Tuple[str, Dict[str, Any]]:
    """(plan key, entitlements) for a restaurant, cached for a few seconds."""
    now = time.monotonic()
    key = f"cafe:{cafe_id}"
    hit = _cache.get(key)
    if hit and hit[0] > now:
        return hit[1]
    cafe = await db.cafes.find_one({"_id": ObjectId(cafe_id) if ObjectId.is_valid(str(cafe_id)) else cafe_id}, {"plan": 1})
    plan_key = ((cafe or {}).get("plan") or "free").lower()
    plan = next((p for p in await _plans(db) if p.get("key") == plan_key), None)
    value = (plan_key, plan_entitlements(plan or {"key": plan_key}))
    _cache[key] = (now + _TTL, value)
    return value


async def feature_enabled(db, cafe_id: str, feature: str) -> bool:
    return bool((await entitlements_for(db, cafe_id))[1].get(feature))


async def upgrade_plan_for(db, feature: str, need: Optional[int] = None) -> Optional[Dict[str, Any]]:
    """The cheapest active plan that includes the feature (or allows `need` of a counted limit)."""
    best = None
    for p in await _plans(db):
        if p.get("status") == "inactive":
            continue
        ent = plan_entitlements(p)
        value = ent.get(feature)
        ok = (value == 0 or (need is not None and value >= need)) if FEATURES[feature]["type"] == "int" else bool(value)
        if ok and (best is None or int(p.get("price_monthly_paise") or 0) < int(best.get("price_monthly_paise") or 0)):
            best = p
    return best


async def plan_limit_error(db, cafe_id: str, feature: str, message: str, need: Optional[int] = None) -> HTTPException:
    """402 with a message the panel shows next to an Upgrade button."""
    plan_key, _ = await entitlements_for(db, cafe_id)
    target = await upgrade_plan_for(db, feature, need)
    suffix = f" Upgrade to {target.get('name')} to unlock it." if target and target.get("key") != plan_key else ""
    return HTTPException(
        status_code=status.HTTP_402_PAYMENT_REQUIRED,
        detail=f"{message}{suffix}",
        headers={"X-Plan-Limit": feature, **({"X-Upgrade-Plan": target["key"]} if target else {})},
    )


async def gate(db, user, feature: str, what: Optional[str] = None) -> None:
    """require_feature for a restaurant user; platform admins acting on a restaurant are never blocked."""
    if getattr(getattr(user, "role", None), "value", None) == "platform_admin":
        return
    await require_feature(db, user.cafe_id, feature, what)


async def require_feature(db, cafe_id: str, feature: str, what: Optional[str] = None) -> None:
    if not await feature_enabled(db, cafe_id, feature):
        plan_key, _ = await entitlements_for(db, cafe_id)
        raise await plan_limit_error(db, cafe_id, feature, f"{what or FEATURES[feature]['label']} is not part of your current plan.")


# --------------------------------------------------------------------------- usage against the limits

def month_start() -> datetime:
    return utcnow().astimezone(IST).replace(day=1, hour=0, minute=0, second=0, microsecond=0)


async def usage_for(db, cafe_id: str) -> Dict[str, int]:
    return {
        "active_tables": await db.tables.count_documents({"cafe_id": cafe_id, "is_active": {"$ne": False}}),
        "staff": await db.staff_users.count_documents({"cafe_id": cafe_id, "role": "staff", "is_active": {"$ne": False}}),
        "ai_messages_this_month": await db.ai_conversations.count_documents({"cafe_id": cafe_id, "created_at": {"$gte": month_start()}}),
        "campaign_messages_this_month": await db.campaign_messages.count_documents(
            {"cafe_id": cafe_id, "status": {"$in": ["sent", "delivered", "read"]}, "sent_at": {"$gte": month_start()}}
        ),
    }


async def check_count(db, cafe_id: str, feature: str, current: int, adding: int, noun: str) -> None:
    """Refuses going over a counted limit (0 means no limit)."""
    _, ent = await entitlements_for(db, cafe_id)
    limit = int(ent.get(feature) or 0)
    if limit and current + adding > limit:
        room = max(0, limit - current)
        raise await plan_limit_error(
            db, cafe_id, feature,
            f"Your plan allows {limit} {noun}" + (f", so you can add {room} more." if room else " and they are all in use."),
            need=current + adding,
        )


async def ai_waiter_state(db, cafe_id: str) -> Dict[str, Any]:
    """Whether a diner can talk to the AI waiter here now, and why not."""
    _, ent = await entitlements_for(db, cafe_id)
    if not ent.get("ai_waiter"):
        return {"available": False, "reason": "plan"}
    limit = int(ent.get("ai_messages_per_month") or 0)
    if limit:
        used = await db.ai_conversations.count_documents({"cafe_id": cafe_id, "created_at": {"$gte": month_start()}})
        if used >= limit:
            return {"available": False, "reason": "monthly_limit", "used": used, "limit": limit}
    return {"available": True}


async def plan_snapshot(db, cafe_id: str) -> Dict[str, Any]:
    """For the panel: the plan's entitlements, current usage and the cheapest plan to upgrade to per locked feature."""
    plan_key, ent = await entitlements_for(db, cafe_id)
    usage = await usage_for(db, cafe_id)
    upgrades = {}
    for feature, meta in FEATURES.items():
        locked = (not ent.get(feature)) if meta["type"] == "bool" else False
        if locked:
            target = await upgrade_plan_for(db, feature)
            upgrades[feature] = {"key": target["key"], "name": target.get("name")} if target else None
    return {"plan": plan_key, "entitlements": ent, "usage": usage, "upgrades": upgrades}
