from datetime import datetime, timezone
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError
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
from app.modules.auth_tenancy.sessions import open_session
from app.modules.auth_tenancy import permissions as staff_permissions
from app.modules.admin_security.service import password_sign_in as admin_password_sign_in
from app.modules.platform.service import get_platform_settings
from app.modules.cafes.provisioning import provision_cafe, rollback_cafe, unique_slug
from app.modules.cafes.public import cafe_is_live, resolve_public_cafe
from app.modules.cafes.repository import CafeRepository
from app.ratelimit import login_rate_limit, public_write_rate_limit, register_rate_limit

router = APIRouter(prefix="/v1", tags=["Authentication & Tenancy"])

# Verifying against a real hash for unknown emails keeps response time uniform (no user enumeration).
_DUMMY_HASH = hash_password("not-a-real-password")

PENDING_MESSAGE = (
    "Aapka restaurant registration verification ke liye pending hai. "
    "Platform Admin ke approval ke baad hi aap login kar payenge."
)


class LoginRequest(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=128)


class SessionCreateRequest(BaseModel):
    qr_token: str = Field(max_length=2048)


class PublicSessionRequest(BaseModel):
    cafe_slug: str = Field(min_length=1, max_length=80)
    table_number: str = Field(min_length=1, max_length=10)


class WSTicketResponse(BaseModel):
    ticket: str
    expires_in_seconds: int = 60


def _oid(value: str):
    return ObjectId(value) if ObjectId.is_valid(value) else value


@router.post("/auth/register-owner", response_model=TokenResponse, dependencies=[Depends(register_rate_limit)])
async def register_owner(data: OwnerRegisterRequest, db=Depends(get_database)):
    """
    Onboards a new Cafe Owner. Atomically-ish creates the cafe, its tables, a starter menu and the owner
    account. No token is issued: the owner can only sign in after a platform admin approves the cafe.
    """
    clean_email = data.email.lower().strip()
    if await db.staff_users.find_one({"email": clean_email}, {"_id": 1}):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="An account with this email address already exists")

    slug = await unique_slug(db, data.cafe_slug or data.cafe_name)
    business_type = (data.business_type or "restaurant").strip().lower()
    now = datetime.now(timezone.utc)

    cafe_doc = {
        "name": data.cafe_name.strip(),
        "slug": slug,
        "business_type": business_type,
        "cuisine": (data.cuisine or "Multi-Cuisine").strip(),
        "tagline": (data.tagline or "").strip() or None,  # never invented: it shows on the diner welcome page
        "owner_name": data.name.strip(),
        "email": clean_email,
        "owner_email": clean_email,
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
        "plan": data.plan or "free",
        "opening_time": data.opening_time or "10:00 AM",
        "closing_time": data.closing_time or "11:00 PM",
        "platform_status": "pending_approval",
        "status": "pending_approval",
        "platform_is_active": False,
    }

    cafe_id = await provision_cafe(db, cafe_doc, data.tables_count or 0)
    try:
        await db.staff_users.insert_one({
            "email": clean_email,
            "name": data.name.strip(),
            "hashed_password": hash_password(data.password),
            "role": UserRole.OWNER.value,
            "cafe_id": cafe_id,
            "phone": data.phone,
            "is_active": False,
            "status": "pending_approval",
            "created_at": now,
        })
    except DuplicateKeyError:
        await rollback_cafe(db, cafe_id)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="An account with this email address already exists")
    except Exception:
        await rollback_cafe(db, cafe_id)
        raise

    return TokenResponse(
        access_token="",
        role=UserRole.OWNER,
        cafe_id=cafe_id,
        name=data.name.strip(),
        cafe_name=data.cafe_name.strip(),
        cafe_slug=slug,
        business_type=business_type,
        status="pending_approval",
        message=PENDING_MESSAGE,
    )


