import re
from datetime import datetime
from enum import Enum
from typing import List, Optional
from pydantic import BaseModel, Field, field_validator, model_validator

from app.modules.cafes.hours import TimeSlot


SHORT_CODE_RE = re.compile(r"^[A-Z0-9]{1,6}$")


def clean_short_code(value):
    """A counter short code: 1-6 letters or digits, stored upper-case; blank means none."""
    if value is None:
        return None
    code = str(value).strip().upper()
    if not code:
        return None
    if not SHORT_CODE_RE.match(code):
        raise ValueError("Short code: 1 to 6 letters or digits, e.g. 12 or PT")
    return code


class AllergenType(str, Enum):
    PEANUTS = "peanuts"
    TREE_NUTS = "tree_nuts"
    DAIRY = "dairy"
    GLUTEN = "gluten"
    EGGS = "eggs"
    SOY = "soy"
    FISH = "fish"
    SHELLFISH = "shellfish"
    MUSTARD = "mustard"
    SESAME = "sesame"


class AllergenInfo(BaseModel):
    contains: List[str] = Field(default_factory=list)
    is_verified: bool = False
    verified_by: Optional[str] = None
    verified_at: Optional[datetime] = None
    notes: Optional[str] = None
    disclaimer: str = (
        "Allergen information is based on cafe-provided verified data. "
        "For severe allergies, always confirm directly with our staff."
    )


class AddOnOption(BaseModel):
    id: str
    name: str
    price_paise: int  # in paise


class ItemVariant(BaseModel):
    """A portion or size with its own price, e.g. Half / Full or Small / Large."""
    id: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=40)
    price_paise: int = Field(ge=0, le=10_000_000)


class ComboComponent(BaseModel):
    """A dish that always comes in the combo, e.g. 1 x Veg Burger."""
    item_id: str = Field(min_length=1, max_length=64)
    quantity: int = Field(default=1, ge=1, le=10)


class ComboChoiceOption(BaseModel):
    """One dish the guest may pick in a choice group, optionally for a little more (a large shake +₹30)."""
    item_id: str = Field(min_length=1, max_length=64)
    extra_price_paise: int = Field(default=0, ge=0, le=1_000_000)


class ComboChoiceGroup(BaseModel):
    """"Choose your drink": the guest picks exactly one of the options for each combo."""
    id: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=60)
    quantity: int = Field(default=1, ge=1, le=10)
    options: List[ComboChoiceOption] = Field(min_length=1, max_length=20)


MAX_COMBO_ITEMS = 12
MAX_COMBO_CHOICES = 6


class MenuItemStatus(str, Enum):
    DRAFT = "draft"
    PUBLISHED = "published"
    PENDING_APPROVAL = "pending_approval"
    REJECTED = "rejected"


class SpiceLevel(str, Enum):
    MILD = "mild"
    MEDIUM = "medium"
    HOT = "hot"


