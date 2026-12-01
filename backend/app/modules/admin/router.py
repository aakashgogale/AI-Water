import re
import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.modules.privacy import service as privacy
from app.modules.platform.service import get_platform_settings
from app.modules.platform.entitlements import feature_enabled, gate
from app.database import get_database
from app.modules.admin import analytics
from app.modules.admin.models import (
    AdminCafeCreate,
    AdminCafeResponse,
    AdminCafeUpdate,
    AdminCustomerUpdate,
    AdminMarkPaidRequest,
    AdminOrderList,
    AdminOrderStatusRequest,
    AdminOrderSummary,
    CafeStatus,
)
from app.modules.admin.repository import AdminCafeRepository
from app.modules.admin.scope import ensure_same_tenant, resolve_scope
from app.modules.auth_tenancy.dependencies import invalidate_account_cache, require_admin, require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.auth_tenancy.security import hash_password
from app.modules.bills.service import BillService, bill_html
from app.modules.cafes.provisioning import provision_cafe, rollback_cafe, unique_slug
from app.modules.cafes.public import cafe_logo, table_qr_url
from app.modules.cafes.repository import CafeRepository
from app.modules.cafes.upi import cafe_upi_id
from app.modules.money.cafe_gateway import gateway_connected, gateway_of, mode_of
from app.modules.cart.repository import CartRepository
from app.modules.menu.repository import MenuRepository
from app.modules.orders.models import OrderResponse, OrderStatus, PaymentStatus, StatusHistoryEntry
from app.modules.orders.repository import OrderRepository
from app.modules.orders.service import OrderService, normalize_utr, make_order_no
from app.modules.platform.service import audit, get_plan_by_key, oid, resolve_commission_rate
from app.modules.realtime.event_bus import EventBus
from app.modules.realtime import outbox
from app.timeutil import parse_range

router = APIRouter(prefix="/v1/admin", tags=["Admin Platform"])

ORDER_ACCESS = (UserRole.OWNER, UserRole.STAFF, UserRole.PLATFORM_ADMIN)
PENDING_STATES = {"pending", "pending_approval"}


# ----------------------------------------------------------------------------- helpers

def _cafe_status(cafe: Dict[str, Any]) -> CafeStatus:
    raw = str(
        cafe.get("platform_status")
        or cafe.get("status")
        or ("approved" if cafe.get("platform_is_active", False) else "pending_approval")
    ).lower()
    if raw == "pending":
        raw = "pending_approval"
    try:
        return CafeStatus(raw)
    except ValueError:
        return CafeStatus.PENDING_APPROVAL


def _build_cafe_response(
    cafe: Dict[str, Any],
    owner: Optional[Dict[str, Any]] = None,
    metrics: Optional[Dict[str, Any]] = None,
) -> AdminCafeResponse:
    m = metrics or {}
    resolved_email = owner.get("email") if owner else (cafe.get("owner_email") or cafe.get("email"))
    resolved_phone = owner.get("phone") if owner else (cafe.get("owner_phone") or cafe.get("phone"))
    rev_paise = int(m.get("total_revenue_paise", cafe.get("total_revenue_paise", 0)))

    return AdminCafeResponse(
        id=str(cafe["_id"]),
        name=cafe.get("name", ""),
        slug=cafe.get("slug", ""),
        business_type=cafe.get("business_type", "restaurant"),
        cuisine=cafe.get("cuisine", "Multi-Cuisine"),
        tagline=cafe.get("tagline"),
        logo_url=cafe_logo(cafe),
        owner_name=owner.get("name") if owner else cafe.get("owner_name"),
        owner_email=resolved_email,
        owner_phone=resolved_phone,
        phone=resolved_phone,
        email=resolved_email,
        plan=cafe.get("plan", "free"),
        status=_cafe_status(cafe),
        platform_is_active=cafe.get("platform_is_active", True),
        commission_rate=float(cafe.get("commission_rate", 5.0)),
        city=cafe.get("city"),
        address=cafe.get("address"),
        fssai_no=cafe.get("fssai_no"),
        gstin=cafe.get("gstin"),
        upi_id=cafe_upi_id(cafe) or None,  # the sign-up placeholder is shown as "not provided"
        payment_mode=cafe.get("payment_mode") or "pay_now",
        pay_first_active=(cafe.get("payment_mode") or "pay_now") == "pay_now" and (bool(cafe_upi_id(cafe)) or gateway_connected(cafe)),
        # The restaurant's own Razorpay (never the keys): connected, paused or failing, and live or test.
        online_payment={
            "connected": bool(gateway_of(cafe).get("key_id")),
            "active": gateway_connected(cafe),
            "status": gateway_of(cafe).get("status"),
            "mode": mode_of(gateway_of(cafe)["key_id"]) if gateway_of(cafe).get("key_id") else None,
        },
        bank_name=cafe.get("bank_name"),
        opening_time=cafe.get("opening_time"),
        closing_time=cafe.get("closing_time"),
        tables_count=m.get("tables_count", cafe.get("tables_count", 0)),
        total_orders=m.get("total_orders", 0),
        total_revenue_paise=rev_paise,
        total_gmv=round(rev_paise / 100, 2),
        active_tables_now=m.get("active_tables_now", 0),
        is_accepting_orders=cafe.get("is_accepting_orders", True),
        created_at=cafe.get("created_at"),
        updated_at=cafe.get("updated_at"),
    )


