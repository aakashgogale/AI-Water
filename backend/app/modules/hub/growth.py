"""
Growth (Hub PR 6): a QR on the parcel-bag slip of every platform order that brings the guest straight to the
restaurant next time (WhatsApp, with a direct-order offer code), and a dashboard of commission paid to platforms
against what direct orders saved.

    cafes.hub_growth = {bag_qr: false, offer_code: "DIRECT10" (an existing deal code), whatsapp: "9198…" (with country code),
                        caption: "Order direct next time: 10% off"}
Direct orders "from the bag" = orders that used the offer code (counter, phone, QR …), so attribution needs no tracking.
Commission: from imported payouts where there are any, otherwise estimated from the agreed terms (shown as estimated).
"""
import re
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, Optional
from urllib.parse import quote

from bson import ObjectId

from app.modules.hub import recon, registry
from app.timeutil import IST

DEFAULTS = {"bag_qr": False, "offer_code": "", "whatsapp": "", "caption": "Order direct next time and save"}


def _oid(value):
    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


async def settings_for(db, cafe_id: str) -> Dict[str, Any]:
    cafe = await db.cafes.find_one({"_id": _oid(cafe_id)}, {"hub_growth": 1, "phone": 1, "name": 1})
    out = {**DEFAULTS, **((cafe or {}).get("hub_growth") or {})}
    if not out["whatsapp"] and (cafe or {}).get("phone"):
        digits = "".join(ch for ch in str(cafe["phone"]) if ch.isdigit())
        out["whatsapp"] = digits if len(digits) > 10 else f"91{digits[-10:]}" if len(digits) >= 10 else ""
    return out


def bag_link(cfg: Dict[str, Any], cafe_name: str) -> Optional[str]:
    if not cfg.get("bag_qr") or not cfg.get("whatsapp"):
        return None
    text = f"Hi {cafe_name}, I'd like to order" + (f" (code {cfg['offer_code']})" if cfg.get("offer_code") else "")
    return f"https://wa.me/{cfg['whatsapp']}?text={quote(text)}"


async def bag_qr_for(db, cafe: Dict[str, Any]) -> Optional[Dict[str, str]]:
    """What to print on a platform order's slip (None when the owner hasn't switched it on)."""
    cfg = await settings_for(db, str(cafe["_id"]))
    url = bag_link(cfg, cafe.get("name") or "")
    if not url:
        return None
    caption = cfg["caption"] + (f" · code {cfg['offer_code']}" if cfg.get("offer_code") else "")
    return {"url": url, "caption": caption[:60]}


def _month(d: date):
    start = datetime.combine(d.replace(day=1), time.min, tzinfo=IST).astimezone(timezone.utc)
    nxt = (d.replace(day=28) + timedelta(days=4)).replace(day=1)
    return start, datetime.combine(nxt, time.min, tzinfo=IST).astimezone(timezone.utc)


async def dashboard(db, cafe_id: str, month: date) -> Dict[str, Any]:
    start, end = _month(month)
    cfg = await settings_for(db, cafe_id)
    channels = []
    total_commission, total_platform_sales, rates = 0, 0, []
    for key in registry.EXTERNAL:
        chcfg = await db.hub_channels.find_one({"cafe_id": cafe_id, "channel": key}) or {}
        terms = recon.terms_of(chcfg)
        orders = await db.orders.find({"cafe_id": cafe_id, "channel.key": key, "created_at": {"$gte": start, "$lt": end},
                                       "order_status": {"$nin": ["cancelled", "expired"]}}, {"total_paise": 1, "channel.external_id": 1}).to_list(length=50_000)
        if not orders and not chcfg.get("enabled"):
            continue
        sales = sum(int(o.get("total_paise") or 0) for o in orders)
        ext_ids = {o["channel"]["external_id"] for o in orders}
        paid, seen = 0, set()
        async for batch in db.hub_payouts.find({"cafe_id": cafe_id, "channel": key}).sort("imported_at", -1):
            for r in batch["results"]:
                if r["external_id"] in ext_ids and r["external_id"] not in seen and r.get("gross_paise"):
                    seen.add(r["external_id"])
                    paid += r["commission_paise"] + r["commission_gst_paise"] + r["fees_paise"]
        unpaid_sales = sum(int(o.get("total_paise") or 0) for o in orders if o["channel"]["external_id"] not in seen)
        comm_rate = terms["commission_bp"] * (10_000 + terms["commission_gst_bp"]) // 10_000
        estimated = unpaid_sales * comm_rate // 10_000 + terms["fees_paise"] * (len(orders) - len(seen))
        commission = paid + estimated
        channels.append({"channel": key, "label": registry.label(key), "orders": len(orders), "sales_paise": sales,
                         "commission_paise": commission, "from_payouts": len(seen), "estimated_orders": len(orders) - len(seen)})
        total_commission += commission
        total_platform_sales += sales
        rates.append(comm_rate)
    avg_rate = (total_commission * 10_000 // total_platform_sales) if total_platform_sales else (sum(rates) // len(rates) if rates else 2000)
    direct = []
    if cfg.get("offer_code"):
        direct = await db.orders.find({"cafe_id": cafe_id, "applied_deal_code": {"$regex": f"^{re.escape(cfg['offer_code'])}$", "$options": "i"},
                                       "created_at": {"$gte": start, "$lt": end}, "order_status": {"$nin": ["cancelled", "expired"]}},
                                      {"total_paise": 1, "customer_phone": 1}).to_list(length=50_000)
    direct_sales = sum(int(o.get("total_paise") or 0) for o in direct)
    phones = [o.get("customer_phone") for o in direct if o.get("customer_phone")]
    repeat = sum(1 for p in set(phones) if phones.count(p) > 1)
    return {"month": month.strftime("%Y-%m"), "channels": channels, "commission_paise": total_commission, "platform_sales_paise": total_platform_sales,
            "commission_rate_bp": avg_rate, "direct": {"orders": len(direct), "sales_paise": direct_sales,
                                                      "saved_paise": direct_sales * avg_rate // 10_000, "repeat_guests": repeat,
                                                      "offer_code": cfg.get("offer_code") or None},
            "bag_qr": bool(cfg.get("bag_qr"))}
