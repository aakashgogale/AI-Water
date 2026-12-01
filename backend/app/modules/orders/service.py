from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
import re
import secrets
import uuid
from bson import ObjectId
from pymongo.errors import DuplicateKeyError
from app.modules.cafes.repository import CafeRepository
from app.modules.cart.models import Cart
from app.modules.cart.pricing import orderable_problem, price_line
from app.modules.cart.repository import CartRepository
from app.modules.menu.deals import deal_discount
from app.modules.cafes.hours import ordering_state, unorderable_sections
from app.modules.menu.combos import combo_problem, combos_active, is_combo, load_components
from app.modules.menu.stock import check_stock, give_back, reserve_stock
from app.modules.menu.repository import DealRepository, MenuRepository
from app.modules.orders.totals import compute_totals  # noqa: F401  (re-exported for older imports)
from app.modules.orders.models import (
    OrderItemSnapshot,
    OrderStatus,
    PaymentAttempt,
    PaymentMethod,
    PaymentStatus,
    StatusHistoryEntry,
)
from app.modules.orders.repository import OrderRepository
from app.modules.platform.service import ordering_paused
from app.modules.realtime import outbox
from app.logging import logger

UTR_PATTERN = re.compile(r"^[A-Za-z0-9]{6,22}$")


class OrderingUnavailableError(ValueError):
    """Raised when the platform or the cafe is not accepting new orders (maps to HTTP 503)."""


def make_order_no(order_id: Any) -> str:
    return f"ORD-{str(order_id)[-6:].upper()}"


def note_preview(order: Dict[str, Any], limit: int = 80) -> Optional[str]:
    """
    The guest's note for alerts and push notifications ("Less spicy, no onion"), shortened; when only dishes
    carry notes, how many. None when there is nothing to tell the kitchen.
    """
    note = " ".join(str(order.get("special_instructions") or "").split())
    if note:
        return note if len(note) <= limit else note[: limit - 1].rstrip() + "…"
    with_notes = sum(1 for i in order.get("items") or [] if str(i.get("special_instructions") or "").strip())
    if with_notes:
        return f"Notes on {with_notes} dish{'es' if with_notes > 1 else ''}"
    return None


def created_event_data(order: Dict[str, Any]) -> Dict[str, Any]:
    """The `order.created` payload for an order placed from a table QR session (what panels and the printer hear)."""
    return {
        "order_id": str(order["_id"]),
        "table_number": order.get("table_number"),
        "total_paise": order.get("total_paise"),
        "order_status": order.get("order_status"),
        "payment_status": order.get("payment_status"),
        "session_id": order.get("session_id"),
        "note": note_preview(order),
    }


def normalize_utr(utr: Optional[str]) -> Optional[str]:
    if utr is None or not utr.strip():
        return None
    cleaned = utr.strip().upper()
    if not UTR_PATTERN.match(cleaned):
        raise ValueError("UTR must be 6 to 22 letters or digits")
    return cleaned


