from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
import re
import secrets
import uuid
from bson import ObjectId
from pymongo.errors import DuplicateKeyError
from app.modules.cafes.models import PaymentMode
from app.modules.cafes.repository import CafeRepository
from app.modules.cart.models import Cart
from app.modules.cart.repository import CartRepository
from app.modules.menu.repository import MenuRepository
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
from app.logging import logger

UTR_PATTERN = re.compile(r"^[A-Za-z0-9]{6,22}$")


class OrderingUnavailableError(ValueError):
    """Raised when the platform or the cafe is not accepting new orders (maps to HTTP 503)."""


def make_order_no(order_id: Any) -> str:
    return f"ORD-{str(order_id)[-6:].upper()}"


def normalize_utr(utr: Optional[str]) -> Optional[str]:
    if utr is None or not utr.strip():
        return None
    cleaned = utr.strip().upper()
    if not UTR_PATTERN.match(cleaned):
        raise ValueError("UTR must be 6 to 22 letters or digits")
    return cleaned


def compute_totals(cafe: Optional[Dict[str, Any]], subtotal: int, discount: int = 0) -> Dict[str, int]:
    tax_config = (cafe or {}).get("tax_config", {}) or {}
    taxable = max(0, subtotal - discount)
    tax = int((taxable * tax_config.get("gst_rate_percent", 5.0)) / 100) if tax_config.get("gst_enabled") else 0
    service_rate = tax_config.get("service_charge_percent", 0) or 0
    service = int((taxable * service_rate) / 100) if service_rate > 0 else 0
    return {"tax_paise": tax, "service_charge_paise": service, "total_paise": taxable + tax + service}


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
        if cafe is not None and not cafe.get("is_accepting_orders", True):
            raise OrderingUnavailableError("This restaurant is not accepting orders right now.")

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

        # 2. Fetch cart
        cart_data = await self.cart_repo.get_cart(cafe_id, session_id)
        if not cart_data or not cart_data.get("items"):
            raise ValueError("Cart is empty. Please add items before placing an order.")

        cart = Cart(**cart_data)

        # 3. Authoritative verification of every item price and availability against MongoDB
        item_snapshots: List[OrderItemSnapshot] = []
        authoritative_subtotal = 0

        for cart_item in cart.items:
            db_item = await self.menu_repo.get_item(cafe_id, cart_item.item_id)
            if not db_item:
                raise ValueError(f"Item '{cart_item.name}' is no longer available.")
            if not db_item.get("is_available", True):
                raise ValueError(f"'{db_item['name']}' has just sold out. Please remove it from your cart.")

            add_ons_price = sum(a.price_paise for a in cart_item.selected_add_ons)
            authoritative_unit_price = db_item["price_paise"] + add_ons_price
            authoritative_line_total = authoritative_unit_price * cart_item.quantity
            authoritative_subtotal += authoritative_line_total

            item_snapshots.append(
                OrderItemSnapshot(
                    item_id=cart_item.item_id,
                    name=db_item["name"],
                    quantity=cart_item.quantity,
                    unit_price_paise=authoritative_unit_price,
                    selected_add_ons=[a.model_dump() for a in cart_item.selected_add_ons],
                    special_instructions=cart_item.special_instructions,
                    line_total_paise=authoritative_line_total,
                )
            )

        # 4. Payment mode decides whether the kitchen waits for payment
        payment_mode = cafe.get("payment_mode", PaymentMode.PAY_NOW.value) if cafe else PaymentMode.PAY_NOW.value
        if payment_mode == PaymentMode.PAY_NOW.value:
            initial_order_status = OrderStatus.AWAITING_PAYMENT
            payment_method = PaymentMethod.MANUAL_UPI.value
        else:
            initial_order_status = OrderStatus.NEW
            payment_method = None

        # 5. Taxes and final total
        discount = cart.discount_paise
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

        try:
            await self.order_repo.insert_one(cafe_id, order_doc)
        except DuplicateKeyError:
            existing = await self.order_repo.get_by_idempotency_key(cafe_id, idempotency_key or "")
            if existing:
                return existing
            raise
        order_doc["_id"] = str(order_id)

        # 6. Clear session cart
        await self.cart_repo.clear_cart(cafe_id, session_id)

        return order_doc

    async def transition_order(
        self,
        cafe_id: str,
        order_id: str,
        to_status: OrderStatus,
        actor_type: str,
        actor_id: Optional[str] = None,
        actor_name: Optional[str] = None,
        notes: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Validates allowed order transitions and executes atomic compare-and-set.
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
    ) -> Dict[str, Any]:
        updated = await self.order_repo.verify_payment(
            cafe_id=cafe_id,
            order_id=order_id,
            is_approved=is_approved,
            verified_by=staff_user_id,
            rejection_reason=rejection_reason,
        )
        if not updated:
            raise ValueError("Payment cannot be verified (order not in submitted state or already processed)")
        return updated
