"""Expenses and P&L API (M17). Staff with the Expenses right add expenses; everything else is the owner's."""
import datetime as dt
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.core import flags
from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.expenses import engine, service
from app.modules.expenses.engine import ExpenseError
from app.modules.platform.entitlements import gate
from app.modules.platform.service import audit
from app.timeutil import utcnow

router = APIRouter(prefix="/v1/expenses", tags=["Expenses & P&L"])
STAFF = require_roles(UserRole.OWNER, UserRole.STAFF)
OWNER = require_roles(UserRole.OWNER)


async def _on(db, user: StaffUserResponse) -> None:
    if not await flags.flag_on(db, "expenses.pnl", user.cafe_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Expenses are not switched on for this restaurant")
    await gate(db, user, "expenses")


def _actor(user: StaffUserResponse):
    return {"id": str(user.id), "name": getattr(user, "name", None) or user.email}


def _fail(exc: Exception):
    if isinstance(exc, LookupError):
        return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc).strip("'\""))
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


def _month(value: Optional[str]):
    try:
        return engine.parse_month(value) if value else (service.today_ist().year, service.today_ist().month)
    except ExpenseError as exc:
        raise _fail(exc)


# --------------------------------------------------------------------------- categories

class CategoryIn(BaseModel):
    name: str = Field(min_length=2, max_length=40)
    kind: Literal["cogs", "operating"] = "operating"


class CategoryChange(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=40)
    archived: Optional[bool] = None


