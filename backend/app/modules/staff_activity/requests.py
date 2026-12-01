"""
Table-request response times (add-on 5): how fast guests' calls (water, bill, waiter) are answered, whether they came
from a table button, the guest's phone or a QR link. Response = acknowledged, or resolved when nobody acknowledged
first. Read-only, from the calls themselves.
"""
from collections import defaultdict
from datetime import datetime
from statistics import median
from typing import Any, Dict, List, Optional

from app.timeutil import IST, as_utc, utcnow


def source_of(call: Dict[str, Any]) -> str:
    sid = str(call.get("session_id") or "")
    return "button" if sid.startswith("button:") else "qr_link" if sid.startswith("pub_") else "guest_app"


def _seconds(a: Optional[datetime], b: Optional[datetime]) -> Optional[float]:
    a, b = as_utc(a), as_utc(b)
    return (b - a).total_seconds() if a and b and b >= a else None


def _stats(values: List[float], slow_after: int) -> Dict[str, Any]:
    if not values:
        return {"answered": 0, "median_seconds": None, "p90_seconds": None, "slow": 0}
    ordered = sorted(values)
    return {"answered": len(values), "median_seconds": round(median(ordered)),
            "p90_seconds": round(ordered[min(len(ordered) - 1, int(len(ordered) * 0.9))]),
            "slow": sum(1 for v in values if v > slow_after)}


async def report(db, cafe_id: str, start: datetime, end: datetime, slow_after: int = 180) -> Dict[str, Any]:
    calls = await db.staff_calls.find({"cafe_id": cafe_id, "created_at": {"$gte": start, "$lt": end}}).to_list(length=50_000)
    now = utcnow()
    groups: Dict[str, Dict[str, List[float]]] = {"table": defaultdict(list), "staff": defaultdict(list), "hour": defaultdict(list),
                                                 "source": defaultdict(list), "reason": defaultdict(list)}
    counts: Dict[str, Dict[str, int]] = {k: defaultdict(int) for k in groups}
    all_times, resolve_times, open_now, slow_list = [], [], [], []
    for c in calls:
        first = as_utc(c.get("acknowledged_at")) or as_utc(c.get("resolved_at"))
        waited = _seconds(c.get("created_at"), first)
        keys = {"table": str(c.get("table_number") or "?"), "staff": c.get("acknowledged_by") or c.get("resolved_by") or "Not answered",
                "hour": f"{as_utc(c['created_at']).astimezone(IST).hour:02d}:00", "source": source_of(c), "reason": c.get("reason") or "other"}
        for g, k in keys.items():
            counts[g][k] += 1
            if waited is not None:
                groups[g][k].append(waited)
        if waited is not None:
            all_times.append(waited)
            if waited > slow_after:
                slow_list.append({"table": keys["table"], "reason": keys["reason"], "source": keys["source"], "seconds": round(waited),
                                  "at": c["created_at"], "by": keys["staff"]})
        else:
            open_now.append(round((now - as_utc(c["created_at"])).total_seconds()))
        done = _seconds(c.get("created_at"), c.get("resolved_at"))
        if done is not None:
            resolve_times.append(done)

    def table_of(g: str) -> List[Dict[str, Any]]:
        rows = [{"key": k, "requests": counts[g][k], **_stats(groups[g].get(k, []), slow_after)} for k in counts[g]]
        return sorted(rows, key=lambda r: (-(r["median_seconds"] or 0), r["key"])) if g != "hour" else sorted(rows, key=lambda r: r["key"])

    return {"requests": len(calls), **_stats(all_times, slow_after), "slow_after_seconds": slow_after,
            "median_resolve_seconds": round(median(resolve_times)) if resolve_times else None,
            "unanswered": len(open_now), "oldest_unanswered_seconds": max(open_now) if open_now else None,
            "by_table": table_of("table"), "by_staff": table_of("staff"), "by_hour": table_of("hour"),
            "by_source": table_of("source"), "by_reason": table_of("reason"),
            "slowest": sorted(slow_list, key=lambda r: -r["seconds"])[:50]}