@router.post("/auth/login", response_model=TokenResponse, dependencies=[Depends(login_rate_limit)])
async def login(data: LoginRequest, request: Request, db=Depends(get_database)):
    user = await db.staff_users.find_one({"email": data.email.lower().strip()})
    password_ok = verify_password(data.password, (user or {}).get("hashed_password") or _DUMMY_HASH)
    if user and user.get("role") == UserRole.PLATFORM_ADMIN.value:
        # Admins go on to a password change and/or 2FA, and every attempt lands in their sign-in history.
        require_2fa = bool((await get_platform_settings(db)).get("require_admin_2fa", True))
        return await admin_password_sign_in(db, request, user, password_ok, data.password, require_2fa)
    if not user or not password_ok:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Incorrect email or password")

    cafe = None
    if user.get("cafe_id") and user["cafe_id"] != "platform_admin":
        cafe = await db.cafes.find_one({"_id": _oid(user["cafe_id"])})
        if cafe:
            platform_status = (cafe.get("platform_status") or cafe.get("status") or "pending_approval").lower()
            if platform_status in ("pending", "pending_approval"):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=PENDING_MESSAGE)
            if platform_status == "rejected":
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Aapka restaurant registration Platform Admin dwara reject kar diya gaya hai. Kripya support se sampark karein.",
                )
            if not cafe_is_live(cafe):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Aapka restaurant account inactive ya suspended hai. Admin se sampark karein.",
                )

    if user.get("status") in ("pending", "pending_approval"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=PENDING_MESSAGE)
    if not user.get("is_active", True):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This account has been deactivated. Please contact your manager.")

    await db.staff_users.update_one({"_id": user["_id"]}, {"$set": {"last_login_at": datetime.now(timezone.utc)}})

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


@router.post("/auth/staff", response_model=StaffUserResponse)
async def create_staff(
    data: StaffUserCreate,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    if data.role == UserRole.PLATFORM_ADMIN:
        # Admins are added from Admins & Roles, with a role, a one-time password and 2FA at first sign-in.
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Add platform admins from Admins & Roles in the admin console.",
        )
    # Owners can only add floor staff to their own cafe; they can never mint owners or admins.
    if current_user.role == UserRole.OWNER:
        if data.cafe_id and data.cafe_id != current_user.cafe_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Owners cannot create staff for another cafe")
        if data.role != UserRole.STAFF:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Owners can only create staff accounts")
        cafe_id = current_user.cafe_id
    else:
        cafe_id = data.cafe_id or current_user.cafe_id
        if data.role != UserRole.PLATFORM_ADMIN and not await CafeRepository(db).get_by_id(cafe_id):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")

    if data.role == UserRole.STAFF and current_user.role != UserRole.PLATFORM_ADMIN:
        from app.modules.platform.entitlements import check_count

        current = await db.staff_users.count_documents({"cafe_id": cafe_id, "role": "staff", "is_active": {"$ne": False}})
        await check_count(db, cafe_id, "max_staff", current, 1, "staff logins")
    email = data.email.lower().strip()
    doc = {
        "email": email,
        "hashed_password": hash_password(data.password),
        "name": data.name.strip(),
        "role": data.role.value,
        "cafe_id": "platform_admin" if data.role == UserRole.PLATFORM_ADMIN else cafe_id,
        "is_active": True,
        "created_at": datetime.now(timezone.utc),
    }
    granted = None
    if data.role == UserRole.STAFF:
        granted = staff_permissions.to_save(data.permissions)
        doc["permissions"] = granted
        if data.assigned_tables:
            doc["assigned_tables"] = sorted({str(t).strip() for t in data.assigned_tables if str(t).strip()})
    try:
        result = await db.staff_users.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="User with this email already exists")
    return StaffUserResponse(
        id=str(result.inserted_id),
        email=email,
        name=doc["name"],
        role=data.role,
        cafe_id=doc["cafe_id"],
        is_active=True,
        created_at=doc["created_at"],
        permissions=granted,
        assigned_tables=doc.get("assigned_tables"),
    )


