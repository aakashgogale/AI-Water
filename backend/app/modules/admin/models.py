from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, EmailStr, Field, field_validator

from app.modules.cafes.hours import TimeSlot
from app.modules.cafes.models import UPI_ID_PATTERN


class CafeStatus(str, Enum):
    PENDING = "pending"
    PENDING_APPROVAL = "pending_approval"
    APPROVED = "approved"
    SUSPENDED = "suspended"
    REJECTED = "rejected"


class StaffCallStatus(str, Enum):
    OPEN = "open"
    ACKNOWLEDGED = "acknowledged"
    RESOLVED = "resolved"


class AdminCafeCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120, description="Cafe business name")
    owner_name: str = Field(..., min_length=1, max_length=80, description="Full name of cafe owner")
    owner_email: EmailStr = Field(..., description="Owner login email")
    owner_password: Optional[str] = Field(default=None, min_length=6, max_length=128, description="Initial password; a temporary one is generated when omitted")
    owner_phone: Optional[str] = Field(default=None, max_length=20, description="Owner phone number")
    business_type: str = Field(default="restaurant", max_length=30)
    cuisine: Optional[str] = Field(default="Multi-Cuisine", max_length=120)
    tagline: Optional[str] = Field(default=None, max_length=160)
    address: Optional[str] = Field(default=None, max_length=300, description="Cafe physical address")
    city: Optional[str] = Field(default=None, max_length=80, description="City")
    plan: str = Field(default="free", description="Subscription plan key: free, pro, enterprise")
    tables_count: int = Field(default=0, ge=0, le=200, description="Tables to create now; 0 lets the restaurant set them up in its panel")
    commission_rate: Optional[float] = Field(default=None, ge=0.0, le=100.0, description="Platform commission percentage; defaults from the plan")
    fssai_no: Optional[str] = Field(default=None, max_length=20, description="FSSAI food license number")
    gstin: Optional[str] = Field(default=None, max_length=20, description="GSTIN tax number")
    upi_id: Optional[str] = Field(default=None, max_length=80)
    bank_name: Optional[str] = Field(default=None, max_length=200)
    opening_time: Optional[str] = Field(default=None, max_length=20)
    closing_time: Optional[str] = Field(default=None, max_length=20)


class AdminCafeResponse(BaseModel):
    id: str
    name: str
    slug: str
    business_type: Optional[str] = "restaurant"
    cuisine: Optional[str] = "Multi-Cuisine"
    tagline: Optional[str] = None
    logo_url: Optional[str] = None
    owner_name: Optional[str] = None
    owner_email: Optional[str] = None
    owner_phone: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    plan: str = "free"
    status: CafeStatus = CafeStatus.PENDING
    platform_is_active: bool = True
    commission_rate: float = 5.0
    city: Optional[str] = None
    address: Optional[str] = None
    fssai_no: Optional[str] = None
    gstin: Optional[str] = None
    upi_id: Optional[str] = None
    # pay_now (diners pay before the kitchen starts) or pay_after; pay_first_active says whether pay first
    # actually applies (it needs a real UPI ID or online payments, otherwise orders go straight to the kitchen).
    payment_mode: str = "pay_now"
    pay_first_active: bool = False
    online_payment: Optional[Dict[str, Any]] = None
    bank_name: Optional[str] = None
    opening_time: Optional[str] = None
    closing_time: Optional[str] = None
    tables_count: int = 0
    total_orders: int = 0
    total_revenue_paise: int = 0
    total_gmv: float = 0.0
    rating: Optional[float] = None
    active_tables_now: int = 0
    is_accepting_orders: bool = True
    tables: Optional[List[Dict[str, Any]]] = None
    staff: Optional[List[Dict[str, Any]]] = None
    temporary_password: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class AdminCafeUpdate(BaseModel):
    plan: Optional[str] = Field(default=None, max_length=30)
    commission_rate: Optional[float] = Field(default=None, ge=0, le=100)
    platform_is_active: Optional[bool] = None
    status: Optional[CafeStatus] = None
    payment_mode: Optional[Literal["pay_now", "pay_after"]] = None
    upi_id: Optional[str] = Field(default=None, pattern=UPI_ID_PATTERN)

    @field_validator("upi_id", mode="before")
    @classmethod
    def _trim_upi(cls, value):
        return value.strip() if isinstance(value, str) else value


class AdminOrderSummary(BaseModel):
    id: str
    order_no: str
    cafe_id: str
    cafe_name: Optional[str] = None
    table_number: str
    order_type: Optional[str] = None
    token_no: Optional[int] = None
    pickup_time: Optional[str] = None
    source: Optional[str] = None
    order_status: str
    payment_status: str
    payment_method: Optional[str] = None
    utr_number: Optional[str] = None
    items: List[Dict[str, Any]] = Field(default_factory=list)
    items_summary: str = ""
    subtotal_paise: int = 0
    discount_paise: int = 0
    tax_paise: int = 0
    service_charge_paise: int = 0
    total_paise: int
    payments: List[Dict[str, Any]] = Field(default_factory=list)
    notes: Optional[str] = None
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    created_at: datetime
    updated_at: Optional[datetime] = None


class AdminOrderList(BaseModel):
    orders: List[AdminOrderSummary]
    total: int


class DashboardOverview(BaseModel):
    total_cafes: int
    active_cafes: int
    pending_approvals: int
    total_orders_today: int
    total_revenue_today_paise: int
    total_orders_all_time: int
    total_revenue_all_time_paise: int
    platform_commission_paise: int


class StaffCallCreate(BaseModel):
    table_number: Optional[str] = Field(default=None, max_length=10, description="Ignored for sessions; the session's table is used")
    reason: str = Field(default="Need Assistance", max_length=100, description="Reason for staff call")
    session_id: Optional[str] = Field(default=None, description="Ignored; taken from the signed session")
    notes: Optional[str] = Field(default=None, max_length=300)


class StaffCallResponse(BaseModel):
    id: str
    cafe_id: str
    table_number: str
    reason: str
    note: Optional[str] = None
    status: StaffCallStatus = StaffCallStatus.OPEN
    session_id: str = ""
    created_at: datetime
    acknowledged_at: Optional[datetime] = None
    acknowledged_by: Optional[str] = None
    resolved_at: Optional[datetime] = None
    resolved_by: Optional[str] = None


class UploadedFileResponse(BaseModel):
    url: str
    key: str
    content_type: str
    size_bytes: int


class AdminMarkPaidRequest(BaseModel):
    method: str = Field(default="manual_upi", pattern="^(manual_upi|cash|card)$", description="Payment method used: manual_upi, cash, card")
    utr: Optional[str] = Field(default=None, max_length=30, description="UPI reference, required evidence for manual_upi when known")


class AdminOrderStatusRequest(BaseModel):
    status: str = Field(description="Target order status")
    notes: Optional[str] = Field(default=None, max_length=300)


class AdminTableUpdate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=40)
    capacity: Optional[int] = Field(default=None, ge=1, le=50)
    is_active: Optional[bool] = None


class AdminCategoryUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    sort_order: Optional[int] = None
    is_active: Optional[bool] = None
    image_url: Optional[str] = Field(default=None, max_length=500)
    time_slot: Optional[TimeSlot] = None  # send null to serve the section all day


class AdminCustomerUpdate(BaseModel):
    status: str = Field(pattern="^(active|inactive)$")
