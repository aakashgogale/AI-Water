import secrets
import time
from datetime import datetime, timezone
from statistics import median
from typing import Any, Dict, List, Literal, Optional, Tuple
from bson import ObjectId
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from app.database import get_database
from app.modules.auth_tenancy.dependencies import (
    get_current_user,
    get_customer_session,
    get_optional_customer_session,
    require_roles,
)
from app.modules.auth_tenancy.models import CustomerSessionInfo, StaffUserResponse, UserRole
from app.modules.bills.service import BillService, render_bill_html
from app.modules.cafes.public import resolve_public_cafe
from app.modules.cafes.repository import CafeRepository
from app.modules.cart.models import Cart, CartItem
from app.modules.cart.models import ComboPick
from app.modules.menu.combos import combo_part_label
from app.modules.cart.repository import CartRepository
from app.modules.customers.phone import clean_phone
from app.modules.feedback.service import feedback_block
from app.modules.menu.deals import deal_discount, deal_min_total
from app.modules.menu.repository import DealRepository, MenuRepository
from app.modules.orders.models import (
    OrderCreate,
    OrderResponse,
    OrderTransitionRequest,
    PaymentAttempt,
    PaymentMethod,
    PaymentStatus,
    PaymentSubmissionRequest,
    PaymentVerificationRequest,
)
from app.modules.orders.repository import OrderRepository
from app.modules.realtime import outbox
from app.modules.orders.service import (
    OrderService,
    OrderingUnavailableError,
    compute_totals,
    make_order_no,
    note_preview,
    normalize_utr,
)
from app.modules.realtime.event_bus import EventBus
from app.modules.cafes.upi import cafe_upi_id, upi_details
from app.ratelimit import public_write_rate_limit
from app.modules.menu.stock import StockError, give_back, reserve_stock
from app.modules.admin.analytics import prep_minutes
from app.modules.money.cafe_gateway import reconcile as reconcile_online_payment
from app.modules.orders.estimate import order_estimate, orders_ahead
from app.timeutil import as_utc

from app.modules.money.service import gateway_checkout, online_payments_ready, pay_first_active  # noqa: E402
from app.modules.platform.service import audit, get_platform_settings  # noqa: E402
from app.modules.orders import unavailable  # noqa: E402

router = APIRouter(prefix="/v1", tags=["Orders & Kanban"])

PUBLIC_PAYMENT_METHODS = {
    "counter": "cash",
    "cash": "cash",
    "upi": "manual_upi",
    "online_upi": "manual_upi",
    "manual_upi": "manual_upi",
    "card": "card",
    "online": "online",
}
METHOD_LABELS = {"cash": "cash at the counter", "manual_upi": "UPI", "card": "card", "online": "online payment"}
STATUS_LABELS = {
    "awaiting_payment": "Awaiting Payment",
    "new": "Received",
    "preparing": "Preparing",
    "ready": "Ready",
    "served": "Served",
    "completed": "Completed",
    "cancelled": "Cancelled",
    "expired": "Expired",
}