@router.get("/auth/me")
async def who_am_i(current_user: StaffUserResponse = Depends(get_current_user), db=Depends(get_database)):
    """
    The signed-in panel user and what they may use: the panel hides what a staff login can't open (the server
    refuses it anyway). `permissions` is null for owners (everything). `catalog` lists every staff permission.
    """
    return {
        "id": current_user.id,
        "name": current_user.name,
        "email": current_user.email,
        "role": current_user.role.value,
        "cafe_id": current_user.cafe_id,
        "permissions": current_user.permissions,
        "catalog": staff_permissions.catalog(),
        # Captains: the tables the owner gave them (empty = all).
        "assigned_tables": ((await db.staff_users.find_one({"email": current_user.email, "cafe_id": current_user.cafe_id},
                                                           {"assigned_tables": 1}) or {}).get("assigned_tables") or [])
        if current_user.role == UserRole.STAFF else [],
    }


@router.post("/sessions", response_model=CustomerSessionResponse)
async def create_customer_session(data: SessionCreateRequest, db=Depends(get_database)):
    """Customer table entry: validates the QR token against the table's current QR and issues a session."""
    try:
        qr_payload = verify_qr_token(data.qr_token)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    cafe_id = qr_payload["cafe_id"]
    table_id = qr_payload["table_id"]
    table_number = qr_payload["table_number"]

    cafe = await CafeRepository(db).get_by_id(cafe_id)
    if not cafe or not cafe_is_live(cafe):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")

    # A regenerated QR replaces the stored token, so stickers that were reprinted stop working.
    table = await db.tables.find_one({"_id": _oid(table_id), "cafe_id": cafe_id})
    if not table or table.get("qr_token") != data.qr_token or not table.get("is_active", True):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This QR code is no longer valid. Please ask the staff for the current one.")

    return await _issue_customer_session(db, cafe, table_id, table_number)


async def _issue_customer_session(db, cafe, table_id: str, table_number: str) -> CustomerSessionResponse:
    cafe_id = str(cafe["_id"])
    stored = await open_session(db, cafe_id, table_id, table_number)
    session_token = create_customer_session_token(
        session_id=stored["session_id"],
        cafe_id=cafe_id,
        table_id=table_id,
        table_number=table_number,
    )
    await db.qr_scans.insert_one({"cafe_id": cafe_id, "table_id": table_id, "created_at": datetime.now(timezone.utc)})

    return CustomerSessionResponse(
        session_token=session_token,
        session_id=stored["session_id"],
        cafe_id=cafe_id,
        table_id=table_id,
        table_number=table_number,
        cafe_name=cafe.get("name"),
        expires_at=stored["expires_at"],
    )


@router.post("/public/sessions", response_model=CustomerSessionResponse, dependencies=[Depends(public_write_rate_limit)])
async def create_public_session(data: PublicSessionRequest, db=Depends(get_database)):
    """
    Session for diners who arrive through the table link (?cafe=<slug>&table=<n>) rather than by scanning a
    signed QR token. It unlocks the AI waiter, cart and bill endpoints for that one table.
    """
    cafe = await resolve_public_cafe(db, data.cafe_slug)
    cafe_id = str(cafe["_id"])
    table = await db.tables.find_one({"cafe_id": cafe_id, "number": data.table_number.strip()})
    if not table or not table.get("is_active", True):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown table. Please rescan the QR code.")
    return await _issue_customer_session(db, cafe, str(table["_id"]), str(table["number"]))


@router.post("/ws-ticket", response_model=WSTicketResponse)
async def issue_staff_ws_ticket(
    current_user: StaffUserResponse = Depends(get_current_user),
):
    """Issues a short-lived WebSocket ticket for staff connection."""
    ticket = create_ws_ticket(
        cafe_id=current_user.cafe_id,
        role="support_view" if current_user.read_only else current_user.role.value,
        user_id=current_user.id,
    )
    return WSTicketResponse(ticket=ticket)


@router.post("/customer/ws-ticket", response_model=WSTicketResponse)
async def issue_customer_ws_ticket(
    customer: CustomerSessionInfo = Depends(get_customer_session),
):
    """Issues a short-lived WebSocket ticket for a customer session."""
    ticket = create_ws_ticket(
        cafe_id=customer.cafe_id,
        role="customer",
        session_id=customer.session_id,
        table_id=customer.table_id,
    )
    return WSTicketResponse(ticket=ticket)
