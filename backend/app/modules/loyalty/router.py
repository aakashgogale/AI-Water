"""Loyalty API (M8): rules (owner), guest look-up at the counter, adjustments, and the guest's own view by OTP."""
import secrets
from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from jose import JWTError, jwt
from pydantic import BaseModel, Field

from app.config import settings
from app.core import flags
from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.cafes.public import resolve_public_cafe
from app.modules.customers.phone import clean_phone
from app.modules.loyalty import engine, service
from app.modules.platform.entitlements import gate
from app.modules.platform.service import audit
from app.ratelimit import check_rate_limit, client_ip
from app.timeutil import utcnow

router = APIRouter(prefix="/v1/loyalty", tags=["Loyalty"])
public_router = APIRouter(prefix="/v1/public/loyalty", tags=["Loyalty (guests)"])
STAFF = require_roles(UserRole.OWNER, UserRole.STAFF)
OTP_MINUTES = 10
TOKEN_MINUTES = 30


async def _on(db, user: StaffUserResponse) -> None:
    if not await flags.flag_on(db, "loyalty.program", user.cafe_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loyalty is not switched on for this restaurant")
    await gate(db, user, "loyalty")


def _phone(raw: str) -> str:
    phone = clean_phone(raw)
    if not phone:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Enter a 10-digit mobile number")
    return phone


# --------------------------------------------------------------------------- owner: rules

@router.get("/settings")
async def get_rules(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    return await service.rules_for(db, user.cafe_id)


@router.put("/settings")
async def set_rules(changes: dict, user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    await _on(db, user)
    try:
        clean = engine.clean_settings(changes)
    except (engine.LoyaltyError, TypeError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    from bson import ObjectId

    await db.cafes.update_one({"_id": ObjectId(user.cafe_id) if ObjectId.is_valid(user.cafe_id) else user.cafe_id},
                              {"$set": {f"loyalty.{k}": v for k, v in clean.items()}})
    await audit(db, user, "loyalty.settings", "cafe", user.cafe_id, clean)
    return await service.rules_for(db, user.cafe_id)


# --------------------------------------------------------------------------- staff: guests

@router.get("/guests/{phone}")
async def guest(phone: str, bill_paise: int = Query(default=0, ge=0, le=100_000_000), user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """A guest's points at the counter, and the most they can redeem on a bill of `bill_paise`."""
    await _on(db, user)
    phone = _phone(phone)
    rules = await service.rules_for(db, user.cafe_id)
    acc = await db.loyalty_accounts.find_one({"cafe_id": user.cafe_id, "phone": phone}) or {}
    balance = int(acc.get("balance") or 0)
    most = 0
    if bill_paise and balance >= int(rules["min_redeem"]):
        try:
            most, _ = engine.redeem(rules, balance, balance, bill_paise)
        except engine.LoyaltyError:
            most = 0
    return {"phone": phone, "balance": balance, "value_paise": balance * int(rules["point_value_paise"]),
            "max_redeem_points": most, "referral_code": acc.get("referral_code"), "last_visit_at": acc.get("last_visit_at"),
            "enabled": bool(rules["enabled"])}


@router.get("/guests/{phone}/history")
async def guest_history(phone: str, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    rows = await db.loyalty_ledger.find({"cafe_id": user.cafe_id, "phone": _phone(phone)}).sort("at", -1).limit(100).to_list(100)
    return [{"kind": r["kind"], "points": r["points"], "at": r["at"], "note": r.get("note"), "order_id": r.get("order_id")} for r in rows]


@router.get("/members")
async def members(cursor: Optional[int] = Query(default=None, ge=0), user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    """Guests with points, most points first (owner)."""
    await _on(db, user)
    query = {"cafe_id": user.cafe_id, **({"balance": {"$lt": cursor}} if cursor is not None else {})}
    rows = await db.loyalty_accounts.find(query).sort("balance", -1).limit(100).to_list(100)
    return {"items": [{"phone": r["phone"], "balance": r.get("balance", 0), "referral_code": r.get("referral_code"),
                       "last_visit_at": r.get("last_visit_at")} for r in rows],
            "total_points": sum(int(r.get("balance") or 0) for r in rows)}


class Adjust(BaseModel):
    points: int = Field(ge=-1_000_000, le=1_000_000)
    reason: str = Field(min_length=3, max_length=120)
    client_ref: str = Field(min_length=4, max_length=64)


@router.post("/guests/{phone}/adjust")
async def adjust(phone: str, data: Adjust, user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    """Owner's manual correction (goodwill, a mistake): a ledger line with the reason, audit-logged. Never below zero."""
    await _on(db, user)
    phone = _phone(phone)
    acc = await service.account(db, user.cafe_id, phone)
    if int(acc.get("balance") or 0) + data.points < 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="That would take the balance below zero")
    posted = await service.post(db, user.cafe_id, phone, "adjust", data.points, f"adjust:{data.client_ref}", note=data.reason)
    if posted:
        await audit(db, user, "loyalty.adjust", "guest", phone[-4:], {"points": data.points, "reason": data.reason})
    return {"recorded": posted, "balance": int((await service.account(db, user.cafe_id, phone)).get("balance") or 0)}


# --------------------------------------------------------------------------- guests (diner app), by OTP

class OtpRequest(BaseModel):
    cafe_slug: str = Field(min_length=1, max_length=80)
    phone: str = Field(min_length=10, max_length=24)


class OtpVerify(OtpRequest):
    code: str = Field(min_length=4, max_length=8)


def guest_token(cafe_id: str, phone: str) -> str:
    return jwt.encode({"type": "loyalty", "cafe_id": cafe_id, "phone": phone, "exp": utcnow() + timedelta(minutes=TOKEN_MINUTES)},
                      settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def read_guest_token(token: Optional[str]) -> dict:
    try:
        payload = jwt.decode(token or "", settings.SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
    except JWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Verify your phone number again")
    if payload.get("type") != "loyalty":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Verify your phone number again")
    return payload


async def _public_cafe(db, slug: str):
    cafe = await resolve_public_cafe(db, slug, None)
    cafe_id = str(cafe["_id"])
    if not await service.program_on(db, cafe_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="This restaurant has no loyalty programme")
    return cafe_id


@public_router.get("/program")
async def program(cafe_slug: str = Query(min_length=1, max_length=80), db=Depends(get_database)):
    """Whether this restaurant runs a points programme (the diner app shows the points card only then)."""
    cafe = await resolve_public_cafe(db, cafe_slug, None)
    cafe_id = str(cafe["_id"])
    if not await service.program_on(db, cafe_id):
        return {"enabled": False}
    rules = await service.rules_for(db, cafe_id)
    return {"enabled": True, "points_per_100": rules["points_per_100"], "point_value_paise": rules["point_value_paise"],
            "referee_points": rules["referee_points"]}


@public_router.post("/otp")
async def send_otp(data: OtpRequest, request: Request, db=Depends(get_database)):
    cafe_id = await _public_cafe(db, data.cafe_slug)
    phone = _phone(data.phone)
    for key, limit in ((f"loyalty-otp-ip:{client_ip(request)}", 10), (f"loyalty-otp:{cafe_id}:{phone}", 3)):
        wait = check_rate_limit(key, limit, 600)
        if wait is not None:
            raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many codes asked for. Try again in a few minutes.",
                                headers={"Retry-After": str(wait)})
    code = f"{secrets.randbelow(1_000_000):06d}"
    await db.loyalty_otps.update_one({"cafe_id": cafe_id, "phone": phone}, {"$set": {
        "hash": service.otp_hash(cafe_id, phone, code), "attempts": 0, "expires_at": utcnow() + timedelta(minutes=OTP_MINUTES)}}, upsert=True)
    if settings.whatsapp_configured:
        from app.modules.briefs.whatsapp import send_template

        ok, why = await send_template(f"91{phone[-10:]}", [code], settings.WHATSAPP_OTP_TEMPLATE)
        if not ok:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Could not send the code. Please try again.")
        return {"sent": True}
    if settings.is_production:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Codes cannot be sent right now")
    return {"sent": False, "dev_code": code}  # local development without WhatsApp only


@public_router.post("/verify")
async def verify_otp(data: OtpVerify, db=Depends(get_database)):
    cafe_id = await _public_cafe(db, data.cafe_slug)
    phone = _phone(data.phone)
    row = await db.loyalty_otps.find_one_and_update({"cafe_id": cafe_id, "phone": phone, "expires_at": {"$gt": utcnow()}, "attempts": {"$lt": 5}},
                                                    {"$inc": {"attempts": 1}})
    if not row or row.get("hash") != service.otp_hash(cafe_id, phone, data.code.strip()):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="That code is wrong or has expired")
    await db.loyalty_otps.delete_one({"_id": row["_id"]})
    await service.account(db, cafe_id, phone)
    return {"token": guest_token(cafe_id, phone), "expires_in": TOKEN_MINUTES * 60}


@public_router.get("/me")
async def my_points(x_loyalty_token: Optional[str] = Header(default=None), db=Depends(get_database)):
    t = read_guest_token(x_loyalty_token)
    rules = await service.rules_for(db, t["cafe_id"])
    acc = await service.account(db, t["cafe_id"], t["phone"])
    history = await db.loyalty_ledger.find({"cafe_id": t["cafe_id"], "phone": t["phone"]}).sort("at", -1).limit(30).to_list(30)
    return {"balance": int(acc.get("balance") or 0), "value_paise": int(acc.get("balance") or 0) * int(rules["point_value_paise"]),
            "referral_code": acc.get("referral_code"), "min_redeem": rules["min_redeem"], "max_redeem_bp": rules["max_redeem_bp"],
            "point_value_paise": rules["point_value_paise"],
            "points_per_100": rules["points_per_100"], "expiry_days": rules["expiry_days"],
            "history": [{"kind": r["kind"], "points": r["points"], "at": r["at"]} for r in history]}


class ReferralIn(BaseModel):
    code: str = Field(min_length=4, max_length=10)
    visitor_id: Optional[str] = Field(default=None, max_length=64)


@public_router.post("/referral")
async def use_referral(data: ReferralIn, x_loyalty_token: Optional[str] = Header(default=None), db=Depends(get_database)):
    t = read_guest_token(x_loyalty_token)
    why = await service.apply_referral(db, t["cafe_id"], t["phone"], data.code, data.visitor_id)
    if why:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=why)
    return {"linked": True}