class PublicOrderItem(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    variant_id: Optional[str] = Field(default=None, max_length=40)
    combo_picks: List[ComboPick] = Field(default_factory=list, max_length=6)
    quantity: int = Field(default=1, ge=1, le=50)
    specialInstructions: Optional[str] = Field(default=None, max_length=200)
    # Where the guest added it from; "suggestion" = the cart's "Complete your meal" row (Growth report).
    source: Optional[str] = Field(default=None, max_length=20)


class PublicOrderCreate(BaseModel):
    cafe_slug: Optional[str] = Field(default=None, max_length=80)
    cafe_id: Optional[str] = Field(default=None, max_length=64)
    table_number: str = Field(default="1", min_length=1, max_length=10)
    guest_name: Optional[str] = Field(default="Guest", max_length=80)
    phone: Optional[str] = Field(default=None, max_length=24)
    # Only for diners without a table session; with a session the order is the session's cart.
    items: List[PublicOrderItem] = Field(default_factory=list, max_length=60)
    payment_method: Optional[str] = Field(default="counter", max_length=20)
    utr: Optional[str] = Field(default=None, max_length=30)
    special_instructions: Optional[str] = Field(default=None, max_length=300)
    marketing_consent: Optional[bool] = None
    deal_code: Optional[str] = Field(default=None, max_length=32)
    # Loyalty: the token from verifying the phone by OTP, the points to use, and a friend's referral code.
    loyalty_token: Optional[str] = Field(default=None, max_length=2048)
    redeem_points: int = Field(default=0, ge=0, le=10_000_000)
    referral_code: Optional[str] = Field(default=None, max_length=10)
    # The diner app's random id for this phone, so the Growth funnel can tell which visits ended in an order.
    visitor_id: Optional[str] = Field(default=None, pattern=r"^[A-Za-z0-9_-]{8,64}$")


class PublicPaymentSubmission(BaseModel):
    token: str = Field(min_length=8, max_length=64)
    utr: str = Field(min_length=6, max_length=30)


def get_order_service(db=Depends(get_database)) -> OrderService:
    return OrderService(
        order_repo=OrderRepository(db),
        cart_repo=CartRepository(db),
        menu_repo=MenuRepository(db),
        cafe_repo=CafeRepository(db),
    )


# ----------------------------------------------------------------------------- diner live tracking

DEFAULT_PREP_MINUTES = 15
_PREP_TTL_SECONDS = 300
_PREP_SAMPLE = 40
_prep_cache: Dict[str, Tuple[float, int]] = {}


async def cafe_prep_estimate(db, cafe_id: str) -> int:
    """
    Typical minutes from "preparing" to "ready" at this restaurant: the median of its last 40 orders that
    reached ready (outliers over 3 hours ignored), DEFAULT_PREP_MINUTES until it has history. Cached for
    five minutes per restaurant, since every open order tracker asks for it every few seconds.
    """
    hit = _prep_cache.get(cafe_id)
    now = time.monotonic()
    if hit and now - hit[0] < _PREP_TTL_SECONDS:
        return hit[1]
    try:
        docs = (
            await db.orders.find({"cafe_id": cafe_id, "status_history.status": "order:ready"}, {"status_history": 1})
            .sort("created_at", -1)
            .limit(_PREP_SAMPLE)
            .to_list(length=_PREP_SAMPLE)
        )
        preps = sorted(m for m in (prep_minutes(o) for o in docs) if m is not None and 0 < m <= 180)
        estimate = max(3, round(median(preps))) if preps else DEFAULT_PREP_MINUTES
    except Exception:  # an estimate must never break order tracking
        estimate = hit[1] if hit else DEFAULT_PREP_MINUTES
    _prep_cache[cafe_id] = (now, estimate)
    return estimate


async def tracking_estimate(db, order: Dict[str, Any]) -> Dict[str, Any]:
    """The order's time from its dishes (stored when it was placed; worked out now for older orders)."""
    stored = order.get("prep_estimate")
    if isinstance(stored, dict) and stored.get("minutes"):
        return stored
    return await order_estimate(db, order, await cafe_prep_estimate(db, order["cafe_id"]))


async def tracked_order_payload(db, order: Dict[str, Any], cafe: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """The diner's view of an order with the live extras: its time estimate and the orders ahead of it."""
    estimate = await tracking_estimate(db, order)
    payload = public_order_payload(order, cafe, estimate["minutes"])
    payload["estimateSource"] = estimate.get("source")
    payload["ordersAhead"] = await orders_ahead(db, order)
    return payload


def order_timeline(order: Dict[str, Any]) -> List[Dict[str, Any]]:
    """When the order entered each kitchen stage (oldest first), from its status history."""
    timeline = []
    for entry in order.get("status_history", []) or []:
        status_name = entry.get("status") or ""
        if status_name.startswith("order:") and entry.get("timestamp"):
            timeline.append({"status": status_name.split(":", 1)[1], "at": as_utc(entry["timestamp"])})
    return timeline


def public_order_payload(
    order: Dict[str, Any],
    cafe: Optional[Dict[str, Any]] = None,
    prep_estimate: Optional[int] = None,
) -> Dict[str, Any]:
    order_status = order.get("order_status", "new")
    timeline = order_timeline(order)
    cafe_name = cafe.get("name") if cafe else None
    payload = {
        "id": str(order["_id"]),
        "orderId": order.get("order_no") or make_order_no(order["_id"]),
        "status": STATUS_LABELS.get(order_status, order_status),
        "orderStatus": order_status,
        "paymentStatus": order.get("payment_status"),
        "paymentMethod": order.get("payment_method"),
        "totalAmount": round(order.get("total_paise", 0) / 100, 2),
        "discount": round(order.get("discount_paise", 0) / 100, 2),
        "dealCode": order.get("applied_deal_code"),
        "tableNumber": order.get("table_number"),
        # Size, extras and the kitchen note too, so "Order again" puts back exactly what was eaten.
        "items": [
            {
                "itemId": i.get("item_id"), "name": i.get("name"), "quantity": i.get("quantity"),
                "price": round(i.get("unit_price_paise", 0) / 100, 2),
                "variantId": i.get("variant_id"), "variantName": i.get("variant_name"),
                "addOnIds": [str(a.get("id")) for a in i.get("selected_add_ons") or [] if isinstance(a, dict) and a.get("id")],
                **({
                    "comboPicks": [{"group_id": p.get("group_id"), "item_id": p.get("item_id")} for p in i.get("combo_picks") or []],
                    "comboParts": [combo_part_label(p) for p in i.get("combo_parts") or []],
                } if i.get("combo_parts") else {}),
                "note": i.get("special_instructions") or None,
                **({"addedByName": i.get("added_by_name")} if i.get("added_by_name") else {}),
            }
            for i in order.get("items", [])
        ],
        **({"groupOrder": order.get("group_order")} if order.get("group_order") else {}),
        "createdAt": order.get("created_at"),
        "updatedAt": order.get("updated_at"),
        "cafeName": cafe_name,
        # Live tracking: aware UTC times so the diner's phone computes "3 min ago" correctly.
        "placedAt": as_utc(order.get("created_at")),
        "timeline": timeline,
        "stageSince": timeline[-1]["at"] if timeline else as_utc(order.get("created_at")),
        # Dishes the kitchen couldn't make, taken off the order by the staff, and the money coming back for them.
        "unavailableItems": [
            {"name": u.get("name"), "quantity": u.get("quantity"), "reason": u.get("reason")}
            for u in order.get("unavailable_items") or []
        ],
        "refund": unavailable.refund_summary(order),
    }
    if prep_estimate is not None:
        payload["prepEstimateMinutes"] = prep_estimate
    if cafe:
        payload["feedback"] = feedback_block(order, cafe)
    # Who to pay, for a UPI order still waiting for payment: the diner's UPI app opens with this payee.
    if (
        cafe and cafe_upi_id(cafe) and order.get("payment_method") == "manual_upi"
        and order.get("payment_status") in ("unpaid", "rejected")
    ):
        payload["upi"] = upi_details(cafe, cafe_name)
    if order.get("payment_method") == "online" and order.get("payment_status") not in ("paid", "verified") \
            and order_status not in ("cancelled", "expired"):
        payload["payOnline"] = True
    return payload


# ----------------------------------------------------------------------------- customer (QR session)

@router.post("/orders", response_model=OrderResponse)
async def create_order(
    data: OrderCreate,
    session: CustomerSessionInfo = Depends(get_customer_session),
    order_service: OrderService = Depends(get_order_service),
    db=Depends(get_database),
):
    try:
        order = await order_service.create_order_from_cart(
            cafe_id=session.cafe_id,
            session_id=session.session_id,
            table_id=session.table_id,
            table_number=session.table_number,
            idempotency_key=data.idempotency_key,
            special_instructions=data.special_instructions,
            customer_name=data.customer_name,
            customer_phone=data.customer_phone,
        )
    except OrderingUnavailableError as e:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e))
    except PermissionError as e:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    entry = outbox.entry_of(order, "order.created")
    if outbox.should_publish(entry):
        await outbox.dispatch(
            db,
            session.cafe_id,
            order["_id"],
            entry,
            event_type="order.created",
            data={
                "order_id": str(order["_id"]),
                "table_number": session.table_number,
                "total_paise": order["total_paise"],
                "order_status": order["order_status"],
                "payment_status": order["payment_status"],
                "session_id": session.session_id,
                "note": note_preview(order),
            },
        )

    order["id"] = str(order["_id"])
    return OrderResponse(**order)


