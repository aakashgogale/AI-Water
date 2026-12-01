"""
Payout reconciliation (Hub PR 5): import a platform's payout file, match it to our orders, flag every mismatch, and
show profit after commission per order and per dish. Free: no platform API needed.

    hub_channels.terms  {commission_bp (e.g. 2200 = 22%), commission_gst_bp (1800), fees_paise (per order), tolerance_paise (100)}
    hub_payouts         {cafe_id, channel, filename, period: {from, to}, rows, results, summary, imported_at, imported_by}

Flags (each with what we expected and what the platform paid):
    not_in_payout     an order we fulfilled in the period that the payout doesn't list
    unknown_order     a payout line with no order of ours
    amount            the order total the platform used differs from ours
    commission        commission ≠ agreed % of the order total
    commission_gst    GST on commission ≠ agreed rate
    fees              fees ≠ the agreed per-order fee
    net               net ≠ total − commission − GST − fees (the platform's own maths)
"""
import csv
import io
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, List, Optional

from bson import ObjectId

from app.modules.hub import registry
from app.modules.hub.adapters import AdapterError
from app.timeutil import IST, utcnow

DEFAULT_TERMS = {"commission_bp": 2000, "commission_gst_bp": 1800, "fees_paise": 0, "tolerance_paise": 100}
FULFILLED = ("ready", "served", "completed")


def terms_of(cfg: Optional[Dict[str, Any]]) -> Dict[str, int]:
    return {k: int(v) for k, v in {**DEFAULT_TERMS, **((cfg or {}).get("terms") or {})}.items()}


def read_csv(content: bytes) -> List[Dict[str, str]]:
    text = content.decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    rows = [{(k or "").strip().lower(): (v or "").strip() for k, v in r.items()} for r in reader]
    if len(rows) > 20_000:
        raise AdapterError("Up to 20,000 lines per file")
    return rows


def check_line(line: Dict[str, Any], order: Optional[Dict[str, Any]], terms: Dict[str, int]) -> List[Dict[str, Any]]:
    """The mismatches on one payout line (empty when everything agrees within the tolerance)."""
    tol = terms["tolerance_paise"]
    flags = []
    if order is None:
        return [{"kind": "unknown_order", "expected": None, "actual": line["gross_paise"]}]
    ours = int(order.get("total_paise") or 0)
    if abs(line["gross_paise"] - ours) > tol:
        flags.append({"kind": "amount", "expected": ours, "actual": line["gross_paise"]})
    want_comm = ours * terms["commission_bp"] // 10_000
    if abs(line["commission_paise"] - want_comm) > tol:
        flags.append({"kind": "commission", "expected": want_comm, "actual": line["commission_paise"]})
    want_gst = line["commission_paise"] * terms["commission_gst_bp"] // 10_000
    if abs(line["commission_gst_paise"] - want_gst) > tol:
        flags.append({"kind": "commission_gst", "expected": want_gst, "actual": line["commission_gst_paise"]})
    if abs(line["fees_paise"] - terms["fees_paise"]) > tol:
        flags.append({"kind": "fees", "expected": terms["fees_paise"], "actual": line["fees_paise"]})
    want_net = line["gross_paise"] - line["commission_paise"] - line["commission_gst_paise"] - line["fees_paise"]
    if abs(line["net_paise"] - want_net) > tol:
        flags.append({"kind": "net", "expected": want_net, "actual": line["net_paise"]})
    return flags


def _bounds(d_from: date, d_to: date):
    start = datetime.combine(d_from, time.min, tzinfo=IST).astimezone(timezone.utc)
    end = datetime.combine(d_to + timedelta(days=1), time.min, tzinfo=IST).astimezone(timezone.utc)
    return start, end


