from datetime import datetime, timezone
from typing import Any, Dict
import uuid
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from app.database import get_database
from app.modules.auth_tenancy.dependencies import get_current_user, get_customer_session, require_roles
from app.modules.auth_tenancy.models import (
    CustomerSessionInfo,
    CustomerSessionResponse,
    OwnerRegisterRequest,
    StaffUserCreate,
    StaffUserResponse,
    TokenResponse,
    UserRole,
)
from app.modules.auth_tenancy.security import (
    create_access_token,
    create_customer_session_token,
    create_ws_ticket,
    hash_password,
    verify_password,
    verify_qr_token,
)
from app.modules.cafes.repository import CafeRepository, TableRepository

router = APIRouter(prefix="/v1", tags=["Authentication & Tenancy"])


class LoginRequest(BaseModel):
    email: str
    password: str


class SessionCreateRequest(BaseModel):
    qr_token: str


import re

class WSTicketResponse(BaseModel):
    ticket: str
    expires_in_seconds: int = 60


@router.post("/auth/register-owner", response_model=TokenResponse)
async def register_owner(data: OwnerRegisterRequest, db=Depends(get_database)):
    """
    Onboards and registers a new Cafe Owner.
    Atomically creates the Cafe, default Table 1, and the Owner account, returning an immediate JWT token.
    """
    clean_email = data.email.lower().strip()
    existing_user = await db.staff_users.find_one({"email": clean_email})
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An account with this email address already exists",
        )

    cafe_repo = CafeRepository(db)
    table_repo = TableRepository(db)

    # Generate unique slug
    raw_slug = data.cafe_slug or data.cafe_name
    base_slug = re.sub(r"[^a-z0-9]+", "-", raw_slug.lower()).strip("-") or "cafe"
    slug = base_slug
    counter = 1
    while await cafe_repo.get_by_slug(slug):
        slug = f"{base_slug}-{counter}"
        counter += 1

    now = datetime.now(timezone.utc)
    # Default 8 tables provisioned automatically without asking user during onboarding
    tables_count = 8
    business_type = (data.business_type or "restaurant").strip().lower()
    cuisine = (data.cuisine or "Multi-Cuisine").strip()
    tagline = (data.tagline or f"Artisan {business_type.capitalize()} & Handcrafted Dining").strip()

    cafe_doc = {
        "name": data.cafe_name.strip(),
        "slug": slug,
        "business_type": business_type,
        "cuisine": cuisine,
        "tagline": tagline,
        "owner_name": data.name.strip(),
        "email": clean_email,
        "phone": data.phone,
        "city": (data.city or "Bengaluru").strip(),
        "address": data.address,
        "pincode": data.pincode,
        "fssai_no": data.fssai_no,
        "gstin": data.gstin,
        "upi_id": (data.upi_id or "cafe@upi").strip(),
        "bank_name": data.bank_name,
        "account_number": data.account_number,
        "ifsc_code": data.ifsc_code,
        "payment_mode": "pay_now",
        "upsell_level": "normal",
        "tax_config": {
            "gst_enabled": bool(data.gstin),
            "gst_rate_percent": 5.0,
            "service_charge_percent": 0.0,
            "is_composition_scheme": False,
            "gstin": data.gstin,
        },
        "auto_expire_unpaid_minutes": 15,
        "currency": "INR",
        "plan": data.plan or "free",
        "tables_count": tables_count,
        "opening_time": data.opening_time or "10:00 AM",
        "closing_time": data.closing_time or "11:00 PM",
        "platform_status": "pending_approval",
        "status": "pending_approval",
        "platform_is_active": False,
        "created_at": now,
        "updated_at": now,
    }
    cafe_id = await cafe_repo.create(cafe_doc)

    # Provision all tables with pre-signed QR tokens
    for i in range(1, tables_count + 1):
        await table_repo.create_table(cafe_id, {
            "number": str(i),
            "name": f"Table {i}",
            "capacity": 4 if i <= 4 else 6,
            "is_active": True,
        })

    # Seed initial starter menu categories & items for immediate live ordering
    starter_categories = [
        {"name": "Beverages & Brews", "sort_order": 1},
        {"name": "Burgers & Wraps", "sort_order": 2},
        {"name": "Quick Bites & Snacks", "sort_order": 3},
    ]
    cat_map = {}
    for c in starter_categories:
        cat_res = await db.menu_categories.insert_one({
            "cafe_id": cafe_id,
            "name": c["name"],
            "sort_order": c["sort_order"],
            "is_active": True,
            "created_at": now,
        })
        cat_map[c["name"]] = str(cat_res.inserted_id)

    starter_items = [
        {
            "name": "Classic Cold Coffee",
            "category": "Beverages & Brews",
            "description": "Chilled slow-drip espresso blended with whole milk and vanilla ice cream.",
            "price_paise": 12000,
            "dietary": "veg",
            "is_available": True,
            "status": "published",
            "image_url": "/assets/categories/coffee.jpg",
            "sort_order": 1,
        },
        {
            "name": "Signature Crispy Burger",
            "category": "Burgers & Wraps",
            "description": "Herb seasoned patty with crisp lettuce, pickled gherkins and secret sauce.",
            "price_paise": 15900,
            "dietary": "veg",
            "is_available": True,
            "status": "published",
            "image_url": "/assets/categories/burger.jpg",
            "sort_order": 2,
        },
        {
            "name": "Paneer Tikka Roll",
            "category": "Burgers & Wraps",
            "description": "Char-grilled tandoori paneer wrapped in flaky lachha paratha with mint spread.",
            "price_paise": 18900,
            "dietary": "veg",
            "is_available": True,
            "status": "published",
            "image_url": "/assets/categories/chaap.jpg",
            "sort_order": 3,
        },
        {
            "name": "Masala French Fries",
            "category": "Quick Bites & Snacks",
            "description": "Crispy golden cut fries tossed in peri-peri peri and zesty chat seasoning.",
            "price_paise": 9900,
            "dietary": "veg",
            "is_available": True,
            "status": "published",
            "image_url": "/assets/categories/chaat.jpg",
            "sort_order": 4,
        },
    ]
    for item in starter_items:
        await db.menu_items.insert_one({
            "cafe_id": cafe_id,
            "category_id": cat_map.get(item["category"]),
            **item,
            "created_at": now,
            "updated_at": now,
        })

    # Seed starter welcome deal
    await db.deals.insert_one({
        "cafe_id": cafe_id,
        "code": "WELCOME50",
        "title": "Welcome Special - 50% Off",
        "description": "Enjoy 50% off up to Rs 100 on your first order",
        "discount_type": "percentage",
        "discount_value": 50,
        "min_order_paise": 20000,
        "max_discount_paise": 10000,
        "is_active": True,
        "created_at": now,
        "updated_at": now,
    })

    # Create Owner in staff_users collection with is_active=False until platform admin approves
    owner_user = {
        "email": clean_email,
        "name": data.name.strip(),
        "hashed_password": hash_password(data.password),
        "role": UserRole.OWNER.value,
        "cafe_id": cafe_id,
        "phone": data.phone,
        "is_active": False,
        "status": "pending_approval",
        "created_at": now,
    }
    result = await db.staff_users.insert_one(owner_user)

    # Note: Access token is withheld until platform admin explicitly reviews and approves the restaurant
    return TokenResponse(
        access_token="",
        role=UserRole.OWNER,
        cafe_id=cafe_id,
        name=data.name.strip(),
        cafe_name=data.cafe_name.strip(),
        cafe_slug=slug,
        business_type=business_type,
        status="pending_approval",
        message="Aapka restaurant registration safaltapurvak submit ho gaya hai. Platform Admin ke verification aur approval ke baad hi aap login kar payenge.",
    )


