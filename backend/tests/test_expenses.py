"""
M17 expenses and P&L: the statement's arithmetic, recurring expenses created once per period, retry-safe entries,
voids and corrections, staff seeing only their own, owner-only P&L and exports, CSV escaping, plan and tenants.
"""
from datetime import date, datetime, timedelta, timezone

import pytest

from app.core import flags
from app.database import INDEX_SPECS, _ensure_index
from app.modules.expenses import engine, service
from app.modules.platform.entitlements import invalidate_entitlements
from app.timeutil import IST
from tests.conftest import bearer
from tests.test_staff_permissions import add_staff


def test_statement_arithmetic():
    p = engine.statement(net_sales=100_000, service_charge=5_000, gst_collected=5_000, orders=4, stock_cost=30_000, wastage_cost=2_000,
                         expenses=[{"category": "Rent", "kind": "operating", "amount_paise": 40_000},
                                   {"category": "Raw materials (without inventory)", "kind": "cogs", "amount_paise": 3_000},
                                   {"category": "Rent", "kind": "operating", "amount_paise": 1_000}], inventory_used=True)
    assert p["revenue"]["total_paise"] == 105_000
    assert p["food_cost"]["total_paise"] == 35_000 and p["gross_profit_paise"] == 70_000
    assert p["operating"]["items"] == [{"category": "Rent", "amount_paise": 41_000}]
    assert p["net_profit_paise"] == 29_000 and p["net_margin_bp"] == 29_000 * 10_000 // 105_000
    empty = engine.statement(net_sales=0, service_charge=0, gst_collected=0, orders=0, stock_cost=0, wastage_cost=0, expenses=[], inventory_used=False)
    assert empty["net_margin_bp"] is None


def test_recurring_periods_and_csv_safety():
    monthly = {"every": "month", "day": 7, "start_date": "2026-09-10"}
    assert engine.due_dates(monthly, date(2026, 12, 1)) == [("2026-10", date(2026, 10, 7)), ("2026-11", date(2026, 11, 7))]
    ended = {**monthly, "end_date": "2026-10-31"}
    assert [k for k, _ in engine.due_dates(ended, date(2026, 12, 1))] == ["2026-10"]
    weekly = {"every": "week", "day": 0, "start_date": "2026-11-15"}  # Mondays
    assert [d.isoformat() for _, d in engine.due_dates(weekly, date(2026, 11, 30))] == ["2026-11-16", "2026-11-23", "2026-11-30"]
    for bad in ({"every": "month", "day": 31, "start_date": "2026-01-01"}, {"every": "week", "day": 9, "start_date": "2026-01-01"},
                {"every": "month", "day": 1, "start_date": "2026-05-01", "end_date": "2026-04-01"}, {"every": "day", "day": 1, "start_date": "2026-01-01"}):
        with pytest.raises(engine.ExpenseError):
            engine.check_template(bad)
    text = engine.to_csv(["a", "b"], [["=HYPERLINK(\"x\")", "+91", "plain"]])
    assert "'=HYPERLINK" in text and "'+91" in text and ",plain" in text


@pytest.fixture(autouse=True)
def fresh():
    flags.invalidate()
    invalidate_entitlements()
    yield
    flags.invalidate()
    invalidate_entitlements()


async def _setup(world):
    db = world["db"]
    for spec in INDEX_SPECS:
        if spec[0] in ("expense_categories", "expenses", "recurring_expenses"):
            await _ensure_index(db, spec)
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.expenses": True}})
    invalidate_entitlements()


async def _cat(client, owner, name):
    cats = (await client.get("/v1/expenses/categories", headers=owner)).json()
    return next(c for c in cats if c["name"] == name)["id"]


def _today():
    return datetime.now(timezone.utc).astimezone(IST).date()


