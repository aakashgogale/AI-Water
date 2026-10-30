from datetime import datetime, timezone
import re
from typing import Any, Dict, List, Optional
import uuid
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.database import get_database
from app.modules.admin.models import (
    AdminCafeCreate,
    AdminCafeResponse,
    AdminCafeUpdate,
    AdminCategoryUpdate,
    AdminMarkPaidRequest,
    AdminOrderSummary,
    AdminTableUpdate,
    CafeStatus,
    DashboardOverview,
    ReportSummary,
    StaffCallResponse,
    StaffCallStatus,
)
from app.modules.admin.repository import AdminCafeRepository, StaffCallRepository
from app.modules.auth_tenancy.dependencies import get_current_user, require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.auth_tenancy.security import create_qr_token, hash_password
from app.modules.cafes.models import TableResponse
from app.modules.cafes.repository import CafeRepository, TableRepository
from app.modules.menu.models import MenuCategoryResponse, MenuItemResponse
from app.modules.orders.models import OrderResponse, OrderStatus, PaymentStatus, StatusHistoryEntry
from app.modules.realtime.event_bus import EventBus

router = APIRouter(prefix="/v1/admin", tags=["Admin Platform"])


def _to_oid(val: str):
    return ObjectId(val) if ObjectId.is_valid(val) else val


def _build_cafe_response(
    cafe: Dict[str, Any],
    owner: Optional[Dict[str, Any]] = None,
    metrics: Optional[Dict[str, Any]] = None,
) -> AdminCafeResponse:
    cid = str(cafe["_id"])
    m = metrics or {}
    status_str = cafe.get("platform_status") or cafe.get("status") or ("approved" if cafe.get("platform_is_active", False) else "pending_approval")
    try:
        c_status = CafeStatus(status_str.lower())
    except ValueError:
        c_status = CafeStatus.PENDING_APPROVAL

    resolved_owner_name = owner.get("name") if owner else cafe.get("owner_name")
    resolved_email = owner.get("email") if owner else (cafe.get("owner_email") or cafe.get("email"))
    resolved_phone = owner.get("phone") if owner else (cafe.get("owner_phone") or cafe.get("phone"))
    rev_paise = m.get("total_revenue_paise", cafe.get("total_revenue_paise", 0))

    return AdminCafeResponse(
        id=cid,
        name=cafe.get("name", ""),
        slug=cafe.get("slug", ""),
        business_type=cafe.get("business_type", "restaurant"),
        cuisine=cafe.get("cuisine", "Multi-Cuisine"),
        tagline=cafe.get("tagline"),
        owner_name=resolved_owner_name,
        owner_email=resolved_email,
        owner_phone=resolved_phone,
        phone=resolved_phone,
        email=resolved_email,
        plan=cafe.get("plan", "free"),
        status=c_status,
        platform_is_active=cafe.get("platform_is_active", True),
        commission_rate=float(cafe.get("commission_rate", 5.0)),
        city=cafe.get("city"),
        address=cafe.get("address"),
        fssai_no=cafe.get("fssai_no"),
        gstin=cafe.get("gstin"),
        upi_id=cafe.get("upi_id"),
        bank_name=cafe.get("bank_name"),
        opening_time=cafe.get("opening_time"),
        closing_time=cafe.get("closing_time"),
        tables_count=m.get("tables_count", cafe.get("tables_count", 0)),
        total_orders=m.get("total_orders", 0),
        total_revenue_paise=rev_paise,
        total_gmv=round(rev_paise / 100, 2),
        created_at=cafe.get("created_at"),
        updated_at=cafe.get("updated_at"),
    )


