"""
Read-only report: restaurants on the GST composition scheme that charged GST anyway.

A restaurant can tick "composition scheme" in its tax settings, but the bill calculation never read that tick:
with "GST enabled" also on, its orders and bills added GST. This lists every restaurant with the composition tick
and, for each, the orders and bills that carry GST.

It changes nothing. Run from backend/:  python -m scripts.report_composition_gst [--csv out.csv]
It reads MONGODB_URI / MONGODB_DB_NAME like the app does: point them at the database you want to check.
"""
import argparse
import asyncio
import csv
import sys
from typing import Any, Dict, List

from app.database import close_mongodb_connection, connect_to_mongodb
from app.timeutil import as_utc

DEAD = ["cancelled", "expired"]


async def build(db) -> List[Dict[str, Any]]:
    rows = []
    async for cafe in db.cafes.find({"tax_config.is_composition_scheme": True}, {"name": 1, "tax_config": 1}):
        cafe_id = str(cafe["_id"])
        tax = cafe.get("tax_config") or {}
        orders = {"cafe_id": cafe_id, "tax_paise": {"$gt": 0}, "order_status": {"$nin": DEAD}}
        agg = await db.orders.aggregate([
            {"$match": orders},
            {"$group": {"_id": None, "n": {"$sum": 1}, "gst": {"$sum": "$tax_paise"},
                        "first": {"$min": "$created_at"}, "last": {"$max": "$created_at"}}},
        ]).to_list(1)
        o = agg[0] if agg else {}
        bills = await db.bills.count_documents({"cafe_id": cafe_id, "tax_breakdown.cgst_paise": {"$gt": 0}})
        first, last = as_utc(o.get("first")), as_utc(o.get("last"))
        rows.append({
            "restaurant": cafe.get("name") or "?",
            "cafe_id": cafe_id,
            "gst_enabled": bool(tax.get("gst_enabled")),
            "gst_rate_percent": tax.get("gst_rate_percent"),
            "has_gstin": bool(tax.get("gstin")),
            "orders_with_gst": int(o.get("n") or 0),
            "gst_charged_rupees": round(int(o.get("gst") or 0) / 100, 2),
            "bills_with_gst": bills,
            "first_affected": first.date().isoformat() if first else "",
            "last_affected": last.date().isoformat() if last else "",
        })
    return rows


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--csv", help="also write the rows to this CSV file")
    args = parser.parse_args()
    db = await connect_to_mongodb()
    try:
        rows = await build(db)
        total_cafes = await db.cafes.count_documents({})
    finally:
        await close_mongodb_connection()

    affected = [r for r in rows if r["orders_with_gst"] or r["bills_with_gst"]]
    print(f"{len(rows)} of {total_cafes} restaurant(s) have the composition scheme ticked; "
          f"{len(affected)} of them charged GST on orders or bills.\n")
    for r in rows:
        print(f"- {r['restaurant']} ({r['cafe_id']}): GST enabled={r['gst_enabled']} rate={r['gst_rate_percent']}% "
              f"GSTIN={'yes' if r['has_gstin'] else 'no'} | orders with GST: {r['orders_with_gst']} "
              f"(Rs {r['gst_charged_rupees']:.2f}) | bills with GST: {r['bills_with_gst']} "
              f"| {r['first_affected'] or '-'} to {r['last_affected'] or '-'}")
    if args.csv:
        fields = list(rows[0].keys()) if rows else ["restaurant"]
        with open(args.csv, "w", newline="", encoding="utf-8") as fh:
            writer = csv.DictWriter(fh, fieldnames=fields)
            writer.writeheader()
            writer.writerows(rows)
        print(f"\nWritten to {args.csv}")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
