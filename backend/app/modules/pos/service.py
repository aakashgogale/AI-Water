"""
Staff-entered orders (the panel's POS): parcel, phone and walk-in orders without a table QR, and dine-in
orders a waiter takes for a table. Prices, deals and taxes come from exactly the same code as QR orders, so
a ticket costs the same whichever way it was placed.
"""

import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

from bson import ObjectId
from fastapi import HTTPException, status
from pydantic import BaseModel, Field
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.modules.cart.models import Cart, CartItem, ComboPick, SelectedAddOn
from app.modules.cart.repository import CartRepository
from app.modules.cafes.repository import CafeRepository
from app.modules.customers.phone import clean_phone
from app.modules.menu.deals import deal_discount, deal_min_total
from app.modules.menu.repository import DealRepository, MenuRepository
from app.modules.menu.stock import StockError, give_back, reserve_stock
from app.modules.orders.place import place_label
from app.modules.orders.repository import OrderRepository
from app.modules.orders.service import OrderService, make_order_no, normalize_utr, note_preview
from app.modules.orders.totals import compute_totals
from app.modules.realtime import outbox
from app.timeutil import IST

PAY_METHODS = ("cash", "manual_upi", "card")
METHOD_LABELS = {"cash": "cash", "manual_upi": "UPI", "card": "card"}


class StaffOrderLine(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    variant_id: Optional[str] = Field(default=None, max_length=40)
    add_on_ids: List[str] = Field(default_factory=list, max_length=12)
    combo_picks: List[ComboPick] = Field(default_factory=list, max_length=6)
    quantity: int = Field(default=1, ge=1, le=50)
    note: Optional[str] = Field(default=None, max_length=200)
    # Captain mode: the course (1 starters, 2 mains ...) and whether to hold it until the captain fires it.
    course: Optional[int] = Field(default=None, ge=1, le=5)
    hold: bool = False


class StaffOrderQuote(BaseModel):
    items: List[StaffOrderLine] = Field(default_factory=list, max_length=80)
    deal_code: Optional[str] = Field(default=None, max_length=32)
    # Loyalty: the guest's mobile and the points to use (checked against their balance and the restaurant's rules).
    loyalty_phone: Optional[str] = Field(default=None, max_length=24)
    redeem_points: int = Field(default=0, ge=0, le=10_000_000)


class StaffOrderCreate(StaffOrderQuote):
    order_type: Literal["dine_in", "takeaway", "phone"]
    table_number: Optional[str] = Field(default=None, max_length=10)
    customer_name: Optional[str] = Field(default=None, max_length=80)
    customer_phone: Optional[str] = Field(default=None, max_length=24)
    pickup_time: Optional[str] = Field(default=None, max_length=40)
    special_instructions: Optional[str] = Field(default=None, max_length=300)
    # Paid at the counter right now; empty = pay later (collect from the order drawer as usual).
    payment_method: Optional[Literal["cash", "manual_upi", "card"]] = None
    utr: Optional[str] = Field(default=None, max_length=30)
    idempotency_key: Optional[str] = Field(default=None, max_length=64)
    referral_code: Optional[str] = Field(default=None, max_length=10)  # a new guest's friend's code
    # Phone orders delivered by the restaurant: where to (the guest's saved address, or typed now).
    delivery_address: Optional[str] = Field(default=None, max_length=300)
    delivery_landmark: Optional[str] = Field(default=None, max_length=120)


def _service(db) -> OrderService:
    return OrderService(order_repo=OrderRepository(db), cart_repo=CartRepository(db), menu_repo=MenuRepository(db), cafe_repo=CafeRepository(db))


def _cart(cafe_id: str, lines: List[StaffOrderLine]) -> Cart:
    items = [
        CartItem(
            item_id=line.id, name=line.id, variant_id=line.variant_id or None, quantity=line.quantity,
            unit_price_paise=0, line_total_paise=0,
            selected_add_ons=[SelectedAddOn(id=a, name=a, price_paise=0) for a in dict.fromkeys(line.add_on_ids)],
            combo_picks=list(line.combo_picks),
            special_instructions=(line.note or "").strip() or None,
        )
        for line in lines
    ]
    return Cart(session_id="", cafe_id=cafe_id, table_id="", items=items)


async def price_ticket(db, cafe: Dict[str, Any], data: StaffOrderQuote, *, strict: bool) -> Dict[str, Any]:
    """
    Lines priced from the menu, the deal and the taxes. With `strict`, problems raise 400 (placing an order);
    without, they come back as messages so the ticket can show them while staff are still building it.
    """
    cafe_id = str(cafe["_id"])
    snapshots: List[Dict[str, Any]] = []
    if data.items:
        try:
            snapshots = await _service(db).price_cart_lines(cafe_id, _cart(cafe_id, data.items))
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    subtotal = sum(s["line_total_paise"] for s in snapshots)

    discount, applied, deal_error = 0, None, None
    code = (data.deal_code or "").strip()
    if code:
        deal = await DealRepository(db).get_by_code(cafe_id, code)
        if not deal:
            deal_error = f"Invalid or expired code: {code.upper()}"
        elif subtotal < deal_min_total(deal):
            deal_error = f"{deal['code']} needs a total of at least ₹{deal_min_total(deal) / 100:.0f}"
        else:
            discount, applied = deal_discount(deal, subtotal), deal["code"]
        if deal_error and strict:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=deal_error)

    from app.modules.loyalty.service import redemption_quote

    loyalty_points, loyalty_discount, loyalty_error = await redemption_quote(
        db, cafe_id, data.loyalty_phone or getattr(data, "customer_phone", None), data.redeem_points, subtotal - discount)
    if loyalty_error and strict:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=loyalty_error)
    totals = compute_totals(cafe, subtotal, discount + loyalty_discount)
    return {
        "lines": snapshots,
        "subtotal_paise": subtotal,
        "discount_paise": discount + loyalty_discount,
        "loyalty_points": loyalty_points,
        "loyalty_discount_paise": loyalty_discount,
        "loyalty_error": loyalty_error,
        "deal_code": applied,
        "deal_error": deal_error,
        "tax_paise": totals["tax_paise"],
        "service_charge_paise": totals["service_charge_paise"],
        "total_paise": totals["total_paise"],
    }


