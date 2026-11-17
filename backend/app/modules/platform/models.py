from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, field_validator


class PlanResponse(BaseModel):
    id: str
    key: str
    name: str
    badge: str = ""
    tagline: str = ""
    features: List[str] = Field(default_factory=list)
    price_monthly: float = 0.0
    price_monthly_paise: int = 0
    commission_rate: float = 5.0
    max_tables: int = 8
    status: str = "active"
    cafes_count: int = 0
    entitlements: Dict[str, Any] = Field(default_factory=dict)


class PlanUpdate(BaseModel):
    price_monthly: Optional[float] = Field(default=None, ge=0, le=10_000_000)
    commission_rate: Optional[float] = Field(default=None, ge=0, le=100)
    max_tables: Optional[int] = Field(default=None, ge=1, le=1000)
    name: Optional[str] = Field(default=None, min_length=2, max_length=60)
    badge: Optional[str] = Field(default=None, max_length=40)
    tagline: Optional[str] = Field(default=None, max_length=160)
    features: Optional[List[str]] = Field(default=None, max_length=20)
    status: Optional[str] = Field(default=None, pattern="^(active|inactive)$")
    entitlements: Optional[Dict[str, Any]] = None  # see platform/entitlements.py FEATURES


class PlatformSettings(BaseModel):
    platform_name: str = "HelloTable"
    default_commission_rate: float = Field(default=5.0, ge=0, le=100)
    platform_fee_paise: int = Field(default=0, ge=0, le=1_000_000)
    gst_percentage: float = Field(default=5.0, ge=0, le=100)
    auto_expire_unpaid_mins: int = Field(default=20, ge=1, le=1440)
    ai_waiter_enabled: bool = True
    ai_upsell_enabled: bool = True
    emergency_pause_orders: bool = False
    require_admin_2fa: bool = False
    diner_online_payments: bool = True
    money_model: str = "subscription"
    alert_webhook_url: str = ""
    stuck_order_minutes: int = 15
    payment_verify_minutes: int = 10
    ai_daily_call_limit: int = 0
    ai_monthly_budget_inr: float = 0.0
    ai_price_input_per_m_inr: float = 26.0
    ai_price_output_per_m_inr: float = 210.0
    privacy_mask_for_admins: bool = True
    privacy_request_sla_days: int = 30
    privacy_contact_email: str = ""
    privacy_officer_name: str = ""
    retention_enabled: bool = False
    retention_personal_months: int = 24
    retention_inactive_customer_months: int = 24
    retention_ai_chat_days: int = 180
    billing_trial_days: int = Field(default=14, ge=0, le=90)
    billing_trial_plan: str = "pro"
    billing_auto_trial: bool = True
    billing_grace_days: int = Field(default=3, ge=0, le=30)
    billing_unpaid_action: str = "downgrade"
    billing_gst_rate: float = Field(default=18.0, ge=0, le=28)
    billing_sac_code: str = "998314"
    billing_invoice_prefix: str = "HT"
    billing_legal_name: str = ""
    billing_gstin: str = ""
    billing_address: str = ""
    billing_state_code: str = ""
    billing_support_email: str = ""


class PlatformSettingsUpdate(BaseModel):
    platform_name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    default_commission_rate: Optional[float] = Field(default=None, ge=0, le=100)
    platform_fee_paise: Optional[int] = Field(default=None, ge=0, le=1_000_000)
    gst_percentage: Optional[float] = Field(default=None, ge=0, le=100)
    auto_expire_unpaid_mins: Optional[int] = Field(default=None, ge=1, le=1440)
    ai_waiter_enabled: Optional[bool] = None
    ai_upsell_enabled: Optional[bool] = None
    emergency_pause_orders: Optional[bool] = None
    require_admin_2fa: Optional[bool] = None
    diner_online_payments: Optional[bool] = None
    billing_trial_days: Optional[int] = Field(default=None, ge=0, le=90)
    billing_trial_plan: Optional[str] = Field(default=None, min_length=1, max_length=40)
    billing_auto_trial: Optional[bool] = None
    billing_grace_days: Optional[int] = Field(default=None, ge=0, le=30)
    billing_unpaid_action: Optional[str] = Field(default=None, pattern="^(downgrade|pause)$")
    billing_gst_rate: Optional[float] = Field(default=None, ge=0, le=28)
    billing_sac_code: Optional[str] = Field(default=None, pattern=r"^\d{4,8}$")
    billing_invoice_prefix: Optional[str] = Field(default=None, pattern=r"^[A-Za-z0-9-]{1,6}$")
    billing_legal_name: Optional[str] = Field(default=None, max_length=120)
    billing_gstin: Optional[str] = Field(default=None, max_length=15)
    billing_address: Optional[str] = Field(default=None, max_length=300)
    billing_state_code: Optional[str] = Field(default=None, max_length=2)
    billing_support_email: Optional[str] = Field(default=None, max_length=254)


class SettlementStatus(str, Enum):
    PENDING = "pending"
    SETTLED = "settled"


class SettlementResponse(BaseModel):
    id: str
    cafe_id: str
    cafe_name: str
    period: str
    cycle_period: str
    orders_count: int = 0
    gross_paise: int = 0
    commission_rate: float = 0.0
    commission_paise: int = 0
    gateway_fee_paise: int = 0
    net_payable_paise: int = 0
    status: SettlementStatus = SettlementStatus.PENDING
    utr: Optional[str] = None
    settled_at: Optional[datetime] = None
    settled_by: Optional[str] = None
    payout_date: Optional[str] = None
    payout_method: str = "manual"  # razorpay_route: moved by Razorpay; manual: paid by hand with a UTR
    transfers_processed: int = 0
    transfers_failed: int = 0


class SettleRequest(BaseModel):
    utr: str = Field(min_length=6, max_length=30)

    @field_validator("utr")
    @classmethod
    def utr_alphanumeric(cls, v: str) -> str:
        cleaned = v.strip().upper()
        if not cleaned.isalnum():
            raise ValueError("UTR must contain only letters and digits")
        return cleaned


class SettlementGenerateRequest(BaseModel):
    period: Optional[str] = Field(default=None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$")


class AddonCreate(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    category: str = Field(default="General", min_length=1, max_length=60)
    price: float = Field(ge=0, le=100000)
    is_veg: bool = True


class AddonUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    category: Optional[str] = Field(default=None, min_length=1, max_length=60)
    price: Optional[float] = Field(default=None, ge=0, le=100000)
    is_veg: Optional[bool] = None
    in_stock: Optional[bool] = None


class AddonResponse(BaseModel):
    id: str
    name: str
    category: str
    price: float
    price_paise: int
    is_veg: bool = True
    in_stock: bool = True


class PlatformCategoryCreate(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    icon: str = Field(default="🍽️", max_length=8)


class PlatformCategoryResponse(BaseModel):
    id: str
    name: str
    icon: str = "🍽️"
    itemCount: int = 0
    status: str = "active"


class AiLogResponse(BaseModel):
    id: str
    cafe_id: str
    cafe_name: str = ""
    table_number: str = ""
    timestamp: datetime
    customer_query: str = ""
    ai_response: str = ""
    items_recommended: List[str] = Field(default_factory=list)
    converted_to_order: bool = False
    order_id: Optional[str] = None
    order_value_paise: int = 0
    latency_ms: int = 0


class AiSummaryResponse(BaseModel):
    chats: int = 0
    converted: int = 0
    conversion_pct: float = 0.0
    order_value_paise: int = 0
    avg_latency_ms: int = 0