@router.post("/auth/login", response_model=TokenResponse)
async def login(data: LoginRequest, db=Depends(get_database)):
    user = await db.staff_users.find_one({"email": data.email.lower().strip()})
    if not user or not verify_password(data.password, user.get("hashed_password", "")):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
        )

    # Check cafe status and verification approval
    cafe = None
    if user.get("cafe_id") and user["cafe_id"] != "platform_admin":
        cafe = await db.cafes.find_one({"_id": ObjectId(user["cafe_id"]) if ObjectId.is_valid(user["cafe_id"]) else user["cafe_id"]})
        if cafe:
            platform_status = (cafe.get("platform_status") or cafe.get("status") or "pending_approval").lower()
            if platform_status in ["pending", "pending_approval"]:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Aapka restaurant registration verification ke liye pending hai. Platform Admin ke approval ke baad hi aap login kar payenge.",
                )
            if platform_status == "rejected":
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Aapka restaurant registration Platform Admin dwara reject kar diya gaya hai. Kripya support se sampark karein.",
                )
            if platform_status in ["suspended", "inactive"] or not cafe.get("platform_is_active", True):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Aapka restaurant account inactive ya suspended hai. Admin se sampark karein.",
                )

    if not user.get("is_active", True) or user.get("status") in ["pending", "pending_approval"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Aapka restaurant registration verification ke liye pending hai. Platform Admin ke approval ke baad hi aap login kar payenge.",
        )

    token = create_access_token({
        "sub": str(user["_id"]),
        "email": user["email"],
        "name": user.get("name", ""),
        "role": user["role"],
        "cafe_id": user["cafe_id"],
    })

    return TokenResponse(
        access_token=token,
        role=UserRole(user["role"]),
        cafe_id=user["cafe_id"],
        name=user.get("name", ""),
        cafe_name=cafe.get("name") if cafe else None,
        cafe_slug=cafe.get("slug") if cafe else None,
        business_type=cafe.get("business_type", "restaurant") if cafe else "restaurant",
        status="approved",
    )


