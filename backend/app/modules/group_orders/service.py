"""
Group ordering at one table.

Multiple phones scanning the same table QR join one active group_order and share a single cart
document (`cart_session_id = "grp_<group_id>"`). Every cart line records who added it
(`added_by_session_id`, `added_by_name`). Only the host can place the order; after checkout the
shared cart clears, every participant receives the placed order with its tracking token, and the
group stays open for additional rounds.
"""
import asyncio
import secrets
from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status

from app.config import settings
from app.modules.auth_tenancy.models import CustomerSessionInfo
from app.modules.cafes.repository import CafeRepository
from app.modules.cart.models import Cart, CartItem
from app.modules.cart.repository import CartRepository
from app.modules.menu.deals import deal_discount
from app.modules.menu.repository import DealRepository
from app.modules.orders.totals import compute_totals
from app.modules.realtime.event_bus import EventBus
from app.timeutil import as_utc

# Unambiguous uppercase alphanumeric characters (no 0/O/1/I).
_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_CODE_LEN = 6
_MAX_PARTICIPANTS = 20
_OPEN_STATUSES = ["active", "locked"]

# Bounded in-process locks keyed by (cafe_id, key) to serialize concurrent group/cart mutations.
_LOCK_MAX = 4096
_locks: "OrderedDict[Tuple[str, str], asyncio.Lock]" = OrderedDict()


def get_cart_lock(cafe_id: str, key: str) -> asyncio.Lock:
    lk_key = (cafe_id, key)
    lock = _locks.get(lk_key)
    if lock is None:
        lock = asyncio.Lock()
        _locks[lk_key] = lock
        if len(_locks) > _LOCK_MAX:
            _locks.popitem(last=False)
    else:
        _locks.move_to_end(lk_key)
    return lock


def _clean_name(name: str) -> str:
    cleaned = " ".join(str(name or "").split()).strip()
    if not cleaned:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter your name.")
    return cleaned[:40]


def _clean_code(code: Optional[str]) -> Optional[str]:
    if not code:
        return None
    cleaned = "".join(ch for ch in str(code).upper() if ch.isalnum())
    return cleaned or None


def _generate_code() -> str:
    return "".join(secrets.choice(_CODE_ALPHABET) for _ in range(_CODE_LEN))


def _participant_sessions(group: Dict[str, Any]) -> List[str]:
    return [p["session_id"] for p in group.get("participants") or [] if p.get("session_id")]


def _find_participant(group: Dict[str, Any], session_id: str) -> Optional[Dict[str, Any]]:
    for p in group.get("participants") or []:
        if p.get("session_id") == session_id:
            return p
    return None


def _host_name(group: Dict[str, Any]) -> str:
    host_id = group.get("host_session_id")
    for p in group.get("participants") or []:
        if p.get("session_id") == host_id:
            return p.get("name") or "Host"
    return "Host"


async def find_active_group_for_session(db, cafe_id: str, session_id: str) -> Optional[Dict[str, Any]]:
    """Returns the open group_order this diner session belongs to, or None."""
    now = datetime.now(timezone.utc)
    return await db.group_orders.find_one({
        "cafe_id": cafe_id,
        "status": {"$in": _OPEN_STATUSES},
        "expires_at": {"$gt": now},
        "participants.session_id": session_id,
    })


async def find_active_group_for_table(db, cafe_id: str, table_id: str) -> Optional[Dict[str, Any]]:
    """Returns the open group_order currently running on this table, or None."""
    now = datetime.now(timezone.utc)
    return await db.group_orders.find_one(
        {
            "cafe_id": cafe_id,
            "table_id": table_id,
            "status": {"$in": _OPEN_STATUSES},
            "expires_at": {"$gt": now},
        },
        sort=[("created_at", -1)],
    )


async def resolve_cart_context(
    db, cafe_id: str, session_id: str
) -> Tuple[str, Optional[Dict[str, Any]], Optional[Dict[str, Any]]]:
    """
    Resolves which cart document a session should read/write.
    Returns (effective_cart_session_id, group_doc_or_None, participant_doc_or_None).
    """
    group = await find_active_group_for_session(db, cafe_id, session_id)
    if not group:
        return session_id, None, None
    participant = _find_participant(group, session_id)
    return group["cart_session_id"], group, participant