async def _cafe_detail(db, cafe_id: str) -> AdminCafeResponse:
    repo = AdminCafeRepository(db)
    cafe = await repo.get_cafe_by_id(cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")
    cid = str(cafe["_id"])
    owner = await db.staff_users.find_one({"cafe_id": cid, "role": UserRole.OWNER.value})
    metrics = await repo.get_cafe_metrics(cid)
    active = (await repo.active_tables_by_cafe([cid])).get(cid, 0)
    response = _build_cafe_response(cafe, owner=owner, metrics={**metrics, "active_tables_now": active})

    tables = await db.tables.find({"cafe_id": cid}).to_list(length=500)
    occupied = {
        str(o["_id"]) for o in await db.orders.aggregate([
            {"$match": {"cafe_id": cid, "order_status": {"$in": ["awaiting_payment", "new", "preparing", "ready", "served"]}}},
            {"$group": {"_id": "$table_number"}},
        ]).to_list(length=500)
    }
    tables.sort(key=lambda t: (len(str(t.get("number"))), str(t.get("number"))))
    response.tables = [
        {
            "id": str(t["_id"]),
            "name": t.get("name") or f"Table {t.get('number')}",
            "number": str(t.get("number")),
            "capacity": t.get("capacity", 4),
            "section": t.get("section", "Main Floor"),
            "is_active": t.get("is_active", True),
            "status": "occupied" if str(t.get("number")) in occupied else "free",
            "qr_url": table_qr_url(cafe.get("slug"), t.get("number")),
        }
        for t in tables
    ]
    staff = await db.staff_users.find({"cafe_id": cid}, {"hashed_password": 0}).to_list(length=200)
    response.staff = [
        {"id": str(s["_id"]), "name": s.get("name"), "role": s.get("role"), "phone": s.get("phone"), "email": s.get("email"), "is_active": s.get("is_active", True)}
        for s in staff
    ]
    return response


async def _apply_cafe_state(db, cafe_id: str, target: CafeStatus) -> None:
    """Single place that flips a cafe's lifecycle state and keeps its staff logins in sync."""
    from app.modules.billing.service import maybe_start_trial

    approved = target == CafeStatus.APPROVED
    await AdminCafeRepository(db).update_cafe(
        cafe_id,
        {
            "platform_status": target.value,
            "status": target.value,
            "platform_is_active": approved,
            "is_active": approved,
        },
    )
    await db.staff_users.update_many(
        {"cafe_id": cafe_id},
        {"$set": {"is_active": approved, "status": target.value if not approved else "approved"}},
    )
    invalidate_account_cache()
    if approved:
        # When it first went live, for "live for N days without an order" on Restaurant health.
        await db.cafes.update_one(
            {"_id": ObjectId(cafe_id) if ObjectId.is_valid(cafe_id) else cafe_id, "approved_at": {"$exists": False}},
            {"$set": {"approved_at": datetime.now(timezone.utc)}},
        )
        await maybe_start_trial(db, cafe_id)
    analytics.reset_overview_cache()


async def _transition_cafe(
    db, actor: StaffUserResponse, cafe_id: str, target: CafeStatus, allowed_from: set, action: str
) -> AdminCafeResponse:
    cafe = await AdminCafeRepository(db).get_cafe_by_id(cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")
    current = _cafe_status(cafe).value
    if current not in allowed_from:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot {action} a cafe that is {current.replace('_', ' ')}",
        )
    await _apply_cafe_state(db, str(cafe["_id"]), target)
    await audit(db, actor, f"cafe.{action}", "cafe", str(cafe["_id"]), {"from": current, "to": target.value})
    return await _cafe_detail(db, str(cafe["_id"]))


def _summarize_order(o: Dict[str, Any], cafe_name: Optional[str], mask: bool = False) -> AdminOrderSummary:
    payments = o.get("payments") or []
    items = [
        {**i, "price": round(i.get("unit_price_paise", 0) / 100, 2)}
        for i in (o.get("items") or [])
    ]
    return AdminOrderSummary(
        id=str(o["_id"]),
        order_no=o.get("order_no") or make_order_no(o["_id"]),
        cafe_id=o.get("cafe_id", ""),
        cafe_name=cafe_name or "Unknown Cafe",
        table_number=str(o.get("table_number", "")),
        order_type=o.get("order_type"),
        token_no=o.get("token_no"),
        pickup_time=o.get("pickup_time"),
        source=o.get("source"),
        order_status=str(o.get("order_status", "")),
        payment_status=str(o.get("payment_status", "")),
        payment_method=(payments[-1].get("method") if payments else None) or o.get("payment_method"),
        utr_number=next((p.get("utr") for p in reversed(payments) if p.get("utr")), None),
        items=items,
        items_summary=", ".join(f"{i.get('quantity', 1)}x {i.get('name', '')}" for i in items),
        subtotal_paise=int(o.get("subtotal_paise", 0)),
        discount_paise=int(o.get("discount_paise", 0)),
        tax_paise=int(o.get("tax_paise", 0)),
        service_charge_paise=int(o.get("service_charge_paise", 0)),
        total_paise=int(o.get("total_paise", 0)),
        payments=payments,
        notes=o.get("special_instructions"),
        customer_name=o.get("customer_name"),
        customer_phone=privacy.mask_phone(o.get("customer_phone")) if mask else o.get("customer_phone"),
        created_at=o.get("created_at", datetime.now(timezone.utc)),
        updated_at=o.get("updated_at"),
    )


def _order_service(db) -> OrderService:
    return OrderService(
        order_repo=OrderRepository(db),
        cart_repo=CartRepository(db),
        menu_repo=MenuRepository(db),
        cafe_repo=CafeRepository(db),
    )


async def _load_order(db, user: StaffUserResponse, order_id: str) -> Dict[str, Any]:
    if not ObjectId.is_valid(order_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    return ensure_same_tenant(user, await db.orders.find_one({"_id": ObjectId(order_id)}), "Order")


# ----------------------------------------------------------------------------- overview

@router.get("/overview")
async def get_dashboard_overview(
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN, UserRole.STAFF, admin_permission="dashboard.view")),
    db=Depends(get_database),
):
    """Platform dashboard for admins; today's cafe numbers (IST business day) for owners and staff."""
    if current_user.role == UserRole.PLATFORM_ADMIN:
        return await analytics.platform_overview(db)
    return await analytics.cafe_overview(db, current_user.cafe_id)