async def reconcile(db, cafe_id: str, channel: str, rows: List[Dict[str, str]], d_from: date, d_to: date) -> Dict[str, Any]:
    adapter = registry.adapter(channel)
    if adapter is None:
        raise AdapterError("Unknown channel")
    lines = adapter.parse_payout(rows)
    cfg = await db.hub_channels.find_one({"cafe_id": cafe_id, "channel": channel}) or {}
    terms = terms_of(cfg)
    start, end = _bounds(d_from, d_to)
    orders = {o["channel"]["external_id"]: o for o in await db.orders.find(
        {"cafe_id": cafe_id, "channel.key": channel, "created_at": {"$gte": start - timedelta(days=2), "$lt": end + timedelta(days=2)}}).to_list(length=50_000)}
    results, seen = [], set()
    for line in lines:
        ext = line["external_id"]
        if not ext:
            continue
        seen.add(ext)
        order = orders.get(ext)
        flags = check_line(line, order, terms)
        results.append({"external_id": ext, "order_id": str(order["_id"]) if order else None, **line, "flags": flags})
    for ext, order in orders.items():
        created = order["created_at"] if order["created_at"].tzinfo else order["created_at"].replace(tzinfo=timezone.utc)
        if ext not in seen and order.get("order_status") in FULFILLED and start <= created < end:
            results.append({"external_id": ext, "order_id": str(order["_id"]), "gross_paise": 0, "commission_paise": 0, "commission_gst_paise": 0,
                             "fees_paise": 0, "net_paise": 0, "flags": [{"kind": "not_in_payout", "expected": int(order.get("total_paise") or 0), "actual": 0}]})
    flagged = [r for r in results if r["flags"]]
    flags_all = [f for r in flagged for f in r["flags"]]
    # Short-paid: orders left out of the payout, and lines whose net is below the platform's own maths.
    owed = sum(f["expected"] for f in flags_all if f["kind"] == "not_in_payout") +         sum(max(0, f["expected"] - f["actual"]) for f in flags_all if f["kind"] == "net")
    # Over-charged: commission, its GST and fees above what was agreed.
    commission_extra = sum(max(0, f["actual"] - f["expected"]) for f in flags_all if f["kind"] in ("commission", "commission_gst", "fees"))
    summary = {"lines": len(lines), "matched": sum(1 for r in results if r["order_id"] and r.get("gross_paise")), "flagged": len(flagged),
               "by_kind": {}, "net_paise": sum(r.get("net_paise", 0) for r in results), "overcharged_paise": commission_extra,
               "short_paid_paise": owed}
    for r in flagged:
        for f in r["flags"]:
            summary["by_kind"][f["kind"]] = summary["by_kind"].get(f["kind"], 0) + 1
    return {"terms": terms, "results": results, "summary": summary}


async def profit(db, cafe_id: str, results: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Per order: what the platform paid minus the food cost; per dish: its share of the payout minus its food cost."""
    from app.modules.inventory.service import dish_costs

    costs = {}
    try:
        for d in await dish_costs(db, cafe_id):
            if not d.get("variant_id"):
                costs[d["item_id"]] = d["cost_paise"]
    except Exception:
        costs = {}
    per_order, per_dish = [], {}
    for r in results:
        if not r.get("order_id") or not r.get("gross_paise"):
            continue
        order = await db.orders.find_one({"_id": ObjectId(r["order_id"])}, {"items": 1, "total_paise": 1, "token_no": 1})
        if not order:
            continue
        items = order.get("items") or []
        lines_total = sum(int(i.get("line_total_paise") or 0) for i in items) or 1
        food = sum(costs.get(str(i.get("item_id")), 0) * int(i.get("quantity") or 1) for i in items)
        per_order.append({"external_id": r["external_id"], "token_no": order.get("token_no"), "gross_paise": r["gross_paise"], "net_paise": r["net_paise"],
                          "commission_paise": r["commission_paise"] + r["commission_gst_paise"] + r["fees_paise"], "food_cost_paise": food,
                          "profit_paise": r["net_paise"] - food})
        for i in items:
            share = r["net_paise"] * int(i.get("line_total_paise") or 0) // lines_total
            d = per_dish.setdefault(i.get("name"), {"name": i.get("name"), "quantity": 0, "net_paise": 0, "food_cost_paise": 0})
            d["quantity"] += int(i.get("quantity") or 1)
            d["net_paise"] += share
            d["food_cost_paise"] += costs.get(str(i.get("item_id")), 0) * int(i.get("quantity") or 1)
    dishes = sorted(({**d, "profit_paise": d["net_paise"] - d["food_cost_paise"]} for d in per_dish.values()), key=lambda x: -x["profit_paise"])
    return {"orders": per_order, "dishes": dishes, "costed": bool(costs)}


def dispute_csv(batch: Dict[str, Any], orders: Dict[str, Dict[str, Any]]) -> str:
    from app.modules.expenses.engine import rupees, to_csv

    rows = []
    for r in batch["results"]:
        for f in r["flags"]:
            o = orders.get(r.get("order_id") or "") or {}
            placed = o.get("created_at")
            rows.append([r["external_id"], f["kind"], rupees(f["expected"]) if f["expected"] is not None else "", rupees(f["actual"]),
                         rupees((f["actual"] or 0) - (f["expected"] or 0)) if f["expected"] is not None else "",
                         placed.astimezone(IST).strftime("%Y-%m-%d %H:%M") if hasattr(placed, "astimezone") else "", o.get("order_status") or "",
                         "; ".join(f"{i.get('quantity')} x {i.get('name')}" for i in o.get("items") or []), rupees(int(o.get("total_paise") or 0)) if o else ""])
    return to_csv(["Platform order", "Problem", "Expected (₹)", "Paid / charged (₹)", "Difference (₹)", "Placed (IST)", "Our status", "Items", "Our total (₹)"], rows)


def now_label() -> str:
    return utcnow().astimezone(IST).strftime("%Y-%m-%d %H:%M")
