"""
Station kitchen screens (M10). Each station (tandoor, bar, Chinese, desserts ...) is a printing station
(printing/service.py), so a dish shows on the screen of the station whose printer prints its KOT: one set of
routing rules for paper and screens.

Per order, each station keeps its own progress in `orders.station_status[<station id>]`:
    {status: preparing|ready, started_at, ready_at, by}
The first station to start moves the order from New to Preparing (which prints its KOT, as accepting always did);
when every station with dishes in the order has bumped Ready, the order itself becomes Ready, so the pass (expo)
screen and the guest's tracker see it at once.

Captains can hold later courses (`items[i].held`): held lines stay off the KOT and the station screens until fired.
"""
from datetime import timedelta
from typing import Any, Dict, List, Optional

from bson import ObjectId
from fastapi import HTTPException, status
from pymongo import ReturnDocument

from app.modules.orders.models import OrderStatus
from app.modules.orders.place import place_label
from app.modules.orders.service import make_order_no
from app.modules.printing import service as printing
from app.modules.realtime.event_bus import EventBus
from app.timeutil import IST, as_utc, utcnow

ACTIVE = ("new", "preparing", "ready")
KITCHEN = {"_id": "kitchen", "name": "Kitchen"}  # the one station of a restaurant that has not set any up


def _oid(value):
    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


async def stations(db, cafe_id: str) -> List[Dict[str, Any]]:
    found = await printing.list_stations(db, cafe_id)
    return found or [KITCHEN]


async def _categories(db, cafe_id: str, orders: List[Dict[str, Any]]) -> Dict[str, str]:
    ids = {str(i.get("item_id")) for o in orders for i in o.get("items") or []}
    ids |= {str(p.get("item_id")) for o in orders for i in o.get("items") or [] for p in i.get("combo_parts") or []}
    oids = [_oid(i) for i in ids if i]
    rows = await db.menu_items.find({"cafe_id": cafe_id, "_id": {"$in": oids}}, {"category": 1}).to_list(len(oids) or 1)
    return {str(r["_id"]): (r.get("category") or "").strip().lower() for r in rows}


def _live(order: Dict[str, Any]) -> List[Dict[str, Any]]:
    return [i for i in order.get("items") or [] if not i.get("held")]


def _split(all_stations, categories, order) -> Dict[str, List[Dict[str, Any]]]:
    """{station id: its lines} for an order's fired lines."""
    if all_stations == [KITCHEN]:
        return {"kitchen": _live(order)} if _live(order) else {}
    return {str(st["_id"]): lines for st, lines in printing.assign_lines(all_stations, categories, _live(order))}


async def board(db, cafe_id: str, station_id: str) -> Dict[str, Any]:
    """One station's tickets: its dishes of every active order, oldest first, with this station's progress."""
    all_stations = await stations(db, cafe_id)
    station = next((s for s in all_stations if str(s["_id"]) == station_id), None)
    if station is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Station not found")
    orders = await db.orders.find({"cafe_id": cafe_id, "order_status": {"$in": list(ACTIVE)}}).sort("created_at", 1).to_list(300)
    categories = await _categories(db, cafe_id, orders)
    tickets = []
    for order in orders:
        mine = _split(all_stations, categories, order).get(station_id)
        if not mine:
            continue
        progress = (order.get("station_status") or {}).get(station_id) or {}
        tickets.append({
            "order_id": str(order["_id"]),
            "order_no": order.get("order_no") or make_order_no(order["_id"]),
            "place": place_label(order),
            "order_status": order.get("order_status"),
            "station_status": progress.get("status") or "new",
            "started_at": progress.get("started_at"),
            "ready_at": progress.get("ready_at"),
            "created_at": order.get("created_at"),
            "note": order.get("special_instructions"),
            "held_lines": sum(1 for i in order.get("items") or [] if i.get("held")),
            "lines": [{"name": i.get("name"), "quantity": i.get("quantity"), "note": i.get("special_instructions"),
                       "course": i.get("course"), "parts": [p.get("name") for p in i.get("combo_parts") or []]} for i in mine],
        })
    return {"station": {"id": str(station["_id"]), "name": station.get("name")}, "tickets": tickets}


