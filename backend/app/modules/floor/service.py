"""
Floor management: what is happening at each table, moving or merging tables, one bill per table that can be
split between guests (equal shares, by dish, or any amounts, each paid by cash, UPI or card), and clearing
a table once everyone has paid and left.
"""

import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from bson import ObjectId
from fastapi import HTTPException, status
from pymongo import ReturnDocument

from app.modules.orders.service import make_order_no, normalize_utr
from app.modules.realtime import outbox
from app.timeutil import as_utc

ACTIVE = ["awaiting_payment", "new", "preparing", "ready", "served"]
PAID = {"paid", "verified"}
NOT_SERVED = {"awaiting_payment", "new", "preparing", "ready"}
METHODS = {"cash": "cash", "manual_upi": "UPI", "card": "card"}


def table_state(orders: List[Dict[str, Any]], calls: List[Dict[str, Any]]) -> str:
    """free | occupied | bill (guests asked for the bill) | attention (water, help...)."""
    if any(c.get("reason") != "bill" for c in calls):
        return "attention"
    if calls or any(o.get("payment_status") == "bill_requested" for o in orders):
        return "bill"
    return "occupied" if orders else "free"


def due_paise(orders: List[Dict[str, Any]]) -> int:
    return sum(int(o.get("total_paise") or 0) for o in orders if o.get("payment_status") not in PAID)


async def get_table(db, cafe_id: str, number: str) -> Dict[str, Any]:
    table = await db.tables.find_one({"cafe_id": cafe_id, "number": str(number).strip()})
    if not table:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Table {number} not found")
    return table


async def open_orders(db, cafe_id: str, number: str) -> List[Dict[str, Any]]:
    """Unfinished orders at a table, oldest first (parcel and phone orders never sit at a table)."""
    return await db.orders.find(
        {"cafe_id": cafe_id, "table_number": str(number), "order_status": {"$in": ACTIVE}, "order_type": {"$nin": ["takeaway", "phone"]}}
    ).sort("created_at", 1).to_list(length=200)