async def _recalculate_cart_doc(db, cafe_id: str, cart_session_id: str, cart: Cart) -> Cart:
    subtotal = sum(i.line_total_paise for i in cart.items)
    discount = 0
    if cart.applied_deal_code:
        deal = await DealRepository(db).get_by_code(cafe_id, cart.applied_deal_code)
        if deal:
            discount = deal_discount(deal, subtotal)
        else:
            cart.applied_deal_code = None
    cafe = await CafeRepository(db).get_by_id(cafe_id)
    totals = compute_totals(cafe, subtotal, discount)
    cart.subtotal_paise = subtotal
    cart.discount_paise = min(discount, subtotal)
    cart.tax_paise = totals["tax_paise"]
    cart.service_charge_paise = totals["service_charge_paise"]
    cart.total_paise = totals["total_paise"]
    await CartRepository(db).save_cart(cafe_id, cart_session_id, cart.model_dump(exclude={"removed"}))
    return cart


async def _merge_personal_cart_into_group(
    db,
    cafe_id: str,
    personal_session_id: str,
    table_id: str,
    group_cart_session_id: str,
    actor_name: str,
) -> bool:
    """Moves lines from a diner's personal cart into the shared group cart, tagged with their name."""
    cart_repo = CartRepository(db)
    personal_doc = await cart_repo.get_cart(cafe_id, personal_session_id)
    if not personal_doc or not personal_doc.get("items"):
        return False

    personal_cart = Cart(**personal_doc)
    group_doc = await cart_repo.get_cart(cafe_id, group_cart_session_id)
    group_cart = (
        Cart(**group_doc)
        if group_doc
        else Cart(session_id=group_cart_session_id, cafe_id=cafe_id, table_id=table_id)
    )

    for p_item in personal_cart.items:
        p_item.added_by_session_id = personal_session_id
        p_item.added_by_name = actor_name
        same = next(
            (
                line for line in group_cart.items
                if line.item_id == p_item.item_id
                and line.variant_id == p_item.variant_id
                and [a.id for a in line.selected_add_ons] == [a.id for a in p_item.selected_add_ons]
                and line.combo_picks == p_item.combo_picks
                and line.special_instructions == p_item.special_instructions
                and line.added_by_session_id == personal_session_id
            ),
            None,
        )
        if same:
            same.quantity = min(50, same.quantity + p_item.quantity)
            same.line_total_paise = same.unit_price_paise * same.quantity
        else:
            group_cart.items.append(p_item)

    if not group_cart.applied_deal_code and personal_cart.applied_deal_code:
        group_cart.applied_deal_code = personal_cart.applied_deal_code
    group_cart.ai_assisted = group_cart.ai_assisted or personal_cart.ai_assisted

    await _recalculate_cart_doc(db, cafe_id, group_cart_session_id, group_cart)
    await cart_repo.clear_cart(cafe_id, personal_session_id)
    return True


