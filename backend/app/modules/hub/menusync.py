"""
Menu sync (Hub PR 3): one master menu, seen by each platform through its own price rule and choices, published with a
diff preview; sold-out on every platform in one tap, and automatically whenever a dish goes off anywhere (by hand,
portion stock, or inventory auto sold-out).

    hub_channels.menu = {percent_bp: 1200 (+12%), round_to: 500 (₹5), sections: [names] ([] = all),
                         overrides: {item_id: {price_paise?, hidden?}}}
    hub_menu_published {cafe_id, channel, items: {item_id: {...}}, published_at}   what the platform last accepted
    hub_stock_state    {cafe_id, channel, off: [item ids]}                           what the platform was last told
H3: these prices go only to that platform; dine-in, QR and counter prices never change.
"""
from typing import Any, Dict, List, Optional

from app.core import jobs
from app.modules.hub import registry
from app.timeutil import utcnow

DEFAULT_RULE = {"percent_bp": 0, "round_to": 100, "sections": [], "overrides": {}}


def rule_of(cfg: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    return {**DEFAULT_RULE, **((cfg or {}).get("menu") or {})}


def channel_price(base_paise: int, rule: Dict[str, Any]) -> int:
    """Master price with the channel's mark-up, rounded up to the step (never below the master price)."""
    raw = base_paise * (10_000 + int(rule["percent_bp"])) // 10_000
    step = max(1, int(rule["round_to"]))
    return max(base_paise if int(rule["percent_bp"]) >= 0 else 0, -(-raw // step) * step)


def build(items: List[Dict[str, Any]], rule: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    """item id -> what the platform should show."""
    sections = {s.lower() for s in rule.get("sections") or []}
    out = {}
    for it in items:
        if it.get("status") in ("draft", "archived"):
            continue
        if sections and (it.get("category") or "").lower() not in sections:
            continue
        iid = str(it["_id"])
        ov = (rule.get("overrides") or {}).get(iid) or {}
        if ov.get("hidden"):
            continue
        base = int(it.get("price_paise") or 0)
        out[iid] = {
            "name": it.get("name"), "section": it.get("category") or "",
            "price_paise": int(ov["price_paise"]) if ov.get("price_paise") is not None else channel_price(base, rule),
            "base_paise": base, "available": it.get("is_available", True) is not False,
            "variants": [{"id": str(v.get("id")), "name": v.get("name"), "price_paise": channel_price(int(v.get("price_paise") or 0), rule)}
                         for v in it.get("variants") or []],
            "add_ons": [{"id": str(a.get("id")), "name": a.get("name"), "price_paise": channel_price(int(a.get("price_paise") or 0), rule)}
                        for a in it.get("add_ons") or []],
        }
    return out


def diff(old: Dict[str, Dict[str, Any]], new: Dict[str, Dict[str, Any]]) -> Dict[str, List[Dict[str, Any]]]:
    added = [{"id": k, "name": v["name"], "price_paise": v["price_paise"]} for k, v in new.items() if k not in old]
    removed = [{"id": k, "name": v["name"]} for k, v in old.items() if k not in new]
    price, sold_out, renamed, other = [], [], [], []
    for k, v in new.items():
        o = old.get(k)
        if not o:
            continue
        if o["price_paise"] != v["price_paise"]:
            price.append({"id": k, "name": v["name"], "from": o["price_paise"], "to": v["price_paise"]})
        if o.get("available", True) != v["available"]:
            sold_out.append({"id": k, "name": v["name"], "available": v["available"]})
        if o["name"] != v["name"]:
            renamed.append({"id": k, "from": o["name"], "to": v["name"]})
        if o.get("variants") != v.get("variants") or o.get("add_ons") != v.get("add_ons") or o.get("section") != v.get("section"):
            other.append({"id": k, "name": v["name"]})
    return {"added": added, "removed": removed, "price": price, "availability": sold_out, "renamed": renamed, "other": other}


async def preview(db, cafe_id: str, channel: str) -> Dict[str, Any]:
    cfg = await db.hub_channels.find_one({"cafe_id": cafe_id, "channel": channel}) or {}
    rule = rule_of(cfg)
    items = await db.menu_items.find({"cafe_id": cafe_id}).to_list(length=3000)
    new = build(items, rule)
    published = await db.hub_menu_published.find_one({"cafe_id": cafe_id, "channel": channel}) or {}
    d = diff(published.get("items") or {}, new)
    return {"channel": channel, "rule": rule, "items": new, "diff": d, "changes": sum(len(v) for v in d.values()),
            "published_at": published.get("published_at"), "pending_publish": await db.jobs.count_documents(
                {"type": f"hub.store.{channel}", "status": {"$in": ["queued", "running"]}, "payload.cafe_id": cafe_id, "payload.action": "publish_menu"})}


async def publish(db, cafe_id: str, channel: str) -> str:
    """Queues the whole menu for the platform (its lane); the snapshot is saved only once the platform accepts it."""
    p = await preview(db, cafe_id, channel)
    stamp = utcnow().isoformat()
    return await jobs.enqueue(db, f"hub.store.{channel}", {"cafe_id": cafe_id, "action": "publish_menu", "data": {"menu": p["items"]}},
                              cafe_id=cafe_id, dedupe_key=f"hub-menu:{cafe_id}:{channel}:{stamp}")


async def save_published(db, cafe_id: str, channel: str, menu: Dict[str, Any]) -> None:
    await db.hub_menu_published.update_one({"cafe_id": cafe_id, "channel": channel},
                                           {"$set": {"items": menu, "published_at": utcnow()}}, upsert=True)


async def sync_stock(db, cafe_id: str) -> int:
    """Tells every enabled platform which dishes went off or came back since it was last told. Returns calls queued."""
    off_now = {str(i["_id"]) async for i in db.menu_items.find({"cafe_id": cafe_id, "is_available": False}, {"_id": 1})}
    queued = 0
    async for cfg in db.hub_channels.find({"cafe_id": cafe_id, "enabled": True}):
        channel = cfg["channel"]
        if channel not in registry.EXTERNAL:
            continue
        state = await db.hub_stock_state.find_one({"cafe_id": cafe_id, "channel": channel}) or {}
        told = set(state.get("off") or [])
        went_off, came_back = sorted(off_now - told), sorted(told - off_now)
        if not went_off and not came_back:
            continue
        stamp = utcnow().isoformat()
        await jobs.enqueue(db, f"hub.store.{channel}", {"cafe_id": cafe_id, "action": "set_item_stock",
                                                         "data": {"off": went_off, "on": came_back}},
                           cafe_id=cafe_id, dedupe_key=f"hub-stock:{cafe_id}:{channel}:{stamp}")
        # Recorded as told now; the job retries (and dead-letters) until the platform takes it, so nothing is lost.
        await db.hub_stock_state.update_one({"cafe_id": cafe_id, "channel": channel}, {"$set": {"off": sorted(off_now), "at": utcnow()}}, upsert=True)
        queued += 1
    return queued
