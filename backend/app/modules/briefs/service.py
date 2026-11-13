"""
The owner's daily summary: one day of the restaurant in a few lines, built only from its own orders, ratings
and menu. The same summary is shown in the panel (Daily report) and sent to the owner's WhatsApp.

Days are IST calendar days. Money is in paise.
"""
from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote

from app.modules.admin.analytics import order_to_ready_minutes
from app.modules.feedback.service import NEGATIVE_TAGS, OPEN_STATUSES, TAG_LABELS, dish_votes
from app.modules.growth.service import pct_change
from app.timeutil import IST, as_utc, utcnow

DEAD = ("cancelled", "expired")
COLLECTED = ("paid", "verified")
LATE_MINUTES = 25
ORDER_FIELDS = {
    "created_at": 1, "order_no": 1, "table_number": 1, "order_status": 1, "payment_status": 1, "total_paise": 1,
    "discount_paise": 1, "applied_deal_code": 1, "source": 1, "customer_phone": 1, "status_history": 1,
    "items.item_id": 1, "items.name": 1, "items.quantity": 1, "items.line_total_paise": 1,
}


def day_bounds(day: date) -> Tuple[datetime, datetime]:
    start = datetime.combine(day, time.min, tzinfo=IST).astimezone(timezone.utc)
    return start, start + timedelta(days=1)


def today_ist() -> date:
    return utcnow().astimezone(IST).date()


def rupees(paise: int) -> str:
    """₹12,34,567 in the Indian grouping, no decimals."""
    value = int(round((paise or 0) / 100))
    s = str(abs(value))
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        s = ",".join(groups) + "," + tail
    return f"{'-' if value < 0 else ''}₹{s}"


def _hour_label(hour: int) -> str:
    def h(x: int) -> str:
        x %= 24
        return f"{12 if x % 12 == 0 else x % 12} {'AM' if x < 12 else 'PM'}"
    return f"{h(hour)}–{h(hour + 1)}"


def _day_label(day: date) -> str:
    return day.strftime("%a, %d %b").replace(" 0", " ")


