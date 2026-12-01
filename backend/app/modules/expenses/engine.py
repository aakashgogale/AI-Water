"""
Expenses and P&L (M17): the pure rules (no database). Money is integer paise; days and months are IST.
"""
import csv
import io
from datetime import date, timedelta
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

DEFAULT_CATEGORIES: List[Tuple[str, str]] = [
    ("Rent", "operating"), ("Salaries & wages", "operating"), ("Electricity & water", "operating"), ("Gas & fuel", "operating"),
    ("Repairs & maintenance", "operating"), ("Marketing", "operating"), ("Packaging", "operating"),
    ("Platform & bank fees", "operating"), ("Raw materials (without inventory)", "cogs"), ("Other", "operating"),
]
KINDS = ("cogs", "operating")
PAID_BY = ("cash", "upi", "card", "bank", "other")
BACKFILL_DAYS = 400  # a recurring expense started long ago fills at most this far back


class ExpenseError(ValueError):
    pass


def month_key(d: date) -> str:
    return f"{d.year:04d}-{d.month:02d}"


def parse_month(value: str) -> Tuple[int, int]:
    try:
        y, m = value.split("-")
        y, m = int(y), int(m)
        if not (2000 <= y <= 2100 and 1 <= m <= 12):
            raise ValueError
        return y, m
    except (ValueError, AttributeError):
        raise ExpenseError("Months look like 2026-12")


def add_months(y: int, m: int, n: int) -> Tuple[int, int]:
    i = y * 12 + (m - 1) + n
    return i // 12, i % 12 + 1


def due_dates(template: Dict[str, Any], today: date) -> List[Tuple[str, date]]:
    """(period key, date) for every period of a recurring expense that has arrived and has not ended."""
    start = date.fromisoformat(template["start_date"])
    end = date.fromisoformat(template["end_date"]) if template.get("end_date") else None
    first = max(start, today - timedelta(days=BACKFILL_DAYS))
    last = min(today, end) if end else today
    out: List[Tuple[str, date]] = []
    if last < first:
        return out
    if template["every"] == "month":
        day = int(template["day"])
        y, m = first.year, first.month
        while (y, m) <= (last.year, last.month):
            d = date(y, m, day)
            if first <= d <= last:
                out.append((f"{y:04d}-{m:02d}", d))
            y, m = add_months(y, m, 1)
    elif template["every"] == "week":
        weekday = int(template["day"])
        d = first + timedelta(days=(weekday - first.weekday()) % 7)
        while d <= last:
            iso = d.isocalendar()
            out.append((f"{iso[0]:04d}-W{iso[1]:02d}", d))
            d += timedelta(days=7)
    else:
        raise ExpenseError("every is month or week")
    return out


def check_template(t: Dict[str, Any]) -> None:
    if t.get("every") not in ("month", "week"):
        raise ExpenseError("Repeat every month or every week")
    day = int(t.get("day", 0))
    if t["every"] == "month" and not 1 <= day <= 28:
        raise ExpenseError("Day of the month is 1 to 28 (so every month has it)")
    if t["every"] == "week" and not 0 <= day <= 6:
        raise ExpenseError("Day of the week is 0 (Monday) to 6 (Sunday)")
    try:
        start = date.fromisoformat(t["start_date"])
        end = date.fromisoformat(t["end_date"]) if t.get("end_date") else None
    except (KeyError, TypeError, ValueError):
        raise ExpenseError("Dates look like 2026-12-01")
    if end and end < start:
        raise ExpenseError("The end date is before the start")


def statement(*, net_sales: int, service_charge: int, gst_collected: int, orders: int, stock_cost: int, wastage_cost: int,
              expenses: Sequence[Dict[str, Any]], inventory_used: bool) -> Dict[str, Any]:
    """The month's P&L. `expenses`: [{category, kind, amount_paise}] (not voided)."""
    by_cat: Dict[Tuple[str, str], int] = {}
    for e in expenses:
        key = (e["kind"], e["category"])
        by_cat[key] = by_cat.get(key, 0) + int(e["amount_paise"])
    cogs_expenses = [{"category": c, "amount_paise": a} for (k, c), a in sorted(by_cat.items()) if k == "cogs"]
    operating = sorted(({"category": c, "amount_paise": a} for (k, c), a in by_cat.items() if k == "operating"), key=lambda r: -r["amount_paise"])
    revenue = net_sales + service_charge
    food_cost = stock_cost + wastage_cost + sum(r["amount_paise"] for r in cogs_expenses)
    gross = revenue - food_cost
    opex = sum(r["amount_paise"] for r in operating)
    net = gross - opex

    def bp(x: int) -> Optional[int]:
        return (x * 10_000 // revenue) if revenue else None

    return {
        "revenue": {"net_sales_paise": net_sales, "service_charge_paise": service_charge, "total_paise": revenue, "orders": orders,
                    "gst_collected_paise": gst_collected},
        "food_cost": {"stock_paise": stock_cost, "wastage_paise": wastage_cost, "expenses": cogs_expenses, "total_paise": food_cost,
                      "food_cost_bp": bp(food_cost)},
        "gross_profit_paise": gross, "gross_margin_bp": bp(gross),
        "operating": {"items": operating, "total_paise": opex},
        "net_profit_paise": net, "net_margin_bp": bp(net),
        "inventory_used": inventory_used,
    }


def safe_cell(value: Any) -> Any:
    """A spreadsheet runs a cell that starts with = + - @ (or a tab / CR) as a formula; prefix it so it stays text."""
    if isinstance(value, str) and value and value[0] in "=+-@\t\r":
        return "'" + value
    return value


def to_csv(header: Iterable[str], rows: Iterable[Iterable[Any]]) -> str:
    buf = io.StringIO()
    buf.write("﻿")  # Excel reads ₹ and other UTF-8 correctly with a BOM
    w = csv.writer(buf)
    w.writerow(list(header))
    for row in rows:
        w.writerow([safe_cell(v) for v in row])
    return buf.getvalue()


def rupees(paise: int) -> str:
    return f"{paise / 100:.2f}"
