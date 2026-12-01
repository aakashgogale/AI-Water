"""
KOT printing: which station each dish goes to, the print job queue, delivery to the restaurant's
print agent (Windows Print Bridge or Android app) or PrintNode, retries, backup printers and alerts.

Jobs are idempotent per (order, kind, station), so an order event seen twice never prints twice.
"""
import asyncio
import base64
import hashlib
import secrets
import uuid
from datetime import timedelta
from typing import Any, Dict, List, Optional, Tuple

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.logging import logger
from app.modules.printing import kot, printnode
from app.modules.realtime.event_bus import DomainEvent, EventBus
from app.timeutil import as_utc, utcnow

DEFAULT_SETTINGS = {"auto_print": True, "trigger": "accept", "void_kot": True, "show_prices": False, "bill_printer_id": None}
TRIGGER_STATUSES = {"accept": {"preparing"}, "create": {"new", "preparing"}}
ORDER_EVENTS = {"order.created", "order.status_changed", "payment.approved"}

AGENT_ONLINE_SECONDS = 90
STUCK_QUEUED_SECONDS = 60   # nobody picked the job up (agent offline)
STUCK_SENT_SECONDS = 45     # picked up but never confirmed
MAX_ATTEMPTS = 3
# Pause before each retry on the same printer. The first is short: the device already tried twice itself, and a
# printer that was waking up is ready by now. The second gives a printer being restarted or refilled with paper time.
RETRY_DELAYS_SECONDS = (3, 15)
PAIRING_MINUTES = 10


def _oid(value: Any):
    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


def _id(doc: Optional[Dict[str, Any]]) -> Optional[str]:
    return str(doc["_id"]) if doc else None


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


# ------------------------------------------------------------------ settings, printers, stations


async def get_settings(db, cafe_id: str) -> Dict[str, Any]:
    doc = await db.print_settings.find_one({"cafe_id": cafe_id}) or {}
    out = {**DEFAULT_SETTINGS, **{k: v for k, v in doc.items() if k in DEFAULT_SETTINGS}}
    out["printnode_api_key"] = doc.get("printnode_api_key")
    return out


async def list_printers(db, cafe_id: str) -> List[Dict[str, Any]]:
    return await db.printers.find({"cafe_id": cafe_id}).sort("created_at", 1).to_list(200)


async def list_stations(db, cafe_id: str) -> List[Dict[str, Any]]:
    return await db.print_stations.find({"cafe_id": cafe_id}).sort("created_at", 1).to_list(100)


async def _menu_categories(db, cafe_id: str, item_ids: List[str]) -> Dict[str, str]:
    ids = [_oid(i) for i in item_ids if i]
    if not ids:
        return {}
    rows = await db.menu_items.find({"cafe_id": cafe_id, "_id": {"$in": ids}}, {"category": 1}).to_list(len(ids))
    return {str(r["_id"]): (r.get("category") or "").strip().lower() for r in rows}


async def route_items(db, cafe_id: str, order: Dict[str, Any]) -> List[Tuple[Dict[str, Any], List[Dict[str, Any]]]]:
    """
    Groups the order's dishes by kitchen station: a station that lists the dish wins, then one that lists
    its category, then the default station. With no stations set up, everything goes to the first printer.
    """
    items = order.get("items") or []
    stations = await list_stations(db, cafe_id)
    if not stations:
        printers = [p for p in await list_printers(db, cafe_id) if p.get("enabled", True)]
        if not printers:
            return []
        default = {"_id": "default", "name": "Kitchen", "printer_id": _id(printers[0]), "copies": 1}
        return [(default, items)] if items else []

    ids = [str(i.get("item_id")) for i in items]
    ids += [str(p.get("item_id")) for i in items for p in i.get("combo_parts") or []]
    categories = await _menu_categories(db, cafe_id, list(dict.fromkeys(ids)))
    return assign_lines(stations, categories, items)