# 1. Platform Dashboard Overview
@router.get("/overview")
async def get_dashboard_overview(
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN, UserRole.STAFF)),
    db=Depends(get_database),
):
    """Platform / Cafe dashboard stats (gross sales, orders today, active orders, open calls)."""
    if current_user.role == UserRole.PLATFORM_ADMIN:
        admin_repo = AdminCafeRepository(db)
        stats = await admin_repo.get_dashboard_overview()
        return stats

    # Cafe-specific overview for Restaurant Owner / Staff
    cafe_id = current_user.cafe_id
    today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    
    # Orders today
    today_orders = await db.orders.find({
        "cafe_id": cafe_id,
        "created_at": {"$gte": today_start}
    }).to_list(length=1000)

    gross_sales = sum(o.get("total_paise", 0) for o in today_orders if o.get("order_status") != "cancelled")
    collected = sum(o.get("total_paise", 0) for o in today_orders if o.get("payment_status") == "paid")
    outstanding = gross_sales - collected

    # Active breakdown
    active_cursor = db.orders.find({
        "cafe_id": cafe_id,
        "order_status": {"$in": ["new", "preparing", "ready", "served", "awaiting_payment"]}
    })
    active_orders = await active_cursor.to_list(length=500)
    
    active_map = {"new": 0, "preparing": 0, "ready": 0, "served": 0, "awaiting_payment": 0}
    for o in active_orders:
        st = o.get("order_status", "new")
        if st in active_map:
            active_map[st] += 1

    open_calls = await db.staff_calls.count_documents({"cafe_id": cafe_id, "status": "open"})
    avg_val = int(gross_sales / max(1, len(today_orders))) if today_orders else 0

    return {
        "gross_sales_paise": gross_sales,
        "orders": len(today_orders),
        "collected_paise": collected,
        "outstanding_paise": max(0, outstanding),
        "avg_order_value_paise": avg_val,
        "avg_prep_minutes": 12,
        "cancelled": sum(1 for o in today_orders if o.get("order_status") == "cancelled"),
        "active": active_map,
        "payments_to_verify": sum(1 for o in today_orders if o.get("payment_status") == "verification_required"),
        "open_calls": open_calls,
        "total_revenue_today_paise": gross_sales,
        "total_orders_today": len(today_orders),
    }


