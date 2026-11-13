"""
Restaurant health, computed for every live restaurant from its real data:

  menu       the same score and issues as the restaurant's own Menu health page (photos, descriptions,
             veg tags that look wrong, ₹0 prices, dishes outside any section)
  activity   last order, orders and sales in the last 30 days against the 30 before
  tables     tables set up, and how many took an order lately
  QR         guests who opened the table link, and how many of them ordered (conversion)
  money      served orders that were never paid
  usage      when the owner or staff last signed in, when a staff screen was last live
  billing    trial ending, failed or unpaid subscription

Each restaurant gets signals (what is wrong and what support can do), a 0-100 score and a level:
healthy, needs help, or at risk of leaving.
"""
from datetime import timedelta
from typing import Any, Dict, List, Optional
from bson import ObjectId
from app.timeutil import as_utc, utcnow

LEVELS = ("at_risk", "needs_help", "healthy")
COLLECTED = ("paid", "verified")
ACTIVE_ORDER = ("new", "preparing", "ready", "served", "completed")


def _oid(v):
    return ObjectId(v) if ObjectId.is_valid(str(v)) else v


def _pct(part: int, whole: int) -> Optional[int]:
    return round(part * 100 / whole) if whole else None


def _days_since(ts) -> Optional[int]:
    ts = as_utc(ts)
    return None if ts is None else max(0, (utcnow() - ts).days)


def _signal(key: str, level: str, title: str, detail: str, action: str, weight: int) -> Dict[str, Any]:
    """level: risk (may leave), help (support can fix it with them), info."""
    return {"key": key, "level": level, "title": title, "detail": detail, "action": action, "weight": weight}