def _build_group_view(
    group: Dict[str, Any],
    viewer_session_id: str,
    cart_doc: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    items = (cart_doc or {}).get("items") or []
    counts: Dict[str, int] = {}
    subtotals: Dict[str, int] = {}
    total_items = 0
    total_subtotal = 0

    for line in items:
        qty = int(line.get("quantity") or 0)
        line_total = int(line.get("line_total_paise") or 0)
        owner = line.get("added_by_session_id") or group.get("host_session_id")
        counts[owner] = counts.get(owner, 0) + qty
        subtotals[owner] = subtotals.get(owner, 0) + line_total
        total_items += qty
        total_subtotal += line_total

    participants = []
    for p in group.get("participants") or []:
        sid = p["session_id"]
        participants.append({
            "session_id": sid,
            "name": p["name"],
            "color_index": int(p.get("color_index", 0)),
            "is_host": sid == group["host_session_id"],
            "is_ready": bool(p.get("is_ready", False)),
            "item_count": counts.get(sid, 0),
            "subtotal_paise": subtotals.get(sid, 0),
            "joined_at": as_utc(p.get("joined_at")),
        })

    last_order = group.get("last_order")
    if isinstance(last_order, dict) and last_order.get("placed_at"):
        last_order = {**last_order, "placed_at": as_utc(last_order["placed_at"])}

    return {
        "group_id": group["group_id"],
        "code": group["code"],
        "cafe_id": group["cafe_id"],
        "table_id": group["table_id"],
        "table_number": str(group["table_number"]),
        "status": group["status"],
        "locked": group["status"] == "locked",
        "host_session_id": group["host_session_id"],
        "host_name": _host_name(group),
        "is_host": group["host_session_id"] == viewer_session_id,
        "my_session_id": viewer_session_id,
        "participants": participants,
        "total_items": total_items,
        "subtotal_paise": total_subtotal,
        "version": int(group.get("version") or 1),
        "last_order": last_order,
        "created_at": as_utc(group.get("created_at")),
        "updated_at": as_utc(group.get("updated_at")),
        "expires_at": as_utc(group.get("expires_at")),
    }


def _build_table_summary(group: Dict[str, Any], cart_doc: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    items = (cart_doc or {}).get("items") or []
    item_count = sum(int(i.get("quantity") or 0) for i in items)
    participants = group.get("participants") or []
    return {
        "group_id": group["group_id"],
        "code": group["code"],
        "table_number": str(group["table_number"]),
        "host_name": _host_name(group),
        "participant_count": len(participants),
        "participant_names": [p["name"] for p in participants[:6]],
        "item_count": item_count,
        "locked": group["status"] == "locked",
    }


async def _publish_group_event(
    db,
    cafe_id: str,
    event_type: str,
    data: Dict[str, Any],
) -> None:
    try:
        await EventBus(db).publish(cafe_id=cafe_id, event_type=event_type, data=data)
    except Exception:
        # Realtime fanout must never fail the primary HTTP operation
        pass


async def get_current_state(db, session: CustomerSessionInfo) -> Dict[str, Any]:
    active = await find_active_group_for_session(db, session.cafe_id, session.session_id)
    if active:
        cart_doc = await CartRepository(db).get_cart(session.cafe_id, active["cart_session_id"])
        return {
            "my_session_id": session.session_id,
            "table_number": str(session.table_number),
            "active_group": _build_group_view(active, session.session_id, cart_doc),
            "table_group": None,
        }

    table_group = await find_active_group_for_table(db, session.cafe_id, session.table_id)
    summary = None
    if table_group:
        cart_doc = await CartRepository(db).get_cart(session.cafe_id, table_group["cart_session_id"])
        summary = _build_table_summary(table_group, cart_doc)

    return {
        "my_session_id": session.session_id,
        "table_number": str(session.table_number),
        "active_group": None,
        "table_group": summary,
    }


async def create_group(db, session: CustomerSessionInfo, name: str) -> Dict[str, Any]:
    clean_name = _clean_name(name)
    async with get_cart_lock(session.cafe_id, f"table:{session.table_id}"):
        existing_member = await find_active_group_for_session(db, session.cafe_id, session.session_id)
        if existing_member:
            cart_doc = await CartRepository(db).get_cart(session.cafe_id, existing_member["cart_session_id"])
            return _build_group_view(existing_member, session.session_id, cart_doc)

        existing_table = await find_active_group_for_table(db, session.cafe_id, session.table_id)
        if existing_table:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"{_host_name(existing_table)} already started a group order at Table {session.table_number} (code {existing_table['code']}). Join it instead!",
            )

        now = datetime.now(timezone.utc)
        expires_at = session.expires_at or (now + timedelta(minutes=settings.CUSTOMER_SESSION_EXPIRE_MINUTES))
        group_id = secrets.token_hex(6)
        cart_session_id = f"grp_{group_id}"

        # Pick a code unused by any open group in this cafe.
        code = _generate_code()
        for _ in range(10):
            clash = await db.group_orders.find_one(
                {"cafe_id": session.cafe_id, "code": code, "status": {"$in": _OPEN_STATUSES}},
                {"_id": 1},
            )
            if not clash:
                break
            code = _generate_code()

        group_doc: Dict[str, Any] = {
            "group_id": group_id,
            "code": code,
            "cafe_id": session.cafe_id,
            "table_id": session.table_id,
            "table_number": str(session.table_number),
            "cart_session_id": cart_session_id,
            "host_session_id": session.session_id,
            "status": "active",
            "participants": [
                {
                    "session_id": session.session_id,
                    "name": clean_name,
                    "color_index": 0,
                    "is_host": True,
                    "is_ready": False,
                    "joined_at": now,
                }
            ],
            "last_order": None,
            "order_ids": [],
            "version": 1,
            "created_at": now,
            "updated_at": now,
            "expires_at": expires_at,
        }
        await db.group_orders.insert_one(dict(group_doc))

        async with get_cart_lock(session.cafe_id, cart_session_id):
            await _merge_personal_cart_into_group(
                db, session.cafe_id, session.session_id, session.table_id, cart_session_id, clean_name
            )
            cart_doc = await CartRepository(db).get_cart(session.cafe_id, cart_session_id)

        await _publish_group_event(
            db,
            session.cafe_id,
            "group.started",
            {
                "group_id": group_id,
                "code": code,
                "table_id": session.table_id,
                "table_number": str(session.table_number),
                "host_name": clean_name,
                "target_sessions": [session.session_id],
            },
        )
        return _build_group_view(group_doc, session.session_id, cart_doc)


async def join_group(
    db,
    session: CustomerSessionInfo,
    name: str,
    code: Optional[str] = None,
    merge_cart: bool = True,
) -> Dict[str, Any]:
    clean_name = _clean_name(name)
    clean_code = _clean_code(code)
    now = datetime.now(timezone.utc)

    async with get_cart_lock(session.cafe_id, f"table:{session.table_id}"):
        already_in = await find_active_group_for_session(db, session.cafe_id, session.session_id)
        if already_in:
            if not clean_code or already_in["code"] == clean_code:
                cart_doc = await CartRepository(db).get_cart(session.cafe_id, already_in["cart_session_id"])
                return _build_group_view(already_in, session.session_id, cart_doc)
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="You are already in a group order. Leave it first to join another one.",
            )

        if clean_code:
            group = await db.group_orders.find_one({
                "cafe_id": session.cafe_id,
                "code": clean_code,
                "status": {"$in": _OPEN_STATUSES},
                "expires_at": {"$gt": now},
            })
            if not group:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"No active group order found with code {clean_code}. Check the code and try again.",
                )
            if group["table_id"] != session.table_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"That group order is for Table {group['table_number']}. Scan Table {group['table_number']}'s QR code to join it.",
                )
        else:
            group = await find_active_group_for_table(db, session.cafe_id, session.table_id)
            if not group:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"There is no active group order at Table {session.table_number} right now. Start one instead!",
                )

        participants = list(group.get("participants") or [])
        if len(participants) >= _MAX_PARTICIPANTS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"This group order already has {_MAX_PARTICIPANTS} people.",
            )

        used_colors = {int(p.get("color_index", 0)) for p in participants}
        color_index = next((i for i in range(8) if i not in used_colors), len(participants) % 8)

        new_participant = {
            "session_id": session.session_id,
            "name": clean_name,
            "color_index": color_index,
            "is_host": False,
            "is_ready": False,
            "joined_at": now,
        }
        await db.group_orders.update_one(
            {"group_id": group["group_id"], "cafe_id": session.cafe_id},
            {
                "$push": {"participants": new_participant},
                "$set": {"updated_at": now},
                "$inc": {"version": 1},
            },
        )
        group = await db.group_orders.find_one({"group_id": group["group_id"], "cafe_id": session.cafe_id})

        merged = False
        cart_session_id = group["cart_session_id"]
        async with get_cart_lock(session.cafe_id, cart_session_id):
            if merge_cart and group["status"] == "active":
                merged = await _merge_personal_cart_into_group(
                    db, session.cafe_id, session.session_id, session.table_id, cart_session_id, clean_name
                )
            cart_doc = await CartRepository(db).get_cart(session.cafe_id, cart_session_id)

        targets = _participant_sessions(group)
        await _publish_group_event(
            db,
            session.cafe_id,
            "group.updated",
            {
                "group_id": group["group_id"],
                "action": "joined",
                "actor_session_id": session.session_id,
                "actor_name": clean_name,
                "version": group["version"],
                "target_sessions": targets,
            },
        )
        if merged:
            await _publish_group_event(
                db,
                session.cafe_id,
                "group.cart_updated",
                {
                    "group_id": group["group_id"],
                    "action": "merged",
                    "actor_session_id": session.session_id,
                    "actor_name": clean_name,
                    "version": group["version"],
                    "target_sessions": targets,
                },
            )
        return _build_group_view(group, session.session_id, cart_doc)