@router.get("/orders/{order_id}", response_model=OrderResponse)
async def get_order(
    order_id: str,
    session: CustomerSessionInfo = Depends(get_customer_session),
    db=Depends(get_database),
):
    repo = OrderRepository(db)
    order = await repo.get_by_id(session.cafe_id, order_id)
    if not order or order.get("session_id") != session.session_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    order["id"] = str(order["_id"])
    return OrderResponse(**order)


@router.get("/orders", response_model=List[OrderResponse])
async def list_session_orders(
    session: CustomerSessionInfo = Depends(get_customer_session),
    db=Depends(get_database),
):
    repo = OrderRepository(db)
    orders = await repo.get_active_orders_for_session(session.cafe_id, session.session_id)
    for o in orders:
        o["id"] = str(o["_id"])
    return [OrderResponse(**o) for o in orders]


@router.post("/orders/{order_id}/payment-submission", response_model=OrderResponse)
async def submit_payment(
    order_id: str,
    data: PaymentSubmissionRequest,
    session: CustomerSessionInfo = Depends(get_customer_session),
    order_service: OrderService = Depends(get_order_service),
    db=Depends(get_database),
):
    owned = await OrderRepository(db).get_by_id(session.cafe_id, order_id)
    if not owned or owned.get("session_id") != session.session_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    try:
        # data.screenshot_url is ignored: staff would open a link the diner typed. Screenshots go through
        # POST /v1/public/orders/{id}/payment-screenshot, which stores the image itself.
        updated = await order_service.submit_manual_payment(
            cafe_id=session.cafe_id,
            order_id=order_id,
            utr=data.utr,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    await EventBus(db).publish(
        cafe_id=session.cafe_id,
        event_type="payment.submitted",
        data={
            "order_id": order_id,
            "table_number": updated.get("table_number"),
            "utr": normalize_utr(data.utr),
            "amount_paise": updated.get("total_paise"),
        },
    )

    updated["id"] = str(updated["_id"])
    return OrderResponse(**updated)


# ----------------------------------------------------------------------------- staff

@router.post("/orders/{order_id}/verify-payment", response_model=OrderResponse)
async def verify_payment(
    order_id: str,
    data: PaymentVerificationRequest,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.STAFF, UserRole.OWNER)),
    order_service: OrderService = Depends(get_order_service),
    db=Depends(get_database),
):
    is_approved = data.action.lower().strip() == "approve"
    # An approval releases the order to the kitchen: its event is saved with the approval.
    entry = outbox.new_entry("payment.approved", {"order_id": order_id}) if is_approved else None
    try:
        updated = await order_service.verify_payment(
            cafe_id=current_user.cafe_id,
            order_id=order_id,
            is_approved=is_approved,
            staff_user_id=current_user.id,
            rejection_reason=data.rejection_reason,
            outbox_entry=entry,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    await outbox.dispatch(
        db,
        current_user.cafe_id,
        order_id,
        entry,
        event_type="payment.approved" if is_approved else "payment.rejected",
        data={
            "order_id": order_id,
            "session_id": updated.get("session_id"),
            "order_status": updated.get("order_status"),
            "payment_status": updated.get("payment_status"),
            "rejection_reason": data.rejection_reason,
        },
    )

    updated["id"] = str(updated["_id"])
    return OrderResponse(**updated)


@router.post("/orders/{order_id}/transition", response_model=OrderResponse)
async def transition_order(
    order_id: str,
    data: OrderTransitionRequest,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.STAFF, UserRole.OWNER)),
    order_service: OrderService = Depends(get_order_service),
    db=Depends(get_database),
):
    entry = outbox.new_entry("order.status_changed", {"order_id": order_id, "to_status": data.to_status.value})
    try:
        updated = await order_service.transition_order(
            cafe_id=current_user.cafe_id,
            order_id=order_id,
            to_status=data.to_status,
            actor_type="staff",
            actor_id=current_user.id,
            actor_name=current_user.name,
            notes=data.notes,
            outbox_entry=entry,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    await outbox.dispatch(
        db,
        current_user.cafe_id,
        order_id,
        entry,
        event_type="order.status_changed",
        data={
            "order_id": order_id,
            "session_id": updated.get("session_id"),
            "order_status": updated.get("order_status"),
            "to_status": data.to_status.value,
        },
    )

    updated["id"] = str(updated["_id"])
    return OrderResponse(**updated)


class UnavailableLine(BaseModel):
    index: int = Field(ge=0, le=200, description="Position of the line in the order's items")
    quantity: int = Field(ge=1, le=500, description="Portions of that line the kitchen can't make")


class UnavailableRequest(BaseModel):
    lines: List[UnavailableLine] = Field(min_length=1, max_length=60)
    reason: Optional[str] = Field(default=None, max_length=120)
    # Also switch the dish off on the menu: for the rest of today, or until someone switches it back on.
    sold_out: Optional[Literal["today", "until_back"]] = None


def _actor(user: StaffUserResponse) -> Dict[str, str]:
    return {"id": user.id, "name": user.name or user.email}


@router.post("/orders/{order_id}/unavailable", response_model=OrderResponse)
async def mark_items_unavailable(
    order_id: str,
    data: UnavailableRequest,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.STAFF, UserRole.OWNER)),
    db=Depends(get_database),
):
    """
    The kitchen can't make some of what was ordered: those portions come off the order, its total is worked out
    again, anything paid for them is refunded, and the guest is told. Nothing left cancels the order.
    """
    cafe = await CafeRepository(db).get_by_id(current_user.cafe_id)
    picks: Dict[int, int] = {}
    for line in data.lines:
        picks[line.index] = picks.get(line.index, 0) + line.quantity
    try:
        updated = await unavailable.mark_unavailable(
            db, cafe or {"_id": current_user.cafe_id}, order_id, picks,
            reason=data.reason, sold_out=data.sold_out, actor=_actor(current_user),
        )
    except unavailable.OrderChangeError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail)
    await audit(db, current_user, "order.items_unavailable", "order", order_id, {
        "lines": [line.model_dump() for line in data.lines], "sold_out": data.sold_out,
        "refunds": len(updated.get("refunds") or []), "total_paise": updated.get("total_paise"),
    })
    updated["id"] = str(updated["_id"])
    return OrderResponse(**updated)