async def next_token(db, cafe_id: str, now: datetime) -> int:
    """Today's next parcel/phone number for this restaurant, starting at 1 each IST day."""
    day = now.astimezone(IST).date().isoformat()
    doc = await db.counters.find_one_and_update(
        {"cafe_id": cafe_id, "key": f"pos-token:{day}"},
        {"$inc": {"seq": 1}, "$setOnInsert": {"created_at": now}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    return int(doc["seq"])


async def create_staff_order(db, cafe: Dict[str, Any], data: StaffOrderCreate, actor: Dict[str, str], *, source: str = "staff") -> Dict[str, Any]:
    """An order entered by staff (or placed at a kiosk: source \"kiosk\", actor the screen). Retry-safe by idempotency_key."""
    cafe_id = str(cafe["_id"])
    now = datetime.now(timezone.utc)

    # A double tap on "Place order" returns the order already created instead of making a second one.
    if data.idempotency_key:
        existing = await db.orders.find_one({"cafe_id": cafe_id, "idempotency_key": data.idempotency_key, "source": source})
        if existing:
            return existing

    if not data.items:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Add at least one dish.")

    table = None
    if data.order_type == "dine_in":
        number = (data.table_number or "").strip()
        table = await db.tables.find_one({"cafe_id": cafe_id, "number": number}) if number else None
        if not table or not table.get("is_active", True):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Choose a table for a dine-in order.")

    phone = clean_phone(data.customer_phone) or clean_phone(data.loyalty_phone)
    name = (data.customer_name or "").strip()
    if data.order_type == "phone" and (not name or not phone):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A phone order needs the customer's name and phone number.")

    try:
        utr = normalize_utr(data.utr) if data.payment_method == "manual_upi" else None
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    priced = await price_ticket(db, cafe, data, strict=True)
    if any(line.hold or line.course for line in data.items):
        from app.modules.platform.entitlements import require_feature

        await require_feature(db, cafe_id, "captain_mode")
        # Same order as the request: pricing keeps the lines in order.
        for snapshot, line in zip(priced["lines"], data.items):
            if line.course:
                snapshot["course"] = line.course
            if line.hold:
                snapshot["held"] = True
    order_id = ObjectId()
    token = await next_token(db, cafe_id, now) if data.order_type != "dine_in" else None
    staff = actor.get("name") or "Staff"
    kind_label = {"dine_in": "dine-in", "takeaway": "parcel", "phone": "phone order"}[data.order_type]

    history = [
        {"status": "order:new", "actor_type": source, "actor_id": actor.get("id"), "actor_name": staff, "timestamp": now,
         "notes": f"Placed at the kiosk {staff} ({kind_label})" if source == "kiosk" else f"Entered at the counter by {staff} ({kind_label})"},
        # Staff took the order themselves, so it goes straight to the kitchen: no "accept" step, no ring.
        {"status": "order:preparing", "actor_type": "staff", "actor_id": actor.get("id"), "actor_name": staff, "timestamp": now,
         "notes": "Sent to the kitchen"},
    ]
    payments: List[Dict[str, Any]] = []
    payment_status = "unpaid"
    if data.payment_method:
        payment_status = "paid"
        payments.append({
            "attempt_id": secrets.token_hex(4), "method": data.payment_method, "amount_paise": priced["total_paise"],
            "utr": utr, "submitted_at": now, "verified_by": staff, "verified_at": now,
        })
        history.append({"status": "payment:paid", "actor_type": "staff", "actor_id": actor.get("id"), "actor_name": staff,
                        "timestamp": now, "notes": f"Paid by {METHOD_LABELS[data.payment_method]} at the counter"})

    doc = {
        "_id": order_id,
        "order_no": make_order_no(order_id),
        "cafe_id": cafe_id,
        "table_id": str(table["_id"]) if table else "",
        "table_number": str(table["number"]) if table else "",
        "order_type": data.order_type,
        "token_no": token,
        "pickup_time": (data.pickup_time or "").strip() or None,
        "session_id": secrets.token_hex(12),
        "public_token": secrets.token_urlsafe(18),
        "source": source,
        "created_by": staff,
        "idempotency_key": data.idempotency_key,
        "order_status": "preparing",
        "payment_status": payment_status,
        "payment_method": data.payment_method,
        "items": priced["lines"],
        "subtotal_paise": priced["subtotal_paise"],
        "discount_paise": priced["discount_paise"],
        "applied_deal_code": priced["deal_code"],
        "tax_paise": priced["tax_paise"],
        "service_charge_paise": priced["service_charge_paise"],
        "total_paise": priced["total_paise"],
        "special_instructions": (data.special_instructions or "").strip() or None,
        "customer_name": name or ("Walk-in" if data.order_type == "takeaway" else "Guest"),
        "customer_phone": phone,
        **({"delivery": {"address": data.delivery_address.strip(), "landmark": (data.delivery_landmark or "").strip()}}
           if data.order_type == "phone" and (data.delivery_address or "").strip() else {}),
        "staff_called": False,
        "payments": payments,
        "status_history": history,
        "created_at": now,
        "updated_at": now,
    }
    from app.modules.loyalty import service as loyalty

    if priced["loyalty_points"]:
        # Points are taken before the order is saved (never below zero) and given back if saving fails.
        if not await loyalty.hold(db, cafe_id, phone, priced["loyalty_points"], str(order_id)):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The guest no longer has enough points")
        doc["loyalty"] = {"points": priced["loyalty_points"], "discount_paise": priced["loyalty_discount_paise"]}
    # The kitchen hears about the order from this entry, saved in the same write as the order (see outbox.py).
    entry = outbox.new_entry("order.created", event_data(doc))
    if entry:
        doc["outbox"] = [entry]
    try:
        doc["stock_lines"] = await reserve_stock(db, cafe_id, priced["lines"])
    except StockError as exc:
        await loyalty.release(db, cafe_id, str(order_id))
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    try:
        await db.orders.insert_one(doc)
    except DuplicateKeyError:
        await loyalty.release(db, cafe_id, str(order_id))
        await give_back(db, cafe_id, doc["stock_lines"])
        # Two taps raced past the check above: hand back the order the first one made.
        if data.idempotency_key:
            existing = await db.orders.find_one({"cafe_id": cafe_id, "idempotency_key": data.idempotency_key, "source": source})
            if existing:
                return existing
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This UTR has already been used for another order")

    if phone:
        await db.customers.update_one(
            {"cafe_id": cafe_id, "phone": phone},
            {"$set": {"name": doc["customer_name"], "updated_at": now}, "$setOnInsert": {"created_at": now, "status": "active"}},
            upsert=True,
        )
        if data.referral_code:
            doc["referral_note"] = await loyalty.apply_referral(db, cafe_id, phone, data.referral_code) or "linked"
    return doc


def event_data(doc: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "order_id": str(doc["_id"]),
        "table_number": doc.get("table_number"),
        "order_type": doc.get("order_type"),
        "token_no": doc.get("token_no"),
        "place": place_label(doc),
        "total_paise": doc.get("total_paise"),
        "order_status": doc.get("order_status"),
        "payment_status": doc.get("payment_status"),
        "customer_name": doc.get("customer_name"),
        "session_id": doc.get("session_id"),
        "note": note_preview(doc),
        "source": doc.get("source") or "staff",
    }