def _shares(order: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Each dish's part of the order total (taxes, charges and discount spread by price), summing exactly to it."""
    items = order.get("items") or []
    subtotal = sum(int(i.get("line_total_paise") or 0) for i in items)
    total = int(order.get("total_paise") or 0)
    out, given = [], 0
    for idx, item in enumerate(items):
        line = int(item.get("line_total_paise") or 0)
        share = total - given if idx == len(items) - 1 else (round(line * total / subtotal) if subtotal else 0)
        given += share
        out.append({
            "key": f"{order['_id']}:{idx}",
            "order_id": str(order["_id"]),
            "name": item.get("name"),
            "variant_name": item.get("variant_name"),
            "quantity": int(item.get("quantity") or 1),
            "line_total_paise": line,
            "share_paise": share,
        })
    return out


async def table_bill(db, cafe_id: str, number: str) -> Dict[str, Any]:
    """One bill for the whole table: every open order, what is paid, what is due, and each dish's share."""
    table = await get_table(db, cafe_id, number)
    orders = await open_orders(db, cafe_id, number)
    unpaid = [o for o in orders if o.get("payment_status") not in PAID]
    return {
        "table_number": str(table["number"]),
        "table_name": table.get("name") or f"Table {table['number']}",
        "orders": [
            {
                "id": str(o["_id"]),
                "order_no": o.get("order_no") or make_order_no(o["_id"]),
                "order_status": o.get("order_status"),
                "payment_status": o.get("payment_status"),
                "customer_name": o.get("customer_name"),
                "total_paise": int(o.get("total_paise") or 0),
                "paid": o.get("payment_status") in PAID,
                "created_at": as_utc(o.get("created_at")),
            }
            for o in orders
        ],
        "subtotal_paise": sum(int(o.get("subtotal_paise") or 0) for o in orders),
        "discount_paise": sum(int(o.get("discount_paise") or 0) for o in orders),
        "tax_paise": sum(int(o.get("tax_paise") or 0) for o in orders),
        "service_charge_paise": sum(int(o.get("service_charge_paise") or 0) for o in orders),
        "total_paise": sum(int(o.get("total_paise") or 0) for o in orders),
        "paid_paise": sum(int(o.get("total_paise") or 0) for o in orders if o.get("payment_status") in PAID),
        "due_paise": due_paise(orders),
        # Dishes still to pay for, with their exact share of the bill (used for "split by dish").
        "lines": [line for o in unpaid for line in _shares(o)],
        "waiting_verification": [o.get("order_no") or make_order_no(o["_id"]) for o in orders if o.get("payment_status") == "submitted"],
        "not_served": sum(1 for o in orders if o.get("order_status") in NOT_SERVED),
    }


def _history(status_name: str, actor: Dict[str, str], notes: str) -> Dict[str, Any]:
    return {"status": status_name, "actor_type": "staff", "actor_id": actor.get("id"), "actor_name": actor.get("name"),
            "timestamp": datetime.now(timezone.utc), "notes": notes}


async def move_table(db, cafe_id: str, from_no: str, to_no: str, *, merge: bool, actor: Dict[str, str]) -> Dict[str, Any]:
    """
    Moves a table's open orders (and open requests) to another table. Into a free table that is a move; into a
    table that already has guests it is a merge, which must be asked for explicitly so nobody merges by mistake.
    """
    from_no, to_no = str(from_no).strip(), str(to_no).strip()
    if from_no == to_no:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Choose a different table")
    await get_table(db, cafe_id, from_no)
    target = await get_table(db, cafe_id, to_no)
    if not target.get("is_active", True):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Table {to_no} is switched off")
    moving = await open_orders(db, cafe_id, from_no)
    if not moving:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Table {from_no} has no open orders to move")
    there = await open_orders(db, cafe_id, to_no)
    if there and not merge:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Table {to_no} already has guests. Use Merge to combine the two bills.")

    verb = "Merged" if there else "Moved"
    note = f"{verb} from Table {from_no} to Table {to_no} by {actor.get('name')}"
    ids = [o["_id"] for o in moving]
    now = datetime.now(timezone.utc)
    await db.orders.update_many(
        {"_id": {"$in": ids}, "cafe_id": cafe_id, "table_number": from_no},
        {
            "$set": {"table_number": to_no, "table_id": str(target["_id"]), "updated_at": now},
            "$addToSet": {"previous_tables": from_no},
            "$push": {"status_history": _history("table:moved", actor, note)},
        },
    )
    calls = await db.staff_calls.update_many(
        {"cafe_id": cafe_id, "table_number": from_no, "status": {"$in": ["open", "acknowledged"]}},
        {"$set": {"table_number": to_no, "table_id": str(target["_id"]), "updated_at": now}},
    )
    await db.group_orders.update_many(
        {"cafe_id": cafe_id, "table_number": from_no, "status": {"$in": ["active", "locked"]}},
        {"$set": {"table_number": to_no, "table_id": str(target["_id"]), "updated_at": now}},
    )
    return {"merged": bool(there), "orders_moved": len(ids), "calls_moved": calls.modified_count,
            "order_ids": [str(i) for i in ids], "from_table": from_no, "to_table": to_no}


def _allocate(orders: List[Dict[str, Any]], payments: List[Dict[str, Any]], actor: Dict[str, str]) -> List[Tuple[Dict[str, Any], List[Dict[str, Any]]]]:
    """Spreads the guests' payments over the unpaid orders, oldest first, so every order is paid in full."""
    queue = [dict(p, left=int(p["amount_paise"])) for p in payments]
    group = secrets.token_hex(4)
    now = datetime.now(timezone.utc)
    plan, qi = [], 0
    for order in orders:
        need = int(order.get("total_paise") or 0)
        entries = []
        while need > 0 and qi < len(queue):
            chunk = queue[qi]
            take = min(need, chunk["left"])
            if take > 0:
                entries.append({
                    "attempt_id": secrets.token_hex(4), "method": chunk["method"], "amount_paise": take,
                    # A UPI reference may cover several orders; keep it as a note, not as the unique UTR.
                    "utr": None, "reference": chunk.get("utr"), "payer": chunk.get("label"),
                    "split_group": group, "submitted_at": now, "verified_by": actor.get("name"), "verified_at": now,
                })
                need -= take
                chunk["left"] -= take
            if chunk["left"] <= 0:
                qi += 1
        plan.append((order, entries))
    return plan


async def settle_table(db, cafe_id: str, number: str, payments: List[Dict[str, Any]], actor: Dict[str, str]) -> Dict[str, Any]:
    """Records the guests' payments for everything still due at the table, in one go."""
    orders = await open_orders(db, cafe_id, number)
    waiting = [o for o in orders if o.get("payment_status") == "submitted"]
    if waiting:
        names = ", ".join(o.get("order_no") or make_order_no(o["_id"]) for o in waiting)
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Approve or reject the UPI payment on {names} first.")
    unpaid = [o for o in orders if o.get("payment_status") not in PAID]
    due = due_paise(unpaid)
    if due <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Nothing is due at this table")

    clean = []
    for p in payments:
        method = p["method"]
        if method not in METHODS or int(p["amount_paise"]) <= 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Each payment needs a method and an amount")
        try:
            utr = normalize_utr(p.get("utr")) if method == "manual_upi" else None
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
        clean.append({"method": method, "amount_paise": int(p["amount_paise"]), "utr": utr, "label": (p.get("label") or "").strip()[:40] or None})
    paid = sum(p["amount_paise"] for p in clean)
    if paid != due:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"The payments add up to ₹{paid / 100:.2f} but ₹{due / 100:.2f} is due.",
        )

    summary = ", ".join(f"₹{p['amount_paise'] / 100:.0f} {METHODS[p['method']]}" for p in clean)
    settled = []
    announcements: Dict[str, Dict[str, Any]] = {}  # order id -> its payment.approved outbox entry
    for order, entries in _allocate(unpaid, clean, actor):
        methods = {e["method"] for e in entries}
        set_fields = {
            "payment_status": "paid",
            "payment_method": methods.pop() if len(methods) == 1 else "split",
            "updated_at": datetime.now(timezone.utc),
        }
        if order.get("order_status") == "awaiting_payment":
            set_fields["order_status"] = "new"  # paid at the table: the kitchen can start
        note = f"Paid at the table ({summary}) by {actor.get('name')}" if len(clean) > 1 else f"Paid by {summary.split(' ', 1)[1]} by {actor.get('name')}"
        # The payment can release the order to the kitchen: its event is saved with the payment (see outbox.py).
        entry = outbox.new_entry("payment.approved", {"order_id": str(order["_id"])})
        updated = await db.orders.find_one_and_update(
            {"_id": order["_id"], "payment_status": {"$nin": list(PAID) + ["submitted"]}, "order_status": {"$nin": ["cancelled", "expired"]}},
            {"$set": set_fields, "$push": {"payments": {"$each": entries}, "status_history": _history("payment:paid", actor, note),
                                          **outbox.push_entry(entry)}},
            return_document=ReturnDocument.AFTER,
        )
        if updated:
            settled.append(updated)
            if entry:
                announcements[str(updated["_id"])] = entry
    return {"settled": settled, "paid_paise": paid, "outbox": announcements}


