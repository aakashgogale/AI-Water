"""
Expenses and P&L (M17).

    expense_categories {cafe_id, name, name_lower (unique per restaurant), kind: cogs|operating, archived, created_at}
    expenses           {cafe_id, client_ref (unique per restaurant), date "YYYY-MM-DD" (IST), month "YYYY-MM", category_id,
                        category, kind, amount_paise, gst_paise, paid_by, payee, note, receipt_url, recurring_id,
                        created_by {id, name}, created_at, voided, void_reason, voided_by, voided_at, edits[]}
    recurring_expenses {cafe_id, name, category_id, amount_paise, paid_by, payee, every: month|week, day, start_date,
                        end_date, active, created_at}

An expense is never deleted: a void keeps it (with who and why) and leaves it out of totals.
"""
import asyncio
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

from bson import ObjectId
from pymongo.errors import DuplicateKeyError

from app.logging import logger
from app.modules.expenses import engine
from app.modules.expenses.engine import ExpenseError
from app.timeutil import IST, month_bounds, utcnow

SWEEP_SECONDS = 3600
COUNTED = ("new", "preparing", "ready", "served", "completed")  # orders whose dishes were (being) made


def _oid(value):
    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


def today_ist(now: Optional[datetime] = None) -> date:
    return (now or utcnow()).astimezone(IST).date()


async def program_on(db, cafe_id: str) -> bool:
    from app.core import flags
    from app.modules.platform.entitlements import feature_enabled

    return await flags.flag_on(db, "expenses.pnl", cafe_id) and await feature_enabled(db, cafe_id, "expenses")


# --------------------------------------------------------------------------- categories

async def ensure_categories(db, cafe_id: str) -> None:
    if await db.expense_categories.find_one({"cafe_id": cafe_id}, {"_id": 1}):
        return
    now = utcnow()
    for name, kind in engine.DEFAULT_CATEGORIES:
        try:
            await db.expense_categories.insert_one({"cafe_id": cafe_id, "name": name, "name_lower": name.lower(), "kind": kind,
                                                    "archived": False, "created_at": now})
        except DuplicateKeyError:
            pass


async def categories(db, cafe_id: str) -> List[Dict[str, Any]]:
    await ensure_categories(db, cafe_id)
    rows = await db.expense_categories.find({"cafe_id": cafe_id}).sort("name_lower", 1).to_list(length=200)
    return [{"id": str(r["_id"]), "name": r["name"], "kind": r["kind"], "archived": bool(r.get("archived"))} for r in rows]


async def category(db, cafe_id: str, category_id: str) -> Dict[str, Any]:
    cat = await db.expense_categories.find_one({"_id": _oid(category_id), "cafe_id": cafe_id})
    if not cat:
        raise LookupError("Category not found")
    return cat


# --------------------------------------------------------------------------- expenses

def _clean_date(value: str) -> date:
    try:
        return date.fromisoformat(str(value))
    except ValueError:
        raise ExpenseError("Dates look like 2026-12-01")


async def create(db, cafe_id: str, data: Dict[str, Any], actor: Dict[str, str], *, recurring_id: Optional[str] = None) -> Tuple[Dict[str, Any], bool]:
    """(expense, created). The same client_ref returns the first one."""
    ref = str(data.get("client_ref") or "").strip()
    if not ref:
        raise ExpenseError("client_ref is required")
    found = await db.expenses.find_one({"cafe_id": cafe_id, "client_ref": ref})
    if found:
        return found, False
    day = _clean_date(data["date"])
    if day > today_ist() + timedelta(days=1):
        raise ExpenseError("An expense can't be in the future")
    amount = int(data["amount_paise"])
    gst = int(data.get("gst_paise") or 0)
    if amount <= 0:
        raise ExpenseError("The amount must be more than zero")
    if gst < 0 or gst > amount:
        raise ExpenseError("GST can't be more than the amount")
    paid_by = data.get("paid_by") or "cash"
    if paid_by not in engine.PAID_BY:
        raise ExpenseError(f"Paid by is one of {', '.join(engine.PAID_BY)}")
    cat = await category(db, cafe_id, data["category_id"])
    if cat.get("archived") and not recurring_id:
        raise ExpenseError(f"{cat['name']} is hidden; pick another category")
    doc = {"_id": ObjectId(), "cafe_id": cafe_id, "client_ref": ref, "date": day.isoformat(), "month": engine.month_key(day),
           "category_id": str(cat["_id"]), "category": cat["name"], "kind": cat["kind"], "amount_paise": amount, "gst_paise": gst,
           "paid_by": paid_by, "payee": str(data.get("payee") or "").strip()[:80], "note": str(data.get("note") or "").strip()[:300],
           "receipt_url": (str(data.get("receipt_url") or "").strip()[:500] or None), "recurring_id": recurring_id,
           "created_by": {"id": actor.get("id"), "name": actor.get("name")}, "created_at": utcnow(), "voided": False, "edits": []}
    try:
        await db.expenses.insert_one(doc)
    except DuplicateKeyError:
        return await db.expenses.find_one({"cafe_id": cafe_id, "client_ref": ref}), False
    return doc, True