def assign_lines(stations: List[Dict[str, Any]], categories: Dict[str, str], items: List[Dict[str, Any]]) -> List[Tuple[Dict[str, Any], List[Dict[str, Any]]]]:
    """
    The routing rules on their own (no database): which station makes each line. Shared by KOT printing and the
    station kitchen screens, so a dish always shows on the screen of the station whose printer prints it.
    `categories` maps item id -> lower-case section name.
    """
    if not stations:
        return []
    default = next((s for s in stations if s.get("is_default")), stations[0])

    def station_for(item_id: str) -> Dict[str, Any]:
        cat = categories.get(item_id, "")
        return (
            next((s for s in stations if item_id in (s.get("item_ids") or [])), None)
            or next((s for s in stations if cat and cat in [c.strip().lower() for c in s.get("categories") or []]), None)
            or default
        )

    groups: Dict[str, Tuple[Dict[str, Any], List[Dict[str, Any]]]] = {}
    for item in items:
        item_id = str(item.get("item_id"))
        parts = item.get("combo_parts") or []
        own = next((s for s in stations if item_id in (s.get("item_ids") or [])), None)
        if not parts or own is not None:
            # A plain dish, or a combo a station asked for by name: the whole line prints there.
            station = own or station_for(item_id)
            groups.setdefault(str(station["_id"]), (station, []))[1].append(item)
            continue
        # A combo: each station gets the combo line with only the dishes it makes.
        by_station: Dict[str, Tuple[Dict[str, Any], List[Dict[str, Any]]]] = {}
        for part in parts:
            station = station_for(str(part.get("item_id")))
            by_station.setdefault(str(station["_id"]), (station, []))[1].append(part)
        for key, (station, its_parts) in by_station.items():
            line = item if len(by_station) == 1 else {**item, "combo_parts": its_parts}
            groups.setdefault(key, (station, []))[1].append(line)
    return list(groups.values())