@router.post("/orders/{order_id}/refunds/{refund_id}/done", response_model=OrderResponse)
async def complete_refund(
    order_id: str,
    refund_id: str,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.STAFF, UserRole.OWNER)),
    db=Depends(get_database),
):
    """Cash / UPI / card refund handed back to the guest; for an online refund Razorpay refused, tries it again."""
    cafe = await CafeRepository(db).get_by_id(current_user.cafe_id)
    try:
        updated = await unavailable.finish_refund(db, cafe or {"_id": current_user.cafe_id}, order_id, refund_id, _actor(current_user))
    except unavailable.OrderChangeError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail)
    await audit(db, current_user, "order.refund_completed", "order", order_id, {"refund_id": refund_id})
    updated["id"] = str(updated["_id"])
    return OrderResponse(**updated)


@router.post("/orders/{order_id}/refunds/{refund_id}/keep", response_model=OrderResponse)
async def keep_late_payment(
    order_id: str,
    refund_id: str,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)),
    db=Depends(get_database),
):
    """Owner only: keep a payment that arrived after the order closed instead of refunding it (guest served after all)."""
    cafe = await CafeRepository(db).get_by_id(current_user.cafe_id)
    try:
        updated = await unavailable.keep_late_payment(db, cafe or {"_id": current_user.cafe_id}, order_id, refund_id, _actor(current_user))
    except unavailable.OrderChangeError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail)
    kept = next((r for r in updated.get("refunds") or [] if r.get("refund_id") == refund_id), {})
    await audit(db, current_user, "order.late_payment_kept", "order", order_id,
                {"refund_id": refund_id, "amount_paise": kept.get("amount_paise")})
    updated["id"] = str(updated["_id"])
    return OrderResponse(**updated)


@router.get("/board")
async def get_kanban_board(
    current_user: StaffUserResponse = Depends(get_current_user),
    db=Depends(get_database),
):
    """Staff Kanban board: lists active orders with authoritative sequence number for resync."""
    orders = await OrderRepository(db).get_kanban_orders(current_user.cafe_id)

    counter = await db.counters.find_one({"cafe_id": current_user.cafe_id, "key": "event_seq"})
    as_of_seq = counter.get("seq", 0) if counter else 0

    for o in orders:
        o["id"] = str(o.pop("_id", o.get("id", "")))
        o.pop("public_token", None)
        o.setdefault("order_no", make_order_no(o["id"]))

    return {"as_of_seq": as_of_seq, "orders": orders}


# ----------------------------------------------------------------------------- public (diner QR page, no login)