def view(e: Dict[str, Any]) -> Dict[str, Any]:
    return {"id": str(e["_id"]), "date": e["date"], "category_id": e["category_id"], "category": e["category"], "kind": e["kind"],
            "amount_paise": e["amount_paise"], "gst_paise": e.get("gst_paise", 0), "paid_by": e["paid_by"], "payee": e.get("payee") or "",
            "note": e.get("note") or "", "receipt_url": e.get("receipt_url"), "recurring": bool(e.get("recurring_id")),
            "created_by": (e.get("created_by") or {}).get("name"), "created_at": e.get("created_at"), "voided": bool(e.get("voided")),
            "void_reason": e.get("void_reason"), "edited": bool(e.get("edits"))}


# --------------------------------------------------------------------------- recurring

async def materialize(db, cafe_id: str, today: Optional[date] = None) -> int:
    """Creates each recurring expense's arrived periods once (keyed by template and period)."""
    today = today or today_ist()
    made = 0
    async for t in db.recurring_expenses.find({"cafe_id": cafe_id, "active": True}):
        for period, day in engine.due_dates(t, today):
            try:
                _, created = await create(db, cafe_id, {
                    "client_ref": f"recur:{t['_id']}:{period}", "date": day.isoformat(), "category_id": t["category_id"],
                    "amount_paise": t["amount_paise"], "paid_by": t.get("paid_by") or "bank", "payee": t.get("payee") or "",
                    "note": f"{t['name']} (repeats every {t['every']})"}, {"id": "system", "name": "Recurring"}, recurring_id=str(t["_id"]))
            except (ExpenseError, LookupError) as exc:
                logger.warning(f"Recurring expense {t['_id']} skipped: {exc}")
                break
            made += int(created)
    return made


async def sweep_once(db) -> int:
    n = 0
    for cafe_id in await db.recurring_expenses.distinct("cafe_id", {"active": True}):
        n += await materialize(db, cafe_id)
    return n


async def run_sweeper(db) -> None:
    while True:
        try:
            await sweep_once(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning(f"Recurring expenses sweep failed: {exc}")
        await asyncio.sleep(SWEEP_SECONDS)


# --------------------------------------------------------------------------- P&L

async def pnl(db, cafe_id: str, year: int, month: int) -> Dict[str, Any]:
    start, end = month_bounds(year, month)
    net_sales = service = gst = orders = 0
    async for o in db.orders.find({"cafe_id": cafe_id, "created_at": {"$gte": start, "$lt": end}, "order_status": {"$in": list(COUNTED)}},
                                  {"subtotal_paise": 1, "discount_paise": 1, "service_charge_paise": 1, "tax_paise": 1}):
        net_sales += int(o.get("subtotal_paise") or 0) - int(o.get("discount_paise") or 0)
        service += int(o.get("service_charge_paise") or 0)
        gst += int(o.get("tax_paise") or 0)
        orders += 1
    stock_mp = wastage_mp = 0
    used = False
    async for m in db.stock_movements.find({"cafe_id": cafe_id, "at": {"$gte": start, "$lt": end}, "kind": {"$in": ["sale", "sale_reversal", "wastage"]}},
                                           {"kind": 1, "qty_milli": 1, "cost_mp": 1}):
        used = True
        cost = -int(m["qty_milli"]) * int(m.get("cost_mp") or 0)
        if m["kind"] == "wastage":
            wastage_mp += cost
        else:
            stock_mp += cost
    expenses = await db.expenses.find({"cafe_id": cafe_id, "month": f"{year:04d}-{month:02d}", "voided": False},
                                      {"category": 1, "kind": 1, "amount_paise": 1}).to_list(length=10_000)
    out = engine.statement(net_sales=net_sales, service_charge=service, gst_collected=gst, orders=orders,
                           stock_cost=stock_mp // 1_000_000, wastage_cost=wastage_mp // 1_000_000, expenses=expenses, inventory_used=used)
    return {"month": f"{year:04d}-{month:02d}", **out}


async def trend(db, cafe_id: str, months: int, today: Optional[date] = None) -> List[Dict[str, Any]]:
    today = today or today_ist()
    out = []
    for back in range(months - 1, -1, -1):
        y, m = engine.add_months(today.year, today.month, -back)
        p = await pnl(db, cafe_id, y, m)
        out.append({"month": p["month"], "revenue_paise": p["revenue"]["total_paise"], "food_cost_paise": p["food_cost"]["total_paise"],
                    "operating_paise": p["operating"]["total_paise"], "net_profit_paise": p["net_profit_paise"], "orders": p["revenue"]["orders"]})
    return out