# ----------------------------------------------------------------------------- cafes (platform admin)

@router.get("/cafes", response_model=List[AdminCafeResponse])
async def list_cafes(
    response: Response,
    status_filter: Optional[str] = Query(None, alias="status", description="pending, approved, suspended, rejected or all"),
    plan: Optional[str] = Query(None),
    q: Optional[str] = Query(None, max_length=100),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=200),
    current_user: StaffUserResponse = Depends(require_admin("restaurants.view")),
    db=Depends(get_database),
):
    """Cafes enriched with owner contact info and metrics. Total match count is in X-Total-Count."""
    admin_repo = AdminCafeRepository(db)
    cafes = await admin_repo.get_all_cafes(status_filter=status_filter, plan_filter=plan, search=q, skip=skip, limit=limit)
    if not cafes:
        response.headers["X-Total-Count"] = "0"
        return []

    cafe_ids = [str(c["_id"]) for c in cafes]
    owners = await db.staff_users.find({"cafe_id": {"$in": cafe_ids}, "role": UserRole.OWNER.value}).to_list(length=len(cafe_ids) * 2)
    owners_map = {str(o["cafe_id"]): o for o in owners}
    metrics_map = await admin_repo.get_batch_cafe_metrics(cafe_ids)
    active_map = await admin_repo.active_tables_by_cafe(cafe_ids)

    response.headers["X-Total-Count"] = str(await admin_repo.count_matching(status_filter, plan, q))
    return [
        _build_cafe_response(
            c,
            owner=owners_map.get(str(c["_id"])),
            metrics={**metrics_map.get(str(c["_id"]), {}), "active_tables_now": active_map.get(str(c["_id"]), 0)},
        )
        for c in cafes
    ]