@router.post("/auth/demo-login", response_model=TokenResponse)
async def demo_login(db=Depends(get_database)):
    """Logs in as the authoritative demo cafe owner with a live signed JWT token."""
    cafe = await db.cafes.find_one({"slug": "the-good-food-house"})
    if not cafe:
        cafe = await db.cafes.find_one(sort=[("created_at", 1)])
    cafe_id = str(cafe["_id"]) if cafe else "6ae31ca9fbeef1ac770df592"
    
    owner = await db.staff_users.find_one({"cafe_id": cafe_id, "role": "owner"})
    user_id = str(owner["_id"]) if owner else "demo_owner"
    email = owner.get("email", "owner@goodfoodhouse.com") if owner else "owner@goodfoodhouse.com"
    name = owner.get("name", "The Good Food House Owner") if owner else "Demo Owner"

    token = create_access_token({
        "sub": user_id,
        "email": email,
        "name": name,
        "role": UserRole.OWNER.value,
        "cafe_id": cafe_id,
    })
    return TokenResponse(
        access_token=token,
        role=UserRole.OWNER,
        cafe_id=cafe_id,
        name=name,
        cafe_name=cafe.get("name", "The Good Food House") if cafe else "The Good Food House",
        cafe_slug=cafe.get("slug", "the-good-food-house") if cafe else "the-good-food-house",
        business_type="cafe",
    )


@router.post("/auth/staff", response_model=StaffUserResponse)
async def create_staff(
    data: StaffUserCreate,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    # Enforce that owner can only create staff for their own cafe
    if current_user.role == UserRole.OWNER and data.cafe_id != current_user.cafe_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Owners cannot create staff for another cafe",
        )

    existing = await db.staff_users.find_one({"email": data.email.lower().strip()})
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User with this email already exists",
        )

    doc = {
        "email": data.email.lower().strip(),
        "hashed_password": hash_password(data.password),
        "name": data.name,
        "role": data.role.value,
        "cafe_id": data.cafe_id,
        "is_active": True,
        "created_at": datetime.now(timezone.utc),
    }
    result = await db.staff_users.insert_one(doc)
    return StaffUserResponse(
        id=str(result.inserted_id),
        email=doc["email"],
        name=doc["name"],
        role=data.role,
        cafe_id=doc["cafe_id"],
        is_active=True,
    )


@router.post("/sessions", response_model=CustomerSessionResponse)
async def create_customer_session(data: SessionCreateRequest, db=Depends(get_database)):
    """Customer table entry: validates QR token and issues signed session token."""
    try:
        qr_payload = verify_qr_token(data.qr_token)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    cafe_id = qr_payload["cafe_id"]
    table_id = qr_payload["table_id"]
    table_number = qr_payload["table_number"]

    # Verify table and cafe exist
    cafe_repo = CafeRepository(db)
    cafe = await cafe_repo.get_by_id(cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")

    session_id = str(uuid.uuid4())
    session_token = create_customer_session_token(
        session_id=session_id,
        cafe_id=cafe_id,
        table_id=table_id,
        table_number=table_number,
    )

    return CustomerSessionResponse(
        session_token=session_token,
        session_id=session_id,
        cafe_id=cafe_id,
        table_id=table_id,
        table_number=table_number,
        cafe_name=cafe.get("name"),
    )


@router.post("/ws-ticket", response_model=WSTicketResponse)
async def issue_staff_ws_ticket(
    current_user: StaffUserResponse = Depends(get_current_user),
):
    """Issues single-use WebSocket ticket for staff connection."""
    ticket = create_ws_ticket(
        cafe_id=current_user.cafe_id,
        role=current_user.role.value,
        user_id=current_user.id,
    )
    return WSTicketResponse(ticket=ticket)


@router.post("/customer/ws-ticket", response_model=WSTicketResponse)
async def issue_customer_ws_ticket(
    customer: CustomerSessionInfo = Depends(get_customer_session),
):
    """Issues single-use WebSocket ticket for customer session."""
    ticket = create_ws_ticket(
        cafe_id=customer.cafe_id,
        role="customer",
        session_id=customer.session_id,
    )
    return WSTicketResponse(ticket=ticket)