def _cart_from_public_items(cafe_id: str, items: List[PublicOrderItem]) -> Cart:
    """Lines a browser without a session sent, merged by dish and size, as a cart to price."""
    merged: Dict[tuple, CartItem] = {}
    for line in items:
        picks = tuple(sorted((p.group_id, p.item_id) for p in line.combo_picks))
        key = (line.id, line.variant_id or "", picks)
        if key in merged:
            merged[key].quantity = min(50, merged[key].quantity + line.quantity)
        else:
            merged[key] = CartItem(
                item_id=line.id, name=line.id, variant_id=line.variant_id or None, quantity=line.quantity,
                combo_picks=list(line.combo_picks),
                unit_price_paise=0, line_total_paise=0, special_instructions=line.specialInstructions,
                source="suggestion" if line.source == "suggestion" else None,
            )
    return Cart(session_id="", cafe_id=cafe_id, table_id="", items=list(merged.values()))


async def _record_ai_conversion(db, session_id: str, order_id: str, total_paise: int) -> None:
    """Credits the AI waiter with an order it helped build: the session's latest chat turn is marked converted."""
    latest = await db.ai_conversations.find({"session_id": session_id}).sort("created_at", -1).limit(1).to_list(length=1)
    if latest:
        await db.ai_conversations.update_one(
            {"_id": latest[0]["_id"]},
            {"$set": {"converted_to_order": True, "order_id": order_id, "order_value_paise": total_paise}},
        )