@pytest.mark.asyncio
async def test_month_pnl_from_orders_stock_and_expenses(client, world):
    await _setup(world)
    db, cafe, owner = world["db"], world["cafe_a"], bearer(world["owner_a"])
    today = _today()
    now = datetime.now(timezone.utc)
    await db.orders.insert_many([
        {"cafe_id": cafe, "created_at": now, "order_status": "completed", "subtotal_paise": 60_000, "discount_paise": 5_000,
         "service_charge_paise": 2_000, "tax_paise": 3_000},
        {"cafe_id": cafe, "created_at": now, "order_status": "preparing", "subtotal_paise": 20_000, "discount_paise": 0, "tax_paise": 1_000},
        {"cafe_id": cafe, "created_at": now, "order_status": "cancelled", "subtotal_paise": 99_000},
        {"cafe_id": world["cafe_b"], "created_at": now, "order_status": "completed", "subtotal_paise": 77_000},
    ])
    await db.stock_movements.insert_many([
        {"cafe_id": cafe, "kind": "sale", "qty_milli": -2_000, "cost_mp": 10_000_000, "at": now},  # 2 units × ₹100 = ₹200
        {"cafe_id": cafe, "kind": "sale_reversal", "qty_milli": 500, "cost_mp": 10_000_000, "at": now},  # −₹50
        {"cafe_id": cafe, "kind": "wastage", "qty_milli": -100, "cost_mp": 10_000_000, "at": now},  # ₹10
        {"cafe_id": cafe, "kind": "purchase", "qty_milli": 50_000, "cost_mp": 10_000_000, "at": now},  # stock in: not a cost
    ])
    rent = await _cat(client, owner, "Rent")
    raw = await _cat(client, owner, "Raw materials (without inventory)")
    for ref, cat, amount in (("rent-0001", rent, 30_000), ("raw-00001", raw, 2_000)):
        r = await client.post("/v1/expenses", json={"client_ref": ref, "date": today.isoformat(), "category_id": cat, "amount_paise": amount}, headers=owner)
        assert r.status_code == 200, r.text
    void_me = (await client.post("/v1/expenses", json={"client_ref": "oops-0001", "date": today.isoformat(), "category_id": rent, "amount_paise": 999_000}, headers=owner)).json()
    assert (await client.post(f"/v1/expenses/{void_me['id']}/void", json={"reason": "typed twice"}, headers=owner)).json()["voided"] is True
    p = (await client.get("/v1/expenses/pnl", params={"month": today.strftime("%Y-%m")}, headers=owner)).json()
    assert p["revenue"] == {"net_sales_paise": 75_000, "service_charge_paise": 2_000, "total_paise": 77_000, "orders": 2, "gst_collected_paise": 4_000}
    assert p["food_cost"]["stock_paise"] == 15_000 and p["food_cost"]["wastage_paise"] == 1_000 and p["food_cost"]["total_paise"] == 18_000
    assert p["operating"]["total_paise"] == 30_000 and p["net_profit_paise"] == 77_000 - 18_000 - 30_000 and p["inventory_used"]
    trend = (await client.get("/v1/expenses/pnl/trend", params={"months": 3}, headers=owner)).json()
    assert len(trend) == 3 and trend[-1]["net_profit_paise"] == p["net_profit_paise"]
    csv = await client.get("/v1/expenses/pnl/export.csv", params={"months": 2}, headers=owner)
    assert csv.status_code == 200 and csv.headers["content-type"].startswith("text/csv") and "Net profit" in csv.text
    listing = await client.get("/v1/expenses/export.csv", params={"month": today.strftime("%Y-%m")}, headers=owner)
    assert "typed twice" in listing.text  # voids are kept in the export with their reason


