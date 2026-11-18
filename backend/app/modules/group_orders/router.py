from fastapi import APIRouter, Depends, Query

from app.database import get_database
from app.modules.auth_tenancy.dependencies import get_customer_session
from app.modules.auth_tenancy.models import CustomerSessionInfo
from app.modules.group_orders import service as group_service
from app.modules.group_orders.models import (
    CreateGroupRequest,
    CurrentGroupStateResponse,
    GroupOrderView,
    JoinGroupRequest,
    LeaveGroupRequest,
    LockGroupRequest,
    TransferHostRequest,
    UpdateParticipantRequest,
)
from app.ratelimit import public_write_rate_limit

router = APIRouter(prefix="/v1/group-order", tags=["Group Ordering"])


@router.get("/current", response_model=CurrentGroupStateResponse)
async def get_current_group_state(
    session: CustomerSessionInfo = Depends(get_customer_session),
    db=Depends(get_database),
):
    """Returns the diner's active group order, or a discoverable group running on their table."""
    return await group_service.get_current_state(db, session)


@router.post("", response_model=GroupOrderView, dependencies=[Depends(public_write_rate_limit)])
async def start_group_order(
    data: CreateGroupRequest,
    session: CustomerSessionInfo = Depends(get_customer_session),
    db=Depends(get_database),
):
    """Starts a shared group cart on this table and migrates any items already in the host's cart."""
    return await group_service.create_group(db, session, data.name)


@router.post("/join", response_model=GroupOrderView, dependencies=[Depends(public_write_rate_limit)])
async def join_group_order(
    data: JoinGroupRequest,
    session: CustomerSessionInfo = Depends(get_customer_session),
    db=Depends(get_database),
):
    """Joins an active group order on this table (either by code or auto-discovered on the table)."""
    return await group_service.join_group(db, session, data.name, code=data.code, merge_cart=data.merge_cart)


@router.patch("/me", response_model=GroupOrderView)
async def update_my_group_profile(
    data: UpdateParticipantRequest,
    session: CustomerSessionInfo = Depends(get_customer_session),
    db=Depends(get_database),
):
    """Updates the diner's display name and/or ready toggle inside the group."""
    return await group_service.update_me(db, session, name=data.name, is_ready=data.is_ready)


@router.post("/leave")
async def leave_group_order(
    data: LeaveGroupRequest = LeaveGroupRequest(),
    session: CustomerSessionInfo = Depends(get_customer_session),
    db=Depends(get_database),
):
    """Leaves the current group. If the host leaves, the next participant automatically becomes host."""
    return await group_service.leave_group(db, session, remove_my_items=data.remove_my_items)


@router.post("/lock", response_model=GroupOrderView)
async def lock_group_order(
    data: LockGroupRequest,
    session: CustomerSessionInfo = Depends(get_customer_session),
    db=Depends(get_database),
):
    """Host only: locks or unlocks the shared cart while reviewing/paying."""
    return await group_service.set_locked(db, session, locked=data.locked)


@router.post("/transfer-host", response_model=GroupOrderView)
async def transfer_group_host(
    data: TransferHostRequest,
    session: CustomerSessionInfo = Depends(get_customer_session),
    db=Depends(get_database),
):
    """Host only: hands over host permissions (and ability to place the order) to another member."""
    return await group_service.transfer_host(db, session, target_session_id=data.target_session_id)


@router.delete("/participants/{target_session_id}", response_model=GroupOrderView)
async def remove_group_participant(
    target_session_id: str,
    remove_items: bool = Query(default=False),
    session: CustomerSessionInfo = Depends(get_customer_session),
    db=Depends(get_database),
):
    """Host only: removes a participant from the group, optionally dropping their cart lines."""
    return await group_service.remove_participant(db, session, target_session_id, remove_items=remove_items)


@router.delete("")
async def close_group_order(
    session: CustomerSessionInfo = Depends(get_customer_session),
    db=Depends(get_database),
):
    """Host only: ends the group order and clears the shared cart."""
    return await group_service.close_group(db, session)

