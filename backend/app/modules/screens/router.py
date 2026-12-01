"""Screens API (M15): the owner's screens, pairing a device, and what a paired device asks for."""
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.core import flags
from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.platform.entitlements import gate
from app.modules.platform.service import audit
from app.modules.screens import engine, service
from app.modules.screens.engine import ScreenError
from app.ratelimit import check_rate_limit, client_ip

router = APIRouter(prefix="/v1/screens", tags=["Screens"])
public_router = APIRouter(prefix="/v1/public/screens", tags=["Screens (pairing)"])
device_router = APIRouter(prefix="/v1/device", tags=["Screens (devices)"])
OWNER = require_roles(UserRole.OWNER)


def _limit(key: str, limit: int, window: int) -> None:
    wait = check_rate_limit(key, limit, window)
    if wait is not None:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many requests. Wait a little.", headers={"Retry-After": str(wait)})


async def _on(db, user: StaffUserResponse) -> None:
    if not await flags.flag_on(db, "screens.foh", user.cafe_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Screens are not switched on for this restaurant")
    await gate(db, user, "screens")


# --------------------------------------------------------------------------- owner

class PairIn(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")
    name: str = Field(default="", max_length=40)
    kind: Literal["token_board", "menu_board", "kiosk", "button_hub"]
    config: Dict[str, Any] = Field(default_factory=dict)


class ScreenChange(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=40)
    config: Optional[Dict[str, Any]] = None


@router.get("")
async def list_screens(user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _on(db, user)
    rows = await db.screens.find({"cafe_id": user.cafe_id, "revoked": False}).sort("created_at", 1).to_list(length=100)
    return {"items": service.screens_list(rows), "kinds": [{"key": k, "label": engine.LABELS[k], "defaults": engine.DEFAULTS[k]} for k in engine.KINDS]}


@router.post("")
async def add_screen(data: PairIn, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _on(db, user)
    _limit(f"screen-pair:{user.cafe_id}", 20, 600)
    try:
        doc = await service.pair(db, user.cafe_id, data.code, data.name, data.kind, data.config)
    except ScreenError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc).strip("'\""))
    await audit(db, user, "screen.pair", "screen", str(doc["_id"]), {"kind": data.kind, "name": doc["name"]})
    return service.view(doc)


@router.patch("/{screen_id}")
async def change_screen(screen_id: str, data: ScreenChange, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _on(db, user)
    screen = await db.screens.find_one({"_id": service._oid(screen_id), "cafe_id": user.cafe_id, "revoked": False})
    if not screen:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Screen not found")
    sets: Dict[str, Any] = {}
    if data.name is not None:
        sets["name"] = data.name.strip()
    if data.config is not None:
        try:
            clean = engine.clean_config(screen["kind"], data.config)
        except (ScreenError, TypeError, ValueError) as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
        sets.update({f"config.{k}": v for k, v in clean.items()})
        if "buttons" in clean:  # an assigned button is no longer unknown
            await db.screens.update_one({"_id": screen["_id"]}, {"$pull": {"unknown_buttons": {"button": {"$in": list(clean["buttons"])}}}})
    if sets:
        await db.screens.update_one({"_id": screen["_id"]}, {"$set": sets})
        await audit(db, user, "screen.change", "screen", screen_id, {"name": data.name, "config": data.config})
    return service.view(await db.screens.find_one({"_id": screen["_id"]}))


@router.delete("/{screen_id}")
async def remove_screen(screen_id: str, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """Revokes the device's token at once; the device goes back to showing a pairing code."""
    await _on(db, user)
    res = await db.screens.update_one({"_id": service._oid(screen_id), "cafe_id": user.cafe_id, "revoked": False},
                                      {"$set": {"revoked": True, "token_hash": f"revoked:{screen_id}"}})
    if not res.matched_count:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Screen not found")
    await audit(db, user, "screen.remove", "screen", screen_id, {})
    return {"removed": True}


# --------------------------------------------------------------------------- pairing (the device, no login)

@public_router.post("/pairing")
async def start_pairing(request: Request, db=Depends(get_database)):
    _limit(f"screen-code:{client_ip(request)}", 20, 600)
    try:
        return await service.start_pairing(db)
    except ScreenError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc))


@public_router.get("/pairing/{poll_token}")
async def pairing_status(poll_token: str, request: Request, db=Depends(get_database)):
    _limit(f"screen-poll:{client_ip(request)}", 600, 600)
    out = await service.collect(db, poll_token)
    if out is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="This code has expired. Get a new one.")
    return out


# --------------------------------------------------------------------------- the paired device

async def current_screen(x_screen_token: Optional[str] = Header(default=None), db=Depends(get_database)) -> Dict[str, Any]:
    screen = await service.device(db, x_screen_token)
    if not screen:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="This screen is not paired. Pair it again.")
    if not await service.program_on(db, screen["cafe_id"]):
        raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail="Screens are not on this restaurant's plan")
    return screen