class MenuItemBase(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    category: str = Field(min_length=1, max_length=80)
    price_paise: int = Field(ge=0, le=10_000_000, description="Price in Indian Paise (e.g., 25000 = Rs 250.00)")
    is_available: bool = True
    is_promoted: bool = False
    spice_level: Optional[SpiceLevel] = None  # mild | medium | hot (None = not applicable / unset)
    is_chefs_special: bool = False
    is_new: bool = False
    calories: Optional[int] = Field(default=None, ge=0, le=10000, description="Optional calories per serving (kcal)")
    dietary_tags: List[str] = Field(default_factory=list)  # ["veg", "vegan", "non-veg", "jain"]
    allergens: AllergenInfo = Field(default_factory=AllergenInfo)
    add_ons: List[AddOnOption] = Field(default_factory=list)
    variants: List[ItemVariant] = Field(default_factory=list, max_length=12)
    # Combo meal: several dishes sold together at this item's price (see menu/combos.py).
    is_combo: bool = False
    combo_items: List[ComboComponent] = Field(default_factory=list, max_length=MAX_COMBO_ITEMS)
    combo_choices: List[ComboChoiceGroup] = Field(default_factory=list, max_length=MAX_COMBO_CHOICES)
    preparation_time: Optional[str] = Field(default=None, max_length=30)
    image_url: Optional[str] = None
    status: MenuItemStatus = MenuItemStatus.PUBLISHED
    # Optional stock count: off = unlimited (the Available switch alone decides, as before).
    track_stock: bool = False
    stock: Optional[int] = Field(default=None, ge=0, le=100_000)
    stock_low_at: int = Field(default=3, ge=0, le=10_000)
    stock_daily: Optional[int] = Field(default=None, ge=0, le=100_000)  # refill to this every morning
    # Today's special: the IST day (YYYY-MM-DD) it is the special, set by the server, so it ends at midnight.
    special_on: Optional[str] = Field(default=None, max_length=10)
    special_note: str = Field(default="", max_length=60)  # e.g. "Chef's pick" or "Only till 4 pm"
    # Counter billing (never shown to diners): a short code typed at the counter ("12", "PT"), unique per restaurant,
    # and a pin to keep the dish in the counter's favourites strip.
    short_code: Optional[str] = Field(default=None, max_length=6)
    pos_favourite: bool = False

    @field_validator("short_code", mode="before")
    @classmethod
    def clean_short_code(cls, v):
        return clean_short_code(v)


class MenuItemCreate(MenuItemBase):
    special_today: Optional[bool] = None  # the panel's switch; turned into special_on


class MenuItemUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    category: Optional[str] = Field(default=None, min_length=1, max_length=80)
    price_paise: Optional[int] = Field(default=None, ge=0, le=10_000_000)
    is_available: Optional[bool] = None
    is_promoted: Optional[bool] = None
    spice_level: Optional[SpiceLevel] = None
    is_chefs_special: Optional[bool] = None
    is_new: Optional[bool] = None
    calories: Optional[int] = Field(default=None, ge=0, le=10000)
    dietary_tags: Optional[List[str]] = None
    allergens: Optional[AllergenInfo] = None
    add_ons: Optional[List[AddOnOption]] = None
    variants: Optional[List[ItemVariant]] = Field(default=None, max_length=12)
    is_combo: Optional[bool] = None
    combo_items: Optional[List[ComboComponent]] = Field(default=None, max_length=MAX_COMBO_ITEMS)
    combo_choices: Optional[List[ComboChoiceGroup]] = Field(default=None, max_length=MAX_COMBO_CHOICES)
    preparation_time: Optional[str] = Field(default=None, max_length=30)
    image_url: Optional[str] = None
    status: Optional[MenuItemStatus] = None
    track_stock: Optional[bool] = None
    stock: Optional[int] = Field(default=None, ge=0, le=100_000)
    stock_low_at: Optional[int] = Field(default=None, ge=0, le=10_000)
    stock_daily: Optional[int] = Field(default=None, ge=0, le=100_000)
    special_today: Optional[bool] = None  # on: special for today (IST); off: not a special
    special_note: Optional[str] = Field(default=None, max_length=60)
    # True: sold out for the rest of today only; the dish is back on by itself tomorrow (IST).
    sold_out_today: Optional[bool] = None
    short_code: Optional[str] = Field(default=None, max_length=6)  # "" clears it
    pos_favourite: Optional[bool] = None

    @field_validator("short_code", mode="before")
    @classmethod
    def clean_short_code(cls, v):
        return "" if v == "" else clean_short_code(v)


class MenuItemResponse(MenuItemBase):
    id: str
    special_today: bool = False
    available_again_on: Optional[str] = None  # "sold out today": the IST date it comes back on
    cafe_id: str
    created_at: datetime
    updated_at: datetime


class MenuCategoryBase(BaseModel):
    name: str
    sort_order: int = 0
    is_active: bool = True
    image_url: Optional[str] = Field(default=None, max_length=500)
    # Served only part of the day (e.g. Breakfast 07:00-11:30); empty = all day.
    time_slot: Optional[TimeSlot] = None


class MenuCategoryCreate(MenuCategoryBase):
    pass


class MenuCategoryResponse(MenuCategoryBase):
    id: str
    cafe_id: str


class DealCondition(BaseModel):
    min_cart_total_paise: int = 0
    required_item_ids: List[str] = Field(default_factory=list)


class DealDiscountType(str, Enum):
    PERCENTAGE = "percentage"
    FLAT_PAISE = "flat_paise"


def _normalise_code(value: str) -> str:
    code = value.strip().upper()
    if not code or len(code) > 32 or not code.replace("_", "").replace("-", "").isalnum():
        raise ValueError("Deal code must be 1-32 letters, digits, '-' or '_'")
    return code


class DealBase(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=300)
    code: str
    discount_type: DealDiscountType = DealDiscountType.PERCENTAGE
    discount_value: int = Field(ge=0, le=10_000_000)  # percentage (e.g. 10 for 10%) or flat paise (e.g. 5000 for Rs 50)
    max_discount_paise: Optional[int] = Field(default=None, ge=0)
    condition: DealCondition = Field(default_factory=DealCondition)
    is_active: bool = True
    valid_from: Optional[datetime] = None
    valid_until: Optional[datetime] = None

    @field_validator("code")
    @classmethod
    def _code(cls, v: str) -> str:
        return _normalise_code(v)

    @model_validator(mode="after")
    def _check_discount(self):
        if self.discount_type == DealDiscountType.PERCENTAGE and self.discount_value > 100:
            raise ValueError("A percentage discount cannot exceed 100")
        if self.valid_from and self.valid_until and self.valid_until < self.valid_from:
            raise ValueError("valid_until must be after valid_from")
        return self


class DealCreate(DealBase):
    pass


class DealUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=300)
    code: Optional[str] = None
    discount_type: Optional[DealDiscountType] = None
    discount_value: Optional[int] = Field(default=None, ge=0, le=10_000_000)
    max_discount_paise: Optional[int] = Field(default=None, ge=0)
    condition: Optional[DealCondition] = None
    is_active: Optional[bool] = None
    valid_from: Optional[datetime] = None
    valid_until: Optional[datetime] = None

    @field_validator("code")
    @classmethod
    def _code(cls, v: Optional[str]) -> Optional[str]:
        return _normalise_code(v) if v is not None else v


class DealResponse(DealBase):
    id: str
    cafe_id: str