class OrderService:
    def __init__(
        self,
        order_repo: OrderRepository,
        cart_repo: CartRepository,
        menu_repo: MenuRepository,
        cafe_repo: CafeRepository,
    ):
        self.order_repo = order_repo
        self.cart_repo = cart_repo
        self.menu_repo = menu_repo
        self.cafe_repo = cafe_repo

    async def assert_accepting_orders(self, cafe: Optional[Dict[str, Any]]) -> None:
        if await ordering_paused(self.order_repo.db):
            raise OrderingUnavailableError("Ordering is temporarily paused. Please ask the staff for help.")
        if cafe is not None:
            state = ordering_state(cafe)
            if not state["open"]:
                raise OrderingUnavailableError(
                    state["message"] if state["reason"] == "closed" else "This restaurant is not accepting orders right now."
                )

    async def create_order_from_cart(
        self,
        cafe_id: str,
        session_id: str,
        table_id: str,
        table_number: str,
        idempotency_key: Optional[str] = None,
        special_instructions: Optional[str] = None,
        customer_name: Optional[str] = None,
        customer_phone: Optional[str] = None,
        source: str = "qr_customer",
    ) -> Dict[str, Any]:
        # 1. Idempotency check
        if idempotency_key:
            existing = await self.order_repo.get_by_idempotency_key(cafe_id, idempotency_key)
            if existing:
                logger.info(f"Returning existing order {existing['_id']} for idempotency key {idempotency_key}")
                return existing

        cafe = await self.cafe_repo.get_by_id(cafe_id)
        await self.assert_accepting_orders(cafe)

        # 2. Fetch cart (resolve shared group cart if diner is in an active group)
        from app.modules.group_orders.service import find_active_group_for_session

        group = await find_active_group_for_session(self.order_repo.db, cafe_id, session_id)
        if group and group["host_session_id"] != session_id:
            host_name = next(
                (p["name"] for p in group.get("participants") or [] if p["session_id"] == group["host_session_id"]),
                "the host",
            )
            raise PermissionError(f"Only {host_name} (the host) can place the group order.")
        effective_cart_id = group["cart_session_id"] if group else session_id
        cart_data = await self.cart_repo.get_cart(cafe_id, effective_cart_id)
        if not cart_data or not cart_data.get("items"):
            raise ValueError("Cart is empty. Please add items before placing an order.")

        cart = Cart(**cart_data)

        # 3. Every line is priced again from the menu (size and add-ons included); nothing stored on the cart is trusted.
        item_snapshots = [OrderItemSnapshot(**line) for line in await self.price_cart_lines(cafe_id, cart)]
        authoritative_subtotal = sum(s.line_total_paise for s in item_snapshots)

        # 4. Payment mode decides whether the kitchen waits for payment
        from app.modules.money.service import pay_first_active
        from app.modules.platform.service import get_platform_settings

        if cafe and pay_first_active(cafe, await get_platform_settings(self.order_repo.db)):
            initial_order_status = OrderStatus.AWAITING_PAYMENT
            payment_method = PaymentMethod.MANUAL_UPI.value
        else:
            initial_order_status = OrderStatus.NEW
            payment_method = None

        # 5. Discount from the live deal, then taxes and final total
        discount = 0
        if cart.applied_deal_code:
            deal = await DealRepository(self.order_repo.db).get_by_code(cafe_id, cart.applied_deal_code)
            discount = deal_discount(deal, authoritative_subtotal) if deal else 0
        totals = compute_totals(cafe, authoritative_subtotal, discount)

        now = datetime.now(timezone.utc)
        order_id = ObjectId()
        order_doc: Dict[str, Any] = {
            "_id": order_id,
            "order_no": make_order_no(order_id),
            "cafe_id": cafe_id,
            "table_id": table_id,
            "table_number": table_number,
            "session_id": session_id,
            "order_status": initial_order_status.value,
            "payment_status": PaymentStatus.UNPAID.value,
            "payment_method": payment_method,
            "source": source,
            "public_token": secrets.token_urlsafe(18),
            "items": [item.model_dump() for item in item_snapshots],
            "subtotal_paise": authoritative_subtotal,
            "discount_paise": discount,
            "applied_deal_code": cart.applied_deal_code if discount else None,
            "tax_paise": totals["tax_paise"],
            "service_charge_paise": totals["service_charge_paise"],
            "total_paise": totals["total_paise"],
            "special_instructions": special_instructions,
            "customer_name": customer_name,
            "customer_phone": customer_phone,
            "staff_called": False,
            "payments": [],
            "status_history": [
                StatusHistoryEntry(
                    status=f"order:{initial_order_status.value}",
                    actor_type="customer",
                    notes="Order placed by customer",
                    timestamp=now,
                ).model_dump()
            ],
            "created_at": now,
            "updated_at": now,
        }
        # Only store the key when present: the unique index is partial on string values.
        if idempotency_key:
            order_doc["idempotency_key"] = idempotency_key
        if group:
            order_doc["group_order"] = {
                "group_id": group["group_id"],
                "code": group["code"],
                "participant_count": len(group.get("participants") or []),
                "participants": [p["name"] for p in group.get("participants") or []],
            }

        # The kitchen hears about the order from this entry, saved in the same write as the order (see outbox.py).
        entry = outbox.new_entry("order.created", created_event_data(order_doc))
        if entry:
            order_doc["outbox"] = [entry]

        order_doc["stock_lines"] = await reserve_stock(self.order_repo.db, cafe_id, order_doc["items"])
        try:
            await self.order_repo.insert_one(cafe_id, order_doc)
        except DuplicateKeyError:
            await give_back(self.order_repo.db, cafe_id, order_doc["stock_lines"])
            existing = await self.order_repo.get_by_idempotency_key(cafe_id, idempotency_key or "")
            if existing:
                return existing
            raise
        except Exception:
            await give_back(self.order_repo.db, cafe_id, order_doc["stock_lines"])
            raise
        order_doc["_id"] = str(order_id)

        # 6. Clear session/group cart
        await self.cart_repo.clear_cart(cafe_id, effective_cart_id)

        return order_doc

    async def price_cart_lines(self, cafe_id: str, cart: Cart) -> List[Dict[str, Any]]:
        """Order line snapshots for a cart, priced from the live menu. Raises ValueError naming the first problem."""
        db = self.menu_repo.db
        hidden = await unorderable_sections(db, cafe_id)
        docs = {c.item_id: await self.menu_repo.get_item(cafe_id, c.item_id) for c in cart.items}
        components = await load_components(db, cafe_id, docs.values())
        combos_on = await combos_active(db, cafe_id) if any(is_combo(d) for d in docs.values()) else True
        lines: List[Dict[str, Any]] = []
        for cart_item in cart.items:
            db_item = docs.get(cart_item.item_id)
            problem = orderable_problem(db_item, hidden) or combo_problem(db_item, components, combos_on)
            if problem:
                raise ValueError(f"{problem} Please remove it from your cart.")
            priced = price_line(
                db_item, cart_item.variant_id, [a.id for a in cart_item.selected_add_ons],
                [p.model_dump() for p in cart_item.combo_picks], components,
            )
            lines.append({
                "item_id": cart_item.item_id,
                "name": priced.name,
                "variant_id": priced.variant_id,
                "variant_name": priced.variant_name,
                "quantity": cart_item.quantity,
                "unit_price_paise": priced.unit_price_paise,
                "selected_add_ons": priced.add_ons,
                **({"combo_picks": priced.combo_picks, "combo_parts": priced.combo_parts} if priced.combo_parts else {}),
                "special_instructions": cart_item.special_instructions,
                "line_total_paise": priced.unit_price_paise * cart_item.quantity,
                "source": cart_item.source if cart_item.source == "suggestion" else None,
                **({"added_by_name": cart_item.added_by_name} if cart_item.added_by_name else {}),
            })
        await check_stock(self.menu_repo.db, cafe_id, lines)
        return lines

    async def transition_order(
        self,
        cafe_id: str,
        order_id: str,
        to_status: OrderStatus,
        actor_type: str,
        actor_id: Optional[str] = None,
        actor_name: Optional[str] = None,
        notes: Optional[str] = None,
        outbox_entry: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Validates allowed order transitions and executes atomic compare-and-set. `outbox_entry` (the event that
        announces the change) is saved in the same write.
        """
        allowed_transitions: Dict[OrderStatus, List[OrderStatus]] = {
            OrderStatus.AWAITING_PAYMENT: [OrderStatus.NEW, OrderStatus.CANCELLED, OrderStatus.EXPIRED],
            OrderStatus.NEW: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
            OrderStatus.PREPARING: [OrderStatus.READY, OrderStatus.CANCELLED],
            OrderStatus.READY: [OrderStatus.SERVED, OrderStatus.CANCELLED],
            OrderStatus.SERVED: [OrderStatus.COMPLETED],
            OrderStatus.CANCELLED: [],
            OrderStatus.EXPIRED: [],
            OrderStatus.COMPLETED: [],
        }

        valid_from = [src for src, targets in allowed_transitions.items() if to_status in targets]
        if not valid_from:
            raise ValueError(f"No valid state transition leads to '{to_status.value}'")

        updated = await self.order_repo.atomic_transition_order(
            cafe_id=cafe_id,
            order_id=order_id,
            allowed_from_statuses=valid_from,
            to_status=to_status,
            actor_type=actor_type,
            actor_id=actor_id,
            actor_name=actor_name,
            notes=notes,
            outbox_entry=outbox_entry,
        )

        if not updated:
            current = await self.order_repo.get_by_id(cafe_id, order_id)
            if not current:
                raise ValueError("Order not found")
            raise ValueError(
                f"Cannot transition order from '{current.get('order_status')}' to '{to_status.value}'"
            )

        return updated

    async def submit_manual_payment(
        self,
        cafe_id: str,
        order_id: str,
        utr: Optional[str] = None,
        screenshot_url: Optional[str] = None,
        screenshot_key: Optional[str] = None,
    ) -> Dict[str, Any]:
        order = await self.order_repo.get_by_id(cafe_id, order_id)
        if not order:
            raise ValueError("Order not found")

        attempt = PaymentAttempt(
            attempt_id=str(uuid.uuid4())[:8],
            method=PaymentMethod.MANUAL_UPI,
            amount_paise=order["total_paise"],
            utr=normalize_utr(utr),
            screenshot_url=screenshot_url,
            screenshot_key=screenshot_key,
        )

        try:
            updated = await self.order_repo.record_payment_submission(cafe_id, order_id, attempt.model_dump())
        except DuplicateKeyError:
            raise ValueError("This UTR has already been used for another order")
        if not updated:
            raise ValueError("Order is not in an unpaid or rejected state for payment submission")
        return updated

    async def verify_payment(
        self,
        cafe_id: str,
        order_id: str,
        is_approved: bool,
        staff_user_id: str,
        rejection_reason: Optional[str] = None,
        outbox_entry: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        updated = await self.order_repo.verify_payment(
            cafe_id=cafe_id,
            order_id=order_id,
            is_approved=is_approved,
            verified_by=staff_user_id,
            rejection_reason=rejection_reason,
            outbox_entry=outbox_entry,
        )
        if not updated:
            raise ValueError("Payment cannot be verified (order not in submitted state or already processed)")
        return updated