@router.post("/cafes", response_model=AdminCafeResponse, status_code=status.HTTP_201_CREATED)
async def create_cafe(
    data: AdminCafeCreate,
    current_user: StaffUserResponse = Depends(require_admin("restaurants.manage")),
    db=Depends(get_database),
):
    """Registers a cafe on behalf of an owner: approved immediately, with tables, starter menu and owner login."""
    clean_email = data.owner_email.lower().strip()
    if await db.staff_users.find_one({"email": clean_email}, {"_id": 1}):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"An account with email '{clean_email}' already exists")
    plan_key = data.plan.lower().strip()
    if not await get_plan_by_key(db, plan_key):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Unknown plan '{data.plan}'")

    password = data.owner_password or secrets.token_urlsafe(9)
    cafe_doc = {
        "name": data.name.strip(),
        "slug": await unique_slug(db, data.name),
        "business_type": data.business_type.strip().lower(),
        "cuisine": data.cuisine,
        "tagline": data.tagline or f"{data.name.strip()} - Cafe & Dine-in",
        "owner_name": data.owner_name.strip(),
        "owner_email": clean_email,
        "email": clean_email,
        "phone": data.owner_phone,
        "address": data.address,
        "city": data.city,
        "fssai_no": data.fssai_no,
        "gstin": data.gstin,
        "upi_id": data.upi_id or "cafe@upi",
        "bank_name": data.bank_name,
        "opening_time": data.opening_time or "10:00 AM",
        "closing_time": data.closing_time or "11:00 PM",
        "payment_mode": "pay_now",
        "upsell_level": "normal",
        "tax_config": {
            "gst_enabled": bool(data.gstin),
            "gst_rate_percent": 5.0,
            "service_charge_percent": 0.0,
            "is_composition_scheme": False,
            "gstin": data.gstin,
        },
        "plan": plan_key,
        "platform_status": CafeStatus.APPROVED.value,
        "status": CafeStatus.APPROVED.value,
        "platform_is_active": True,
    }
    cafe_doc["commission_rate"] = (
        data.commission_rate if data.commission_rate is not None else await resolve_commission_rate(db, plan_key)
    )

    cafe_id = await provision_cafe(db, cafe_doc, data.tables_count)
    try:
        await db.staff_users.insert_one({
            "email": clean_email,
            "name": data.owner_name.strip(),
            "hashed_password": hash_password(password),
            "role": UserRole.OWNER.value,
            "cafe_id": cafe_id,
            "phone": data.owner_phone,
            "is_active": True,
            "status": "approved",
            "created_at": datetime.now(timezone.utc),
        })
    except Exception as exc:
        await rollback_cafe(db, cafe_id)
        if isinstance(exc, DuplicateKeyError):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="An account with this email already exists")
        raise

    from app.modules.billing.service import maybe_start_trial

    await maybe_start_trial(db, cafe_id)
    await audit(db, current_user, "cafe.create", "cafe", cafe_id, {"plan": plan_key})
    analytics.reset_overview_cache()
    detail = await _cafe_detail(db, cafe_id)
    if not data.owner_password:
        detail.temporary_password = password  # shown once so the admin can hand it to the owner
    return detail