def _kind(screen: Dict[str, Any], kind: str) -> None:
    if screen["kind"] != kind:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"This screen is a {engine.LABELS[screen['kind']].lower()}")


@device_router.get("/screen")
async def whoami(screen=Depends(current_screen), db=Depends(get_database)):
    """What this device is set to show, and which restaurant (its menu comes from the public menu by slug)."""
    cafe = await db.cafes.find_one({"_id": service._oid(screen["cafe_id"])}, {"name": 1, "slug": 1, "logo_url": 1})
    return {**service.view(screen), "restaurant": {"name": (cafe or {}).get("name"), "slug": (cafe or {}).get("slug"),
                                                   "logo_url": (cafe or {}).get("logo_url")}}


@device_router.get("/tokens")
async def tokens(screen=Depends(current_screen), db=Depends(get_database)):
    _kind(screen, "token_board")
    return await service.token_board(db, screen["cafe_id"], engine.config_of("token_board", screen.get("config")))


class KioskLine(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    variant_id: Optional[str] = Field(default=None, max_length=40)
    add_on_ids: List[str] = Field(default_factory=list, max_length=12)
    quantity: int = Field(default=1, ge=1, le=20)


class KioskQuote(BaseModel):
    items: List[KioskLine] = Field(min_length=1, max_length=40)
    deal_code: Optional[str] = Field(default=None, max_length=32)


class KioskOrder(KioskQuote):
    idempotency_key: str = Field(min_length=8, max_length=64)
    customer_name: Optional[str] = Field(default=None, max_length=60)
    customer_phone: Optional[str] = Field(default=None, max_length=24)
    pay: Literal["counter", "upi"] = "counter"


async def _kiosk_cafe(db, screen):
    from app.modules.cafes.hours import ordering_state

    cafe = await db.cafes.find_one({"_id": service._oid(screen["cafe_id"])})
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Restaurant not found")
    state = ordering_state(cafe)
    if not state["open"]:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=state.get("message") or "We're not taking orders right now")
    return cafe


@device_router.post("/kiosk/quote")
async def kiosk_quote(data: KioskQuote, screen=Depends(current_screen), db=Depends(get_database)):
    from app.modules.pos.service import StaffOrderQuote, price_ticket

    _kind(screen, "kiosk")
    cafe = await _kiosk_cafe(db, screen)
    priced = await price_ticket(db, cafe, StaffOrderQuote(items=[line.model_dump() for line in data.items], deal_code=data.deal_code), strict=False)
    return {k: priced.get(k) for k in ("lines", "subtotal_paise", "discount_paise", "tax_paise", "service_charge_paise", "total_paise", "deal_error")}