async def update_me(
    db,
    session: CustomerSessionInfo,
    name: Optional[str] = None,
    is_ready: Optional[bool] = None,
) -> Dict[str, Any]:
    group = await find_active_group_for_session(db, session.cafe_id, session.session_id)
    if not group:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="You are not in an active group order.")

    updates: Dict[str, Any] = {"updated_at": datetime.now(timezone.utc)}
    clean_name = _clean_name(name) if name is not None else None
    if clean_name is not None:
        updates["participants.$.name"] = clean_name
    if is_ready is not None:
        updates["participants.$.is_ready"] = bool(is_ready)

    await db.group_orders.update_one(
        {"group_id": group["group_id"], "cafe_id": session.cafe_id, "participants.session_id": session.session_id},
        {"$set": updates, "$inc": {"version": 1}},
    )

    cart_session_id = group["cart_session_id"]
    if clean_name is not None:
        async with get_cart_lock(session.cafe_id, cart_session_id):
            cart_doc = await CartRepository(db).get_cart(session.cafe_id, cart_session_id)
            if cart_doc and cart_doc.get("items"):
                changed = False
                for line in cart_doc["items"]:
                    if line.get("added_by_session_id") == session.session_id and line.get("added_by_name") != clean_name:
                        line["added_by_name"] = clean_name
                        changed = True
                if changed:
                    await CartRepository(db).save_cart(session.cafe_id, cart_session_id, cart_doc)

    updated = await db.group_orders.find_one({"group_id": group["group_id"], "cafe_id": session.cafe_id})
    cart_doc = await CartRepository(db).get_cart(session.cafe_id, cart_session_id)
    me = _find_participant(updated, session.session_id)
    await _publish_group_event(
        db,
        session.cafe_id,
        "group.updated",
        {
            "group_id": updated["group_id"],
            "action": "ready_changed" if is_ready is not None else "renamed",
            "actor_session_id": session.session_id,
            "actor_name": (me or {}).get("name") or "",
            "is_ready": (me or {}).get("is_ready", False),
            "version": updated["version"],
            "target_sessions": _participant_sessions(updated),
        },
    )
    return _build_group_view(updated, session.session_id, cart_doc)


