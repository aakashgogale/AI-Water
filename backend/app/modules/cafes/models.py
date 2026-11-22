import re
from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Literal, Optional

from app.modules.cafes.hours import OrderingHours
from pydantic import BaseModel, Field, field_validator, model_validator


class PaymentMode(str, Enum):
    PAY_NOW = "pay_now"
    PAY_AFTER = "pay_after"


class UpiPayWith(str, Enum):
    """How diners pay the restaurant's UPI: the one-tap payment link, or by scanning its QR code."""
    LINK = "link"
    QR = "qr"


class UpsellLevel(str, Enum):
    OFF = "off"
    LIGHT = "light"
    NORMAL = "normal"
    AGGRESSIVE = "aggressive"


class CafeFoodType(str, Enum):
    """What the kitchen serves: decides the veg filter and veg/non-veg marks guests see."""
    BOTH = "both"  # veg and non-veg: guests get Veg Mode and a mark on every dish
    VEG = "veg"  # pure veg: no filter and no marks, one "Pure Veg" badge; non-veg and egg dishes are refused
    NON_VEG = "non_veg"  # a non-veg kitchen: no Veg Mode filter; dishes keep their marks (drinks are veg)


class TaxConfig(BaseModel):
    gst_enabled: bool = False
    gst_rate_percent: float = 5.0  # Common for Indian restaurants/cafes
    service_charge_percent: float = 0.0
    is_composition_scheme: bool = False
    gstin: Optional[str] = None


StorefrontTheme = Literal["amber", "emerald", "rose", "indigo", "violet", "zinc"]


class StorefrontBanner(BaseModel):
    image_url: str = Field(..., max_length=500)
    link: Optional[str] = Field(default=None, max_length=500)

    @field_validator("link")
    @classmethod
    def _safe_link(cls, value: Optional[str]) -> Optional[str]:
        value = (value or "").strip()
        if not value:
            return None
        if value.lower().startswith(("https://", "http://")) or (value.startswith("/") and not value.startswith("//")):
            return value
        raise ValueError("Banner link must start with https:// or be a page of the menu such as /user/menu")


class StorefrontConfig(BaseModel):
    """How the diner web page looks for this restaurant. Everything is optional; empty means the default look."""
    theme_color: StorefrontTheme = "amber"
    logo_url: Optional[str] = Field(default=None, max_length=500)
    cover_image_url: Optional[str] = Field(default=None, max_length=500)
    # Where tapping the cover banner goes: a web link or a page of the diner app ("/user/menu").
    banner_link: Optional[str] = Field(default=None, max_length=500)
    banners: List[StorefrontBanner] = Field(default_factory=list)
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

    @model_validator(mode="after")
    def _sync_banners(self) -> "StorefrontConfig":
        if self.banners:
            if not self.cover_image_url:
                self.cover_image_url = self.banners[0].image_url
            if not self.banner_link and self.banners[0].link:
                self.banner_link = self.banners[0].link
        elif self.cover_image_url:
            self.banners = [StorefrontBanner(image_url=self.cover_image_url, link=self.banner_link)]
        return self


def _https_or_none(value: Optional[str]) -> Optional[str]:
    value = (value or "").strip()
    if not value:
        return None
    if not value.lower().startswith("https://"):
        raise ValueError("Use the full link, starting with https://")
    return value


class FeedbackSettings(BaseModel):
    """Rating asked from guests after their meal, and where happy guests are sent to review the restaurant."""
    enabled: bool = True
    # Ratings at or above this go on to the Google review link; below it stay private and alert the staff.
    google_threshold: int = Field(default=4, ge=4, le=5)
    google_review_url: Optional[str] = Field(default=None, max_length=500)

    @field_validator("google_review_url")
    @classmethod
    def _review_link(cls, value: Optional[str]) -> Optional[str]:
        return _https_or_none(value)


class DailyBriefSettings(BaseModel):
    """The day's summary sent to the owner on WhatsApp."""
    enabled: bool = False
    whatsapp_number: Optional[str] = Field(default=None, max_length=20)
    # IST hour. From noon on the summary covers that day; before noon it covers the day before.
    send_hour: int = Field(default=23, ge=0, le=23)

    @field_validator("whatsapp_number")
    @classmethod
    def _whatsapp_number(cls, value: Optional[str]) -> Optional[str]:
        """Stored as country code + number digits ("919876543210"); a bare 10-digit number is taken as Indian."""
        digits = re.sub(r"\D", "", value or "").lstrip("0")
        if not digits:
            return None
        if len(digits) == 10:
            digits = "91" + digits
        if not 11 <= len(digits) <= 15:
            raise ValueError("Enter a WhatsApp number with country code, for example +91 98765 43210")
        return digits


