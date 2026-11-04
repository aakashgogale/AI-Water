from datetime import datetime
from enum import Enum
from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator


class PaymentMode(str, Enum):
    PAY_NOW = "pay_now"
    PAY_AFTER = "pay_after"


class UpsellLevel(str, Enum):
    OFF = "off"
    LIGHT = "light"
    NORMAL = "normal"
    AGGRESSIVE = "aggressive"


class TaxConfig(BaseModel):
    gst_enabled: bool = False
    gst_rate_percent: float = 5.0  # Common for Indian restaurants/cafes
    service_charge_percent: float = 0.0
    is_composition_scheme: bool = False
    gstin: Optional[str] = None


StorefrontTheme = Literal["amber", "emerald", "rose", "indigo", "violet", "zinc"]


class StorefrontConfig(BaseModel):
    """How the diner web page looks for this restaurant. Everything is optional; empty means the default look."""
    theme_color: StorefrontTheme = "amber"
    logo_url: Optional[str] = Field(default=None, max_length=500)
    cover_image_url: Optional[str] = Field(default=None, max_length=500)
    # Where tapping the cover banner goes: a web link or a page of the diner app ("/user/menu").
    banner_link: Optional[str] = Field(default=None, max_length=500)
    welcome_message: Optional[str] = Field(default=None, max_length=160)
    announcement: Optional[str] = Field(default=None, max_length=140)
    wifi_name: Optional[str] = Field(default=None, max_length=64)
    wifi_password: Optional[str] = Field(default=None, max_length=64)
    show_specials: bool = True
    show_categories: bool = True

    @field_validator("banner_link")
    @classmethod
    def _safe_banner_link(cls, value: Optional[str]) -> Optional[str]:
        value = (value or "").strip()
        if not value:
            return None
        if value.lower().startswith(("https://", "http://")) or (value.startswith("/") and not value.startswith("//")):
            return value
        raise ValueError("Banner link must start with https:// or be a page of the menu such as /user/menu")


class CafeBase(BaseModel):
    name: str
    slug: str
    business_type: str = "restaurant"
    cuisine: Optional[str] = "Multi-Cuisine"
    tagline: Optional[str] = None
    owner_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = "Bengaluru"
    address: Optional[str] = None
    pincode: Optional[str] = None
    fssai_no: Optional[str] = None
    gstin: Optional[str] = None
    upi_id: str = "cafe@upi"
    bank_name: Optional[str] = None
    account_number: Optional[str] = None
    ifsc_code: Optional[str] = None
    payment_mode: PaymentMode = PaymentMode.PAY_NOW
    upsell_level: UpsellLevel = UpsellLevel.NORMAL
    tax_config: TaxConfig = Field(default_factory=TaxConfig)
    auto_expire_unpaid_minutes: int = 15
    start_kitchen_before_payment: bool = False  # [Open] configurable setting
    currency: str = "INR"
    plan: Optional[str] = "free"
    tables_count: Optional[int] = 8
    opening_time: Optional[str] = "10:00 AM"
    closing_time: Optional[str] = "11:00 PM"
    status: Optional[str] = "approved"
    platform_is_active: Optional[bool] = True
    is_accepting_orders: bool = True
    storefront: StorefrontConfig = Field(default_factory=StorefrontConfig)


class CafeCreate(CafeBase):
    pass


UPI_ID_PATTERN = r"^[A-Za-z0-9._\-]{2,64}@[A-Za-z][A-Za-z0-9]{1,30}$"


class CafeUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    tagline: Optional[str] = Field(default=None, max_length=160)
    cuisine: Optional[str] = Field(default=None, max_length=120)
    upi_id: Optional[str] = Field(default=None, pattern=UPI_ID_PATTERN)
    payment_mode: Optional[PaymentMode] = None
    upsell_level: Optional[UpsellLevel] = None
    tax_config: Optional[TaxConfig] = None
    auto_expire_unpaid_minutes: Optional[int] = Field(default=None, ge=1, le=1440)
    start_kitchen_before_payment: Optional[bool] = None
    is_accepting_orders: Optional[bool] = None
    phone: Optional[str] = Field(default=None, max_length=20)
    address: Optional[str] = Field(default=None, max_length=300)
    city: Optional[str] = Field(default=None, max_length=80)
    pincode: Optional[str] = Field(default=None, max_length=10)
    opening_time: Optional[str] = Field(default=None, max_length=20)
    closing_time: Optional[str] = Field(default=None, max_length=20)
    storefront: Optional[StorefrontConfig] = None


class CafeResponse(CafeBase):
    id: str
    cache_version: int = 1
    created_at: datetime
    table_limit: Optional[int] = None
    storefront_updated_at: Optional[datetime] = None  # when the diner-page look was last published


class TableBase(BaseModel):
    number: str = Field(min_length=1, max_length=10)
    name: Optional[str] = Field(default=None, max_length=40)
    capacity: int = Field(default=4, ge=1, le=50)
    is_active: bool = True


class TableCreate(TableBase):
    pass


class TableResponse(TableBase):
    id: str
    cafe_id: str
    qr_token: str
    qr_url: Optional[str] = None