@router.post("/public/orders", dependencies=[Depends(public_write_rate_limit)])
async def create_public_table_order(
    data: PublicOrderCreate,
    db=Depends(get_database),
    session: Optional[CustomerSessionInfo] = Depends(get_optional_customer_session),
):
    """
    Public table ordering invoked from the diner QR page. Prices, availability and taxes are always
    recomputed from the cafe's own menu: nothing the browser sends about money is trusted.
    """
    cafe = await resolve_public_cafe(db, data.cafe_slug, data.cafe_id, for_orders=True)
    cafe_id = str(cafe["_id"])
    service = OrderService(
        order_repo=OrderRepository(db),
        cart_repo=CartRepository(db),
        menu_repo=MenuRepository(db),
        cafe_repo=CafeRepository(db),
    )
    try:
        await service.assert_accepting_orders(cafe)
    except OrderingUnavailableError as e:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e))

    method = PUBLIC_PAYMENT_METHODS.get((data.payment_method or "counter").lower().strip())
    if method is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported payment method")
    platform = await get_platform_settings(db)
    if method == "online" and not online_payments_ready(cafe, platform):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Online payment is not available here. Please pay at the counter.")
    if method == "manual_upi" and online_payments_ready(cafe, platform):
        method = "online"  # this restaurant takes UPI through the platform, never to its own UPI ID
    # Pay first: the order waits for payment before the kitchen sees it, so it must be paid by UPI or online now.
    pay_first = pay_first_active(cafe, platform)
    if pay_first and method in ("cash", "card"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This restaurant takes payment before preparing your order. Please pay by UPI.",
        )
    # A diner who chose to pay now (online, or UPI to the restaurant's own ID) is held for that payment even when the
    # restaurant lets guests pay after the meal: the kitchen only sees it once paid. Cash and card go straight through.
    pays_now = (method == "online") or (method == "manual_upi" and bool(cafe_upi_id(cafe)))
    hold_for_payment = pay_first or pays_now
    initial_status = "awaiting_payment" if hold_for_payment else "new"
    try:
        utr = normalize_utr(data.utr)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    # With a table session the order is the session's own cart (or shared group cart when in a group);
    # without one, the browser lists the dishes. Either way every line is priced again from the menu.
    from app.modules.group_orders import service as group_service

    cart: Optional[Cart] = None
    pickup_from: Optional[str] = None  # set for a pickup session (kiosk, website)
    active_group: Optional[Dict[str, Any]] = None
    effective_cart_id: Optional[str] = None
    if session:
        if session.cafe_id != cafe_id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This table session belongs to another restaurant. Please rescan the QR code.")
        # A pickup session (kiosk, website) has no table: its orders are parcels with a token.
        pickup_from = str(session.table_id).split(":")[1] if str(session.table_id).startswith("pickup:") else None
        table = None if pickup_from else await db.tables.find_one({"cafe_id": cafe_id, "number": str(session.table_number)})
        active_group = await group_service.find_active_group_for_session(db, cafe_id, session.session_id)
        if active_group and active_group["host_session_id"] != session.session_id:
            host_name = next(
                (p["name"] for p in active_group.get("participants") or [] if p["session_id"] == active_group["host_session_id"]),
                "the host",
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Only {host_name} (the host) can place the group order.",
            )
        effective_cart_id = active_group["cart_session_id"] if active_group else session.session_id
        cart_doc = await CartRepository(db).get_cart(cafe_id, effective_cart_id)
        cart = Cart(**cart_doc) if cart_doc else None
        if not cart or not cart.items:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Your cart is empty.")
    else:
        table = await db.tables.find_one({"cafe_id": cafe_id, "number": str(data.table_number).strip()})
        if not data.items:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Your cart is empty.")
        cart = _cart_from_public_items(cafe_id, data.items)
    if not pickup_from and (not table or not table.get("is_active", True)):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown table. Please rescan the QR code.")
    try:
        snapshots = await service.price_cart_lines(cafe_id, cart)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    subtotal = sum(s["line_total_paise"] for s in snapshots)

    # Own delivery from the website: the address and flat fee were fixed when the session started (radius checked).
    site_delivery: Optional[Dict[str, Any]] = None
    if pickup_from and str(session.table_id).endswith(":delivery"):
        sess_doc = await db.sessions.find_one({"session_id": session.session_id, "cafe_id": cafe_id}, {"delivery": 1})
        site_delivery = (sess_doc or {}).get("delivery")
        if not site_delivery:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Start delivery again from the restaurant's website.")
        if subtotal < int(site_delivery.get("min_order_paise") or 0):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                                detail=f"Delivery needs an order of at least ₹{int(site_delivery['min_order_paise']) / 100:.0f}")

    discount = 0
    applied_code = None
    if data.deal_code and data.deal_code.strip():
        deal = await DealRepository(db).get_by_code(cafe_id, data.deal_code)
        if not deal:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid or expired promo code: {data.deal_code.strip().upper()}")
        if subtotal < deal_min_total(deal):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Order total must be at least ₹{deal_min_total(deal) / 100:.2f} to use {deal['code']}",
            )
        discount = deal_discount(deal, subtotal)
        applied_code = deal["code"]
    elif cart.applied_deal_code:
        # A code kept on the session cart (e.g. applied by the AI waiter) counts only once its minimum is met.
        deal = await DealRepository(db).get_by_code(cafe_id, cart.applied_deal_code)
        discount = deal_discount(deal, subtotal) if deal else 0
        applied_code = deal["code"] if discount else None

    phone = clean_phone(data.phone)
    loyalty_points = 0
    if data.redeem_points:
        from app.modules.loyalty.router import read_guest_token
        from app.modules.loyalty.service import redemption_quote

        token = read_guest_token(data.loyalty_token)
        if token["cafe_id"] != cafe_id or (phone and phone != token["phone"]):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Use the phone number you verified for your points")
        phone = token["phone"]
        loyalty_points, loyalty_discount, problem = await redemption_quote(db, cafe_id, phone, data.redeem_points, subtotal - discount)
        if problem:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=problem)
        discount += loyalty_discount
    totals = compute_totals(cafe, subtotal, discount)
    # The flat delivery fee goes on top, with no GST on it for now (its GST treatment is a question for the CA).
    delivery_fee = int((site_delivery or {}).get("fee_paise") or 0)
    if delivery_fee:
        totals = {**totals, "total_paise": totals["total_paise"] + delivery_fee}
    guest = (data.guest_name or "Guest").strip() or "Guest"
    now = datetime.now(timezone.utc)

    if phone:
        known = await db.customers.find_one({"cafe_id": cafe_id, "phone": phone}, {"status": 1})
        if known and known.get("status") == "inactive":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Orders from this number are currently disabled. Please speak to the staff.")

    order_id = ObjectId()
    payments: List[Dict[str, Any]] = []
    payment_status = "unpaid"
    if utr and method not in ("cash", "online"):
        payments.append(
            PaymentAttempt(
                attempt_id=secrets.token_hex(4),
                method=PaymentMethod(method),
                amount_paise=totals["total_paise"],
                utr=utr,
            ).model_dump()
        )
        payment_status = "submitted"

    order_doc = {
        "_id": order_id,
        "order_no": make_order_no(order_id),
        "cafe_id": cafe_id,
        "table_id": str(table["_id"]) if table else "",
        "table_number": str(table["number"]) if table else "",
        **({"order_type": "takeaway", "token_no": await _next_token(db, cafe_id)} if pickup_from else {}),
        "session_id": session.session_id if session else secrets.token_hex(12),
        "public_token": secrets.token_urlsafe(18),
        "source": pickup_from or ("ai_waiter" if cart.ai_assisted else "public_qr"),
        "visitor_id": data.visitor_id,
        "order_status": initial_status,
        "payment_status": payment_status,
        "payment_method": method,
        "items": snapshots,
        "subtotal_paise": subtotal,
        "discount_paise": discount,
        "applied_deal_code": applied_code,
        "tax_paise": totals["tax_paise"],
        "service_charge_paise": totals["service_charge_paise"],
        "total_paise": totals["total_paise"],
        **({"delivery_fee_paise": delivery_fee,
            "delivery": {"address": site_delivery["address"], "landmark": site_delivery.get("landmark") or "",
                         "lat": site_delivery.get("lat"), "lng": site_delivery.get("lng"), "km": site_delivery.get("km")}}
           if site_delivery else {}),
        "special_instructions": data.special_instructions,
        "customer_name": guest,
        "customer_phone": phone,
        "staff_called": False,
        "payments": payments,
        "status_history": [{
            "status": f"order:{initial_status}",
            "actor_type": "customer",
            "actor_name": guest,
            "timestamp": now,
            "notes": f"Ordered from the table QR · pays by {METHOD_LABELS.get(method, method)}"
                     + (" · kitchen starts once paid" if hold_for_payment else ""),
        }],
        "created_at": now,
        "updated_at": now,
    }
    if active_group:
        order_doc["group_order"] = {
            "group_id": active_group["group_id"],
            "code": active_group["code"],
            "participant_count": len(active_group.get("participants") or []),
            "participants": [p["name"] for p in active_group.get("participants") or []],
        }
    # Fixed when ordered (from its dishes), so the guest's countdown never jumps around.
    order_doc["prep_estimate"] = await order_estimate(db, order_doc, await cafe_prep_estimate(db, cafe_id))
    event_data = {
        "order_id": str(order_id),
        "table_number": order_doc["table_number"],
        "total_paise": order_doc["total_paise"],
        "order_status": initial_status,
        "payment_status": payment_status,
        "customer_name": guest,
        "session_id": order_doc["session_id"],
        "note": note_preview(order_doc),  # the guest's note rings with the order, so nobody misses it
    }
    # The kitchen hears about the order from this entry, saved in the same write as the order (see outbox.py).
    entry = outbox.new_entry("order.created", event_data)
    if entry:
        order_doc["outbox"] = [entry]
    try:
        order_doc["stock_lines"] = await reserve_stock(db, cafe_id, snapshots)
    except StockError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    from app.modules.loyalty import service as loyalty

    if loyalty_points:
        if not await loyalty.hold(db, cafe_id, phone, loyalty_points, str(order_id)):
            await give_back(db, cafe_id, order_doc["stock_lines"])
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="You no longer have enough points")
        order_doc["loyalty"] = {"points": loyalty_points, "discount_paise": loyalty_discount}
    try:
        await db.orders.insert_one(order_doc)
    except DuplicateKeyError:
        await loyalty.release(db, cafe_id, str(order_id))
        await give_back(db, cafe_id, order_doc["stock_lines"])
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This UTR has already been used for another order")
    except Exception:
        await loyalty.release(db, cafe_id, str(order_id))
        await give_back(db, cafe_id, order_doc["stock_lines"])
        raise
    if phone and data.referral_code:
        await loyalty.apply_referral(db, cafe_id, phone, data.referral_code, data.visitor_id)

    if session:
        await CartRepository(db).clear_cart(cafe_id, effective_cart_id or session.session_id)
        if cart.ai_assisted:
            await _record_ai_conversion(db, session.session_id, str(order_id), order_doc["total_paise"])

    if phone:
        await db.customers.update_one(
            {"cafe_id": cafe_id, "phone": phone},
            {"$set": {"name": guest, "updated_at": now}, "$setOnInsert": {"created_at": now, "status": "active"}},
            upsert=True,
        )
        if data.marketing_consent is not None:
            await db.consents.insert_one({
                "cafe_id": cafe_id, "phone": phone, "session_id": order_doc["session_id"],
                "table_number": order_doc["table_number"], "marketing_consent": data.marketing_consent,
                "wording_version": "public-v1", "timestamp": now,
            })

    await outbox.dispatch(db, cafe_id, order_id, entry, event_type="order.created", data=event_data)
    bus = EventBus(db)
    if payment_status == "submitted":
        await bus.publish(
            cafe_id=cafe_id,
            event_type="payment.submitted",
            data={"order_id": str(order_id), "table_number": order_doc["table_number"], "utr": utr, "amount_paise": order_doc["total_paise"]},
        )

    payload = await tracked_order_payload(db, order_doc, cafe)
    payload["trackingToken"] = order_doc["public_token"]
    if method == "online":
        try:
            payload["gateway"] = await gateway_checkout(db, order_doc, cafe)
        except ValueError as e:
            # The diner can retry the payment from Your Orders (or, on pay after, pay at the counter).
            payload["gatewayError"] = str(e)
    if active_group:
        await group_service.on_group_order_placed(db, cafe_id, active_group, payload, guest)
    return payload


