from datetime import datetime
from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, Field

Diet = Literal["veg", "non-veg", "egg"]
ImportStatus = Literal["review", "publishing", "published", "discarded"]
# AI photos are made in the background after the menu is read.
ImagesStatus = Literal["off", "running", "done", "partial", "failed", "stalled"]

MAX_IMPORT_ITEMS = 500
MAX_PRICE_PAISE = 10_000_000  # Rs 1,00,000: same ceiling as a menu item


class ImportVariant(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    price_paise: Optional[int] = Field(default=None, ge=0, le=MAX_PRICE_PAISE)


class ImportItem(BaseModel):
    """One dish read from the photos. Nothing here is on the live menu until the import is published."""
    key: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    category: str = Field(min_length=1, max_length=80)
    price_paise: Optional[int] = Field(default=None, ge=0, le=MAX_PRICE_PAISE)
    diet: Optional[Diet] = None
    variants: List[ImportVariant] = Field(default_factory=list, max_length=12)
    include: bool = True
    description_ai: bool = False  # written by the AI because the menu had none; shown so the owner can check it
    use_image: bool = True  # owner can drop the AI photo for this dish
    # Filled in by the server on every read: never trusted from the client.
    image_url: Optional[str] = None
    duplicate_of: Optional[str] = None
    problems: List[str] = Field(default_factory=list)


class MenuImportUpdate(BaseModel):
    items: List[ImportItem] = Field(max_length=MAX_IMPORT_ITEMS)


class MenuImportResponse(BaseModel):
    id: str
    cafe_id: str
    status: ImportStatus
    photo_count: int = 0
    items: List[ImportItem]
    notes: Optional[str] = None
    created_by: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    published_at: Optional[datetime] = None
    published_item_count: int = 0
    created_category_count: int = 0
    images_status: ImagesStatus = "off"
    images_total: int = 0
    images_done: int = 0
    images_failed: int = 0
    images_error: Optional[str] = None
    category_images: Dict[str, str] = Field(default_factory=dict)  # category name -> AI photo URL


class MenuImportSummary(BaseModel):
    id: str
    status: ImportStatus
    item_count: int
    photo_count: int
    created_at: datetime
    updated_at: datetime