async def _by_cafe(db, collection: str, pipeline: List[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    rows = await db[collection].aggregate(pipeline).to_list(length=None)
    return {str(r["_id"]): r for r in rows if r.get("_id")}


async def collect(db, cafe_ids: List[str]) -> Dict[str, Dict[str, Any]]:
    """One pass per collection for all restaurants at once."""
    now = utcnow()
    d30, d60 = now - timedelta(days=30), now - timedelta(days=60)
    scope = {"cafe_id": {"$in": cafe_ids}}

    orders = await _by_cafe(db, "orders", [
        {"$match": {**scope, "created_at": {"$gte": d60}, "order_status": {"$in": list(ACTIVE_ORDER)}}},
        {"$group": {
            "_id": "$cafe_id",
            "orders_30": {"$sum": {"$cond": [{"$gte": ["$created_at", d30]}, 1, 0]}},
            "orders_prev": {"$sum": {"$cond": [{"$lt": ["$created_at", d30]}, 1, 0]}},
            "sales_30": {"$sum": {"$cond": [{"$and": [{"$gte": ["$created_at", d30]}, {"$in": ["$payment_status", list(COLLECTED)]}]}, "$total_paise", 0]}},
            "tables_used": {"$addToSet": {"$cond": [{"$gte": ["$created_at", d30]}, "$table_id", None]}},
            "visitors": {"$addToSet": {"$cond": [{"$gte": ["$created_at", d30]}, "$visitor_id", None]}},
        }},
    ])
    last_order = await _by_cafe(db, "orders", [
        {"$match": scope}, {"$group": {"_id": "$cafe_id", "last": {"$max": "$created_at"}, "first": {"$min": "$created_at"}}},
    ])
    unpaid = await _by_cafe(db, "orders", [
        {"$match": {**scope, "order_status": {"$in": ["served", "completed"]}, "payment_status": {"$nin": list(COLLECTED)},
                    "created_at": {"$gte": now - timedelta(days=90)}}},
        {"$group": {"_id": "$cafe_id", "n": {"$sum": 1}, "amount": {"$sum": "$total_paise"}, "oldest": {"$min": "$created_at"}}},
    ])
    tables = await _by_cafe(db, "tables", [
        {"$match": {**scope, "is_active": {"$ne": False}}}, {"$group": {"_id": "$cafe_id", "n": {"$sum": 1}}},
    ])
    scans = await _by_cafe(db, "diner_events", [
        {"$match": {**scope, "type": "scan", "created_at": {"$gte": d30}}},
        {"$group": {"_id": "$cafe_id", "visitors": {"$addToSet": "$visitor_id"}}},
    ])
    qr_sessions = await _by_cafe(db, "qr_scans", [
        {"$match": {**scope, "created_at": {"$gte": d30}}}, {"$group": {"_id": "$cafe_id", "n": {"$sum": 1}}},
    ])
    logins = await _by_cafe(db, "staff_users", [
        {"$match": scope}, {"$group": {"_id": "$cafe_id", "last": {"$max": "$last_login_at"}}},
    ])
    presence = {str(p["_id"]): p async for p in db.realtime_presence.find({"_id": {"$in": cafe_ids}})}
    followups = await _by_cafe(db, "restaurant_followups", [
        {"$match": scope}, {"$sort": {"created_at": -1}},
        {"$group": {"_id": "$cafe_id", "last": {"$first": "$created_at"}, "by": {"$first": "$by"}, "note": {"$first": "$note"}, "n": {"$sum": 1}}},
    ])

    out: Dict[str, Dict[str, Any]] = {}
    for cid in cafe_ids:
        o = orders.get(cid, {})
        scan_ids = set(scans.get(cid, {}).get("visitors") or [])
        order_visitors = {v for v in (o.get("visitors") or []) if v}
        converted = len(order_visitors & scan_ids)
        out[cid] = {
            "orders_30d": int(o.get("orders_30") or 0),
            "orders_prev_30d": int(o.get("orders_prev") or 0),
            "sales_30d_paise": int(o.get("sales_30") or 0),
            "tables_used_30d": len([t for t in (o.get("tables_used") or []) if t]),
            "last_order_at": (last_order.get(cid) or {}).get("last"),
            "first_order_at": (last_order.get(cid) or {}).get("first"),
            "unpaid_served": int((unpaid.get(cid) or {}).get("n") or 0),
            "unpaid_served_paise": int((unpaid.get(cid) or {}).get("amount") or 0),
            "unpaid_oldest_at": (unpaid.get(cid) or {}).get("oldest"),
            "active_tables": int((tables.get(cid) or {}).get("n") or 0),
            "qr_visitors_30d": len(scan_ids),
            "qr_sessions_30d": int((qr_sessions.get(cid) or {}).get("n") or 0),
            "qr_orders_30d": converted,
            "conversion_pct": _pct(converted, len(scan_ids)),
            "last_login_at": (logins.get(cid) or {}).get("last"),
            "last_panel_live_at": (presence.get(cid) or {}).get("last_staff_seen"),
            "staff_live_now": int((presence.get(cid) or {}).get("staff") or 0),
            "last_followup": followups.get(cid),
        }
    return out


async def menu_summary(db, cafe_id: str) -> Dict[str, Any]:
    """The restaurant's own Menu health report, cut down to what support needs."""
    from app.modules.menu_health.router import build_report

    report = await build_report(db, cafe_id)
    items = report["items"]
    counts = report["counts"]
    wrong_veg = [i for i in report["issues"] if i["type"] == "diet" and i["severity"] == "high"]
    return {
        "score": report["score"],
        "items": items,
        "photos_pct": _pct(items - counts.get("photo", 0), items),
        "descriptions_pct": _pct(items - counts.get("description", 0), items),
        "wrong_veg_tags": len(wrong_veg),
        "zero_price": counts.get("price", 0),
        "no_section": counts.get("section", 0),
        "duplicates": counts.get("duplicate", 0),
        "issues": report["issues"],
    }


def assess(cafe: Dict[str, Any], m: Dict[str, Any], menu: Dict[str, Any]) -> Dict[str, Any]:
    """Signals, score and level for one restaurant."""
    signals: List[Dict[str, Any]] = []
    age_days = _days_since(cafe.get("approved_at") or cafe.get("created_at")) or 0
    idle = _days_since(m["last_order_at"])
    b = cafe.get("billing") or {}

    # ---- leaving
    if m["last_order_at"] is None:
        if age_days >= 7:
            signals.append(_signal("never_ordered", "risk", "No order yet",
                                   f"Live for {age_days} days without a single order.",
                                   "Call the owner: help print the table QR codes and place a test order together.", 35))
    elif idle is not None and idle >= 14:
        signals.append(_signal("inactive", "risk", f"No orders for {idle} days", "The restaurant may have stopped using it.",
                               "Call the owner to find out why and what would help.", 35))
    elif idle is not None and idle >= 7:
        signals.append(_signal("quiet", "help", f"No orders for {idle} days", "Usage has gone quiet.", "Check in with the owner.", 15))
    if m["orders_prev_30d"] >= 10 and m["orders_30d"] <= m["orders_prev_30d"] * 0.5:
        drop = round(100 - m["orders_30d"] * 100 / m["orders_prev_30d"])
        signals.append(_signal("dropping", "risk", f"Orders down {drop}%",
                               f"{m['orders_30d']} orders in the last 30 days against {m['orders_prev_30d']} the 30 before.",
                               "Ask what changed: staff not using the panel, QR codes removed, or a problem with the menu.", 25))
    last_seen = max(filter(None, [as_utc(m["last_login_at"]), as_utc(m["last_panel_live_at"])]), default=None)
    seen_days = _days_since(last_seen)
    if age_days >= 7 and (seen_days is None or seen_days >= 7):
        signals.append(_signal("panel_unused", "risk", "Nobody opens the panel",
                               "No sign-in or live staff screen for over a week." if seen_days is not None else "Nobody from the restaurant has signed in yet.",
                               "Help staff sign in on the counter phone or tablet and turn on order alerts.", 20))
    if b.get("status") in ("unpaid", "past_due"):
        signals.append(_signal("billing", "risk", "Subscription unpaid" if b["status"] == "unpaid" else "Subscription payment failed",
                               "Restaurants that stop paying often leave next.", "Talk to the owner before the plan lapses.", 20))
    trial_end = as_utc(b.get("trial_ends_at"))
    if b.get("status") == "trialing" and trial_end and not (b.get("mandate") or b.get("pending_mandate")):
        days_left = max(0, (trial_end - utcnow()).days)
        if days_left <= 3:
            signals.append(_signal("trial_ending", "risk", f"Trial ends in {days_left} day{'s' if days_left != 1 else ''}",
                                   "No payment set up yet.", "Show the owner what they got from the trial and help them pick a plan.", 15))

    # ---- support can fix it with them
    if m["active_tables"] == 0:
        signals.append(_signal("no_tables", "help", "Tables not set up", "Guests have no QR code to scan.",
                               "Help them add their tables and print the QR codes.", 25))
    if menu["items"] == 0:
        signals.append(_signal("no_menu", "help", "Menu is empty", "Guests see nothing to order.", "Help import the menu from a photo.", 30))
    else:
        if menu["score"] < 60:
            signals.append(_signal("menu_score", "help", f"Menu health {menu['score']}/100", "Many dishes have problems guests notice.",
                                   "Walk the owner through Menu health; most fixes are one click.", 10))
        if menu["photos_pct"] is not None and menu["photos_pct"] < 40:
            signals.append(_signal("photos", "help", f"Photos on {menu['photos_pct']}% of dishes",
                                   f"{menu['items'] - round(menu['items'] * menu['photos_pct'] / 100)} dishes have no photo; dishes with photos sell more.",
                                   "Suggest AI photos from Menu health, or a quick photo session.", 10))
        if menu["descriptions_pct"] is not None and menu["descriptions_pct"] < 40:
            signals.append(_signal("descriptions", "help", f"Descriptions on {menu['descriptions_pct']}% of dishes",
                                   "Guests and the AI waiter know little about the dishes.", "Suggest AI descriptions from Menu health.", 5))
        if menu["wrong_veg_tags"]:
            signals.append(_signal("veg_tags", "help", f"{menu['wrong_veg_tags']} dish{'es' if menu['wrong_veg_tags'] != 1 else ''} probably tagged wrong (veg / non-veg)",
                                   "A veg guest could be served meat. This is the most serious menu problem.", "Ask the owner to check them today.", 15))
        if menu["zero_price"]:
            signals.append(_signal("zero_price", "help", f"{menu['zero_price']} dish{'es' if menu['zero_price'] != 1 else ''} priced ₹0",
                                   "Guests can order them for free.", "Ask the owner to set prices.", 10))
    if m["unpaid_served"]:
        signals.append(_signal("unpaid_served", "help", f"{m['unpaid_served']} served order{'s' if m['unpaid_served'] != 1 else ''} not paid",
                               f"₹{m['unpaid_served_paise'] / 100:,.0f} served but never marked paid.",
                               "Show staff how to collect or mark payments (Day close).", 10))
    if m["qr_visitors_30d"] >= 20 and (m["conversion_pct"] or 0) < 10:
        signals.append(_signal("conversion", "help", f"Only {m['conversion_pct'] or 0}% of QR visitors order",
                               f"{m['qr_visitors_30d']} guests opened the menu, {m['qr_orders_30d']} ordered.",
                               "Check the menu is complete and open; guests may be ordering from staff instead.", 10))
    if m["active_tables"] >= 5 and m["orders_30d"] and m["tables_used_30d"] <= m["active_tables"] * 0.25:
        signals.append(_signal("tables_unused", "info", f"Orders come from {m['tables_used_30d']} of {m['active_tables']} tables",
                               "QR codes may be missing on most tables.", "Ask whether every table has its QR standee.", 5))

    score = max(0, 100 - sum(s["weight"] for s in signals))
    risky = any(s["level"] == "risk" for s in signals)
    level = "at_risk" if risky or score < 50 else "needs_help" if score < 80 or any(s["level"] == "help" for s in signals) else "healthy"
    signals.sort(key=lambda s: ({"risk": 0, "help": 1, "info": 2}[s["level"]], -s["weight"]))
    return {"score": score, "level": level, "signals": signals}


async def restaurant_health(db, cafe_id: Optional[str] = None) -> List[Dict[str, Any]]:
    query: Dict[str, Any] = {"platform_status": "approved"}
    if cafe_id:
        query["_id"] = _oid(cafe_id)
    cafes = await db.cafes.find(query, {"name": 1, "city": 1, "plan": 1, "owner_email": 1, "phone": 1, "billing": 1,
                                        "created_at": 1, "approved_at": 1, "money_model": 1}).to_list(length=2000)
    ids = [str(c["_id"]) for c in cafes]
    metrics = await collect(db, ids)
    rows = []
    for cafe in cafes:
        cid = str(cafe["_id"])
        menu = await menu_summary(db, cid)
        m = metrics[cid]
        verdict = assess(cafe, m, menu)
        follow = m.pop("last_followup") or {}
        rows.append({
            "id": cid, "name": cafe.get("name"), "city": cafe.get("city"), "plan": cafe.get("plan") or "free",
            "owner_email": cafe.get("owner_email"), "phone": cafe.get("phone"),
            "billing_status": (cafe.get("billing") or {}).get("status") or "free",
            "live_since": cafe.get("approved_at") or cafe.get("created_at"),
            **verdict,
            "metrics": m,
            "menu": {k: v for k, v in menu.items() if k != "issues"},
            "menu_issues": menu["issues"] if cafe_id else None,
            "last_followup": {"at": follow.get("last"), "by": follow.get("by"), "note": follow.get("note"), "count": follow.get("n", 0)} if follow else None,
        })
    rows.sort(key=lambda r: (LEVELS.index(r["level"]), r["score"], (r["name"] or "").lower()))
    return rows
