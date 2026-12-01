from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class OrderStatus(str, Enum):
    AWAITING_PAYMENT = "awaiting_payment"
    NEW = "new"
    PREPARING = "preparing"
    READY = "ready"
    SERVED = "served"
    COMPLETED = "completed"
    CANCELLED = "cancelled"
    EXPIRED = "expired"


class PaymentStatus(str, Enum):
    UNPAID = "unpaid"
    SUBMITTED = "submitted"
    VERIFIED = "verified"
    REJECTED = "rejected"
    BILL_REQUESTED = "bill_requested"
    PAID = "paid"


class PaymentMethod(str, Enum):
    MANUAL_UPI = "manual_upi"
    CASH = "cash"
    CARD = "card"
    ONLINE = "online"  # paid through the platform's Razorpay (commission model)


class PaymentAttempt(BaseModel):
    attempt_id: str
    method: PaymentMethod = PaymentMethod.MANUAL_UPI
    amount_paise: int
    utr: Optional[str] = None
    screenshot_url: Optional[str] = None
    # The diner's payment screenshot, stored privately by the server (never a link the diner typed).
    # Staff open it through GET /v1/orders/{id}/payments/{attempt_id}/screenshot, which signs a short-lived link.
    screenshot_key: Optional[str] = None
    submitted_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    verified_by: Optional[str] = None
    verified_at: Optional[datetime] = None
    rejection_reason: Optional[str] = None


class OrderItemSnapshot(BaseModel):
    item_id: str
    name: str
    variant_id: Optional[str] = None
    variant_name: Optional[str] = None
    quantity: int = Field(ge=1)
    unit_price_paise: int = Field(ge=0)
    selected_add_ons: List[Dict[str, Any]] = Field(default_factory=list)
    # A combo: the guest's choices and every dish inside it ([{item_id, name, quantity, group_name...}]).
    combo_picks: List[Dict[str, Any]] = Field(default_factory=list)
    combo_parts: List[Dict[str, Any]] = Field(default_factory=list)
    special_instructions: Optional[str] = None
    line_total_paise: int = Field(ge=0)
    added_by_name: Optional[str] = None


class StatusHistoryEntry(BaseModel):
    status: str  # order_status or payment_status transition
    actor_type: str  # customer, staff, system, sweeper
    actor_id: Optional[str] = None
    actor_name: Optional[str] = None
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    notes: Optional[str] = None


class OrderBase(BaseModel):
    cafe_id: str
    table_id: str
    table_number: str
    session_id: str
    order_status: OrderStatus
    payment_status: PaymentStatus
    items: List[OrderItemSnapshot]
    subtotal_paise: int
    discount_paise: int = 0
    tax_paise: int = 0
    service_charge_paise: int = 0
    total_paise: int
    special_instructions: Optional[str] = None
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    staff_called: bool = False
    idempotency_key: Optional[str] = None
    order_no: Optional[str] = None
    payment_method: Optional[str] = None
    source: Optional[str] = None
    # Staff-entered orders (POS): "dine_in" | "takeaway" | "phone"; QR orders leave it empty (= dine-in).
    order_type: Optional[str] = None
    token_no: Optional[int] = None  # daily running number for parcel and phone orders ("Parcel #7")
    pickup_time: Optional[str] = None
    created_by: Optional[str] = None
    group_order: Optional[Dict[str, Any]] = None


class OrderCreate(BaseModel):
    idempotency_key: Optional[str] = Field(default=None, max_length=100)
    special_instructions: Optional[str] = Field(default=None, max_length=300)
    customer_name: Optional[str] = Field(default=None, max_length=80)
    customer_phone: Optional[str] = Field(default=None, max_length=20)


class OrderResponse(OrderBase):
    id: str
    payments: List[PaymentAttempt] = Field(default_factory=list)
    status_history: List[StatusHistoryEntry] = Field(default_factory=list)
    # Portions taken off because the kitchen couldn't make them, and the money returned for them.
    unavailable_items: List[Dict[str, Any]] = Field(default_factory=list)
    # A discount staff gave on the bill (7.4): {kind, value, paise, reason, by, at}; it is part of discount_paise.
    manual_discount: Optional[Dict[str, Any]] = None
    refunds: List[Dict[str, Any]] = Field(default_factory=list)
    # Paid online after the order had expired or been cancelled; the money is refunded automatically.
    paid_after_close: bool = False
    created_at: datetime
    updated_at: datetime


class PaymentSubmissionRequest(BaseModel):
    utr: Optional[str] = Field(default=None, description="UPI Transaction Reference (last 6-12 digits)")
    screenshot_url: Optional[str] = Field(default=None, max_length=500)


class PaymentVerificationRequest(BaseModel):
    action: str = Field(pattern="^(approve|reject)$", description="'approve' or 'reject'")
    rejection_reason: Optional[str] = Field(default=None, max_length=200)


class OrderTransitionRequest(BaseModel):
    to_status: OrderStatus
    notes: Optional[str] = Field(default=None, max_length=300)