def _sales(orders: List[Dict[str, Any]]) -> Dict[str, Any]:
    revenue = sum(int(o.get("total_paise") or 0) for o in orders)
    return {"revenue_paise": revenue, "orders": len(orders), "avg_order_value_paise": revenue // len(orders) if orders else 0}


async def build_brief(db, cafe: Dict[str, Any], day: date) -> Dict[str, Any]:
    cafe_id = str(cafe["_id"])
    start, end = day_bounds(day)
    week_start = start - timedelta(days=7)
    now = utcnow()
    is_today = day == today_ist()

    all_orders = await db.orders.find(
        {"cafe_id": cafe_id, "created_at": {"$gte": week_start, "$lt": end}}, ORDER_FIELDS
    ).to_list(length=50_000)
    on_day = [o for o in all_orders if as_utc(o["created_at"]) >= start]
    live = [o for o in on_day if o.get("order_status") not in DEAD]
    last_week_start, last_week_end = day_bounds(day - timedelta(days=7))
    last_week = [
        o for o in all_orders
        if last_week_start <= as_utc(o["created_at"]) < last_week_end and o.get("order_status") not in DEAD
    ]
    # Average day over the 7 days before (a quieter benchmark than one weekday when a week was unusual).
    week = [o for o in all_orders if as_utc(o["created_at"]) < start and o.get("order_status") not in DEAD]

    sales = _sales(live)
    prev = _sales(last_week)
    week_avg_revenue = sum(int(o.get("total_paise") or 0) for o in week) // 7

    cancelled = [o for o in on_day if o.get("order_status") == "cancelled"]
    expired = [o for o in on_day if o.get("order_status") == "expired"]
    collected = sum(int(o.get("total_paise") or 0) for o in live if o.get("payment_status") in COLLECTED)
    to_verify = [o for o in live if o.get("payment_status") == "submitted"]

    qty: Counter = Counter()
    for o in live:
        for i in o.get("items", []):
            qty[i.get("name") or "Item"] += int(i.get("quantity") or 0)
    hours = Counter(as_utc(o["created_at"]).astimezone(IST).hour for o in live)
    peak = hours.most_common(1)[0] if hours else None

    waits = []
    for o in live:
        minutes = order_to_ready_minutes(o)
        if minutes is not None:
            waits.append({"order_no": o.get("order_no"), "table_number": o.get("table_number"), "minutes": round(minutes)})
    waits.sort(key=lambda w: -w["minutes"])
    late = [w for w in waits if w["minutes"] >= LATE_MINUTES]

    phones = {o["customer_phone"] for o in live if o.get("customer_phone")}
    returning = 0
    if phones:
        earlier = await db.orders.distinct(
            "customer_phone",
            {"cafe_id": cafe_id, "customer_phone": {"$in": list(phones)}, "created_at": {"$lt": start}, "order_status": {"$nin": list(DEAD)}},
        )
        returning = len(set(earlier))

    feedback = await db.feedback.find({"cafe_id": cafe_id, "created_at": {"$gte": start, "$lt": end}}).to_list(length=5_000)
    ratings = [int(f["rating"]) for f in feedback]
    complaints = [f for f in feedback if f.get("sentiment") == "negative"]
    complaint_tags = Counter(t for f in complaints for t in f.get("tags") or [] if t in NEGATIVE_TAGS)
    open_complaints = await db.feedback.count_documents({"cafe_id": cafe_id, "status": {"$in": OPEN_STATUSES}})
    disliked = sorted(
        ({"name": v["name"], "dislikes": v["dislikes"]} for v in dish_votes(feedback).values() if v["dislikes"]),
        key=lambda d: -d["dislikes"],
    )

    out_of_stock: List[str] = []
    if is_today:
        docs = await db.menu_items.find(
            {"cafe_id": cafe_id, "status": "published", "is_available": False}, {"name": 1}
        ).to_list(length=200)
        out_of_stock = sorted(d.get("name") or "" for d in docs)

    ai_orders = [o for o in live if o.get("source") == "ai_waiter"]
    deal_orders = [o for o in live if o.get("applied_deal_code")]

    brief: Dict[str, Any] = {
        "date": day.isoformat(),
        "label": _day_label(day),
        "is_today": is_today,
        "as_of": now if is_today else end,
        "cafe_name": cafe.get("name") or "Your restaurant",
        "sales": {
            **sales,
            "last_week": prev,
            "last_week_label": _day_label(day - timedelta(days=7)),
            "vs_last_week_pct": pct_change(sales["revenue_paise"], prev["revenue_paise"]),
            "orders_vs_last_week_pct": pct_change(sales["orders"], prev["orders"]),
            "week_avg_revenue_paise": week_avg_revenue,
            "vs_week_avg_pct": pct_change(sales["revenue_paise"], week_avg_revenue),
            "collected_paise": collected,
            "to_verify": {"orders": len(to_verify), "amount_paise": sum(int(o.get("total_paise") or 0) for o in to_verify)},
            "discount_paise": sum(int(o.get("discount_paise") or 0) for o in live),
        },
        "cancelled": {"orders": len(cancelled), "amount_paise": sum(int(o.get("total_paise") or 0) for o in cancelled)},
        "expired": {"orders": len(expired), "amount_paise": sum(int(o.get("total_paise") or 0) for o in expired)},
        "top_dishes": [{"name": n, "quantity": q} for n, q in qty.most_common(5)],
        "peak_hour": {"hour": peak[0], "label": _hour_label(peak[0]), "orders": peak[1]} if peak else None,
        "kitchen": {
            "avg_minutes": round(sum(w["minutes"] for w in waits) / len(waits), 1) if waits else None,
            "late_minutes": LATE_MINUTES,
            "late_orders": len(late),
            "slowest": waits[:3],
        },
        "guests": {"with_phone": len(phones), "returning": returning, "new": len(phones) - returning},
        "feedback": {
            "count": len(ratings),
            "avg_rating": round(sum(ratings) / len(ratings), 1) if ratings else None,
            "complaints": len(complaints),
            "open_complaints": open_complaints,
            "google_clicks": sum(1 for f in feedback if f.get("google_clicked_at")),
            "top_complaints": [{"key": k, "label": TAG_LABELS[k], "count": c} for k, c in complaint_tags.most_common(3)],
            "disliked_dishes": disliked[:3],
        },
        "out_of_stock": out_of_stock,
        "ai_waiter": {"orders": len(ai_orders), "revenue_paise": sum(int(o.get("total_paise") or 0) for o in ai_orders)},
        "deals": {"orders": len(deal_orders)},
    }
    brief["highlights"] = highlights(brief)
    return brief


def highlights(b: Dict[str, Any]) -> List[Dict[str, str]]:
    """The few lines worth reading, problems first. tone: good, bad or info."""
    s, k, f = b["sales"], b["kitchen"], b["feedback"]
    bad: List[str] = []
    good: List[str] = []
    info: List[str] = []
    when = "today" if b["is_today"] else "that day"

    if s["orders"] == 0:
        headline = {"tone": "info", "text": f"No orders {when}."}
    else:
        pct = s["vs_last_week_pct"]
        base = f"Sales {rupees(s['revenue_paise'])} from {s['orders']} order{'s' if s['orders'] != 1 else ''}"
        if pct is None:
            headline = {"tone": "info", "text": f"{base}."}
        elif pct >= 5:
            headline = {"tone": "good", "text": f"{base}, up {pct:.0f}% on last {b['sales']['last_week_label'].split(',')[0]}."}
        elif pct <= -5:
            headline = {"tone": "bad", "text": f"{base}, down {abs(pct):.0f}% on last {b['sales']['last_week_label'].split(',')[0]}."}
        else:
            headline = {"tone": "info", "text": f"{base}, about the same as last {b['sales']['last_week_label'].split(',')[0]}."}

    if f["open_complaints"]:
        bad.append(f"{f['open_complaints']} guest complaint{'s are' if f['open_complaints'] != 1 else ' is'} still open. Call the guest back before they post a review.")
    if f["complaints"]:
        about = f", mostly \"{f['top_complaints'][0]['label']}\"" if f["top_complaints"] else ""
        bad.append(f"{f['complaints']} guest{'s' if f['complaints'] != 1 else ''} rated the meal 3★ or lower{about}.")
    for d in f["disliked_dishes"]:
        if d["dislikes"] >= 2:
            bad.append(f"{d['name']} got {d['dislikes']} thumbs down. Check it with the kitchen.")
            break
    if k["slowest"] and k["slowest"][0]["minutes"] >= LATE_MINUTES:
        w = k["slowest"][0]
        bad.append(f"Table {w['table_number']} waited {w['minutes']} min for order {w['order_no']}.")
    if k["late_orders"] >= 2:
        bad.append(f"{k['late_orders']} orders took {LATE_MINUTES} min or more to be ready.")
    if b["cancelled"]["orders"]:
        bad.append(f"{b['cancelled']['orders']} order{'s' if b['cancelled']['orders'] != 1 else ''} cancelled ({rupees(b['cancelled']['amount_paise'])}).")
    if s["to_verify"]["orders"]:
        bad.append(f"{s['to_verify']['orders']} UPI payment{'s' if s['to_verify']['orders'] != 1 else ''} ({rupees(s['to_verify']['amount_paise'])}) still to verify.")

    if f["count"] >= 3 and (f["avg_rating"] or 0) >= 4.5:
        good.append(f"Guests rated you {f['avg_rating']}★ from {f['count']} ratings.")
    if f["google_clicks"]:
        good.append(f"{f['google_clicks']} happy guest{'s' if f['google_clicks'] != 1 else ''} opened your Google review page.")
    if b["guests"]["returning"]:
        good.append(f"{b['guests']['returning']} guest{'s' if b['guests']['returning'] != 1 else ''} came back again.")
    if b["ai_waiter"]["orders"]:
        good.append(f"The AI waiter took {b['ai_waiter']['orders']} order{'s' if b['ai_waiter']['orders'] != 1 else ''} ({rupees(b['ai_waiter']['revenue_paise'])}).")

    if b["top_dishes"]:
        top = b["top_dishes"][0]
        info.append(f"Best seller: {top['name']} ({top['quantity']} sold).")
    if b["peak_hour"] and b["peak_hour"]["orders"] >= 3:
        info.append(f"Busiest hour: {b['peak_hour']['label']} ({b['peak_hour']['orders']} orders).")
    if b["out_of_stock"]:
        names = ", ".join(b["out_of_stock"][:3]) + (f" and {len(b['out_of_stock']) - 3} more" if len(b["out_of_stock"]) > 3 else "")
        info.append(f"Out of stock right now: {names}.")

    return [headline] + [{"tone": "bad", "text": t} for t in bad] + [{"tone": "good", "text": t} for t in good] + [{"tone": "info", "text": t} for t in info]


def whatsapp_text(b: Dict[str, Any]) -> str:
    """The summary as a WhatsApp message (for the share button, which keeps line breaks)."""
    s, f = b["sales"], b["feedback"]
    lines = [f"*{b['cafe_name']} · {b['label']}*", ""]
    pct = s["vs_last_week_pct"]
    trend = "" if pct is None else f" ({'▲' if pct >= 0 else '▼'}{abs(pct):.0f}% vs last week)"
    lines.append(f"💰 Sales {rupees(s['revenue_paise'])}{trend}")
    lines.append(f"🧾 {s['orders']} orders · avg {rupees(s['avg_order_value_paise'])}")
    if f["count"]:
        lines.append(f"⭐ {f['avg_rating']} from {f['count']} rating{'s' if f['count'] != 1 else ''} · {f['complaints']} complaint{'s' if f['complaints'] != 1 else ''}")
    if b["kitchen"]["avg_minutes"] is not None:
        lines.append(f"⏱ Food ready in {b['kitchen']['avg_minutes']:.0f} min on average")
    rest = [h for h in b["highlights"][1:]]
    if rest:
        lines.append("")
        icon = {"bad": "⚠️", "good": "✅", "info": "•"}
        lines.extend(f"{icon[h['tone']]} {h['text']}" for h in rest[:7])
    lines += ["", "— HelloTable daily report"]
    return "\n".join(lines)


def template_params(b: Dict[str, Any]) -> List[str]:
    """Values for the approved WhatsApp template. Meta rejects line breaks and tabs inside a value."""
    s, f = b["sales"], b["feedback"]
    pct = s["vs_last_week_pct"]
    sales = f"{rupees(s['revenue_paise'])} from {s['orders']} orders" + ("" if pct is None else f" ({'+' if pct >= 0 else ''}{pct:.0f}% vs last week)")
    guests = (
        f"{f['avg_rating']} stars from {f['count']} ratings, {f['complaints']} complaints" if f["count"]
        else "No ratings yet"
    )
    attention = [h["text"] for h in b["highlights"][1:] if h["tone"] == "bad"][:3]
    clean = lambda t: " ".join(str(t).split())[:900]  # noqa: E731
    return [clean(b["cafe_name"]), clean(b["label"]), clean(sales), clean(guests), clean(" | ".join(attention) or "Nothing urgent")]


def share_url(text: str, number: Optional[str] = None) -> str:
    return f"https://wa.me/{number or ''}?text={quote(text)}"


async def brief_history(db, cafe_id: str, days: int) -> List[Dict[str, Any]]:
    """One line per day for the last `days` days, newest first."""
    today = today_ist()
    start, _ = day_bounds(today - timedelta(days=days - 1))
    orders = await db.orders.find(
        {"cafe_id": cafe_id, "created_at": {"$gte": start}, "order_status": {"$nin": list(DEAD)}},
        {"created_at": 1, "total_paise": 1},
    ).to_list(length=100_000)
    feedback = await db.feedback.find({"cafe_id": cafe_id, "created_at": {"$gte": start}}, {"created_at": 1, "rating": 1, "sentiment": 1}).to_list(length=50_000)
    deliveries = {
        d["date"]: d for d in await db.brief_deliveries.find({"cafe_id": cafe_id, "date": {"$gte": (today - timedelta(days=days)).isoformat()}}).to_list(length=400)
    }
    per_day: Dict[str, Dict[str, Any]] = defaultdict(lambda: {"revenue_paise": 0, "orders": 0, "ratings": [], "complaints": 0})
    for o in orders:
        d = per_day[as_utc(o["created_at"]).astimezone(IST).date().isoformat()]
        d["revenue_paise"] += int(o.get("total_paise") or 0)
        d["orders"] += 1
    for f in feedback:
        d = per_day[as_utc(f["created_at"]).astimezone(IST).date().isoformat()]
        d["ratings"].append(int(f["rating"]))
        d["complaints"] += f.get("sentiment") == "negative"
    rows = []
    for back in range(days):
        day = today - timedelta(days=back)
        d = per_day.get(day.isoformat(), {"revenue_paise": 0, "orders": 0, "ratings": [], "complaints": 0})
        sent = deliveries.get(day.isoformat())
        rows.append({
            "date": day.isoformat(),
            "label": _day_label(day),
            "revenue_paise": d["revenue_paise"],
            "orders": d["orders"],
            "avg_rating": round(sum(d["ratings"]) / len(d["ratings"]), 1) if d["ratings"] else None,
            "ratings": len(d["ratings"]),
            "complaints": d["complaints"],
            "whatsapp": sent.get("status") if sent else None,
        })
    return rows


def brief_day_for(send_hour: int, now: Optional[datetime] = None) -> date:
    """From noon on the summary covers the same day; a morning send covers the day before."""
    local = (now or utcnow()).astimezone(IST)
    return local.date() if send_hour >= 12 else local.date() - timedelta(days=1)
