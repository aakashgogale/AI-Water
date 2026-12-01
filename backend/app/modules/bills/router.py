from fastapi import APIRouter, Depends, HTTPException, Response, status
from app.database import get_database
from app.modules.auth_tenancy.dependencies import get_customer_session
from app.modules.auth_tenancy.models import CustomerSessionInfo
from app.modules.bills.models import BillResponse
from app.modules.bills.service import BillService, bill_html
from app.modules.cafes.repository import CafeRepository
from app.modules.orders.repository import OrderRepository

router = APIRouter(prefix="/v1/bills", tags=["Bills"])


def get_bill_service(db=Depends(get_database)) -> BillService:
    return BillService(
        db=db,
        order_repo=OrderRepository(db),
        cafe_repo=CafeRepository(db),
    )


async def _own_order(bill_service: BillService, session: CustomerSessionInfo, order_id: str) -> None:
    """A diner may only open bills for orders placed in their own session."""
    order = await bill_service.order_repo.get_by_id(session.cafe_id, order_id)
    if not order or order.get("session_id") != session.session_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")


@router.get("/{order_id}", response_model=BillResponse)
async def get_bill(
    order_id: str,
    session: CustomerSessionInfo = Depends(get_customer_session),
    bill_service: BillService = Depends(get_bill_service),
):
    await _own_order(bill_service, session, order_id)
    try:
        bill = await bill_service.get_or_generate_bill(session.cafe_id, order_id)
        bill["id"] = str(bill["_id"])
        return BillResponse(**bill)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))


@router.get("/{order_id}/print")
async def get_printable_bill(
    order_id: str,
    session: CustomerSessionInfo = Depends(get_customer_session),
    bill_service: BillService = Depends(get_bill_service),
):
    """Renders print-friendly HTML for browser or thermal printing."""
    await _own_order(bill_service, session, order_id)
    try:
        bill = await bill_service.get_or_generate_bill(session.cafe_id, order_id)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))
    return Response(content=await bill_html(bill_service.db, bill), media_type="text/html")