async def clear_table(db, cafe_id: str, number: str, actor: Dict[str, str]) -> Dict[str, Any]:
    """Guests have paid and left: closes the served orders and the table's open requests, so it shows Free."""
    orders = await open_orders(db, cafe_id, number)
    due = due_paise(orders)
    if due > 0:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"₹{due / 100:.2f} is still due at this table. Settle the bill first.")
    cooking = [o for o in orders if o.get("order_status") in NOT_SERVED]
    if cooking:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"{len(cooking)} order{'s are' if len(cooking) > 1 else ' is'} not served yet. Serve or cancel {'them' if len(cooking) > 1 else 'it'} first.",
        )
    now = datetime.now(timezone.utc)
    closed = []
    for order in orders:
        updated = await db.orders.find_one_and_update(
            {"_id": order["_id"], "order_status": "served"},
            {"$set": {"order_status": "completed", "updated_at": now},
             "$push": {"status_history": _history("order:completed", actor, f"Table cleared by {actor.get('name')}")}},
            return_document=ReturnDocument.AFTER,
        )
        if updated:
            closed.append(updated)
    calls = await db.staff_calls.update_many(
        {"cafe_id": cafe_id, "table_number": str(number), "status": {"$in": ["open", "acknowledged"]}},
        {"$set": {"status": "resolved", "resolved_at": now, "resolved_by": actor.get("name"), "updated_at": now}},
    )
    return {"closed": closed, "calls_resolved": calls.modified_count}