@pytest.mark.asyncio
async def test_recurring_created_once_and_retry_safe_entries(client, world):
    await _setup(world)
    db, owner = world["db"], bearer(world["owner_a"])
    today = _today()
    salary = await _cat(client, owner, "Salaries & wages")
    start = (today.replace(day=1) - timedelta(days=40)).replace(day=1)
    t = await client.post("/v1/expenses/recurring", json={"name": "Cook's salary", "category_id": salary, "amount_paise": 1_500_000,
                                                          "every": "month", "day": 1, "start_date": start.isoformat()}, headers=owner)
    assert t.status_code == 200, t.text
    for _ in range(3):
        await client.get("/v1/expenses", headers=owner)
    await service.sweep_once(db)
    made = await db.expenses.count_documents({"recurring_id": t.json()["id"]})
    assert made == 3  # two months back and this one, once each
    await client.patch(f"/v1/expenses/recurring/{t.json()['id']}", json={"active": False}, headers=owner)
    assert await service.materialize(db, world["cafe_a"], today + timedelta(days=40)) == 0
    body = {"client_ref": "petty-0001", "date": today.isoformat(), "category_id": salary, "amount_paise": 5_000}
    a = (await client.post("/v1/expenses", json=body, headers=owner)).json()
    b = (await client.post("/v1/expenses", json=body, headers=owner)).json()
    assert a["id"] == b["id"] and b["created"] is False
    future = await client.post("/v1/expenses", json={**body, "client_ref": "future-001", "date": (today + timedelta(days=5)).isoformat()}, headers=owner)
    assert future.status_code == 400
    gst = await client.post("/v1/expenses", json={**body, "client_ref": "gst-000001", "gst_paise": 9_000}, headers=owner)
    assert gst.status_code == 400
    edited = await client.patch(f"/v1/expenses/{a['id']}", json={"amount_paise": 6_000, "note": "corrected"}, headers=owner)
    assert edited.json()["amount_paise"] == 6_000 and edited.json()["edited"]
    assert await db.audit_logs.count_documents({"action": "expense.change"}) == 1


@pytest.mark.asyncio
async def test_staff_owner_plan_and_tenants(client, world):
    await _setup(world)
    db, owner = world["db"], bearer(world["owner_a"])
    today = _today().isoformat()
    rent = await _cat(client, owner, "Rent")
    await client.post("/v1/expenses", json={"client_ref": "owner-001", "date": today, "category_id": rent, "amount_paise": 50_000}, headers=owner)
    clerk = await add_staff(client, world, "clerk@alpha.com", ["expenses"])
    cook = await add_staff(client, world, "cook@alpha.com", ["orders"])
    mine = await client.post("/v1/expenses", json={"client_ref": "clerk-001", "date": today, "category_id": rent, "amount_paise": 700, "payee": "Milk"}, headers=bearer(clerk))
    assert mine.status_code == 200, mine.text
    seen = (await client.get("/v1/expenses", headers=bearer(clerk))).json()
    assert [e["payee"] for e in seen["items"]] == ["Milk"]  # not the owner's rent
    assert (await client.get("/v1/expenses/pnl", headers=bearer(clerk))).status_code == 403
    assert (await client.post(f"/v1/expenses/{mine.json()['id']}/void", json={"reason": "nope"}, headers=bearer(clerk))).status_code == 403
    assert (await client.get("/v1/expenses", headers=bearer(cook))).status_code == 403
    # Another restaurant: none of it, and can't void it.
    other = bearer(world["owner_b"])
    assert (await client.get("/v1/expenses", headers=other)).json()["items"] == []
    assert (await client.post(f"/v1/expenses/{mine.json()['id']}/void", json={"reason": "steal"}, headers=other)).status_code == 404
    other_rent = await _cat(client, other, "Rent")
    assert other_rent != rent
    cross = await client.post("/v1/expenses", json={"client_ref": "cross-001", "date": today, "category_id": rent, "amount_paise": 100}, headers=other)
    assert cross.status_code == 404  # A's category isn't B's
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.expenses": False}})
    invalidate_entitlements()
    assert (await client.get("/v1/expenses", headers=owner)).status_code == 402