async def next_kot_no(db, cafe_id: str) -> int:
    counter = await db.counters.find_one_and_update(
        {"cafe_id": cafe_id, "key": f"kot_no:{kot.ist_day()}"},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    return int(counter.get("seq", 1))


# ------------------------------------------------------------------ jobs


def public_job(job: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": _id(job),
        "order_id": job.get("order_id"),
        "kind": job.get("kind"),
        "kot_no": job.get("kot_no"),
        "station": job.get("station_name"),
        "printer_id": job.get("printer_id"),
        "printer_name": job.get("printer_name"),
        "place": (job.get("doc") or {}).get("place"),
        "status": job.get("status"),
        "attempts": job.get("attempts", 0),
        "last_error": job.get("last_error"),
        "reprint": job.get("reprint", False),
        "created_at": job.get("created_at"),
        # Where the time went: reaching the device (first_sent_at), then the last try on the printer (sent_at).
        "first_sent_at": job.get("first_sent_at") or job.get("sent_at"),
        "sent_at": job.get("sent_at"),
        "printed_at": job.get("printed_at"),
    }


async def _printer(db, cafe_id: str, printer_id: Optional[str]) -> Optional[Dict[str, Any]]:
    if not printer_id:
        return None
    return await db.printers.find_one({"_id": _oid(printer_id), "cafe_id": cafe_id})


async def create_job(
    db,
    cafe_id: str,
    printer: Dict[str, Any],
    doc: Dict[str, Any],
    *,
    kind: str,
    key: str,
    order_id: Optional[str] = None,
    station: Optional[Dict[str, Any]] = None,
    copies: int = 1,
    reprint: bool = False,
) -> Optional[Dict[str, Any]]:
    profile = kot.resolve_profile(printer.get("profile"))
    payload = kot.render(doc, profile) * max(1, min(int(copies or 1), 5))
    now = utcnow()
    job = {
        "cafe_id": cafe_id,
        "idempotency_key": key,
        "order_id": order_id,
        "kind": kind,
        "kot_no": doc.get("kot_no"),
        "reprint": reprint,
        "station_id": str(station["_id"]) if station else None,
        "station_name": station.get("name") if station else None,
        "printer_id": _id(printer),
        "printer_name": printer.get("name"),
        "backup_printer_id": station.get("backup_printer_id") if station else None,
        "agent_id": printer.get("agent_id") if printer.get("delivery", "agent") == "agent" else None,
        "delivery": printer.get("delivery", "agent"),
        "doc": doc,
        "payload_b64": base64.b64encode(payload).decode("ascii"),
        "status": "queued",
        "attempts": 0,
        "created_at": now,
        "queued_at": now,
        "updated_at": now,
    }
    try:
        res = await db.print_jobs.insert_one(job)
    except DuplicateKeyError:
        return None  # already printed (or printing) for this order and station
    job["_id"] = res.inserted_id
    await dispatch(db, job)
    return job


async def dispatch(db, job: Dict[str, Any]) -> None:
    """Hands a queued job to whoever prints it: a wake-up to the agent, or straight to PrintNode."""
    if job.get("delivery") == "printnode":
        await _send_printnode(db, job)
        return
    await EventBus(db).publish(
        cafe_id=job["cafe_id"],
        event_type="print.job",
        data={"job_id": _id(job), "agent_id": job.get("agent_id"), "printer_id": job.get("printer_id")},
    )


async def _send_printnode(db, job: Dict[str, Any]) -> None:
    settings = await get_settings(db, job["cafe_id"])
    printer = await _printer(db, job["cafe_id"], job.get("printer_id"))
    api_key = settings.get("printnode_api_key")
    if not api_key or not printer or not printer.get("printnode_printer_id"):
        await _fail(db, job, "PrintNode is not set up for this printer.")
        return
    try:
        pn_id = await printnode.submit(
            api_key, printer["printnode_printer_id"], base64.b64decode(job["payload_b64"]),
            f"KOT {job.get('kot_no') or ''} {job.get('station_name') or ''}".strip(), f"{_id(job)}-{job.get('attempts', 0)}",
        )
    except Exception as exc:  # network or PrintNode error: the sweeper retries
        await db.print_jobs.update_one({"_id": job["_id"]}, {"$set": {"last_error": str(exc)[:300], "updated_at": utcnow()}})
        return
    await db.print_jobs.update_one(
        {"_id": job["_id"]},
        {"$set": {"status": "sent", "sent_at": utcnow(), "printnode_job_id": pn_id, "updated_at": utcnow()}, "$inc": {"attempts": 1}},
    )


async def _fail(db, job: Dict[str, Any], error: str) -> None:
    updated = await db.print_jobs.find_one_and_update(
        {"_id": job["_id"], "status": {"$in": ["queued", "sent"]}},
        {"$set": {"status": "failed", "last_error": error[:300], "updated_at": utcnow()}},
        return_document=ReturnDocument.AFTER,
    )
    if updated:
        if updated.get("printer_id"):
            await db.printers.update_one(
                {"_id": _oid(updated["printer_id"]), "status": "retrying"}, {"$set": {"status": "error", "last_status_at": utcnow()}}
            )
        await EventBus(db).publish(cafe_id=job["cafe_id"], event_type="print.failed", data={
            "job_id": _id(updated), "order_id": updated.get("order_id"), "kot_no": updated.get("kot_no"),
            "station": updated.get("station_name"), "printer": updated.get("printer_name"),
            "place": (updated.get("doc") or {}).get("place"), "error": error[:200],
        })


async def print_order(db, cafe_id: str, order: Dict[str, Any], *, reprint: bool = False, round_no: int = 0) -> List[Dict[str, Any]]:
    """
    One KOT per station for this order. Without `reprint` a station that already has its KOT is skipped.
    Lines a captain is holding (a later course) are left out until fired; each firing prints as its own round.
    """
    settings = await get_settings(db, cafe_id)
    order_id = str(order["_id"])
    order = {**order, "items": [i for i in order.get("items") or [] if not i.get("held")]}
    if not order["items"]:
        return []
    existing = await db.print_jobs.find_one({"cafe_id": cafe_id, "order_id": order_id, "kind": "kot", "kot_no": {"$ne": None}})
    kot_no = existing["kot_no"] if existing else None
    jobs = []
    for station, items in await route_items(db, cafe_id, order):
        printer = await _printer(db, cafe_id, station.get("printer_id"))
        if not printer or not printer.get("enabled", True):
            logger.info(f"KOT skipped: station {station.get('name')} has no working printer (cafe {cafe_id})")
            continue
        if kot_no is None:
            kot_no = await next_kot_no(db, cafe_id)
        name = station.get("name") or "Kitchen"
        doc = kot.kot_doc(order, items, kind="kot", kot_no=kot_no, station=f"{name} · fire {round_no + 1}" if round_no else name,
                          reprint=reprint, show_prices=settings["show_prices"])
        key = f"{order_id}:kot:{station['_id']}" + (f":r{round_no}" if round_no else "") + (f":reprint:{uuid.uuid4().hex}" if reprint else "")
        job = await create_job(db, cafe_id, printer, doc, kind="kot", key=key, order_id=order_id, station=station,
                               copies=station.get("copies", 1), reprint=reprint)
        if job:
            jobs.append(job)
    return jobs


async def void_order(db, cafe_id: str, order: Dict[str, Any]) -> List[Dict[str, Any]]:
    """A cancelled order: unprinted KOTs are dropped, printed ones get a CANCELLED slip at the same station."""
    order_id = str(order["_id"])
    await db.print_jobs.update_many(
        {"cafe_id": cafe_id, "order_id": order_id, "kind": "kot", "status": {"$in": ["queued", "failed"]}},
        {"$set": {"status": "cancelled", "updated_at": utcnow()}},
    )
    printed = await db.print_jobs.find(
        {"cafe_id": cafe_id, "order_id": order_id, "kind": "kot", "reprint": {"$ne": True}, "status": {"$in": ["sent", "printed"]}}
    ).to_list(50)
    jobs = []
    for original in printed:
        printer = await _printer(db, cafe_id, original.get("printer_id"))
        if not printer:
            continue
        items = (original.get("doc") or {}).get("items") or []
        doc = kot.kot_doc(order, [], kind="kot_void", kot_no=original.get("kot_no"), station=original.get("station_name") or "Kitchen")
        doc["items"] = items
        station = {"_id": original.get("station_id") or "default", "name": original.get("station_name")}
        job = await create_job(db, cafe_id, printer, doc, kind="kot_void", key=f"{order_id}:kot_void:{station['_id']}",
                               order_id=order_id, station=station)
        if job:
            jobs.append(job)
    return jobs


async def handle_order(db, cafe_id: str, order_id: str) -> None:
    settings = await get_settings(db, cafe_id)
    if not settings["auto_print"]:
        return
    order = await db.orders.find_one({"_id": _oid(order_id), "cafe_id": cafe_id})
    if not order:
        return
    status = order.get("order_status")
    if status in TRIGGER_STATUSES.get(settings["trigger"], {"preparing"}):
        if not await db.print_jobs.find_one({"cafe_id": cafe_id, "order_id": order_id, "kind": "kot"}, {"_id": 1}):
            await print_order(db, cafe_id, order)
    elif status == "cancelled" and settings["void_kot"]:
        await void_order(db, cafe_id, order)


def on_domain_event(event: DomainEvent):
    """EventBus subscriber (registered at startup): prints KOTs as orders reach the kitchen."""
    if event.event_type not in ORDER_EVENTS or not (event.data or {}).get("order_id"):
        return None
    from app.database import get_database

    async def run():
        try:
            await handle_order(get_database(), event.cafe_id, str(event.data["order_id"]))
        except Exception as exc:
            logger.error(f"KOT printing failed for order {event.data.get('order_id')}: {exc}", exc_info=True)

    return run()


# ------------------------------------------------------------------ customer bills

PAID_STATUSES = {"paid", "verified"}
METHOD_LABEL = {"manual_upi": "UPI", "cash": "Cash", "card": "Card", "online": "Paid online", "split": "Split"}


class NoBillPrinter(Exception):
    pass


async def bill_printer(db, cafe_id: str) -> Dict[str, Any]:
    """The printer chosen for bills; with no choice made and a single printer, that one."""
    settings = await get_settings(db, cafe_id)
    printers = [p for p in await list_printers(db, cafe_id) if p.get("enabled", True)]
    chosen = next((p for p in printers if _id(p) == settings.get("bill_printer_id")), None)
    if chosen:
        return chosen
    if len(printers) == 1:
        return printers[0]
    raise NoBillPrinter("Choose a bill printer on the Printers page." if printers else "No printer is set up. Add one on the Printers page.")


def _payment_label(orders: List[Dict[str, Any]]) -> Optional[str]:
    if orders and all(o.get("payment_status") in PAID_STATUSES for o in orders):
        methods = {METHOD_LABEL.get(o.get("payment_method") or "", "") for o in orders} - {""}
        return "PAID" + (f" - {' + '.join(sorted(methods))}" if methods else "")
    return None


async def print_order_bill(db, cafe_id: str, order: Dict[str, Any]) -> Dict[str, Any]:
    """One order's bill, with the same bill number and amounts as the bill the diner sees."""
    from app.modules.bills.service import BillService
    from app.modules.cafes.repository import CafeRepository
    from app.modules.orders.repository import OrderRepository
    from app.modules.orders.place import place_label

    printer = await bill_printer(db, cafe_id)
    cafe_repo = CafeRepository(db)
    bill = await BillService(db, OrderRepository(db), cafe_repo).get_or_generate_bill(cafe_id, str(order["_id"]))
    cafe = await cafe_repo.get_by_id(cafe_id) or {}
    tax = bill.get("tax_breakdown") or {}
    paid = order.get("payment_status") in PAID_STATUSES
    doc = kot.bill_doc(
        cafe, place=place_label(order), items=order.get("items") or [], bill_no=bill.get("bill_number"),
        order_nos=[order.get("order_no")] if order.get("order_no") else [],
        customer=order.get("customer_name") if order.get("customer_name") not in (None, "", "Walk-in") else None,
        subtotal_paise=int(bill.get("subtotal_paise") or 0), discount_paise=int(bill.get("discount_paise") or 0),
        service_charge_paise=int(tax.get("service_charge_paise") or 0),
        gst_paise=int(tax.get("cgst_paise") or 0) + int(tax.get("sgst_paise") or 0),
        total_paise=int(bill.get("total_paise") or 0), paid_paise=int(bill.get("total_paise") or 0) if paid else 0,
        payment_label=_payment_label([order]) or "Payment due", created_at=bill.get("created_at"),
        gst_rate_percent=tax.get("gst_rate_percent"), delivery_fee_paise=int(bill.get("delivery_fee_paise") or 0),
    )
    return await create_job(db, cafe_id, printer, doc, kind="bill", key=f"bill:{_id(order)}:{uuid.uuid4().hex}", order_id=_id(order))


async def print_table_bill(db, cafe_id: str, number: str) -> Dict[str, Any]:
    """One bill for everything the table ordered, with what is paid and what is still due."""
    from app.modules.cafes.repository import CafeRepository
    from app.modules.floor import service as floor

    printer = await bill_printer(db, cafe_id)
    orders = await floor.open_orders(db, cafe_id, number)
    if not orders:
        raise ValueError(f"Table {number} has no open orders.")
    summary = await floor.table_bill(db, cafe_id, number)
    cafe = await CafeRepository(db).get_by_id(cafe_id) or {}
    doc = kot.bill_doc(
        cafe, place=summary.get("table_name") or f"Table {number}",
        items=[it for o in orders for it in (o.get("items") or [])],
        order_nos=[o["order_no"] for o in summary["orders"] if o.get("order_no")],
        subtotal_paise=summary["subtotal_paise"], discount_paise=summary["discount_paise"],
        service_charge_paise=summary["service_charge_paise"], gst_paise=summary["tax_paise"],
        total_paise=summary["total_paise"], paid_paise=summary["paid_paise"],
        payment_label=_payment_label(orders) or ("Payment due" if not summary["paid_paise"] else None),
    )
    return await create_job(db, cafe_id, printer, doc, kind="bill", key=f"bill:table:{number}:{uuid.uuid4().hex}")


# ------------------------------------------------------------------ agents (Print Bridge / Android app)


async def create_pairing_code(db, cafe_id: str, created_by: Optional[str]) -> Dict[str, Any]:
    await db.print_pairings.delete_many({"cafe_id": cafe_id})
    for _ in range(5):
        code = f"{secrets.randbelow(1_000_000):06d}"
        if not await db.print_pairings.find_one({"code": code, "expires_at": {"$gt": utcnow()}}):
            break
    expires = utcnow() + timedelta(minutes=PAIRING_MINUTES)
    await db.print_pairings.insert_one({"cafe_id": cafe_id, "code": code, "expires_at": expires, "created_by": created_by})
    return {"code": code, "expires_at": expires}


async def pair_agent(db, code: str, name: str, platform: str, version: Optional[str]) -> Optional[Dict[str, Any]]:
    pairing = await db.print_pairings.find_one_and_delete({"code": code.strip(), "expires_at": {"$gt": utcnow()}})
    if not pairing:
        return None
    token = "pa_" + secrets.token_urlsafe(32)
    now = utcnow()
    res = await db.print_agents.insert_one({
        "cafe_id": pairing["cafe_id"], "name": name.strip()[:60] or "Print device", "platform": platform,
        "version": version, "token_hash": hash_token(token), "revoked": False, "created_at": now, "last_seen_at": now,
        "discovered": [],
    })
    return {"agent_id": str(res.inserted_id), "cafe_id": pairing["cafe_id"], "token": token}


async def agent_from_token(db, token: str) -> Optional[Dict[str, Any]]:
    if not token or not token.startswith("pa_"):
        return None
    return await db.print_agents.find_one({"token_hash": hash_token(token), "revoked": False})


def agent_online(agent: Dict[str, Any]) -> bool:
    seen = as_utc(agent.get("last_seen_at"))
    return bool(seen and (utcnow() - seen).total_seconds() < AGENT_ONLINE_SECONDS)


def agent_printer_config(printer: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": _id(printer), "name": printer.get("name"), "enabled": printer.get("enabled", True),
        "transport": printer.get("transport") or {},
        # Android app 1.0.4+: release the Bluetooth link after each ticket (older versions ignore it).
        "shared": bool(printer.get("shared")),
    }


async def heartbeat(db, agent: Dict[str, Any], body: Dict[str, Any]) -> Dict[str, Any]:
    now = utcnow()
    update = {"last_seen_at": now, "version": body.get("version"), "platform": body.get("platform") or agent.get("platform")}
    if body.get("discovered") is not None:
        update["discovered"] = body["discovered"][:100]
        update["discovered_at"] = now
    await db.print_agents.update_one({"_id": agent["_id"]}, {"$set": update})
    for st in body.get("statuses") or []:
        if st.get("printer_id"):
            status = st.get("status") or "unknown"
            if status == "error" and await db.print_jobs.find_one(
                {"cafe_id": agent["cafe_id"], "printer_id": st["printer_id"], "status": {"$in": ["queued", "sent"]}, "attempts": {"$gte": 1}},
                {"_id": 1},
            ):
                status = "retrying"  # the server tries this KOT again by itself
            await db.printers.update_one(
                {"_id": _oid(st["printer_id"]), "cafe_id": agent["cafe_id"], "agent_id": _id(agent)},
                {"$set": {"status": status, "last_error": st.get("error"), "last_status_at": now}},
            )
    printers = await db.printers.find({"cafe_id": agent["cafe_id"], "agent_id": _id(agent), "delivery": {"$ne": "printnode"}}).to_list(100)
    return {"agent_id": _id(agent), "printers": [agent_printer_config(p) for p in printers], "poll_seconds": 20}


async def take_jobs(db, agent: Dict[str, Any], limit: int = 20) -> List[Dict[str, Any]]:
    """Queued jobs for this agent's printers. Each is marked sent; it must be acknowledged."""
    await db.print_agents.update_one({"_id": agent["_id"]}, {"$set": {"last_seen_at": utcnow()}})
    out = []
    for _ in range(limit):
        job = await db.print_jobs.find_one_and_update(
            {"cafe_id": agent["cafe_id"], "agent_id": _id(agent), "status": "queued",
             "$or": [{"not_before": None}, {"not_before": {"$lte": utcnow()}}]},
            {"$set": {"status": "sent", "sent_at": utcnow(), "updated_at": utcnow()}, "$inc": {"attempts": 1},
             "$min": {"first_sent_at": utcnow()}},
            sort=[("created_at", 1)],
            return_document=ReturnDocument.AFTER,
        )
        if not job:
            break
        printer = await _printer(db, agent["cafe_id"], job.get("printer_id"))
        out.append({
            "id": _id(job), "printer_id": job.get("printer_id"), "printer": agent_printer_config(printer) if printer else None,
            "payload_b64": job["payload_b64"], "kind": job.get("kind"), "kot_no": job.get("kot_no"),
            "title": f"KOT {job.get('kot_no') or ''} {(job.get('doc') or {}).get('place') or ''}".strip(),
        })
    return out


async def ack_job(db, agent: Dict[str, Any], job_id: str, ok: bool, error: Optional[str]) -> bool:
    job = await db.print_jobs.find_one({"_id": _oid(job_id), "cafe_id": agent["cafe_id"], "agent_id": _id(agent)})
    if not job:
        return False
    if ok:
        await db.print_jobs.update_one(
            {"_id": job["_id"]}, {"$set": {"status": "printed", "printed_at": utcnow(), "last_error": None, "updated_at": utcnow()}}
        )
        if job.get("printer_id"):
            await db.printers.update_one({"_id": _oid(job["printer_id"])}, {"$set": {"status": "online", "last_error": None, "last_status_at": utcnow()}})
        return True
    await db.print_jobs.update_one({"_id": job["_id"]}, {"$set": {"last_error": (error or "Printer error")[:300], "updated_at": utcnow()}})
    await _retry_or_give_up(db, job, error or "Printer error")
    if job.get("printer_id"):
        # A retry on this same printer is still coming: say "retrying", not "error", so nobody reprints by hand.
        after = await db.print_jobs.find_one({"_id": job["_id"]}, {"status": 1, "printer_id": 1})
        retrying = bool(after) and after.get("status") in ("queued", "sent") and after.get("printer_id") == job["printer_id"]
        await db.printers.update_one(
            {"_id": _oid(job["printer_id"])},
            {"$set": {"status": "retrying" if retrying else "error", "last_error": (error or "")[:200], "last_status_at": utcnow()}},
        )
    return True


# ------------------------------------------------------------------ retries, backup printer, alerts


async def _retry_or_give_up(db, job: Dict[str, Any], reason: str) -> None:
    attempts = int(job.get("attempts") or 0)
    backup_id = job.get("backup_printer_id")
    if backup_id and not job.get("moved_to_backup"):
        backup = await _printer(db, job["cafe_id"], backup_id)
        if backup and backup.get("enabled", True):
            profile = kot.resolve_profile(backup.get("profile"))
            payload = kot.render(job.get("doc") or {}, profile)
            updated = await db.print_jobs.find_one_and_update(
                {"_id": job["_id"], "status": {"$in": ["queued", "sent"]}},
                {"$set": {
                    "printer_id": _id(backup), "printer_name": backup.get("name"), "moved_to_backup": True,
                    "agent_id": backup.get("agent_id") if backup.get("delivery", "agent") == "agent" else None,
                    "delivery": backup.get("delivery", "agent"), "payload_b64": base64.b64encode(payload).decode("ascii"),
                    "status": "queued", "queued_at": utcnow(), "not_before": None, "attempts": 0, "last_error": f"Moved to backup: {reason}"[:300],
                    "updated_at": utcnow(),
                }},
                return_document=ReturnDocument.AFTER,
            )
            if updated:
                await dispatch(db, updated)
            return
    if attempts < MAX_ATTEMPTS and job.get("status") == "sent":
        # Wait a little before trying again: a printer being restarted or refilled with paper gets time to come back.
        delay = RETRY_DELAYS_SECONDS[min(max(attempts, 1), len(RETRY_DELAYS_SECONDS)) - 1]
        later = utcnow() + timedelta(seconds=delay)
        res = await db.print_jobs.update_one(
            {"_id": job["_id"], "status": "sent"},
            {"$set": {"status": "queued", "not_before": later, "queued_at": later, "updated_at": utcnow()}},
        )
        if res.modified_count:
            _wake_when_due(db, job["_id"], delay)
        return
    await _fail(db, job, reason)


_WAKE_TASKS: set = set()


def _wake_when_due(db, job_id, delay: float) -> None:
    """
    Wakes the print device when a retry becomes due. Without this the device only finds the retry on its
    next 20-second poll, which added up to half a minute to every retried KOT. If the server restarts
    before then, the poll still picks it up.
    """
    async def run():
        await asyncio.sleep(delay + 0.5)
        job = await db.print_jobs.find_one({"_id": job_id, "status": "queued"})
        if job and job.get("delivery", "agent") == "agent":
            await dispatch(db, job)

    try:
        task = asyncio.get_running_loop().create_task(run())
    except RuntimeError:  # no event loop (scripts): the device's poll picks the retry up
        return
    _WAKE_TASKS.add(task)
    task.add_done_callback(_WAKE_TASKS.discard)


IN_FLIGHT_WINDOW = timedelta(minutes=3)


async def kot_in_flight(db, cafe_id: str, order_id: str) -> Optional[Dict[str, Any]]:
    """A KOT for this order that is still on its way to the printer (queued, or picked up and not yet confirmed)."""
    return await db.print_jobs.find_one({
        "cafe_id": cafe_id, "order_id": order_id, "kind": "kot", "status": {"$in": ["queued", "sent"]},
        "created_at": {"$gte": utcnow() - IN_FLIGHT_WINDOW},
    })


async def sweep_once(db) -> None:
    now = utcnow()
    # Picked up but never confirmed: retry (the agent skips jobs it already printed).
    stuck_sent = await db.print_jobs.find({
        "status": "sent", "delivery": {"$ne": "printnode"}, "sent_at": {"$lt": now - timedelta(seconds=STUCK_SENT_SECONDS)},
    }).to_list(200)
    for job in stuck_sent:
        await _retry_or_give_up(db, job, "The print device did not confirm the print.")
    # Nobody picked it up: the device is off or offline.
    stuck_queued = await db.print_jobs.find({
        "status": "queued", "queued_at": {"$lt": now - timedelta(seconds=STUCK_QUEUED_SECONDS)},
    }).to_list(200)
    for job in stuck_queued:
        if job.get("delivery") == "printnode":
            if int(job.get("attempts") or 0) >= MAX_ATTEMPTS:
                await _fail(db, job, job.get("last_error") or "PrintNode did not accept the job.")
            else:
                await db.print_jobs.update_one({"_id": job["_id"]}, {"$inc": {"attempts": 1}, "$set": {"queued_at": now}})
                await _send_printnode(db, job)
            continue
        await _retry_or_give_up(db, job, "The print device is offline.")
    # PrintNode jobs: read back whether they printed.
    pn_jobs = await db.print_jobs.find({"status": "sent", "delivery": "printnode", "printnode_job_id": {"$ne": None}}).to_list(100)
    for job in pn_jobs:
        settings = await get_settings(db, job["cafe_id"])
        state = await printnode.job_state(settings.get("printnode_api_key") or "", job["printnode_job_id"]) if settings.get("printnode_api_key") else None
        if state == "done":
            await db.print_jobs.update_one({"_id": job["_id"]}, {"$set": {"status": "printed", "printed_at": utcnow()}})
        elif state in ("error", "expired", "deleted"):
            await _fail(db, job, f"PrintNode reported: {state}")
        elif as_utc(job.get("sent_at")) and (now - as_utc(job["sent_at"])).total_seconds() > 300:
            await _fail(db, job, "PrintNode did not print it within 5 minutes.")


async def run_print_sweeper(db) -> None:
    while True:
        try:
            await sweep_once(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning(f"Print sweeper error: {exc}")
        await asyncio.sleep(15)
