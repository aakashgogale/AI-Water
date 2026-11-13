"""
Floor management: what is happening at each table, moving or merging tables, one bill per table that can be
split between guests (equal shares, by dish, or any amounts, each paid by cash, UPI or card), and clearing
a table once everyone has paid and left.
"""

import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from pymongo import ReturnDocument

from app.modules.orders.service import make_order_no, normalize_utr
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
        updated = await db.orders.find_one_and_update(
            {"_id": order["_id"], "payment_status": {"$nin": list(PAID) + ["submitted"]}, "order_status": {"$nin": ["cancelled", "expired"]}},
            {"$set": set_fields, "$push": {"payments": {"$each": entries}, "status_history": _history("payment:paid", actor, note)}},
            return_document=ReturnDocument.AFTER,
        )
        if updated:
            settled.append(updated)
    return {"settled": settled, "paid_paise": paid}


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
