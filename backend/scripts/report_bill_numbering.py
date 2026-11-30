"""
Read-only report: did the old calendar-year bill counter break a financial-year series?

Bills were numbered FY<yy>-<seq> with <yy> = the UTC calendar year, so the counter restarted every 1 January
instead of every 1 April (the Indian financial year). This report groups every restaurant's bills by the
financial year they were issued in (IST) and shows:

  * series      the number prefixes used inside that FY (two prefixes = the 1 January restart happened)
  * repeats     sequence numbers that appear more than once inside the FY across those prefixes
                (FY25-00012 and FY26-00012 both issued in FY 2025-26)
  * exact_dups  identical bill numbers (should always be 0: a unique index forbids them)

It changes nothing. Run from backend/:  python -m scripts.report_bill_numbering [--csv out.csv]
It reads MONGODB_URI / MONGODB_DB_NAME like the app does: point them at the database you want to check.
"""
import argparse
import asyncio
import csv
import re
import sys
from collections import Counter, defaultdict
from typing import Any, Dict, List

from app.database import close_mongodb_connection, connect_to_mongodb
from app.modules.billing.gst import financial_year
from app.timeutil import as_utc

NUMBER = re.compile(r"^(?P<series>.*?)(?P<seq>\d+)$")


def split_number(number: str):
    m = NUMBER.match(number or "")
    return (m.group("series"), int(m.group("seq"))) if m else (number or "", None)


async def build(db) -> List[Dict[str, Any]]:
    names = {str(c["_id"]): c.get("name") or "?" async for c in db.cafes.find({}, {"name": 1})}
    per: Dict[tuple, List[Dict[str, Any]]] = defaultdict(list)
    async for bill in db.bills.find({}, {"cafe_id": 1, "bill_number": 1, "created_at": 1}):
        created = as_utc(bill.get("created_at"))
        fy = financial_year(created) if created else "unknown"
        per[(bill.get("cafe_id"), fy)].append(bill)

    rows = []
    for (cafe_id, fy), bills in sorted(per.items(), key=lambda kv: (names.get(kv[0][0], ""), kv[0][1])):
        numbers = [str(b.get("bill_number") or "") for b in bills]
        parts = [split_number(n) for n in numbers]
        series = Counter(s for s, _ in parts)
        seqs = Counter(q for _, q in parts if q is not None)
        rows.append({
            "restaurant": names.get(str(cafe_id), "(deleted restaurant)"),
            "cafe_id": cafe_id,
            "financial_year": fy,
            "bills": len(bills),
            "series": " + ".join(f"{s or '(none)'} x{n}" for s, n in sorted(series.items())),
            "restarted_inside_fy": len(series) > 1,
            "repeated_sequence_numbers": sum(1 for n in seqs.values() if n > 1),
            "exact_duplicates": sum(n - 1 for n in Counter(numbers).values() if n > 1),
        })
    return rows


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--csv", help="also write the rows to this CSV file")
    args = parser.parse_args()
    db = await connect_to_mongodb()
    try:
        rows = await build(db)
    finally:
        await close_mongodb_connection()

    total = sum(r["bills"] for r in rows)
    print(f"{len({r['cafe_id'] for r in rows})} restaurant(s) with bills, {total} bill(s)\n")
    header = ["restaurant", "financial_year", "bills", "series", "restarted_inside_fy", "repeated_sequence_numbers", "exact_duplicates"]
    widths = {h: max(len(h), *(len(str(r[h])) for r in rows)) if rows else len(h) for h in header}
    print("  ".join(h.ljust(widths[h]) for h in header))
    for r in rows:
        print("  ".join(str(r[h]).ljust(widths[h]) for h in header))
    affected = [r for r in rows if r["restarted_inside_fy"] or r["repeated_sequence_numbers"] or r["exact_duplicates"]]
    print(f"\nRestaurant-years affected by the 1 January restart: {len(affected)}")
    if args.csv:
        with open(args.csv, "w", newline="", encoding="utf-8") as fh:
            writer = csv.DictWriter(fh, fieldnames=list(rows[0].keys()) if rows else header)
            writer.writeheader()
            writer.writerows(rows)
        print(f"Written to {args.csv}")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