async def set_locked(db, session: CustomerSessionInfo, locked: bool) -> Dict[str, Any]:
    group = await find_active_group_for_session(db, session.cafe_id, session.session_id)
    if not group:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="You are not in an active group order.")
    if group["host_session_id"] != session.session_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the host can lock or unlock the group cart.")

    new_status = "locked" if locked else "active"
    await db.group_orders.update_one(
        {"group_id": group["group_id"], "cafe_id": session.cafe_id},
        {"$set": {"status": new_status, "updated_at": datetime.now(timezone.utc)}, "$inc": {"version": 1}},
    )
    updated = await db.group_orders.find_one({"group_id": group["group_id"], "cafe_id": session.cafe_id})
    cart_doc = await CartRepository(db).get_cart(session.cafe_id, updated["cart_session_id"])
    await _publish_group_event(
        db,
        session.cafe_id,
        "group.updated",
        {
            "group_id": updated["group_id"],
            "action": "locked" if locked else "unlocked",
            "actor_session_id": session.session_id,
            "actor_name": _host_name(updated),
            "locked": locked,
            "version": updated["version"],
            "target_sessions": _participant_sessions(updated),
        },
    )
    return _build_group_view(updated, session.session_id, cart_doc)


async def transfer_host(db, session: CustomerSessionInfo, target_session_id: str) -> Dict[str, Any]:
    group = await find_active_group_for_session(db, session.cafe_id, session.session_id)
    if not group:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="You are not in an active group order.")
    if group["host_session_id"] != session.session_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the host can transfer host control.")
    if target_session_id == session.session_id:
        cart_doc = await CartRepository(db).get_cart(session.cafe_id, group["cart_session_id"])
        return _build_group_view(group, session.session_id, cart_doc)

    target = _find_participant(group, target_session_id)
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="That member is no longer in the group.")

    participants = []
    for p in group["participants"]:
        p_copy = dict(p)
        p_copy["is_host"] = p_copy["session_id"] == target_session_id
        participants.append(p_copy)

    await db.group_orders.update_one(
        {"group_id": group["group_id"], "cafe_id": session.cafe_id},
        {
            "$set": {
                "host_session_id": target_session_id,
                "participants": participants,
                "updated_at": datetime.now(timezone.utc),
            },
            "$inc": {"version": 1},
        },
    )
    updated = await db.group_orders.find_one({"group_id": group["group_id"], "cafe_id": session.cafe_id})
    cart_doc = await CartRepository(db).get_cart(session.cafe_id, updated["cart_session_id"])
    await _publish_group_event(
        db,
        session.cafe_id,
        "group.updated",
        {
            "group_id": updated["group_id"],
            "action": "host_transferred",
            "actor_session_id": session.session_id,
            "new_host_session_id": target_session_id,
            "new_host_name": target["name"],
            "version": updated["version"],
            "target_sessions": _participant_sessions(updated),
        },
    )
    return _build_group_view(updated, session.session_id, cart_doc)