# 2. List all cafes with pagination
@router.get("/cafes", response_model=List[AdminCafeResponse])
async def list_cafes(
    status: Optional[str] = Query(None, description="Filter by status: pending, approved, suspended, rejected, all"),
    plan: Optional[str] = Query(None, description="Filter by subscription plan"),
    q: Optional[str] = Query(None, description="Search cafes by name, slug, email, phone, city"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """List all cafes with pagination, enriched with owner contact info and metrics."""
    admin_repo = AdminCafeRepository(db)
    cafes = await admin_repo.get_all_cafes(
        status_filter=status,
        plan_filter=plan,
        search=q,
        skip=skip,
        limit=limit,
    )
    if not cafes:
        return []

    cafe_ids = [str(c["_id"]) for c in cafes]

    # Batch query owners
    owners_cursor = db.staff_users.find({"cafe_id": {"$in": cafe_ids}, "role": UserRole.OWNER.value})
    owners_list = await owners_cursor.to_list(length=len(cafe_ids))
    owners_map = {str(o["cafe_id"]): o for o in owners_list}

    # Batch query metrics
    metrics_map = await admin_repo.get_batch_cafe_metrics(cafe_ids)

    return [
        _build_cafe_response(
            c,
            owner=owners_map.get(str(c["_id"])),
            metrics=metrics_map.get(str(c["_id"])),
        )
        for c in cafes
    ]


# 3. Register new cafe by admin
@router.post("/cafes", response_model=AdminCafeResponse, status_code=status.HTTP_201_CREATED)
async def create_cafe(
    data: AdminCafeCreate,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """Register new cafe by admin (creates cafe + owner account + default tables)."""
    clean_email = data.owner_email.lower().strip()
    existing_user = await db.staff_users.find_one({"email": clean_email})
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"An account with email '{clean_email}' already exists",
        )

    cafe_repo = CafeRepository(db)
    table_repo = TableRepository(db)

    # Unique slug generation
    base_slug = re.sub(r"[^a-z0-9]+", "-", data.name.lower()).strip("-") or "cafe"
    slug = base_slug
    counter = 1
    while await cafe_repo.get_by_slug(slug):
        slug = f"{base_slug}-{counter}"
        counter += 1

    now = datetime.now(timezone.utc)
    cafe_doc = {
        "name": data.name.strip(),
        "slug": slug,
        "upi_id": "cafe@upi",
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
        "phone": data.owner_phone,
        "address": data.address,
        "city": data.city,
        "currency": "INR",
        "plan": data.plan,
        "platform_status": CafeStatus.APPROVED.value,
        "platform_is_active": True,
        "commission_rate": data.commission_rate,
        "fssai_no": data.fssai_no,
        "gstin": data.gstin,
        "owner_name": data.owner_name.strip(),
        "owner_email": clean_email,
        "created_at": now,
        "updated_at": now,
    }

    cafe_id = await cafe_repo.create(cafe_doc)

    # Create initial tables (1 to tables_count)
    for t_num in range(1, data.tables_count + 1):
        await table_repo.create_table(
            cafe_id,
            {
                "number": str(t_num),
                "name": f"Table {t_num}",
                "capacity": 4,
                "is_active": True,
            },
        )

    # Create Owner staff user
    owner_doc = {
        "email": clean_email,
        "name": data.owner_name.strip(),
        "hashed_password": hash_password(data.owner_password),
        "role": UserRole.OWNER.value,
        "cafe_id": cafe_id,
        "phone": data.owner_phone,
        "is_active": True,
        "created_at": now,
    }
    await db.staff_users.insert_one(owner_doc)

    created_cafe = await cafe_repo.get_by_id(cafe_id)
    return _build_cafe_response(
        created_cafe,
        owner=owner_doc,
        metrics={"tables_count": data.tables_count, "total_orders": 0, "total_revenue_paise": 0},
    )


# 4. Get single cafe details
@router.get("/cafes/{cafe_id}", response_model=AdminCafeResponse)
async def get_cafe(
    cafe_id: str,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """Get single cafe details with full operational and owner info."""
    admin_repo = AdminCafeRepository(db)
    cafe = await admin_repo.get_cafe_by_id(cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")

    cid = str(cafe["_id"])
    owner = await db.staff_users.find_one({"cafe_id": cid, "role": UserRole.OWNER.value})
    metrics = await admin_repo.get_cafe_metrics(cid)
    return _build_cafe_response(cafe, owner=owner, metrics=metrics)


# 5. Update cafe
@router.patch("/cafes/{cafe_id}", response_model=AdminCafeResponse)
async def update_cafe(
    cafe_id: str,
    updates: AdminCafeUpdate,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """Update cafe subscription plan, platform status, or commission rate."""
    admin_repo = AdminCafeRepository(db)
    cafe = await admin_repo.get_cafe_by_id(cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")

    update_dict = updates.model_dump(exclude_unset=True)
    if not update_dict:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields provided for update")

    # Map status to platform_status in DB
    if "status" in update_dict and update_dict["status"] is not None:
        status_val = update_dict.pop("status")
        update_dict["platform_status"] = status_val.value if isinstance(status_val, CafeStatus) else status_val

    await admin_repo.update_cafe(cafe_id, update_dict)
    updated_cafe = await admin_repo.get_cafe_by_id(cafe_id)
    cid = str(updated_cafe["_id"])
    owner = await db.staff_users.find_one({"cafe_id": cid, "role": UserRole.OWNER.value})
    metrics = await admin_repo.get_cafe_metrics(cid)
    return _build_cafe_response(updated_cafe, owner=owner, metrics=metrics)


# 6. Approve cafe onboarding
@router.post("/cafes/{cafe_id}/approve", response_model=AdminCafeResponse)
async def approve_cafe(
    cafe_id: str,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """Approve cafe onboarding (sets platform_status=approved, platform_is_active=True and activates owner account)."""
    admin_repo = AdminCafeRepository(db)
    cafe = await admin_repo.get_cafe_by_id(cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")

    cid = str(cafe["_id"])
    await admin_repo.update_cafe(
        cid,
        {
            "platform_status": CafeStatus.APPROVED.value,
            "status": CafeStatus.APPROVED.value,
            "platform_is_active": True,
            "is_active": True,
        },
    )
    # Activate owner & staff in MongoDB so they can log in
    await db.staff_users.update_many(
        {"cafe_id": cid},
        {"$set": {"is_active": True, "status": "approved"}},
    )

    updated_cafe = await admin_repo.get_cafe_by_id(cid)
    owner = await db.staff_users.find_one({"cafe_id": cid, "role": UserRole.OWNER.value})
    metrics = await admin_repo.get_cafe_metrics(cid)
    return _build_cafe_response(updated_cafe, owner=owner, metrics=metrics)


# 7. Reject cafe onboarding
@router.post("/cafes/{cafe_id}/reject", response_model=AdminCafeResponse)
async def reject_cafe(
    cafe_id: str,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """Reject cafe onboarding application."""
    admin_repo = AdminCafeRepository(db)
    cafe = await admin_repo.get_cafe_by_id(cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")

    cid = str(cafe["_id"])
    await admin_repo.update_cafe(
        cid,
        {
            "platform_status": CafeStatus.REJECTED.value,
            "status": CafeStatus.REJECTED.value,
            "platform_is_active": False,
            "is_active": False,
        },
    )
    await db.staff_users.update_many(
        {"cafe_id": cid},
        {"$set": {"is_active": False, "status": "rejected"}},
    )

    updated_cafe = await admin_repo.get_cafe_by_id(cid)
    owner = await db.staff_users.find_one({"cafe_id": cid, "role": UserRole.OWNER.value})
    metrics = await admin_repo.get_cafe_metrics(cid)
    return _build_cafe_response(updated_cafe, owner=owner, metrics=metrics)


# 8. Suspend cafe
@router.post("/cafes/{cafe_id}/suspend", response_model=AdminCafeResponse)
async def suspend_cafe(
    cafe_id: str,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """Suspend cafe operations on platform."""
    admin_repo = AdminCafeRepository(db)
    cafe = await admin_repo.get_cafe_by_id(cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")

    cid = str(cafe["_id"])
    await admin_repo.update_cafe(
        cid,
        {
            "platform_status": CafeStatus.SUSPENDED.value,
            "status": CafeStatus.SUSPENDED.value,
            "platform_is_active": False,
            "is_active": False,
        },
    )
    await db.staff_users.update_many(
        {"cafe_id": cid},
        {"$set": {"is_active": False, "status": "suspended"}},
    )

    updated_cafe = await admin_repo.get_cafe_by_id(cid)
    owner = await db.staff_users.find_one({"cafe_id": cid, "role": UserRole.OWNER.value})
    metrics = await admin_repo.get_cafe_metrics(cid)
    return _build_cafe_response(updated_cafe, owner=owner, metrics=metrics)


# 8. List orders across all cafes or for a specific cafe
@router.get("/orders", response_model=List[AdminOrderSummary])
async def list_admin_orders(
    cafe_id: Optional[str] = Query(None, description="Filter by cafe ID"),
    status: Optional[str] = Query(None, description="Filter by order status"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN, UserRole.STAFF)),
    db=Depends(get_database),
):
    """List orders across all cafes or for a specific cafe."""
    target_cafe_id = current_user.cafe_id if current_user.role in (UserRole.OWNER, UserRole.STAFF) else (cafe_id or current_user.cafe_id)
    admin_repo = AdminCafeRepository(db)
    orders = await admin_repo.get_all_orders(cafe_id=target_cafe_id, status=status, skip=skip, limit=limit)
    if not orders:
        return []

    # Map unique cafe IDs to cafe names
    unique_cids = list({o["cafe_id"] for o in orders if o.get("cafe_id")})
    obj_cids = [_to_oid(cid) for cid in unique_cids]
    cafes_cursor = db.cafes.find({"_id": {"$in": obj_cids}}, {"name": 1})
    cafes_list = await cafes_cursor.to_list(length=len(unique_cids))
    cafe_names = {str(c["_id"]): c.get("name", "Unknown") for c in cafes_list}

    summaries = []
    for o in orders:
        summaries.append(
            AdminOrderSummary(
                id=str(o["_id"]),
                cafe_id=o.get("cafe_id", ""),
                cafe_name=cafe_names.get(o.get("cafe_id"), "Unknown Cafe"),
                table_number=str(o.get("table_number", "")),
                order_status=str(o.get("order_status", "")),
                payment_status=str(o.get("payment_status", "")),
                total_paise=int(o.get("total_paise", 0)),
                customer_name=o.get("customer_name"),
                customer_phone=o.get("customer_phone"),
                created_at=o.get("created_at", datetime.now(timezone.utc)),
            )
        )
    return summaries


# 9. Get single order
@router.get("/orders/{order_id}", response_model=OrderResponse)
async def get_admin_order(
    order_id: str,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN, UserRole.STAFF)),
    db=Depends(get_database),
):
    """Get complete order details by order ID."""
    order = await db.orders.find_one({"_id": _to_oid(order_id)})
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    order["id"] = str(order["_id"])
    return OrderResponse(**order)


# 10. Force-mark order as paid
@router.post("/orders/{order_id}/mark-paid", response_model=OrderResponse)
async def mark_order_paid(
    order_id: str,
    data: AdminMarkPaidRequest,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN, UserRole.STAFF)),
    db=Depends(get_database),
):
    """Admin force-marks an order as paid (overrides payment check, advances to new)."""
    oid = _to_oid(order_id)
    order = await db.orders.find_one({"_id": oid})
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")

    cafe_id = order["cafe_id"]
    now = datetime.now(timezone.utc)
    payment_method = data.method.lower().strip() or "manual_upi"

    payment_entry = {
        "attempt_id": str(uuid.uuid4())[:8],
        "method": payment_method,
        "amount_paise": order.get("total_paise", 0),
        "utr": f"ADMIN-OVERRIDE-{current_user.id[:6]}",
        "submitted_at": now,
        "verified_by": current_user.name or current_user.email,
        "verified_at": now,
    }

    history_entry = StatusHistoryEntry(
        status="payment:paid",
        actor_type="platform_admin",
        actor_id=current_user.id,
        actor_name=current_user.name,
        timestamp=now,
        notes=f"Force marked as paid via {payment_method} by platform admin",
    ).model_dump()

    set_fields: Dict[str, Any] = {
        "payment_status": PaymentStatus.PAID.value,
        "updated_at": now,
    }
    if order.get("order_status") in [OrderStatus.AWAITING_PAYMENT.value, "awaiting_payment"]:
        set_fields["order_status"] = OrderStatus.NEW.value

    from pymongo import ReturnDocument

    updated = await db.orders.find_one_and_update(
        {"_id": oid},
        {
            "$set": set_fields,
            "$push": {
                "payments": payment_entry,
                "status_history": history_entry,
            },
        },
        return_document=ReturnDocument.AFTER,
    )

    # Publish realtime notification
    event_bus = EventBus(db)
    await event_bus.publish(
        cafe_id=cafe_id,
        event_type="payment.approved",
        data={
            "order_id": order_id,
            "session_id": updated.get("session_id"),
            "order_status": updated.get("order_status"),
            "payment_status": updated.get("payment_status"),
            "forced_by_admin": True,
        },
    )

    updated["id"] = str(updated["_id"])
    return OrderResponse(**updated)


# 11. Revenue analytics report
@router.get("/reports/summary", response_model=ReportSummary)
async def get_reports_summary(
    date_from: Optional[datetime] = Query(None, description="Start date (ISO-8601)"),
    date_to: Optional[datetime] = Query(None, description="End date (ISO-8601)"),
    cafe_id: Optional[str] = Query(None, description="Filter by cafe ID"),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """Platform / Cafe revenue and order volume analytics report."""
    target_cafe_id = current_user.cafe_id if current_user.role == UserRole.OWNER else (cafe_id or current_user.cafe_id)
    admin_repo = AdminCafeRepository(db)

    rev_stats = await admin_repo.get_revenue_stats(cafe_id=target_cafe_id, date_from=date_from, date_to=date_to)
    orders_by_day = await admin_repo.get_orders_by_day(cafe_id=target_cafe_id, date_from=date_from, date_to=date_to)
    top_items = await admin_repo.get_top_menu_items(cafe_id=target_cafe_id, limit=10)

    # Count completed and cancelled
    match_query: Dict[str, Any] = {}
    if target_cafe_id:
        match_query["cafe_id"] = target_cafe_id
    if date_from or date_to:
        match_query["created_at"] = {}
        if date_from:
            match_query["created_at"]["$gte"] = date_from
        if date_to:
            match_query["created_at"]["$lte"] = date_to

    total_orders_count = await db.orders.count_documents(match_query)

    completed_query = dict(match_query)
    completed_query["order_status"] = OrderStatus.COMPLETED.value
    completed_count = await db.orders.count_documents(completed_query)

    cancelled_query = dict(match_query)
    cancelled_query["order_status"] = OrderStatus.CANCELLED.value
    cancelled_count = await db.orders.count_documents(cancelled_query)

    return ReportSummary(
        date_from=date_from,
        date_to=date_to,
        cafe_id=target_cafe_id,
        total_orders=total_orders_count,
        completed_orders=completed_count,
        cancelled_orders=cancelled_count,
        total_revenue_paise=rev_stats.get("total_revenue", 0),
        average_order_value_paise=rev_stats.get("avg_order_value", 0),
        top_items=top_items,
        orders_by_day=orders_by_day,
    )


# 12. List customers with DPDP consent
@router.get("/customers")
async def list_customers(
    q: Optional[str] = Query(None, description="Search by customer name or phone"),
    consent_only: bool = Query(False, description="Filter only customers who granted marketing consent"),
    cafe_id: Optional[str] = Query(None, description="Filter by cafe ID"),
    limit: int = Query(50, ge=1, le=200),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """List customer records across platform or for specific cafe."""
    target_cafe_id = current_user.cafe_id if current_user.role == UserRole.OWNER else (cafe_id or current_user.cafe_id)
    query: Dict[str, Any] = {}
    if target_cafe_id:
        query["cafe_id"] = target_cafe_id
    if q:
        query["$or"] = [
            {"name": {"$regex": q, "$options": "i"}},
            {"phone": {"$regex": q, "$options": "i"}},
        ]

    customers = await db.customers.find(query).sort("created_at", -1).limit(limit).to_list(length=limit)
    result = []
    for c in customers:
        cid = str(c["_id"])
        phone = c.get("phone", "")
        cafe_key = c.get("cafe_id", "")

        # Look up latest consent record
        consent_doc = await db.consents.find_one(
            {"cafe_id": cafe_key, "phone": phone},
            sort=[("timestamp", -1)],
        )
        has_consent = bool(consent_doc and consent_doc.get("marketing_consent"))

        if consent_only and not has_consent:
            continue

        result.append({
            "id": cid,
            "cafe_id": cafe_key,
            "name": c.get("name"),
            "phone": phone,
            "marketing_consent": has_consent,
            "consent_timestamp": consent_doc.get("timestamp") if consent_doc else None,
            "created_at": c.get("created_at"),
        })

    return result


# 13. List all staff users across platform or cafe
@router.get("/staff", response_model=List[StaffUserResponse])
async def list_staff(
    cafe_id: Optional[str] = Query(None, description="Filter by cafe ID"),
    role: Optional[str] = Query(None, description="Filter by role: owner, staff, platform_admin"),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """List staff accounts across platform or scoped to cafe."""
    target_cafe_id = current_user.cafe_id if current_user.role == UserRole.OWNER else (cafe_id or current_user.cafe_id)
    query: Dict[str, Any] = {}
    if target_cafe_id:
        query["cafe_id"] = target_cafe_id
    if role:
        query["role"] = role.lower().strip()

    cursor = db.staff_users.find(query, {"hashed_password": 0}).sort("created_at", -1)
    staff_list = await cursor.to_list(length=200)
    for s in staff_list:
        s["id"] = str(s["_id"])
    return [StaffUserResponse(**s) for s in staff_list]


# 14. List open staff calls across all cafes (or single cafe)
@router.get("/staff-calls", response_model=List[StaffCallResponse])
async def list_staff_calls(
    cafe_id: Optional[str] = Query(None, description="Filter by cafe ID"),
    status: Optional[str] = Query("open", description="Filter by call status: open, acknowledged, resolved, all"),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """List staff calls across cafes (Platform Admin) or for current cafe (Owner)."""
    target_cafe_id = cafe_id
    if current_user.role == UserRole.OWNER:
        target_cafe_id = current_user.cafe_id

    repo = StaffCallRepository(db)
    calls = await repo.get_all_calls_unscoped(
        cafe_id=target_cafe_id,
        status=status,
        limit=100,
    )
    for c in calls:
        c["id"] = str(c["_id"])
    return [StaffCallResponse(**c) for c in calls]


# 15. List all tables
@router.get("/tables", response_model=List[TableResponse])
async def list_tables(
    cafe_id: Optional[str] = Query(None, description="Filter by cafe ID"),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN, UserRole.STAFF)),
    db=Depends(get_database),
):
    """List registered cafe tables for this cafe or all cafes (Platform Admin)."""
    target_cafe_id = current_user.cafe_id if current_user.role in (UserRole.OWNER, UserRole.STAFF) else (cafe_id or current_user.cafe_id)
    query = {"cafe_id": target_cafe_id} if target_cafe_id else {}
    cursor = db.tables.find(query).sort([("cafe_id", 1), ("number", 1)])
    tables = await cursor.to_list(length=300)
    for t in tables:
        t["id"] = str(t["_id"])
    return [TableResponse(**t) for t in tables]


# 16. Live table occupancy for a cafe
@router.get("/tables/live")
async def get_live_table_occupancy(
    cafe_id: Optional[str] = Query(None, description="Cafe ID for live floor occupancy"),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN, UserRole.STAFF)),
    db=Depends(get_database),
):
    """Live floor occupancy overview: combines tables, active orders, and open staff calls."""
    target_cafe_id = cafe_id or current_user.cafe_id
    if current_user.role == UserRole.OWNER and target_cafe_id != current_user.cafe_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Owners can only access live tables for their own cafe",
        )

    # 1. Fetch tables
    tables = await db.tables.find({"cafe_id": target_cafe_id}).sort("number", 1).to_list(length=200)

    # 2. Fetch active orders
    active_statuses = [
        OrderStatus.AWAITING_PAYMENT.value,
        OrderStatus.NEW.value,
        OrderStatus.PREPARING.value,
        OrderStatus.READY.value,
        OrderStatus.SERVED.value,
    ]
    active_orders = await db.orders.find(
        {"cafe_id": target_cafe_id, "order_status": {"$in": active_statuses}}
    ).sort("created_at", -1).to_list(length=200)

    # 3. Fetch open staff calls
    open_calls = await db.staff_calls.find(
        {"cafe_id": target_cafe_id, "status": "open"}
    ).sort("created_at", 1).to_list(length=100)

    # Index orders and calls by table_number
    orders_by_table: Dict[str, List[Dict[str, Any]]] = {}
    for o in active_orders:
        t_num = str(o.get("table_number", ""))
        orders_by_table.setdefault(t_num, []).append({
            "order_id": str(o["_id"]),
            "order_status": o.get("order_status"),
            "payment_status": o.get("payment_status"),
            "total_paise": o.get("total_paise", 0),
            "customer_name": o.get("customer_name"),
            "created_at": o.get("created_at"),
            "items_count": len(o.get("items", [])),
        })

    calls_by_table: Dict[str, List[Dict[str, Any]]] = {}
    for c in open_calls:
        t_num = str(c.get("table_number", ""))
        calls_by_table.setdefault(t_num, []).append({
            "call_id": str(c["_id"]),
            "reason": c.get("reason"),
            "created_at": c.get("created_at"),
        })

    result = []
    for t in tables:
        t_num = str(t.get("number", ""))
        table_orders = orders_by_table.get(t_num, [])
        table_calls = calls_by_table.get(t_num, [])
        result.append({
            "table_id": str(t["_id"]),
            "table_number": t_num,
            "name": t.get("name") or f"Table {t_num}",
            "capacity": t.get("capacity", 4),
            "is_active": t.get("is_active", True),
            "is_occupied": bool(table_orders),
            "active_orders": table_orders,
            "has_staff_call": bool(table_calls),
            "staff_calls": table_calls,
        })

    return {
        "cafe_id": target_cafe_id,
        "total_tables": len(tables),
        "occupied_tables": sum(1 for r in result if r["is_occupied"]),
        "tables": result,
    }


# 17. Update a table
@router.patch("/tables/{table_id}", response_model=TableResponse)
async def update_table(
    table_id: str,
    updates: AdminTableUpdate,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """Update table capacity, name, or active status."""
    oid = _to_oid(table_id)
    table = await db.tables.find_one({"_id": oid})
    if not table:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Table not found")

    if current_user.role == UserRole.OWNER and table["cafe_id"] != current_user.cafe_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot edit tables of another cafe")

    update_dict = updates.model_dump(exclude_unset=True)
    if not update_dict:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields provided for update")

    from pymongo import ReturnDocument

    updated = await db.tables.find_one_and_update(
        {"_id": oid},
        {"$set": update_dict},
        return_document=ReturnDocument.AFTER,
    )
    updated["id"] = str(updated["_id"])
    return TableResponse(**updated)


# 18. Regenerate QR token for a table
@router.post("/tables/{table_id}/regenerate-qr", response_model=TableResponse)
async def regenerate_table_qr(
    table_id: str,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """Regenerates signed cryptographic QR token for table sticker reprinting."""
    oid = _to_oid(table_id)
    table = await db.tables.find_one({"_id": oid})
    if not table:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Table not found")

    if current_user.role == UserRole.OWNER and table["cafe_id"] != current_user.cafe_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot modify tables of another cafe")

    new_qr = create_qr_token(
        cafe_id=table["cafe_id"],
        table_id=table_id,
        table_number=str(table["number"]),
    )

    from pymongo import ReturnDocument

    updated = await db.tables.find_one_and_update(
        {"_id": oid},
        {"$set": {"qr_token": new_qr, "updated_at": datetime.now(timezone.utc)}},
        return_document=ReturnDocument.AFTER,
    )
    updated["id"] = str(updated["_id"])
    return TableResponse(**updated)


# 19. List full menu (items, categories, deals)
@router.get("/menu")
async def list_admin_menu(
    cafe_id: Optional[str] = Query(None, description="Filter by cafe ID"),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN, UserRole.STAFF)),
    db=Depends(get_database),
):
    """List full menu (categories, items, deals) for current cafe or specified cafe."""
    target_cafe_id = current_user.cafe_id if current_user.role in (UserRole.OWNER, UserRole.STAFF) else (cafe_id or current_user.cafe_id)
    query = {"cafe_id": target_cafe_id} if target_cafe_id else {}
    items = await db.menu_items.find(query).sort("created_at", -1).to_list(length=500)
    for i in items:
        i["id"] = str(i.pop("_id", i.get("id", "")))
        if "category_id" in i and i["category_id"]:
            i["category_id"] = str(i["category_id"])
    categories = await db.menu_categories.find(query).sort("sort_order", 1).to_list(length=100)
    for c in categories:
        c["id"] = str(c.pop("_id", c.get("id", "")))
    deals = await db.deals.find(query).sort("created_at", -1).to_list(length=100)
    for d in deals:
        d["id"] = str(d.pop("_id", d.get("id", "")))
    return {
        "categories": categories,
        "items": items,
        "deals": deals,
    }


# 19b. Printable Bill for Back-office
@router.get("/bills/{order_id}/print")
async def get_admin_printable_bill(
    order_id: str,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.STAFF, UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    from app.modules.bills.service import BillService
    from app.modules.cafes.repository import CafeRepository
    from app.modules.orders.repository import OrderRepository
    from fastapi.responses import Response

    bill_service = BillService(db=db, order_repo=OrderRepository(db), cafe_repo=CafeRepository(db))
    bill = await bill_service.get_or_generate_bill(current_user.cafe_id, order_id)
    items_html = "".join([
        f"<tr><td>{i['name']} x{i['quantity']}</td><td style='text-align:right'>₹{i['line_total_paise']/100:.2f}</td></tr>"
        for i in bill.get("items", [])
    ])
    html = f"""<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>Bill #{bill['bill_number']}</title>
    <style>
        body {{ font-family: monospace; max-width: 320px; margin: 20px auto; padding: 10px; border: 1px solid #ccc; }}
        h2, h3 {{ text-align: center; margin: 5px 0; }}
        table {{ width: 100%; border-collapse: collapse; margin-top: 10px; }}
        td {{ padding: 4px 0; }}
        .divider {{ border-top: 1px dashed #333; margin: 10px 0; }}
        .total {{ font-weight: bold; font-size: 1.1em; }}
    </style>
</head>
<body onload="window.print()">
    <h2>{bill['cafe_name']}</h2>
    <h3>Table #{bill['table_number']}</h3>
    <p>Bill: {bill['bill_number']}<br>Date: {bill['created_at'].strftime('%Y-%m-%d %H:%M')}</p>
    <div class="divider"></div>
    <table>
        {items_html}
    </table>
    <div class="divider"></div>
    <table>
        <tr><td>Subtotal</td><td style="text-align:right">₹{bill['subtotal_paise']/100:.2f}</td></tr>
        <tr><td>Taxes & Charges</td><td style="text-align:right">₹{bill['tax_breakdown']['total_tax_paise']/100:.2f}</td></tr>
        <tr class="total"><td>Total</td><td style="text-align:right">₹{bill['total_paise']/100:.2f}</td></tr>
    </table>
    <div class="divider"></div>
    <p style="text-align:center">Thank you for dining with us!</p>
</body>
</html>"""
    return Response(content=html, media_type="text/html")


# 20. Delete menu item
@router.delete("/menu/items/{item_id}")
async def delete_menu_item(
    item_id: str,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """Delete a menu item and bump cache version."""
    oid = _to_oid(item_id)
    item = await db.menu_items.find_one({"_id": oid})
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Menu item not found")

    if current_user.role == UserRole.OWNER and item["cafe_id"] != current_user.cafe_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot delete items belonging to another cafe")

    cafe_id = item["cafe_id"]
    await db.menu_items.delete_one({"_id": oid})

    cafe_repo = CafeRepository(db)
    await cafe_repo.bump_cache_version(cafe_id)

    return {"deleted": True, "item_id": item_id}


# 21. Update category
@router.patch("/menu/categories/{cat_id}", response_model=MenuCategoryResponse)
async def update_category(
    cat_id: str,
    updates: AdminCategoryUpdate,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """Update menu category name, sort order, or active status."""
    oid = _to_oid(cat_id)
    cat = await db.menu_categories.find_one({"_id": oid})
    if not cat:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")

    if current_user.role == UserRole.OWNER and cat["cafe_id"] != current_user.cafe_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot modify categories of another cafe")

    upd_dict = updates.model_dump(exclude_unset=True)
    if not upd_dict:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields provided for update")

    from pymongo import ReturnDocument

    updated = await db.menu_categories.find_one_and_update(
        {"_id": oid},
        {"$set": upd_dict},
        return_document=ReturnDocument.AFTER,
    )
    cafe_repo = CafeRepository(db)
    await cafe_repo.bump_cache_version(cat["cafe_id"])

    updated["id"] = str(updated["_id"])
    return MenuCategoryResponse(**updated)


# 22. Delete category
@router.delete("/menu/categories/{cat_id}")
async def delete_category(
    cat_id: str,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    """Delete a menu category and bump cache version."""
    oid = _to_oid(cat_id)
    cat = await db.menu_categories.find_one({"_id": oid})
    if not cat:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")

    if current_user.role == UserRole.OWNER and cat["cafe_id"] != current_user.cafe_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot delete categories belonging to another cafe")

    cafe_id = cat["cafe_id"]
    await db.menu_categories.delete_one({"_id": oid})

    cafe_repo = CafeRepository(db)
    await cafe_repo.bump_cache_version(cafe_id)

    return {"deleted": True, "cat_id": cat_id}