class CafeBase(BaseModel):
    name: str
    slug: str
    business_type: str = "restaurant"
    cuisine: Optional[str] = "Multi-Cuisine"
    tagline: Optional[str] = None
    # The restaurant's logo (its profile picture): on every plan, shown on the panel, diner pages and bills.
    logo_url: Optional[str] = None
    owner_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = "Bengaluru"
    address: Optional[str] = None
    pincode: Optional[str] = None
    fssai_no: Optional[str] = None
    gstin: Optional[str] = None
    upi_id: str = "cafe@upi"
    # The QR code the restaurant's bank or UPI app gave it. Diners save it and scan it from their UPI app:
    # that works with personal UPI IDs too, which refuse the one-tap payment link.
    upi_qr_url: Optional[str] = None
    # "link": one-tap payment link to the UPI ID (needs a merchant UPI ID). "qr": diners scan the uploaded QR
    # instead, for restaurants with only a personal UPI ID. Falls back to "link" while no QR is uploaded.
    upi_pay_with: UpiPayWith = UpiPayWith.LINK
    bank_name: Optional[str] = None
    account_number: Optional[str] = None
    ifsc_code: Optional[str] = None
    payment_mode: PaymentMode = PaymentMode.PAY_NOW
    upsell_level: UpsellLevel = UpsellLevel.NORMAL
    # Combo meals on this restaurant's menu (when the plan includes them). Off: combos are hidden everywhere.
    combos_enabled: bool = True
    food_type: CafeFoodType = CafeFoodType.BOTH
    tax_config: TaxConfig = Field(default_factory=TaxConfig)
    auto_expire_unpaid_minutes: int = 15
    start_kitchen_before_payment: bool = False  # [Open] configurable setting
    currency: str = "INR"
    plan: Optional[str] = "free"
    tables_count: Optional[int] = 0
    billing: Optional[dict] = None
    plan_info: Optional[dict] = None  # entitlements, usage and upgrade targets (restaurant panel)
    opening_time: Optional[str] = "10:00 AM"
    closing_time: Optional[str] = "11:00 PM"
    status: Optional[str] = "approved"
    platform_is_active: Optional[bool] = True
    is_accepting_orders: bool = True
    ordering_hours: OrderingHours = Field(default_factory=OrderingHours)
    storefront: StorefrontConfig = Field(default_factory=StorefrontConfig)
    feedback_settings: FeedbackSettings = Field(default_factory=FeedbackSettings)
    daily_brief: DailyBriefSettings = Field(default_factory=DailyBriefSettings)


class CafeCreate(CafeBase):
    pass


UPI_ID_PATTERN = r"^[A-Za-z0-9._\-]{2,64}@[A-Za-z][A-Za-z0-9]{1,30}$"


def _image_url_or_none(value: Optional[str]) -> Optional[str]:
    """An uploaded image: a full https:// link (cloud storage) or one of this server's /uploads/ files."""
    value = (value or "").strip()
    if not value:
        return None
    if value.lower().startswith("https://") or value.startswith("/uploads/"):
        return value
    raise ValueError("Upload the image again (it must be an uploaded image).")


class CafeUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    tagline: Optional[str] = Field(default=None, max_length=160)
    logo_url: Optional[str] = Field(default=None, max_length=500)
    cuisine: Optional[str] = Field(default=None, max_length=120)
    upi_id: Optional[str] = Field(default=None, pattern=UPI_ID_PATTERN)
    upi_qr_url: Optional[str] = Field(default=None, max_length=500)
    upi_pay_with: Optional[UpiPayWith] = None
    payment_mode: Optional[PaymentMode] = None
    upsell_level: Optional[UpsellLevel] = None
    combos_enabled: Optional[bool] = None
    food_type: Optional[CafeFoodType] = None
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
    ordering_hours: Optional[OrderingHours] = None
    storefront: Optional[StorefrontConfig] = None
    feedback_settings: Optional[FeedbackSettings] = None
    daily_brief: Optional[DailyBriefSettings] = None

    @field_validator("logo_url")
    @classmethod
    def _logo(cls, value: Optional[str]) -> Optional[str]:
        return _image_url_or_none(value)

    @field_validator("upi_qr_url")
    @classmethod
    def _upi_qr(cls, value: Optional[str]) -> Optional[str]:
        return _image_url_or_none(value)


class CafeResponse(CafeBase):
    id: str
    cache_version: int = 1
    created_at: datetime
    table_limit: Optional[int] = None
    storefront_updated_at: Optional[datetime] = None  # when the diner-page look was last published
    # Computed: whether diners can order right now (manual switch + opening hours) and what they are told.
    ordering_state: Optional[Dict[str, Any]] = None


class TableBase(BaseModel):
    number: str = Field(min_length=1, max_length=10)
    name: Optional[str] = Field(default=None, max_length=40)
    capacity: int = Field(default=4, ge=1, le=50)
    is_active: bool = True


class TableCreate(TableBase):
    pass


class TableBulkCreate(BaseModel):
    """Add `count` tables numbered on from the highest table number already in use."""
    count: int = Field(ge=1, le=200)
    capacity: int = Field(default=4, ge=1, le=50)


class TableResponse(TableBase):
    id: str
    cafe_id: str
    qr_token: str
    qr_url: Optional[str] = None