@router.get("/cafes/{cafe_id}", response_model=AdminCafeResponse)
async def get_cafe(
    cafe_id: str,
    current_user: StaffUserResponse = Depends(require_admin("restaurants.view")),
    db=Depends(get_database),
):
    return await _cafe_detail(db, cafe_id)


@router.patch("/cafes/{cafe_id}", response_model=AdminCafeResponse)
async def update_cafe(
    cafe_id: str,
    updates: AdminCafeUpdate,
    current_user: StaffUserResponse = Depends(require_admin("restaurants.manage")),
    db=Depends(get_database),
):
    """Change a cafe's plan, commission rate, lifecycle state, or how its diners pay (payment mode and UPI ID)."""
    admin_repo = AdminCafeRepository(db)
    cafe = await admin_repo.get_cafe_by_id(cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")

    update_dict = updates.model_dump(exclude_unset=True)
    if not update_dict:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields provided for update")

    target_status = update_dict.pop("status", None)
    active_flag = update_dict.pop("platform_is_active", None)
    if "plan" in update_dict:
        update_dict["plan"] = update_dict["plan"].lower().strip()
        if not await get_plan_by_key(db, update_dict["plan"]):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Unknown plan '{updates.plan}'")
    if update_dict.get("upi_id") is not None:
        update_dict["upi_id"] = update_dict["upi_id"].strip()
    if update_dict:
        await admin_repo.update_cafe(str(cafe["_id"]), update_dict)
        from app.modules.platform.entitlements import invalidate_entitlements

        invalidate_entitlements(str(cafe["_id"]))
        if {"payment_mode", "upi_id"} & set(update_dict):
            await CafeRepository(db).bump_cache_version(str(cafe["_id"]))  # diners see the new way to pay at once

    if target_status is not None:
        await _apply_cafe_state(db, str(cafe["_id"]), CafeStatus(target_status))
    elif active_flag is not None:
        await _apply_cafe_state(db, str(cafe["_id"]), CafeStatus.APPROVED if active_flag else CafeStatus.SUSPENDED)

    await audit(db, current_user, "cafe.update", "cafe", str(cafe["_id"]), updates.model_dump(exclude_unset=True, mode="json"))
    analytics.reset_overview_cache()
    return await _cafe_detail(db, str(cafe["_id"]))


@router.post("/cafes/{cafe_id}/approve", response_model=AdminCafeResponse)
async def approve_cafe(
    cafe_id: str,
    current_user: StaffUserResponse = Depends(require_admin("restaurants.manage")),
    db=Depends(get_database),
):
    """Approves onboarding (or re-activates a suspended/rejected cafe) and enables its owner and staff logins."""
    return await _transition_cafe(
        db, current_user, cafe_id, CafeStatus.APPROVED,
        {"pending", "pending_approval", "suspended", "rejected"}, "approve",
    )


@router.post("/cafes/{cafe_id}/reject", response_model=AdminCafeResponse)
async def reject_cafe(
    cafe_id: str,
    current_user: StaffUserResponse = Depends(require_admin("restaurants.manage")),
    db=Depends(get_database),
):
    return await _transition_cafe(db, current_user, cafe_id, CafeStatus.REJECTED, PENDING_STATES, "reject")


@router.post("/cafes/{cafe_id}/suspend", response_model=AdminCafeResponse)
async def suspend_cafe(
    cafe_id: str,
    current_user: StaffUserResponse = Depends(require_admin("restaurants.manage")),
    db=Depends(get_database),
):
    return await _transition_cafe(db, current_user, cafe_id, CafeStatus.SUSPENDED, {"approved"}, "suspend")


# ----------------------------------------------------------------------------- orders

@router.get("/orders", response_model=AdminOrderList)
async def list_admin_orders(
    cafe_id: Optional[str] = Query(None, description="Platform admins: narrow to one cafe"),
    legacy_status: Optional[str] = Query(None, alias="status", description="Legacy single order status filter"),
    order_status: Optional[str] = Query(None, description="Comma separated order statuses"),
    payment_status: Optional[str] = Query(None, description="Comma separated payment statuses"),
    table_number: Optional[str] = Query(None, max_length=10),
    q: Optional[str] = Query(None, max_length=60, description="Customer name, phone or order number"),
    date_from: Optional[str] = Query(None, description="YYYY-MM-DD (IST day) or ISO timestamp"),
    date_to: Optional[str] = Query(None, description="YYYY-MM-DD (inclusive IST day) or ISO timestamp"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    current_user: StaffUserResponse = Depends(require_roles(*ORDER_ACCESS, admin_permission="orders.view")),
    db=Depends(get_database),
):
    query: Dict[str, Any] = {}
    scope = resolve_scope(current_user, cafe_id)
    if scope:
        query["cafe_id"] = scope

    statuses = [s.strip().lower() for s in (order_status or legacy_status or "").split(",") if s.strip() and s.strip().lower() != "all"]
    if statuses:
        query["order_status"] = {"$in": statuses} if len(statuses) > 1 else statuses[0]
    pay_statuses = [s.strip().lower() for s in (payment_status or "").split(",") if s.strip()]
    if pay_statuses:
        query["payment_status"] = {"$in": pay_statuses} if len(pay_statuses) > 1 else pay_statuses[0]
    if table_number:
        query["table_number"] = table_number.strip()
    if q:
        pattern = re.escape(q.strip())
        ors: List[Dict[str, Any]] = [
            {"customer_name": {"$regex": pattern, "$options": "i"}},
            {"customer_phone": {"$regex": pattern, "$options": "i"}},
            {"order_no": {"$regex": pattern, "$options": "i"}},
        ]
        if ObjectId.is_valid(q.strip()):
            ors.append({"_id": ObjectId(q.strip())})
        query["$or"] = ors
    try:
        start, end = parse_range(date_from, end=False), parse_range(date_to, end=True)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    if start or end:
        query["created_at"] = {k: v for k, v in (("$gte", start), ("$lt", end)) if v}

    cursor = db.orders.find(query, {"status_history": 0, "public_token": 0}).sort("created_at", -1).skip(skip).limit(limit)
    orders = await cursor.to_list(length=limit)
    total = await db.orders.count_documents(query)
    if not orders:
        return AdminOrderList(orders=[], total=total)

    cafe_ids = list({o["cafe_id"] for o in orders if o.get("cafe_id")})
    cafes = await db.cafes.find({"_id": {"$in": [oid(c) for c in cafe_ids]}}, {"name": 1}).to_list(length=len(cafe_ids))
    names = {str(c["_id"]): c.get("name", "Unknown") for c in cafes}
    mask = current_user.role == UserRole.PLATFORM_ADMIN and (await get_platform_settings(db)).get("privacy_mask_for_admins", True)
    return AdminOrderList(orders=[_summarize_order(o, names.get(o.get("cafe_id")), mask) for o in orders], total=total)


@router.get("/orders/{order_id}", response_model=OrderResponse)
async def get_admin_order(
    order_id: str,
    current_user: StaffUserResponse = Depends(require_roles(*ORDER_ACCESS, admin_permission="orders.view")),
    db=Depends(get_database),
):
    order = await _load_order(db, current_user, order_id)
    order["id"] = str(order["_id"])
    if current_user.role == UserRole.PLATFORM_ADMIN and (await get_platform_settings(db)).get("privacy_mask_for_admins", True):
        order["customer_phone"] = privacy.mask_phone(order.get("customer_phone"))
    return OrderResponse(**order)


@router.post("/orders/{order_id}/status", response_model=OrderResponse)
async def set_admin_order_status(
    order_id: str,
    data: AdminOrderStatusRequest,
    current_user: StaffUserResponse = Depends(require_roles(*ORDER_ACCESS, admin_permission="orders.manage")),
    db=Depends(get_database),
):
    """Moves an order through the kitchen state machine on behalf of any cafe (platform admin) or the user's own."""
    order = await _load_order(db, current_user, order_id)
    try:
        target = OrderStatus(data.status.lower().strip())
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Unknown order status '{data.status}'")
    entry = outbox.new_entry("order.status_changed", {"order_id": order_id, "to_status": target.value})
    try:
        updated = await _order_service(db).transition_order(
            cafe_id=order["cafe_id"],
            order_id=order_id,
            to_status=target,
            actor_type="platform_admin" if current_user.role == UserRole.PLATFORM_ADMIN else "staff",
            actor_id=current_user.id,
            actor_name=current_user.name,
            notes=data.notes,
            outbox_entry=entry,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    await outbox.dispatch(
        db,
        order["cafe_id"],
        order_id,
        entry,
        event_type="order.status_changed",
        data={
            "order_id": order_id,
            "session_id": updated.get("session_id"),
            "order_status": updated.get("order_status"),
            "to_status": target.value,
        },
    )
    updated["id"] = str(updated["_id"])
    return OrderResponse(**updated)


@router.post("/orders/{order_id}/mark-paid", response_model=OrderResponse)
async def mark_order_paid(
    order_id: str,
    data: AdminMarkPaidRequest,
    current_user: StaffUserResponse = Depends(require_roles(*ORDER_ACCESS, admin_permission="payments.manage")),
    db=Depends(get_database),
):
    """Records a payment collected outside the verified UPI flow (cash, card, or confirmed UPI)."""
    order = await _load_order(db, current_user, order_id)
    method = data.method.lower().strip()
    try:
        utr = normalize_utr(data.utr) if method == "manual_upi" else None
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    now = datetime.now(timezone.utc)
    actor = current_user.name or current_user.email
    payment_entry = {
        "attempt_id": secrets.token_hex(4),
        "method": method,
        "amount_paise": order.get("total_paise", 0),
        "utr": utr,  # None for cash/card: the unique UTR index only covers real references
        "submitted_at": now,
        "verified_by": actor,
        "verified_at": now,
    }
    history = StatusHistoryEntry(
        status="payment:paid",
        actor_type="platform_admin" if current_user.role == UserRole.PLATFORM_ADMIN else "staff",
        actor_id=current_user.id,
        actor_name=current_user.name,
        timestamp=now,
        notes=f"Marked as paid via {method} by {actor}",
    ).model_dump()

    set_fields: Dict[str, Any] = {
        "payment_status": PaymentStatus.PAID.value,
        "payment_method": method,
        "updated_at": now,
    }
    # The payment can release the order to the kitchen: its event is saved with the payment.
    entry = outbox.new_entry("payment.approved", {"order_id": order_id})
    pushes: Dict[str, Any] = {"payments": payment_entry, "status_history": history, **outbox.push_entry(entry)}
    released = order.get("order_status") == OrderStatus.AWAITING_PAYMENT.value
    if released:
        set_fields["order_status"] = OrderStatus.NEW.value

    try:
        # Guarded compare-and-set: a double click or a concurrent verification cannot record two payments.
        updated = await db.orders.find_one_and_update(
            {
                "_id": order["_id"],
                "payment_status": {"$nin": [PaymentStatus.PAID.value, PaymentStatus.VERIFIED.value]},
                "order_status": {"$nin": [OrderStatus.CANCELLED.value, OrderStatus.EXPIRED.value]},
            },
            {"$set": set_fields, "$push": pushes},
            return_document=ReturnDocument.AFTER,
        )
    except DuplicateKeyError:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This UTR has already been used for another order")
    if not updated:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Order is already paid, cancelled or expired")

    await audit(db, current_user, "order.mark_paid", "order", order_id, {"method": method, "amount_paise": order.get("total_paise", 0)})
    await outbox.dispatch(
        db,
        order["cafe_id"],
        order["_id"],
        entry,
        event_type="payment.approved",
        data={
            "order_id": order_id,
            "session_id": updated.get("session_id"),
            "order_status": updated.get("order_status"),
            "payment_status": updated.get("payment_status"),
            "forced_by_admin": current_user.role == UserRole.PLATFORM_ADMIN,
        },
    )
    updated["id"] = str(updated["_id"])
    return OrderResponse(**updated)


@router.get("/bills/{order_id}/print")
async def get_admin_printable_bill(
    order_id: str,
    current_user: StaffUserResponse = Depends(require_roles(*ORDER_ACCESS, admin_permission="orders.view")),
    db=Depends(get_database),
):
    order = await _load_order(db, current_user, order_id)
    bill_service = BillService(db=db, order_repo=OrderRepository(db), cafe_repo=CafeRepository(db))
    try:
        bill = await bill_service.get_or_generate_bill(order["cafe_id"], order_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    return Response(content=await bill_html(db, bill), media_type="text/html")


# ----------------------------------------------------------------------------- reports

@router.get("/reports/summary")
async def get_reports_summary(
    date_from: Optional[str] = Query(None, description="YYYY-MM-DD (IST day) or ISO timestamp"),
    date_to: Optional[str] = Query(None, description="YYYY-MM-DD (inclusive IST day) or ISO timestamp"),
    cafe_id: Optional[str] = Query(None, description="Platform admins: narrow to one cafe"),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.STAFF, UserRole.PLATFORM_ADMIN, admin_permission="finance.view")),
    db=Depends(get_database),
):
    """Owners; staff with the Reports right (checked by the permission rules); platform admins with finance.view."""
    try:
        start, end = parse_range(date_from, end=False), parse_range(date_to, end=True)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    scope = resolve_scope(current_user, cafe_id)
    # AI waiter, suggestion and guest insights follow the restaurant's plan (Growth insights); admins see all.
    unlocked = current_user.role == UserRole.PLATFORM_ADMIN or not scope or await feature_enabled(db, scope, "advanced_analytics")
    return await analytics.report_summary(db, scope, start, end, growth_unlocked=unlocked)


# ----------------------------------------------------------------------------- customers

@router.get("/customers")
async def list_customers(
    q: Optional[str] = Query(None, max_length=60, description="Search by customer name or phone"),
    consent_only: bool = Query(False, description="Only customers who granted marketing consent"),
    cafe_id: Optional[str] = Query(None, description="Platform admins: narrow to one cafe"),
    limit: int = Query(100, ge=1, le=500),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN, admin_permission="customers.view")),
    db=Depends(get_database),
):
    await gate(db, current_user, "guest_crm", "The guest list")
    rows = await analytics.customer_directory(db, resolve_scope(current_user, cafe_id), q, consent_only, limit)
    is_admin = current_user.role == UserRole.PLATFORM_ADMIN
    if is_admin and (await get_platform_settings(db)).get("privacy_mask_for_admins", True):
        # Platform admins see diners masked; the full number needs privacy.reveal and a reason.
        for r in rows:
            r["phone"] = privacy.mask_phone(r.get("phone"))
            r["email"] = privacy.mask_email(r.get("email"))
            r["masked"] = True
    await privacy.log_access(db, current_user, "list", cafe_id=resolve_scope(current_user, cafe_id), count=len(rows),
                             detail=f"search: {q}" if q else ("consenting only" if consent_only else None))
    return rows


@router.patch("/customers/{customer_id}")
async def update_customer(
    customer_id: str,
    data: AdminCustomerUpdate,
    current_user: StaffUserResponse = Depends(require_admin("customers.manage")),
    db=Depends(get_database),
):
    """Blocks (inactive) or re-enables a diner: blocked phone numbers cannot place new public orders."""
    updated = await db.customers.find_one_and_update(
        {"_id": oid(customer_id)},
        {"$set": {"status": data.status, "updated_at": datetime.now(timezone.utc)}},
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found")
    await audit(db, current_user, "customer.status", "customer", customer_id, {"status": data.status})
    return {"id": str(updated["_id"]), "name": updated.get("name"), "phone": updated.get("phone"), "status": updated["status"]}