async def bump(db, cafe_id: str, order_id: str, station_id: str, to: str, actor: Dict[str, str]) -> Dict[str, Any]:
    """A station starts (preparing) or finishes (ready) its part of an order. Safe to press twice."""
    if to not in ("preparing", "ready"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A station can only start or finish its dishes")
    all_stations = await stations(db, cafe_id)
    if not any(str(s["_id"]) == station_id for s in all_stations):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Station not found")
    now = utcnow()
    path = f"station_status.{station_id}"
    fields: Dict[str, Any] = {f"{path}.status": to, f"{path}.by": actor.get("name"), "updated_at": now}
    if to == "ready":
        fields[f"{path}.ready_at"] = now
    # Never move a station backwards (ready stays ready); started_at is kept from the first start.
    allowed_from = [None, "new"] if to == "preparing" else [None, "new", "preparing"]
    order = await db.orders.find_one_and_update(
        {"_id": _oid(order_id), "cafe_id": cafe_id, "order_status": {"$in": list(ACTIVE)},
         f"{path}.status": {"$in": allowed_from}},
        {"$set": fields},
        return_document=ReturnDocument.AFTER,
    )
    if order is None:
        current = await db.orders.find_one({"_id": _oid(order_id), "cafe_id": cafe_id}, {"order_status": 1, "station_status": 1})
        if not current:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
        return await _view(db, cafe_id, current)  # already there (double tap) or the order is closed
    if not ((order.get("station_status") or {}).get(station_id) or {}).get("started_at"):
        await db.orders.update_one({"_id": order["_id"]}, {"$set": {f"{path}.started_at": now}})
    bus = EventBus(db)
    await bus.publish(cafe_id=cafe_id, event_type="kds.bumped",
                      data={"order_id": order_id, "station_id": station_id, "station_status": to})

    # The order follows its stations: New -> Preparing on the first start; -> Ready when every station is done.
    categories = await _categories(db, cafe_id, [order])
    needed = set(_split(all_stations, categories, order))
    done = {sid for sid, st in (order.get("station_status") or {}).items() if (st or {}).get("status") == "ready"}
    if order.get("order_status") == "new":
        order = await _move(db, cafe_id, order, OrderStatus.PREPARING, actor, "Started on the kitchen screen") or order
    if to == "ready" and needed and needed <= done and order.get("order_status") == "preparing" \
            and not any(i.get("held") for i in order.get("items") or []):
        order = await _move(db, cafe_id, order, OrderStatus.READY, actor, "Every station finished") or order
    return await _view(db, cafe_id, order)


async def _move(db, cafe_id, order, to: OrderStatus, actor, note) -> Optional[Dict[str, Any]]:
    from app.modules.cafes.repository import CafeRepository
    from app.modules.cart.repository import CartRepository
    from app.modules.menu.repository import MenuRepository
    from app.modules.orders.repository import OrderRepository
    from app.modules.orders.service import OrderService

    service = OrderService(OrderRepository(db), CartRepository(db), MenuRepository(db), CafeRepository(db))
    try:
        updated = await service.transition_order(cafe_id, str(order["_id"]), to, actor_type="staff",
                                                 actor_id=actor.get("id"), actor_name=actor.get("name"), notes=note)
    except ValueError:
        return None  # someone moved it meanwhile
    await EventBus(db).publish(cafe_id=cafe_id, event_type="order.status_changed", data={
        "order_id": str(order["_id"]), "session_id": updated.get("session_id"),
        "order_status": updated.get("order_status"), "to_status": to.value})
    return updated


async def _view(db, cafe_id, order) -> Dict[str, Any]:
    return {"order_id": str(order["_id"]), "order_status": order.get("order_status"),
            "station_status": {k: (v or {}).get("status") for k, v in (order.get("station_status") or {}).items()}}


async def stats(db, cafe_id: str) -> List[Dict[str, Any]]:
    """Today's bump times per station: how long from order to ready, on average, and how many."""
    start = utcnow().astimezone(IST).replace(hour=0, minute=0, second=0, microsecond=0)
    names = {str(s["_id"]): s.get("name") for s in await stations(db, cafe_id)}
    totals: Dict[str, List[float]] = {}
    async for order in db.orders.find({"cafe_id": cafe_id, "created_at": {"$gte": start}, "station_status": {"$exists": True}},
                                      {"created_at": 1, "station_status": 1}):
        created = as_utc(order.get("created_at"))
        for sid, st in (order.get("station_status") or {}).items():
            ready = as_utc((st or {}).get("ready_at"))
            if created and ready and ready >= created:
                totals.setdefault(sid, []).append((ready - created) / timedelta(minutes=1))
    return [{"station_id": sid, "name": names.get(sid, "Removed station"), "tickets": len(v),
             "avg_minutes": round(sum(v) / len(v), 1)} for sid, v in sorted(totals.items(), key=lambda kv: names.get(kv[0]) or "")]


async def fire(db, cafe_id: str, order_id: str, course: Optional[int], actor: Dict[str, str]) -> Dict[str, Any]:
    """Sends held lines (one course, or all) to the kitchen: they appear on the station screens and print a KOT."""
    order = await db.orders.find_one({"_id": _oid(order_id), "cafe_id": cafe_id})
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    if order.get("order_status") in ("cancelled", "expired", "completed"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This order is closed")
    held = [n for n, line in enumerate(order.get("items") or [])
            if line.get("held") and (course is None or int(line.get("course") or 0) == course)]
    if not held:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Nothing is waiting to be fired")
    round_no = int(order.get("fire_round") or 0) + 1
    # Compare-and-set on the held flags: a double tap fires once.
    updated = await db.orders.find_one_and_update(
        {"_id": order["_id"], **{f"items.{n}.held": True for n in held}},
        {"$set": {**{f"items.{n}.held": False for n in held}, "fire_round": round_no, "updated_at": utcnow()},
         "$push": {"status_history": {"status": "order:fired", "actor_type": "staff", "actor_id": actor.get("id"),
                                      "actor_name": actor.get("name"), "timestamp": utcnow(),
                                      "notes": f"Fired {'course ' + str(course) if course else 'all held dishes'}"}}},
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="These dishes were already fired")
    fired = [updated["items"][n] for n in held]
    await printing.print_order(db, cafe_id, {**updated, "items": fired}, round_no=round_no)
    await EventBus(db).publish(cafe_id=cafe_id, event_type="order.fired", data={
        "order_id": order_id, "course": course, "lines": len(fired), "table_number": updated.get("table_number")})
    return {"fired": len(fired), "round": round_no, "still_held": sum(1 for i in updated["items"] if i.get("held"))}