@device_router.post("/kiosk/orders")
async def kiosk_order(data: KioskOrder, screen=Depends(current_screen), db=Depends(get_database)):
    """A parcel order from the kiosk: same pricing, stock and kitchen path as the counter, with a token. Unpaid until
    staff take the money (counter) or verify the UPI payment."""
    from app.modules.pos.service import StaffOrderCreate, create_staff_order, event_data
    from app.modules.realtime import outbox

    _kind(screen, "kiosk")
    cfg = engine.config_of("kiosk", screen.get("config"))
    if (data.pay == "counter" and not cfg["pay_counter"]) or (data.pay == "upi" and not cfg["pay_upi"]):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="That way to pay isn't offered here")
    cafe = await _kiosk_cafe(db, screen)
    key = f"kiosk:{screen['_id']}:{data.idempotency_key}"
    already = await db.orders.find_one({"cafe_id": screen["cafe_id"], "idempotency_key": key, "source": "kiosk"}, {"_id": 1})
    if not already:
        _limit(f"kiosk-order:{screen['_id']}", 30, 600)
    order = StaffOrderCreate(order_type="takeaway", items=[line.model_dump() for line in data.items], deal_code=data.deal_code,
                             customer_name=(data.customer_name or "").strip() or "Kiosk", customer_phone=data.customer_phone,
                             idempotency_key=key, special_instructions="Pay by UPI at the kiosk" if data.pay == "upi" else "Pay at the counter")
    doc = await create_staff_order(db, cafe, order, {"id": f"screen:{screen['_id']}", "name": screen["name"]}, source="kiosk")
    # The kitchen hears of it through the order's own outbox entry (written with the order), exactly once.
    entry = outbox.entry_of(doc, "order.created")
    if not already and outbox.should_publish(entry):
        await outbox.dispatch(db, screen["cafe_id"], doc["_id"], entry, event_type="order.created", data=event_data(doc))
    return {"order_id": str(doc["_id"]), "order_no": doc["order_no"], "token_no": doc.get("token_no"), "total_paise": doc["total_paise"],
            "pay": data.pay, "upi": service.kiosk_upi(cafe, doc["total_paise"], doc.get("token_no")) if data.pay == "upi" else None}


class Presses(BaseModel):
    events: List[Dict[str, Any]] = Field(min_length=1, max_length=50)


@device_router.post("/buttons/{adapter}/events")
async def button_events(adapter: str, data: Presses, screen=Depends(current_screen), db=Depends(get_database)):
    """Presses from a table-button hub. The mock adapter sends {button, action: call | water | bill}."""
    _kind(screen, "button_hub")
    if adapter != engine.config_of("button_hub", screen.get("config"))["adapter"]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"This hub uses the {screen['config'].get('adapter', 'mock')} adapter")
    out = []
    for event in data.events:
        try:
            result, call = await service.press(db, screen, str(event.get("button") or ""), str(event.get("action") or "call"))
        except ScreenError as exc:
            result, call = f"error: {exc}", None
        out.append({"button": event.get("button"), "result": result, "table": (call or {}).get("table_number")})
    return {"results": out}


class AlertSettings(BaseModel):
    order_ready_whatsapp: bool


@router.get("/alerts")
async def get_alerts(user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    from app.modules.screens import alerts

    await _on(db, user)
    return {"order_ready_whatsapp": await alerts.enabled(db, user.cafe_id)}


@router.put("/alerts")
async def set_alerts(data: AlertSettings, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """WhatsApp "your order is ready" for pickup orders with a mobile number (off by default: each message costs)."""
    await _on(db, user)
    await db.cafes.update_one({"_id": service._oid(user.cafe_id)}, {"$set": {"order_ready_whatsapp": data.order_ready_whatsapp}})
    await audit(db, user, "screens.order_ready_whatsapp", "cafe", user.cafe_id, data.model_dump())
    return data.model_dump()



@device_router.post("/kiosk/session")
async def kiosk_session(screen=Depends(current_screen), db=Depends(get_database)):
    """A pickup session for the kiosk running the diner app: the same menu, cart and AI waiter, no table; its orders
    are parcels with a token. A new one is asked for after every order and every idle reset."""
    from app.modules.auth_tenancy.security import create_customer_session_token
    from app.modules.auth_tenancy.sessions import open_session

    _kind(screen, "kiosk")
    cafe = await db.cafes.find_one({"_id": service._oid(screen["cafe_id"])}, {"slug": 1, "name": 1})
    stored = await open_session(db, screen["cafe_id"], f"pickup:kiosk:{screen['_id']}", "")
    token = create_customer_session_token(session_id=stored["session_id"], cafe_id=screen["cafe_id"], table_id=stored["table_id"], table_number="")
    return {"session_token": token, "session_id": stored["session_id"], "expires_at": stored["expires_at"], "cafe_slug": (cafe or {}).get("slug"),
            "cafe_name": (cafe or {}).get("name")}
