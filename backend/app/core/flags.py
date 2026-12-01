"""
Feature flags: switch a new feature on or off without a release, for everyone, for chosen restaurants, or for a
percentage of restaurants (a stable slice, so a restaurant does not flicker in and out).

Each flag is declared in FLAGS with its default. Platform admins override it in `feature_flags`
({_id: key, enabled, cafes_on: [...], cafes_off: [...], percent}); every change is audit-logged.

A feature is shown when its flag is on AND the restaurant's plan includes it (platform/entitlements.py).
"""
import hashlib
import time
from typing import Any, Dict, Optional, Tuple

from app.timeutil import utcnow

# key -> {"default": bool, "label": what it switches}
FLAGS: Dict[str, Dict[str, Any]] = {
    "pos.fast_billing": {
        "default": True,
        "label": "Fast counter billing: item short codes, quick search (initials, 'pnr tk'), 3* quantities, "
                 "F1-F4 quick settle, favourites and recent dishes",
    },
    "kds.stations": {
        "default": True,
        "label": "Station kitchen screens: each station sees only its dishes and bumps them; pass screen; bump times",
    },
    "captain.mode": {
        "default": True,
        "label": "Captain mode: captains take orders at their tables and hold / fire courses",
    },
    "loyalty.program": {
        "default": True,
        "label": "Loyalty points and referrals (each restaurant also switches it on in its own settings)",
    },
    "reservations.booking": {
        "default": True,
        "label": "Table reservations and waitlist (each restaurant also switches it on in its own settings)",
    },
    "screens.foh": {
        "default": True,
        "label": "Front-of-house screens: token display, menu board, kiosk and table buttons",
    },
    "expenses.pnl": {
        "default": True,
        "label": "Expenses with receipts, recurring expenses and the monthly profit & loss",
    },
    "hub.channels": {
        "default": True,
        "label": "Online orders hub: Swiggy, Zomato, ONDC and other channels in one inbox (mock adapters until partner access)",
    },
    "website.ordering": {
        "default": True,
        "label": "Direct ordering (pickup) from the restaurant's own website",
    },
    "inventory.advanced": {
        "default": True,
        "label": "Advanced inventory: raw materials, multi-stage recipes, stock ledger with automatic deduction, food cost",
    },
}

_TTL = 15.0
_cache: Dict[str, Tuple[float, Optional[Dict[str, Any]]]] = {}


def invalidate(key: Optional[str] = None) -> None:
    if key is None:
        _cache.clear()
    else:
        _cache.pop(key, None)


def _bucket(key: str, cafe_id: str) -> int:
    """0-99, stable for a (flag, restaurant) pair."""
    return int(hashlib.sha256(f"{key}:{cafe_id}".encode()).hexdigest()[:8], 16) % 100


async def _override(db, key: str) -> Optional[Dict[str, Any]]:
    now = time.monotonic()
    hit = _cache.get(key)
    if hit and hit[0] > now:
        return hit[1]
    doc = await db.feature_flags.find_one({"_id": key})
    _cache[key] = (now + _TTL, doc)
    return doc


def decide(key: str, cafe_id: Optional[str], override: Optional[Dict[str, Any]]) -> bool:
    default = bool(FLAGS.get(key, {}).get("default", False))
    if not override:
        return default
    if cafe_id and cafe_id in (override.get("cafes_off") or []):
        return False
    if cafe_id and cafe_id in (override.get("cafes_on") or []):
        return True
    percent = override.get("percent")
    if percent is not None and cafe_id:
        return _bucket(key, cafe_id) < int(percent)
    return bool(override.get("enabled", default))


async def flag_on(db, key: str, cafe_id: Optional[str] = None) -> bool:
    return decide(key, cafe_id, await _override(db, key))


async def flags_for(db, cafe_id: Optional[str]) -> Dict[str, bool]:
    """Every flag's value for this restaurant (what the panel uses to show or hide features)."""
    return {key: await flag_on(db, key, cafe_id) for key in FLAGS}


async def set_flag(db, key: str, *, enabled: Optional[bool] = None, cafes_on=None, cafes_off=None,
                   percent: Optional[int] = None, actor: str = "") -> Dict[str, Any]:
    if key not in FLAGS:
        raise KeyError(key)
    fields: Dict[str, Any] = {"updated_at": utcnow(), "updated_by": actor}
    if enabled is not None:
        fields["enabled"] = bool(enabled)
    if cafes_on is not None:
        fields["cafes_on"] = sorted({str(c) for c in cafes_on})
    if cafes_off is not None:
        fields["cafes_off"] = sorted({str(c) for c in cafes_off})
    unset = {}
    if percent is not None:
        if percent < 0:
            unset["percent"] = ""
        else:
            fields["percent"] = max(0, min(100, int(percent)))
    update: Dict[str, Any] = {"$set": fields}
    if unset:
        update["$unset"] = unset
    await db.feature_flags.update_one({"_id": key}, update, upsert=True)
    invalidate(key)
    return await db.feature_flags.find_one({"_id": key}) or {}
