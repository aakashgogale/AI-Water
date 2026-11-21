import secrets
from datetime import datetime, timezone
from typing import List, Optional
from pydantic import BaseModel, Field


def new_line_id() -> str:
    return secrets.token_hex(4)


class SelectedAddOn(BaseModel):
    id: str
    name: str
    price_paise: int


class ComboPick(BaseModel):
    """The dish chosen in one of a combo's choice groups."""
    group_id: str = Field(min_length=1, max_length=40)
    item_id: str = Field(min_length=1, max_length=64)


class ComboPart(BaseModel):
    """One dish inside a combo line, per combo (the kitchen makes quantity x line quantity)."""
    item_id: str
    name: str
    quantity: int = 1
    group_id: Optional[str] = None
    group_name: Optional[str] = None
    extra_price_paise: int = 0


class CartItem(BaseModel):
    """One cart line. The same dish appears on several lines when the size, add-ons or note differ."""
    line_id: str = Field(default_factory=new_line_id)
    item_id: str
    name: str
    variant_id: Optional[str] = None
    variant_name: Optional[str] = None
    quantity: int = Field(ge=1)
    unit_price_paise: int = Field(ge=0)
    selected_add_ons: List[SelectedAddOn] = Field(default_factory=list)
    # Combo meals: what the guest chose, and every dish inside (filled by the server from the menu).
    combo_picks: List[ComboPick] = Field(default_factory=list)
    combo_parts: List[ComboPart] = Field(default_factory=list)
    special_instructions: Optional[str] = None
    line_total_paise: int = Field(ge=0)
    image_url: Optional[str] = None
    source: Optional[str] = None  # "suggestion" = added from "Complete your meal" (Growth report)
    # Group ordering attribution (None for solo carts)
    added_by_session_id: Optional[str] = None
    added_by_name: Optional[str] = None


class Cart(BaseModel):
    """The diner's one cart for the table session, shared by the menu screens and the AI waiter."""
    session_id: str
    cafe_id: str
    table_id: str
    items: List[CartItem] = Field(default_factory=list)
    subtotal_paise: int = 0
    discount_paise: int = 0
    tax_paise: int = 0
    service_charge_paise: int = 0
    total_paise: int = 0
    applied_deal_code: Optional[str] = None
    ai_assisted: bool = False  # the AI waiter added something; the order is then counted as an AI order
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    # Filled only on a refresh: names of lines dropped because the dish left the menu or sold out.
    removed: List[str] = Field(default_factory=list, exclude=False)
    # Set dynamically when the session is part of an active group order (not persisted on cart docs).
    group_id: Optional[str] = None
    locked: bool = False


class AddToCartRequest(BaseModel):
    item_id: str = Field(min_length=1, max_length=64)
    variant_id: Optional[str] = Field(default=None, max_length=40)
    quantity: int = Field(default=1, ge=1, le=50)
    selected_add_ons: List[str] = Field(default_factory=list, max_length=20)  # add-on IDs
    combo_picks: List[ComboPick] = Field(default_factory=list, max_length=6)  # a combo's chosen dishes
    special_instructions: Optional[str] = Field(default=None, max_length=200)
    source: Optional[str] = Field(default=None, max_length=20)  # "suggestion" = from "Complete your meal"


class UpdateCartItemRequest(BaseModel):
    quantity: int = Field(ge=0, le=50)  # 0 removes the line
    special_instructions: Optional[str] = Field(default=None, max_length=200)


class ApplyDealRequest(BaseModel):
    code: str = Field(min_length=1, max_length=32)
