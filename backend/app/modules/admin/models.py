from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, EmailStr, Field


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
    name: str = Field(..., description="Cafe business name")
    owner_name: str = Field(..., description="Full name of cafe owner")
    owner_email: EmailStr = Field(..., description="Owner login email")
    owner_password: str = Field(..., min_length=6, description="Owner initial password")
    owner_phone: Optional[str] = Field(default=None, description="Owner phone number")
    address: Optional[str] = Field(default=None, description="Cafe physical address")
    city: Optional[str] = Field(default=None, description="City")
    plan: str = Field(default="free", description="Subscription plan: free, pro, enterprise")
    tables_count: int = Field(default=8, ge=1, le=200, description="Initial default tables to generate")
    commission_rate: float = Field(default=5.0, ge=0.0, le=100.0, description="Platform commission percentage")
    fssai_no: Optional[str] = Field(default=None, description="FSSAI food license number")
    gstin: Optional[str] = Field(default=None, description="GSTIN tax number")


class AdminCafeResponse(BaseModel):
    id: str
    name: str
    slug: str
    business_type: Optional[str] = "restaurant"
    cuisine: Optional[str] = "Multi-Cuisine"
    tagline: Optional[str] = None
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
    bank_name: Optional[str] = None
    opening_time: Optional[str] = None
    closing_time: Optional[str] = None
    tables_count: int = 0
    total_orders: int = 0
    total_revenue_paise: int = 0
    total_gmv: float = 0.0
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class AdminCafeUpdate(BaseModel):
    plan: Optional[str] = None
    commission_rate: Optional[float] = None
    platform_is_active: Optional[bool] = None
    status: Optional[CafeStatus] = None


class AdminOrderSummary(BaseModel):
    id: str
    cafe_id: str
    cafe_name: Optional[str] = None
    table_number: str
    order_status: str
    payment_status: str
    total_paise: int
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    created_at: datetime


class DashboardOverview(BaseModel):
    total_cafes: int
    active_cafes: int
    pending_approvals: int
    total_orders_today: int
    total_revenue_today_paise: int
    total_orders_all_time: int
    total_revenue_all_time_paise: int
    platform_commission_paise: int


class ReportSummary(BaseModel):
    date_from: Optional[datetime] = None
    date_to: Optional[datetime] = None
    cafe_id: Optional[str] = None
    total_orders: int = 0
    completed_orders: int = 0
    cancelled_orders: int = 0
    total_revenue_paise: int = 0
    average_order_value_paise: int = 0
    top_items: List[Dict[str, Any]] = Field(default_factory=list)
    orders_by_day: List[Dict[str, Any]] = Field(default_factory=list)


class StaffCallCreate(BaseModel):
    table_number: str = Field(..., description="Table number initiating the call")
    reason: str = Field(default="Need Assistance", description="Reason for staff call")
    session_id: str = Field(..., description="Customer session ID")


class StaffCallResponse(BaseModel):
    id: str
    cafe_id: str
    table_number: str
    reason: str
    status: StaffCallStatus = StaffCallStatus.OPEN
    session_id: str
    created_at: datetime
    resolved_at: Optional[datetime] = None
    resolved_by: Optional[str] = None


class UploadedFileResponse(BaseModel):
    url: str
    key: str
    content_type: str
    size_bytes: int


class AdminMarkPaidRequest(BaseModel):
    method: str = Field(default="manual_upi", description="Payment method used: manual_upi, cash, card")


class AdminTableUpdate(BaseModel):
    name: Optional[str] = None
    capacity: Optional[int] = None
    is_active: Optional[bool] = None


class AdminCategoryUpdate(BaseModel):
    name: Optional[str] = None
    sort_order: Optional[int] = None
    is_active: Optional[bool] = None