async def _remove_member_items(db, cafe_id: str, cart_session_id: str, member_session_id: str) -> bool:
    async with get_cart_lock(cafe_id, cart_session_id):
        cart_doc = await CartRepository(db).get_cart(cafe_id, cart_session_id)
        if not cart_doc or not cart_doc.get("items"):
            return False
        cart = Cart(**cart_doc)
        before = len(cart.items)
        cart.items = [i for i in cart.items if i.added_by_session_id != member_session_id]
        if len(cart.items) == before:
            return False
        await _recalculate_cart_doc(db, cafe_id, cart_session_id, cart)
        return True


async def remove_participant(
    db,
    session: CustomerSessionInfo,
    target_session_id: str,
    remove_items: bool = False,
) -> Dict[str, Any]:
    group = await find_active_group_for_session(db, session.cafe_id, session.session_id)
    if not group:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="You are not in an active group order.")
    if group["host_session_id"] != session.session_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the host can remove members.")
    if target_session_id == session.session_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Use Leave Group to leave as host.")

    target = _find_participant(group, target_session_id)
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="That member is not in the group.")

    remaining = [p for p in group["participants"] if p["session_id"] != target_session_id]
    await db.group_orders.update_one(
        {"group_id": group["group_id"], "cafe_id": session.cafe_id},
        {"$set": {"participants": remaining, "updated_at": datetime.now(timezone.utc)}, "$inc": {"version": 1}},
    )

    items_removed = False
    if remove_items:
        items_removed = await _remove_member_items(db, session.cafe_id, group["cart_session_id"], target_session_id)

    updated = await db.group_orders.find_one({"group_id": group["group_id"], "cafe_id": session.cafe_id})
    cart_doc = await CartRepository(db).get_cart(session.cafe_id, updated["cart_session_id"])

    await _publish_group_event(
        db,
        session.cafe_id,
        "group.kicked",
        {
            "group_id": updated["group_id"],
            "host_name": _host_name(updated),
            "target_sessions": [target_session_id],
        },
    )
    targets = _participant_sessions(updated)
    await _publish_group_event(
        db,
        session.cafe_id,
        "group.updated",
        {
            "group_id": updated["group_id"],
            "action": "participant_removed",
            "actor_session_id": session.session_id,
            "removed_name": target["name"],
            "version": updated["version"],
            "target_sessions": targets,
        },
    )
    if items_removed:
        await _publish_group_event(
            db,
            session.cafe_id,
            "group.cart_updated",
            {
                "group_id": updated["group_id"],
                "action": "items_removed",
                "actor_session_id": session.session_id,
                "version": updated["version"],
                "target_sessions": targets,
            },
        )
    return _build_group_view(updated, session.session_id, cart_doc)


