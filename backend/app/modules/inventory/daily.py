"""
The daily routine (M5c PR 5): today's quick count of the key items, the wastage reasons, and the suggested
purchase list. Everything is explainable: a suggestion says which days it averaged and what it subtracted.

Suggested quantity for an ingredient, for the next `days` days:
    forecast = Σ over those days of (average use on that weekday over the last 4 weeks)
    need     = forecast + minimum level − (in stock − held by open orders)
    suggest  = need rounded up to whole packs (when a pack size is set); nothing when need ≤ 0
"Use" is what left stock for orders and batches (sale + batch_out, net of give-backs). Each day's forecast is saved,
so accuracy (how far forecasts were from what was really used) is shown next to the list.
"""
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, List, Optional

from app.modules.inventory.units import show
from app.timeutil import IST, utcnow

WASTAGE_REASONS = [
    {"key": "burnt", "label": "Burnt", "hindi": "जला"},
    {"key": "expired", "label": "Expired", "hindi": "एक्सपायर"},
    {"key": "spilled", "label": "Spilled", "hindi": "गिरा"},
    {"key": "staff_meal", "label": "Staff meal", "hindi": "स्टाफ खाना"},
    {"key": "returned", "label": "Guest returned", "hindi": "वापस आया"},
]
USE_KINDS = ("sale", "sale_reversal", "batch_out")
WEEKS = 4


def _day_start(d: date) -> datetime:
    return datetime.combine(d, time.min, tzinfo=IST).astimezone(timezone.utc)


def today_ist(now: Optional[datetime] = None) -> date:
    return (now or utcnow()).astimezone(IST).date()


async def tracked(db, cafe_id: str, level: str) -> List[Dict[str, Any]]:
    """What the daily count covers: key items on Smart Simple; on Full, the key items, or everything with a minimum."""
    q: Dict[str, Any] = {"cafe_id": cafe_id, "archived": {"$ne": True}}
    rows = await db.ingredients.find({**q, "key": True}).sort("name_lower", 1).to_list(length=500)
    if level == "advanced" and not rows:
        rows = await db.ingredients.find({**q, "min_milli": {"$ne": None}}).sort("name_lower", 1).to_list(length=500)
    return rows


async def daily_use(db, cafe_id: str, ingredient_ids: List[str], start: date, end: date) -> Dict[str, Dict[date, int]]:
    """ingredient id -> IST day -> milli used that day (positive), for days in [start, end)."""
    out: Dict[str, Dict[date, int]] = defaultdict(lambda: defaultdict(int))
    async for m in db.stock_movements.find({"cafe_id": cafe_id, "ingredient_id": {"$in": ingredient_ids}, "kind": {"$in": list(USE_KINDS)},
                                            "at": {"$gte": _day_start(start), "$lt": _day_start(end)}}, {"ingredient_id": 1, "qty_milli": 1, "at": 1}):
        at = m["at"] if m["at"].tzinfo else m["at"].replace(tzinfo=timezone.utc)
        out[m["ingredient_id"]][at.astimezone(IST).date()] += -int(m["qty_milli"])
    return out


def forecast_for(use: Dict[date, int], day: date, today: date) -> Optional[int]:
    """Average use on `day`'s weekday over the last 4 such days before today (None with no history at all)."""
    same = [today - timedelta(days=(today.weekday() - day.weekday()) % 7 or 7) - timedelta(weeks=w) for w in range(WEEKS)]
    seen = [use.get(d, 0) for d in same]
    if not any(use.values()):
        return None
    return max(0, sum(seen) // len(seen))


def round_to_pack(milli: int, pack: Optional[int]) -> int:
    if not pack or pack <= 0:
        return milli
    return -(-milli // pack) * pack


async def suggestions(db, cafe_id: str, level: str, days: int = 1, today: Optional[date] = None) -> Dict[str, Any]:
    today = today or today_ist()
    rows = await tracked(db, cafe_id, level)
    if level == "advanced":  # on Full every raw material can be bought
        seen = {str(r["_id"]) for r in rows}
        rows += [r for r in await db.ingredients.find({"cafe_id": cafe_id, "archived": {"$ne": True}, "kind": "raw"}).to_list(length=2000)
                 if str(r["_id"]) not in seen]
    rows = [r for r in rows if r.get("kind", "raw") == "raw"]  # preps are made, not bought
    ids = [str(r["_id"]) for r in rows]
    use = await daily_use(db, cafe_id, ids, today - timedelta(weeks=WEEKS), today)
    targets = [today + timedelta(days=i) for i in range(days)]
    lines, saved = [], []
    for r in rows:
        rid, base = str(r["_id"]), r.get("base") or "g"
        per_day = [forecast_for(use.get(rid, {}), d, today) for d in targets]
        if all(p is None for p in per_day):
            continue
        forecast = sum(p or 0 for p in per_day)
        free = int(r.get("on_hand_milli") or 0) - int(r.get("held_milli") or 0)
        minimum = int(r.get("min_milli") or 0)
        need = forecast + minimum - free
        saved.append({"ingredient_id": rid, "forecast_milli": forecast, "day": today.isoformat()})
        if need <= 0:
            continue
        qty = round_to_pack(need, r.get("pack_milli"))
        weekday = targets[0].strftime("%A") if days == 1 else f"the next {days} days"
        lines.append({"ingredient_id": rid, "name": r.get("name"), "base": base, "suggest_milli": qty, "suggest_text": show(qty, base),
                      "cost_paise": qty * int(r.get("avg_cost_mp") or 0) // 1_000_000,
                      "why": f"Usually uses {show(forecast, base)} on {weekday} (last {WEEKS} weeks), has {show(free, base)}"
                             + (f", keeps at least {show(minimum, base)}" if minimum else "")})
    if days == 1 and saved:  # one forecast per day, for accuracy later
        await db.purchase_forecasts.update_one({"cafe_id": cafe_id, "day": today.isoformat()},
                                               {"$setOnInsert": {"lines": saved, "created_at": utcnow()}}, upsert=True)
    lines.sort(key=lambda x: -x["cost_paise"])
    return {"day": today.isoformat(), "days": days, "lines": lines, "total_paise": sum(x["cost_paise"] for x in lines),
            "accuracy": await accuracy(db, cafe_id, today)}


async def accuracy(db, cafe_id: str, today: date) -> Optional[Dict[str, Any]]:
    """How close the last 14 days' forecasts were to what was really used (100% = exact)."""
    past = await db.purchase_forecasts.find({"cafe_id": cafe_id, "day": {"$gte": (today - timedelta(days=14)).isoformat(), "$lt": today.isoformat()}}).to_list(length=14)
    if not past:
        return None
    ids = list({line["ingredient_id"] for p in past for line in p["lines"]})
    use = await daily_use(db, cafe_id, ids, today - timedelta(days=15), today)
    errors, total = 0, 0
    for p in past:
        d = date.fromisoformat(p["day"])
        for line in p["lines"]:
            actual = use.get(line["ingredient_id"], {}).get(d, 0)
            errors += abs(actual - int(line["forecast_milli"]))
            total += max(actual, int(line["forecast_milli"]))
    if not total:
        return None
    return {"days": len(past), "percent": max(0, round(100 - errors * 100 / total))}