# ----------------------------------------------------------------------------- the guest's view of the table bill
#
# One running bill per table visit: every round ordered at the table, from every phone, adds up into the same bill
# that staff see in the table drawer, and it is paid once at the end (staff settle it, or split it). The guest view
# carries dishes and amounts only: never another guest's name, phone or notes.

GUEST_PAY_METHODS = {"counter": "will pay at the table", "cash": "will pay cash", "card": "will pay by card", "upi": "paid by UPI"}


def _rupees(paise: int) -> str:
    return f"₹{paise / 100:,.2f}".replace(".00", "")


async def guest_table_number(db, cafe_id: str, session) -> str:
    """The table this guest is at now: where their own orders are (staff may have moved them), else their QR table."""
    mine = await db.orders.find_one(
        {"cafe_id": cafe_id, "session_id": session.session_id, "order_status": {"$in": ACTIVE},
         "order_type": {"$nin": ["takeaway", "phone"]}},
        {"table_number": 1}, sort=[("created_at", -1)],
    )
    return str((mine or {}).get("table_number") or session.table_number)


async def open_bill_call(db, cafe_id: str, number: str) -> Optional[Dict[str, Any]]:
    """The table's bill request staff have not finished with yet, if any."""
    return await db.staff_calls.find_one(
        {"cafe_id": cafe_id, "table_number": str(number), "reason": "bill", "status": {"$in": ["open", "acknowledged"]}},
        sort=[("created_at", -1)],
    )


async def guest_table_bill(db, cafe: Dict[str, Any], session) -> Dict[str, Any]:
    """The running bill for the guest's table visit: each round, what is paid, and what is left to pay."""
    from app.modules.cafes.upi import cafe_upi_id, upi_details
    from app.modules.money.service import online_payments_ready
    from app.modules.platform.service import get_platform_settings

    cafe_id = str(cafe["_id"])
    number = await guest_table_number(db, cafe_id, session)
    orders = await open_orders(db, cafe_id, number)
    call = await open_bill_call(db, cafe_id, number)
    confirming = [o for o in orders if o.get("payment_status") == "submitted"]
    to_pay = sum(int(o.get("total_paise") or 0) for o in orders if o.get("payment_status") not in PAID | {"submitted"})
    # Same rule as the menu: restaurants paid through the platform's online checkout don't show their own UPI ID.
    upi = cafe_upi_id(cafe) if not online_payments_ready(cafe, await get_platform_settings(db)) else None

    def total(field: str) -> int:
        return sum(int(o.get(field) or 0) for o in orders)

    return {
        "table_number": number,
        "rounds": [
            {
                "order_no": o.get("order_no") or make_order_no(o["_id"]),
                "placed_at": as_utc(o.get("created_at")),
                "order_status": o.get("order_status"),
                "paid": o.get("payment_status") in PAID,
                "confirming_payment": o.get("payment_status") == "submitted",
                "mine": o.get("session_id") == session.session_id,
                "items": [
                    {
                        "name": i.get("name"),
                        "variant_name": i.get("variant_name"),
                        "quantity": int(i.get("quantity") or 1),
                        "line_total_paise": int(i.get("line_total_paise") or 0),
                    }
                    for i in o.get("items") or []
                ],
                "total_paise": int(o.get("total_paise") or 0),
            }
            for o in orders
        ],
        "subtotal_paise": total("subtotal_paise"),
        "discount_paise": total("discount_paise"),
        "tax_paise": total("tax_paise"),
        "service_charge_paise": total("service_charge_paise"),
        "total_paise": total("total_paise"),
        "paid_paise": sum(int(o.get("total_paise") or 0) for o in orders if o.get("payment_status") in PAID),
        "confirming_paise": sum(int(o.get("total_paise") or 0) for o in confirming),
        "to_pay_paise": to_pay,
        "not_served": sum(1 for o in orders if o.get("order_status") in NOT_SERVED),
        "bill_requested": call is not None,
        "bill_requested_at": as_utc(call.get("created_at")) if call else None,
        "bill_acknowledged": bool(call and call.get("status") == "acknowledged"),
        # What the guest told staff (e.g. "paid by UPI, UTR ..."), so they are not asked to pay again meanwhile.
        "reported_payment": (call or {}).get("guest_payment"),
        "upi": upi_details(cafe, cafe.get("name")) if upi and to_pay > 0 else None,
    }