@router.get("/categories")
async def list_categories(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    return await service.categories(db, user.cafe_id)


@router.post("/categories")
async def add_category(data: CategoryIn, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    from pymongo.errors import DuplicateKeyError

    await _on(db, user)
    await service.ensure_categories(db, user.cafe_id)
    name = data.name.strip()
    try:
        await db.expense_categories.insert_one({"cafe_id": user.cafe_id, "name": name, "name_lower": name.lower(), "kind": data.kind,
                                                "archived": False, "created_at": utcnow()})
    except DuplicateKeyError:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"There is already a category called {name}")
    return await service.categories(db, user.cafe_id)


@router.patch("/categories/{category_id}")
async def change_category(category_id: str, data: CategoryChange, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """Rename or hide. A category's kind never changes, so past months' P&L stay the same."""
    from pymongo.errors import DuplicateKeyError

    await _on(db, user)
    try:
        cat = await service.category(db, user.cafe_id, category_id)
    except LookupError as exc:
        raise _fail(exc)
    sets = {}
    if data.name:
        sets.update({"name": data.name.strip(), "name_lower": data.name.strip().lower()})
    if data.archived is not None:
        sets["archived"] = data.archived
    if sets:
        try:
            await db.expense_categories.update_one({"_id": cat["_id"]}, {"$set": sets})
        except DuplicateKeyError:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="There is already a category with that name")
        if "name" in sets:  # past expenses show the new name too (the id never changes)
            await db.expenses.update_many({"cafe_id": user.cafe_id, "category_id": category_id}, {"$set": {"category": sets["name"]}})
    return await service.categories(db, user.cafe_id)


# --------------------------------------------------------------------------- expenses

class ExpenseIn(BaseModel):
    client_ref: str = Field(min_length=6, max_length=64)
    date: dt.date
    category_id: str = Field(min_length=1, max_length=64)
    amount_paise: int = Field(gt=0, le=10_000_000_000)
    gst_paise: int = Field(default=0, ge=0, le=10_000_000_000)
    paid_by: Literal["cash", "upi", "card", "bank", "other"] = "cash"
    payee: str = Field(default="", max_length=80)
    note: str = Field(default="", max_length=300)
    receipt_url: Optional[str] = Field(default=None, max_length=500)


class ExpenseChange(BaseModel):
    date: Optional[dt.date] = None
    category_id: Optional[str] = Field(default=None, max_length=64)
    amount_paise: Optional[int] = Field(default=None, gt=0, le=10_000_000_000)
    gst_paise: Optional[int] = Field(default=None, ge=0, le=10_000_000_000)
    paid_by: Optional[Literal["cash", "upi", "card", "bank", "other"]] = None
    payee: Optional[str] = Field(default=None, max_length=80)
    note: Optional[str] = Field(default=None, max_length=300)
    receipt_url: Optional[str] = Field(default=None, max_length=500)


class VoidIn(BaseModel):
    reason: str = Field(min_length=3, max_length=120)


@router.get("")
async def list_expenses(month: Optional[str] = Query(default=None), category_id: Optional[str] = Query(default=None, max_length=64),
                        user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """A month's expenses. Staff see only the ones they added."""
    await _on(db, user)
    y, m = _month(month)
    await service.materialize(db, user.cafe_id)
    q = {"cafe_id": user.cafe_id, "month": f"{y:04d}-{m:02d}"}
    if category_id:
        q["category_id"] = category_id
    if user.role == UserRole.STAFF:
        q["created_by.id"] = str(user.id)
    rows = await db.expenses.find(q).sort([("date", -1), ("created_at", -1)]).to_list(length=5000)
    live = [r for r in rows if not r.get("voided")]
    by_cat = {}
    for r in live:
        by_cat[r["category"]] = by_cat.get(r["category"], 0) + r["amount_paise"]
    return {"month": f"{y:04d}-{m:02d}", "items": [service.view(r) for r in rows], "total_paise": sum(r["amount_paise"] for r in live),
            "gst_paise": sum(r.get("gst_paise", 0) for r in live),
            "by_category": sorted(({"category": c, "amount_paise": a} for c, a in by_cat.items()), key=lambda x: -x["amount_paise"])}


@router.post("")
async def add_expense(data: ExpenseIn, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    try:
        doc, created = await service.create(db, user.cafe_id, data.model_dump(mode="json"), _actor(user))
    except (ExpenseError, LookupError) as exc:
        raise _fail(exc)
    if created:
        await audit(db, user, "expense.create", "expense", str(doc["_id"]), {"amount_paise": doc["amount_paise"], "category": doc["category"]})
    return {**service.view(doc), "created": created}


@router.patch("/{expense_id}")
async def change_expense(expense_id: str, data: ExpenseChange, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """A correction by the owner: the old values are kept in the expense's edit history and the audit log."""
    await _on(db, user)
    doc = await db.expenses.find_one({"_id": service._oid(expense_id), "cafe_id": user.cafe_id, "voided": False})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Expense not found (or voided)")
    changes = data.model_dump(exclude_none=True, mode="json")
    sets = {}
    try:
        if "date" in changes:
            day = service._clean_date(changes["date"])
            sets.update({"date": day.isoformat(), "month": engine.month_key(day)})
        if "category_id" in changes:
            cat = await service.category(db, user.cafe_id, changes["category_id"])
            sets.update({"category_id": str(cat["_id"]), "category": cat["name"], "kind": cat["kind"]})
    except (ExpenseError, LookupError) as exc:
        raise _fail(exc)
    for key in ("amount_paise", "gst_paise", "paid_by", "payee", "note", "receipt_url"):
        if key in changes:
            sets[key] = changes[key]
    if sets.get("gst_paise", doc.get("gst_paise", 0)) > sets.get("amount_paise", doc["amount_paise"]):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="GST can't be more than the amount")
    if not sets:
        return service.view(doc)
    before = {k: doc.get(k) for k in sets}
    await db.expenses.update_one({"_id": doc["_id"]}, {"$set": sets, "$push": {"edits": {"at": utcnow(), "by": _actor(user)["name"], "before": before}}})
    await audit(db, user, "expense.change", "expense", expense_id, {"before": before, "after": sets})
    return service.view(await db.expenses.find_one({"_id": doc["_id"]}))


@router.post("/{expense_id}/void")
async def void_expense(expense_id: str, data: VoidIn, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _on(db, user)
    res = await db.expenses.update_one({"_id": service._oid(expense_id), "cafe_id": user.cafe_id, "voided": False},
                                       {"$set": {"voided": True, "void_reason": data.reason.strip(), "voided_by": _actor(user)["name"], "voided_at": utcnow()}})
    if not res.matched_count:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Expense not found (or already voided)")
    await audit(db, user, "expense.void", "expense", expense_id, {"reason": data.reason})
    return service.view(await db.expenses.find_one({"_id": service._oid(expense_id)}))


# --------------------------------------------------------------------------- recurring

class RecurringIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    category_id: str = Field(min_length=1, max_length=64)
    amount_paise: int = Field(gt=0, le=10_000_000_000)
    paid_by: Literal["cash", "upi", "card", "bank", "other"] = "bank"
    payee: str = Field(default="", max_length=80)
    every: Literal["month", "week"] = "month"
    day: int = Field(ge=0, le=28)
    start_date: dt.date
    end_date: Optional[dt.date] = None


class RecurringChange(BaseModel):
    active: Optional[bool] = None
    amount_paise: Optional[int] = Field(default=None, gt=0, le=10_000_000_000)
    end_date: Optional[dt.date] = None
    name: Optional[str] = Field(default=None, min_length=2, max_length=60)


def _recurring_view(t):
    return {"id": str(t["_id"]), "name": t["name"], "category_id": t["category_id"], "amount_paise": t["amount_paise"], "paid_by": t.get("paid_by"),
            "payee": t.get("payee") or "", "every": t["every"], "day": t["day"], "start_date": t["start_date"], "end_date": t.get("end_date"),
            "active": t["active"]}


@router.get("/recurring")
async def list_recurring(user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _on(db, user)
    rows = await db.recurring_expenses.find({"cafe_id": user.cafe_id}).sort("created_at", 1).to_list(length=200)
    return [_recurring_view(t) for t in rows]


@router.post("/recurring")
async def add_recurring(data: RecurringIn, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _on(db, user)
    body = data.model_dump(mode="json")
    try:
        engine.check_template(body)
        await service.category(db, user.cafe_id, data.category_id)
    except (ExpenseError, LookupError) as exc:
        raise _fail(exc)
    doc = {**body, "cafe_id": user.cafe_id, "active": True, "created_at": utcnow()}
    await db.recurring_expenses.insert_one(doc)
    await audit(db, user, "expense.recurring.create", "recurring_expense", str(doc["_id"]), body)
    await service.materialize(db, user.cafe_id)
    return _recurring_view(doc)


@router.patch("/recurring/{template_id}")
async def change_recurring(template_id: str, data: RecurringChange, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """Pause / resume, a new amount from the next period, or an end date. Expenses already created stay."""
    await _on(db, user)
    t = await db.recurring_expenses.find_one({"_id": service._oid(template_id), "cafe_id": user.cafe_id})
    if not t:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Recurring expense not found")
    sets = data.model_dump(exclude_none=True, mode="json")
    try:
        engine.check_template({**t, **sets})
    except ExpenseError as exc:
        raise _fail(exc)
    if sets:
        await db.recurring_expenses.update_one({"_id": t["_id"]}, {"$set": sets})
        await audit(db, user, "expense.recurring.change", "recurring_expense", template_id, sets)
    return _recurring_view(await db.recurring_expenses.find_one({"_id": t["_id"]}))


# --------------------------------------------------------------------------- P&L and exports (owner)

@router.get("/pnl")
async def get_pnl(month: Optional[str] = Query(default=None), user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _on(db, user)
    y, m = _month(month)
    await service.materialize(db, user.cafe_id)
    return await service.pnl(db, user.cafe_id, y, m)


@router.get("/pnl/trend")
async def get_trend(months: int = Query(default=12, ge=1, le=24), user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _on(db, user)
    await service.materialize(db, user.cafe_id)
    return await service.trend(db, user.cafe_id, months)


def _csv(name: str, text: str) -> Response:
    return Response(content=text.encode("utf-8"), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


@router.get("/export.csv")
async def export_expenses(month: Optional[str] = Query(default=None), user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _on(db, user)
    y, m = _month(month)
    rows = await db.expenses.find({"cafe_id": user.cafe_id, "month": f"{y:04d}-{m:02d}"}).sort("date", 1).to_list(length=20_000)
    text = engine.to_csv(
        ["Date", "Category", "Type", "Amount (₹)", "GST (₹)", "Paid by", "Payee", "Note", "Receipt", "Added by", "Voided", "Void reason"],
        ([r["date"], r["category"], "Food cost" if r["kind"] == "cogs" else "Operating", engine.rupees(r["amount_paise"]),
          engine.rupees(r.get("gst_paise", 0)), r["paid_by"], r.get("payee", ""), r.get("note", ""), r.get("receipt_url") or "",
          (r.get("created_by") or {}).get("name") or "", "yes" if r.get("voided") else "", r.get("void_reason") or ""] for r in rows))
    await audit(db, user, "expense.export", "cafe", user.cafe_id, {"month": f"{y:04d}-{m:02d}", "rows": len(rows)})
    return _csv(f"expenses-{y:04d}-{m:02d}.csv", text)


@router.get("/pnl/export.csv")
async def export_pnl(months: int = Query(default=12, ge=1, le=24), user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _on(db, user)
    rows = []
    today = service.today_ist()
    for back in range(months - 1, -1, -1):
        y, m = engine.add_months(today.year, today.month, -back)
        p = await service.pnl(db, user.cafe_id, y, m)
        rows.append([p["month"], p["revenue"]["orders"], engine.rupees(p["revenue"]["net_sales_paise"]), engine.rupees(p["revenue"]["service_charge_paise"]),
                     engine.rupees(p["revenue"]["total_paise"]), engine.rupees(p["food_cost"]["total_paise"]), engine.rupees(p["gross_profit_paise"]),
                     engine.rupees(p["operating"]["total_paise"]), engine.rupees(p["net_profit_paise"]), engine.rupees(p["revenue"]["gst_collected_paise"])])
    text = engine.to_csv(["Month", "Orders", "Food sales (₹)", "Service charge (₹)", "Revenue (₹)", "Food cost (₹)", "Gross profit (₹)",
                          "Operating expenses (₹)", "Net profit (₹)", "GST collected (₹)"], rows)
    await audit(db, user, "pnl.export", "cafe", user.cafe_id, {"months": months})
    return _csv(f"profit-and-loss-{today.isoformat()}.csv", text)