async def _load_public_order(db, order_id: str, token: str) -> Dict[str, Any]:
    if not ObjectId.is_valid(order_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    order = await db.orders.find_one({"_id": ObjectId(order_id)})
    stored = (order or {}).get("public_token") or ""
    if not order or not stored or not secrets.compare_digest(stored, token or ""):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    return order


@router.get("/public/orders/{order_id}")
async def track_public_order(
    order_id: str,
    token: str = Query(..., min_length=8, max_length=64),
    db=Depends(get_database),
):
    """Live status for the diner's own order; the unguessable tracking token acts as the credential."""
    order = await _load_public_order(db, order_id, token)
    cafe = await CafeRepository(db).get_by_id(order["cafe_id"])
    if order.get("payment_method") == "online" and order.get("payment_status") not in ("paid", "verified"):
        # Paid but the confirmation got lost (page closed, no webhook)? Ask the restaurant's gateway.
        order = await reconcile_online_payment(db, order, cafe) or order
    return await tracked_order_payload(db, order, cafe)


@router.post("/public/orders/{order_id}/payment-submission", dependencies=[Depends(public_write_rate_limit)])
async def submit_public_payment(
    order_id: str,
    data: PublicPaymentSubmission,
    db=Depends(get_database),
):
    order = await _load_public_order(db, order_id, data.token)
    service = OrderService(
        order_repo=OrderRepository(db),
        cart_repo=CartRepository(db),
        menu_repo=MenuRepository(db),
        cafe_repo=CafeRepository(db),
    )
    try:
        updated = await service.submit_manual_payment(order["cafe_id"], order_id, utr=data.utr)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    await EventBus(db).publish(
        cafe_id=order["cafe_id"],
        event_type="payment.submitted",
        data={
            "order_id": order_id,
            "table_number": updated.get("table_number"),
            "utr": normalize_utr(data.utr),
            "amount_paise": updated.get("total_paise"),
        },
    )
    return await tracked_order_payload(db, updated, await CafeRepository(db).get_by_id(order["cafe_id"]))


@router.post("/public/orders/{order_id}/payment-screenshot", dependencies=[Depends(public_write_rate_limit)])
async def submit_public_payment_screenshot(
    order_id: str,
    token: str = Form(..., min_length=8, max_length=64),
    utr: Optional[str] = Form(default=None, max_length=30),
    file: UploadFile = File(..., description="Screenshot of the UPI payment (JPG, PNG or WebP, up to 5 MB)"),
    db=Depends(get_database),
):
    """
    The diner paid the restaurant's UPI ID directly (no payment gateway) and sends a screenshot of the payment
    instead of, or as well as, the UTR. The image is stored privately; staff open it from the order to verify.
    """
    from app.modules.uploads.router import ALLOWED_IMAGE_TYPES, MAX_IMAGE_BYTES, _save_file

    order = await _load_public_order(db, order_id, token)
    if order.get("payment_status") not in (PaymentStatus.UNPAID.value, PaymentStatus.REJECTED.value):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This order's payment is already with the restaurant.")
    try:
        reference = normalize_utr(utr)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    stored = await _save_file(
        cafe_id=order["cafe_id"], file=file, allowed_types=ALLOWED_IMAGE_TYPES, max_bytes=MAX_IMAGE_BYTES,
        subfolder="payment-proofs", is_public=False, db=db,
    )
    service = OrderService(
        order_repo=OrderRepository(db),
        cart_repo=CartRepository(db),
        menu_repo=MenuRepository(db),
        cafe_repo=CafeRepository(db),
    )
    try:
        updated = await service.submit_manual_payment(order["cafe_id"], order_id, utr=reference, screenshot_key=stored.key)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    await EventBus(db).publish(
        cafe_id=order["cafe_id"],
        event_type="payment.submitted",
        data={
            "order_id": order_id,
            "table_number": updated.get("table_number"),
            "utr": reference,
            "has_screenshot": True,
            "amount_paise": updated.get("total_paise"),
        },
    )
    return await tracked_order_payload(db, updated, await CafeRepository(db).get_by_id(order["cafe_id"]))


@router.get("/orders/{order_id}/payments/{attempt_id}/screenshot")
async def payment_screenshot_link(
    order_id: str,
    attempt_id: str,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.STAFF, UserRole.OWNER)),
    db=Depends(get_database),
):
    """A link to the diner's payment screenshot, valid for 5 minutes, for staff of the order's restaurant."""
    from app.modules.uploads.router import PRIVATE_LINK_SECONDS, private_file_url

    order = await OrderRepository(db).get_by_id(current_user.cafe_id, order_id)
    attempt = next((p for p in (order or {}).get("payments") or [] if p.get("attempt_id") == attempt_id), None)
    if not attempt or not attempt.get("screenshot_key"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No screenshot for this payment")
    return {"url": private_file_url(attempt["screenshot_key"]), "expires_in": PRIVATE_LINK_SECONDS}


@router.get("/public/orders/{order_id}/bill")
async def get_public_bill(
    order_id: str,
    token: str = Query(..., min_length=8, max_length=64),
    format: str = Query("json", pattern="^(json|html)$"),
    db=Depends(get_database),
):
    """Itemised bill for the diner's own order (JSON, or printable HTML), gated by the tracking token."""
    order = await _load_public_order(db, order_id, token)
    if order.get("order_status") in ("cancelled", "expired"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="No bill is available for a cancelled or expired order")
    service = BillService(db=db, order_repo=OrderRepository(db), cafe_repo=CafeRepository(db))
    try:
        bill = await service.get_or_generate_bill(order["cafe_id"], order_id)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))
    cafe_doc = await CafeRepository(db).get_by_id(order["cafe_id"])
    if format == "html":
        return Response(content=render_bill_html(bill, cafe_doc), media_type="text/html")
    from app.modules.bills import format as bill_format
    from app.modules.cafes.public import cafe_logo

    fmt = bill_format.format_of(cafe_doc)
    unpaid = order.get("payment_status") not in ("paid", "verified", "submitted")
    return {
        "bill_number": bill["bill_number"],
        "cafe_name": bill["cafe_name"],
        "logo_url": cafe_logo(cafe_doc) if fmt["show_logo"] else None,
        "header_text": fmt["header_text"],
        "footer_text": fmt["footer_text"],
        "customer_name": order.get("customer_name") if fmt["show_customer"] else None,
        "upi_link": bill_format.upi_link(cafe_doc or {}, int(bill["total_paise"]), f"Bill {bill['bill_number']}") if unpaid else None,
        "gstin": bill.get("gstin"),
        "table_number": bill.get("table_number"),
        "created_at": bill["created_at"],
        "items": [
            {"name": i["name"], "quantity": i["quantity"], "unit_price": round(i["unit_price_paise"] / 100, 2),
             "line_total": round(i["line_total_paise"] / 100, 2)}
            for i in bill.get("items", [])
        ],
        "subtotal": round(bill["subtotal_paise"] / 100, 2),
        "discount": round(bill.get("discount_paise", 0) / 100, 2),
        "tax": round(bill["tax_breakdown"]["total_tax_paise"] / 100, 2),
        "total": round(bill["total_paise"] / 100, 2),
        "payment_status": order.get("payment_status"),
    }



async def _next_token(db, cafe_id: str) -> int:
    """Today's next parcel token (shared with the counter's parcel and phone orders)."""
    from app.modules.pos.service import next_token
    from app.timeutil import utcnow

    return await next_token(db, cafe_id, utcnow())