async def leave_group(db, session: CustomerSessionInfo, remove_my_items: bool = False) -> Dict[str, Any]:
    group = await find_active_group_for_session(db, session.cafe_id, session.session_id)
    if not group:
        return {"left": True, "closed": False}

    me = _find_participant(group, session.session_id)
    my_name = (me or {}).get("name") or "Guest"
    remaining = [p for p in group["participants"] if p["session_id"] != session.session_id]
    now = datetime.now(timezone.utc)

    if not remaining:
        await db.group_orders.update_one(
            {"group_id": group["group_id"], "cafe_id": session.cafe_id},
            {"$set": {"status": "closed", "participants": [], "updated_at": now}, "$inc": {"version": 1}},
        )
        await CartRepository(db).clear_cart(session.cafe_id, group["cart_session_id"])
        await _publish_group_event(
            db,
            session.cafe_id,
            "group.closed",
            {
                "group_id": group["group_id"],
                "table_id": group["table_id"],
                "table_number": str(group["table_number"]),
                "target_sessions": [session.session_id],
            },
        )
        return {"left": True, "closed": True}

    new_host_id = group["host_session_id"]
    promoted_name = None
    if new_host_id == session.session_id:
        # Promote the earliest remaining member so the group is never orphaned.
        new_host_id = remaining[0]["session_id"]
        promoted_name = remaining[0]["name"]
        for p in remaining:
            p["is_host"] = p["session_id"] == new_host_id

    await db.group_orders.update_one(
        {"group_id": group["group_id"], "cafe_id": session.cafe_id},
        {
            "$set": {
                "host_session_id": new_host_id,
                "participants": remaining,
                "status": "active",  # unlock if departing host had locked it
                "updated_at": now,
            },
            "$inc": {"version": 1},
        },
    )

    items_removed = False
    if remove_my_items:
        items_removed = await _remove_member_items(db, session.cafe_id, group["cart_session_id"], session.session_id)

    updated = await db.group_orders.find_one({"group_id": group["group_id"], "cafe_id": session.cafe_id})
    targets = _participant_sessions(updated)
    await _publish_group_event(
        db,
        session.cafe_id,
        "group.updated",
        {
            "group_id": updated["group_id"],
            "action": "left",
            "actor_session_id": session.session_id,
            "actor_name": my_name,
            "new_host_name": promoted_name,
            "version": updated["version"],
            "target_sessions": targets,
        },
    )
    if items_removed:
        await _publish_group_event(
            db,
            session.cafe_id,
            "group.cart_updated",
            {
                "group_id": updated["group_id"],
                "action": "items_removed",
                "actor_session_id": session.session_id,
                "actor_name": my_name,
                "version": updated["version"],
                "target_sessions": targets,
            },
        )
    return {"left": True, "closed": False, "new_host_name": promoted_name}


async def close_group(db, session: CustomerSessionInfo) -> Dict[str, Any]:
    group = await find_active_group_for_session(db, session.cafe_id, session.session_id)
    if not group:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="You are not in an active group order.")
    if group["host_session_id"] != session.session_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the host can end the group order.")

    targets = _participant_sessions(group)
    host = _host_name(group)
    await db.group_orders.update_one(
        {"group_id": group["group_id"], "cafe_id": session.cafe_id},
        {"$set": {"status": "closed", "updated_at": datetime.now(timezone.utc)}, "$inc": {"version": 1}},
    )
    await CartRepository(db).clear_cart(session.cafe_id, group["cart_session_id"])

    await _publish_group_event(
        db,
        session.cafe_id,
        "group.closed",
        {
            "group_id": group["group_id"],
            "table_id": group["table_id"],
            "table_number": str(group["table_number"]),
            "closed_by": host,
            "target_sessions": targets,
        },
    )
    return {"closed": True}


async def on_group_order_placed(
    db,
    cafe_id: str,
    group: Dict[str, Any],
    order_payload: Dict[str, Any],
    placed_by_name: str,
) -> None:
    """
    Called right after the host places a group order.
    Unlocks the group, resets everyone's ready toggle for the next round, stores `last_order`,
    and broadcasts `group.order_placed` (including the tracking token) to all participants.
    """
    now = datetime.now(timezone.utc)
    item_count = sum(int(i.get("quantity") or 1) for i in order_payload.get("items") or [])
    total_paise = round(float(order_payload.get("totalAmount") or 0) * 100)
    last_order = {
        "order_id": str(order_payload.get("id") or ""),
        "order_no": str(order_payload.get("orderId") or ""),
        "tracking_token": str(order_payload.get("trackingToken") or ""),
        "placed_by": placed_by_name,
        "total_paise": total_paise,
        "item_count": item_count,
        "placed_at": now,
    }

    reset_participants = [dict(p, is_ready=False) for p in group.get("participants") or []]
    await db.group_orders.update_one(
        {"group_id": group["group_id"], "cafe_id": cafe_id},
        {
            "$set": {
                "status": "active",
                "participants": reset_participants,
                "last_order": last_order,
                "updated_at": now,
            },
            "$push": {"order_ids": last_order["order_id"]},
            "$inc": {"version": 1},
        },
    )

    targets = _participant_sessions(group)
    await _publish_group_event(
        db,
        cafe_id,
        "group.order_placed",
        {
            "group_id": group["group_id"],
            "placed_by": placed_by_name,
            "host_session_id": group["host_session_id"],
            "order": order_payload,
            "target_sessions": targets,
        },
    )

