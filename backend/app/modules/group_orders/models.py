from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class GroupParticipantView(BaseModel):
    session_id: str
    name: str
    color_index: int = 0
    is_host: bool = False
    is_ready: bool = False
    item_count: int = 0
    subtotal_paise: int = 0
    joined_at: datetime


class GroupLastOrderView(BaseModel):
    order_id: str
    order_no: str
    tracking_token: str
    placed_by: str
    total_paise: int
    item_count: int = 0
    placed_at: datetime


class GroupOrderView(BaseModel):
    group_id: str
    code: str
    cafe_id: str
    table_id: str
    table_number: str
    status: Literal["active", "locked", "closed"]
    locked: bool = False
    host_session_id: str
    host_name: str
    is_host: bool = False
    my_session_id: str
    participants: List[GroupParticipantView] = Field(default_factory=list)
    total_items: int = 0
    subtotal_paise: int = 0
    version: int = 1
    last_order: Optional[GroupLastOrderView] = None
    created_at: datetime
    updated_at: datetime
    expires_at: datetime


class TableGroupSummary(BaseModel):
    """Lightweight summary shown to other phones that scan the same table QR before joining."""
    group_id: str
    code: str
    table_number: str
    host_name: str
    participant_count: int
    participant_names: List[str] = Field(default_factory=list)
    item_count: int = 0
    locked: bool = False


class CurrentGroupStateResponse(BaseModel):
    my_session_id: str
    table_number: str
    active_group: Optional[GroupOrderView] = None
    table_group: Optional[TableGroupSummary] = None


class CreateGroupRequest(BaseModel):
    name: str = Field(min_length=1, max_length=40, description="Your display name at the table")


class JoinGroupRequest(BaseModel):
    name: str = Field(min_length=1, max_length=40, description="Your display name at the table")
    code: Optional[str] = Field(default=None, max_length=12, description="Optional 6-char group code; omit to join your table's active group")
    merge_cart: bool = Field(default=True, description="Bring items already in your personal cart into the group cart")


class UpdateParticipantRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=40)
    is_ready: Optional[bool] = None


class LeaveGroupRequest(BaseModel):
    remove_my_items: bool = Field(default=False, description="Remove items you added when leaving")


class LockGroupRequest(BaseModel):
    locked: bool


class TransferHostRequest(BaseModel):
    target_session_id: str = Field(min_length=1, max_length=80)

