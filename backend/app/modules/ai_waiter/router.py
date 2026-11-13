from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sse_starlette.sse import EventSourceResponse
from app.modules.platform.entitlements import ai_waiter_state
from app.config import settings
from app.database import get_database
from app.modules.ai_waiter import history
from app.modules.ai_waiter.llm_client import LLMClient
from app.modules.ai_waiter.service import AIWaiterService
from app.modules.auth_tenancy.dependencies import get_customer_session
from app.modules.auth_tenancy.models import CustomerSessionInfo
from app.modules.cart.router import get_cart_service
from app.modules.cart.service import CartService
from app.modules.platform.service import get_platform_settings

router = APIRouter(prefix="/v1", tags=["AI Waiter Chatbot"])


class ChatTurnRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1000, description="The guest's new message; the history is kept on the server")
    preferences: List[str] = Field(default_factory=list, max_length=10, description="Guest's diet choices, e.g. veg_only, jain, no_nuts")


def get_ai_waiter_service(db=Depends(get_database), cart_service: CartService = Depends(get_cart_service)) -> AIWaiterService:
    return AIWaiterService(db=db, cart_service=cart_service, llm_client=LLMClient())


@router.post("/chat")
async def chat_turn(
    data: ChatTurnRequest,
    session: CustomerSessionInfo = Depends(get_customer_session),
    service: AIWaiterService = Depends(get_ai_waiter_service),
):
    """One streamed (SSE) turn of the AI waiter conversation for this table session."""
    if not settings.ai_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The AI waiter is not set up for this restaurant yet. Please browse the menu instead.",
        )
    if not (await get_platform_settings(service.db))["ai_waiter_enabled"]:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The AI waiter is currently unavailable. Please browse the menu instead.",
        )
    state = await ai_waiter_state(service.db, session.cafe_id)
    if not state["available"]:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The AI waiter is not available at this restaurant right now. Please browse the menu or call the staff.",
        )
    stream = service.stream_chat_turn(
        cafe_id=session.cafe_id,
        session_id=session.session_id,
        table_id=session.table_id,
        table_number=session.table_number,
        message=data.message.strip(),
        preferences=data.preferences,
    )
    return EventSourceResponse(
        stream,
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/chat/history")
async def chat_history(session: CustomerSessionInfo = Depends(get_customer_session), db=Depends(get_database)):
    """The conversation so far (the guest's and the waiter's words only) and when the session ends."""
    return {
        "messages": history.for_display(await history.load_chat(db, session.session_id)),
        "expires_at": session.expires_at,
    }


@router.delete("/chat/history")
async def clear_chat_history(session: CustomerSessionInfo = Depends(get_customer_session), db=Depends(get_database)):
    """Starts a new conversation; the cart and orders are not touched."""
    await history.clear_chat(db, session.session_id)
    return {"messages": [], "expires_at": session.expires_at}