async def request_table_bill(db, cafe: Dict[str, Any], session, method: str = "counter", utr: Optional[str] = None) -> Dict[str, Any]:
    """
    The guest asks for the bill: staff get one "bill" call for the table with the amount and how the guest will pay.
    Asking again never rings twice; a UPI reference added later updates the same call and rings, since staff now
    have a payment to check.
    """
    from app.modules.realtime.event_bus import EventBus
    from app.modules.staff_calls.service import raise_call

    bill = await guest_table_bill(db, cafe, session)
    if bill["to_pay_paise"] <= 0:
        detail = (
            "Your payment is with the restaurant to confirm." if bill["confirming_paise"] > 0
            else "Everything at your table is already paid." if bill["rounds"]
            else "Nothing has been ordered at your table yet."
        )
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)
    try:
        reference = normalize_utr(utr) if method == "upi" else None
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    rounds = len([r for r in bill["rounds"] if not r["paid"]])
    notes = f"Bill {_rupees(bill['to_pay_paise'])} for {rounds} order{'s' if rounds != 1 else ''} · {GUEST_PAY_METHODS.get(method, method)}"
    if reference:
        notes += f" · UTR {reference}"

    cafe_id = str(cafe["_id"])
    number = bill["table_number"]
    guest_payment = {"method": method, "utr": reference, "amount_paise": bill["to_pay_paise"]}
    existing = await open_bill_call(db, cafe_id, number)
    if existing is not None and ((existing.get("guest_payment") or {}).get("utr")) and not reference:
        return bill  # a UPI payment is already with staff to check: asking again changes nothing
    if existing is None:
        created = await raise_call(db, cafe, number, "bill", notes, session.session_id)
        await db.staff_calls.update_one({"_id": ObjectId(created["id"])}, {"$set": {"guest_payment": guest_payment}})
    elif existing.get("notes") != notes:
        await db.staff_calls.update_one(
            {"_id": existing["_id"]},
            {"$set": {"notes": notes, "guest_payment": guest_payment, "updated_at": datetime.now(timezone.utc)}},
        )
        payload = {"call_id": str(existing["_id"]), "table_number": number, "reason": "bill", "session_id": session.session_id, "notes": notes}
        bus = EventBus(db)
        await bus.publish(cafe_id=cafe_id, event_type="staff_call.updated", data=payload)
        if reference:
            await bus.publish(cafe_id=cafe_id, event_type="staff.called", data=payload)  # a payment to check: ring
    return await guest_table_bill(db, cafe, session)
