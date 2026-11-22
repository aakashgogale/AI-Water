from fastapi import APIRouter, Depends, HTTPException, status
from app.database import get_database
from app.modules.auth_tenancy.dependencies import get_customer_session
from app.modules.auth_tenancy.models import CustomerSessionInfo
from app.modules.cafes.repository import CafeRepository
from app.modules.cart.models import AddToCartRequest, ApplyDealRequest, Cart, UpdateCartItemRequest
from app.modules.cart.repository import CartRepository
from app.modules.cart.service import CartLockedError, CartPermissionError, CartService
from app.modules.menu.repository import DealRepository, MenuRepository

router = APIRouter(prefix="/v1/cart", tags=["Cart"])


def get_cart_service(db=Depends(get_database)) -> CartService:
    return CartService(
        cart_repo=CartRepository(db),
        menu_repo=MenuRepository(db),
        deal_repo=DealRepository(db),
        cafe_repo=CafeRepository(db),
    )


def _bad_request(e: Exception) -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


def _permission_error(e: PermissionError) -> HTTPException:
    code = status.HTTP_423_LOCKED if isinstance(e, CartLockedError) else status.HTTP_403_FORBIDDEN
    return HTTPException(status_code=code, detail=str(e))


@router.get("", response_model=Cart)
async def get_cart(
    session: CustomerSessionInfo = Depends(get_customer_session),
    service: CartService = Depends(get_cart_service),
):
    """The session's cart (solo or active group cart), re-priced from the live menu; `removed` names dropped lines."""
    return await service.refresh(session.cafe_id, session.session_id, session.table_id)


@router.post("/items", response_model=Cart)
async def add_item_to_cart(
    data: AddToCartRequest,
    session: CustomerSessionInfo = Depends(get_customer_session),
    service: CartService = Depends(get_cart_service),
):
    try:
        return await service.add_item(
            cafe_id=session.cafe_id,
            session_id=session.session_id,
            table_id=session.table_id,
            item_id=data.item_id,
            quantity=data.quantity,
            variant_id=data.variant_id,
            add_on_ids=data.selected_add_ons,
            combo_picks=[p.model_dump() for p in data.combo_picks],
            note=data.special_instructions,
            source=data.source,
        )
    except (CartLockedError, CartPermissionError) as e:
        raise _permission_error(e)
    except ValueError as e:
        raise _bad_request(e)


@router.patch("/items/{line_id}", response_model=Cart)
async def update_cart_line(
    line_id: str,
    data: UpdateCartItemRequest,
    session: CustomerSessionInfo = Depends(get_customer_session),
    service: CartService = Depends(get_cart_service),
):
    try:
        return await service.update_line(
            session.cafe_id, session.session_id, session.table_id, line_id, data.quantity, data.special_instructions
        )
    except (CartLockedError, CartPermissionError) as e:
        raise _permission_error(e)
    except ValueError as e:
        raise _bad_request(e)
    except LookupError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))


@router.delete("/items/{line_id}", response_model=Cart)
async def remove_cart_line(
    line_id: str,
    session: CustomerSessionInfo = Depends(get_customer_session),
    service: CartService = Depends(get_cart_service),
):
    try:
        return await service.remove_line(session.cafe_id, session.session_id, session.table_id, line_id)
    except (CartLockedError, CartPermissionError) as e:
        raise _permission_error(e)
    except LookupError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))


@router.delete("", response_model=Cart)
async def clear_cart(
    session: CustomerSessionInfo = Depends(get_customer_session),
    service: CartService = Depends(get_cart_service),
):
    try:
        return await service.clear(session.cafe_id, session.session_id, session.table_id)
    except (CartLockedError, CartPermissionError) as e:
        raise _permission_error(e)


@router.post("/apply-deal", response_model=Cart)
async def apply_deal(
    data: ApplyDealRequest,
    session: CustomerSessionInfo = Depends(get_customer_session),
    service: CartService = Depends(get_cart_service),
):
    try:
        return await service.apply_deal(session.cafe_id, session.session_id, session.table_id, data.code)
    except (CartLockedError, CartPermissionError) as e:
        raise _permission_error(e)
    except ValueError as e:
        raise _bad_request(e)


@router.delete("/deal", response_model=Cart)
async def remove_deal(
    session: CustomerSessionInfo = Depends(get_customer_session),
    service: CartService = Depends(get_cart_service),
):
    try:
        return await service.remove_deal(session.cafe_id, session.session_id, session.table_id)
    except (CartLockedError, CartPermissionError) as e:
        raise _permission_error(e)
