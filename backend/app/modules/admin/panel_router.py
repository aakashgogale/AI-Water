from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.modules.platform.entitlements import check_count, gate
from app.database import get_database
from app.modules.admin.models import (
    AdminCategoryUpdate,
    AdminTableUpdate,
    StaffCallResponse,
)
from app.modules.admin.repository import StaffCallRepository
from app.modules.admin.scope import ensure_same_tenant, require_cafe_scope, resolve_scope
from app.modules.auth_tenancy.dependencies import invalidate_account_cache, require_roles
from app.modules.auth_tenancy import permissions as staff_permissions
from app.modules.auth_tenancy.models import (
    PasswordResetRequest,
    StaffUserResponse,
    StaffUserUpdate,
    UserRole,
)
from app.modules.auth_tenancy.security import create_qr_token, hash_password
from app.modules.cafes.models import TableResponse
from app.modules.cafes.public import table_qr_url
from app.modules.cafes.repository import CafeRepository
from app.modules.menu.models import DealResponse, DealUpdate, MenuCategoryResponse
from app.modules.menu.serializers import normalize_doc_id, normalize_item
from app.modules.menu.stock import apply_daily_restock
from app.modules.floor.service import due_paise, table_state
from app.timeutil import as_utc
from app.modules.orders.models import OrderStatus
from app.modules.platform.service import audit, oid
from app.modules.staff_calls.service import act_on_call, serialize_call

router = APIRouter(prefix="/v1/admin", tags=["Admin Cafe Operations"])

ANY_STAFF = (UserRole.OWNER, UserRole.STAFF, UserRole.PLATFORM_ADMIN)
OWNER_ONLY = (UserRole.OWNER, UserRole.PLATFORM_ADMIN)
ACTIVE_ORDER_STATUSES = [
    OrderStatus.AWAITING_PAYMENT.value,
    OrderStatus.NEW.value,
    OrderStatus.PREPARING.value,
    OrderStatus.READY.value,
    OrderStatus.SERVED.value,
]


def _table_sort_key(t: Dict[str, Any]):
    n = str(t.get("number", ""))
    return (0, int(n), n) if n.isdigit() else (1, 0, n)


async def _slug_for(db, cafe_id: Optional[str]) -> str:
    cafe = await CafeRepository(db).get_by_id(cafe_id) if cafe_id else None
    return (cafe or {}).get("slug", "")


def _table_response(table: Dict[str, Any], slug: str) -> TableResponse:
    table = dict(table)
    table["id"] = str(table["_id"])
    table["qr_url"] = table_qr_url(slug, table.get("number"))
    return TableResponse(**table)


# ----------------------------------------------------------------------------- tables & floor

@router.get("/tables", response_model=List[TableResponse])
async def list_tables(
    cafe_id: Optional[str] = Query(None),
    current_user: StaffUserResponse = Depends(require_roles(*ANY_STAFF)),
    db=Depends(get_database),
):
    scope = resolve_scope(current_user, cafe_id)
    tables = await db.tables.find({"cafe_id": scope} if scope else {}).to_list(length=1000)
    tables.sort(key=lambda t: (t.get("cafe_id", ""), *_table_sort_key(t)))
    slugs: Dict[str, str] = {}
    for cid in {t["cafe_id"] for t in tables}:
        slugs[cid] = await _slug_for(db, cid)
    return [_table_response(t, slugs.get(t["cafe_id"], "")) for t in tables]


@router.get("/tables/live")
async def get_live_table_occupancy(
    cafe_id: Optional[str] = Query(None, description="Platform admins: the cafe to inspect"),
    current_user: StaffUserResponse = Depends(require_roles(*ANY_STAFF)),
    db=Depends(get_database),
):
    """Live floor view: tables joined with their unfinished orders and open staff calls."""
    target = require_cafe_scope(current_user, cafe_id)
    slug = await _slug_for(db, target)

    tables = await db.tables.find({"cafe_id": target}).to_list(length=500)
    tables.sort(key=_table_sort_key)
    active_orders = await db.orders.find(
        {"cafe_id": target, "order_status": {"$in": ACTIVE_ORDER_STATUSES}},
        {"status_history": 0, "public_token": 0},
    ).sort("created_at", -1).to_list(length=300)
    open_calls = await db.staff_calls.find({"cafe_id": target, "status": {"$in": ["open", "acknowledged"]}}).sort("created_at", 1).to_list(length=200)

    orders_by_table: Dict[str, List[Dict[str, Any]]] = {}
    raw_by_table: Dict[str, List[Dict[str, Any]]] = {}
    for o in active_orders:
        if o.get("order_type") in ("takeaway", "phone"):
            continue  # parcel and phone orders never sit at a table
        raw_by_table.setdefault(str(o.get("table_number", "")), []).append(o)
        orders_by_table.setdefault(str(o.get("table_number", "")), []).append({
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
        calls_by_table.setdefault(str(c.get("table_number", "")), []).append({
            "id": str(c["_id"]),
            "call_id": str(c["_id"]),
            "status": c.get("status"),
            "reason": c.get("reason"),
            "note": c.get("notes"),
            "created_at": c.get("created_at"),
        })

    result = []
    for t in tables:
        number = str(t.get("number", ""))
        table_orders = orders_by_table.get(number, [])
        table_calls = calls_by_table.get(number, [])
        result.append({
            "id": str(t["_id"]),
            "table_id": str(t["_id"]),
            "table_number": number,
            "name": t.get("name") or f"Table {number}",
            "capacity": t.get("capacity", 4),
            "is_active": t.get("is_active", True),
            "qr_token": t.get("qr_token"),
            "qr_url": table_qr_url(slug, number),
            "is_occupied": bool(table_orders),
            # free | occupied | bill (asked for the bill) | attention (water, help...)
            "state": table_state(raw_by_table.get(number, []), table_calls) if t.get("is_active", True) or table_orders else "free",
            "due_paise": due_paise(raw_by_table.get(number, [])),
            "seated_since": min((as_utc(o.get("created_at")) for o in raw_by_table.get(number, [])), default=None),
            "previous_tables": sorted({p for o in raw_by_table.get(number, []) for p in o.get("previous_tables") or []}),
            "active_orders": table_orders,
            "has_staff_call": bool(table_calls),
            "staff_calls": table_calls,
        })

    return {
        "cafe_id": target,
        "total_tables": len(tables),
        "occupied_tables": sum(1 for r in result if r["is_occupied"]),
        "tables": result,
    }


@router.patch("/tables/{table_id}", response_model=TableResponse)
async def update_table(
    table_id: str,
    updates: AdminTableUpdate,
    current_user: StaffUserResponse = Depends(require_roles(*OWNER_ONLY)),
    db=Depends(get_database),
):
    table = ensure_same_tenant(current_user, await db.tables.find_one({"_id": oid(table_id)}), "Table")
    update_dict = updates.model_dump(exclude_unset=True)
    if not update_dict:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields provided for update")
    if update_dict.get("is_active") and table.get("is_active") is False and current_user.role != UserRole.PLATFORM_ADMIN:
        active = await db.tables.count_documents({"cafe_id": table["cafe_id"], "is_active": {"$ne": False}})
        await check_count(db, table["cafe_id"], "max_tables", active, 1, "active tables")
    update_dict["updated_at"] = datetime.now(timezone.utc)
    updated = await db.tables.find_one_and_update({"_id": table["_id"]}, {"$set": update_dict}, return_document=ReturnDocument.AFTER)
    return _table_response(updated, await _slug_for(db, table["cafe_id"]))


@router.post("/tables/{table_id}/regenerate-qr", response_model=TableResponse)
async def regenerate_table_qr(
    table_id: str,
    current_user: StaffUserResponse = Depends(require_roles(*OWNER_ONLY)),
    db=Depends(get_database),
):
    """Issues a new signed QR token; sessions started from the previously printed sticker stop being accepted."""
    table = ensure_same_tenant(current_user, await db.tables.find_one({"_id": oid(table_id)}), "Table")
    new_qr = create_qr_token(cafe_id=table["cafe_id"], table_id=str(table["_id"]), table_number=str(table["number"]))
    updated = await db.tables.find_one_and_update(
        {"_id": table["_id"]},
        {"$set": {"qr_token": new_qr, "updated_at": datetime.now(timezone.utc)}},
        return_document=ReturnDocument.AFTER,
    )
    await audit(db, current_user, "table.regenerate_qr", "table", str(table["_id"]))
    return _table_response(updated, await _slug_for(db, table["cafe_id"]))


# ----------------------------------------------------------------------------- staff management

def _staff_view(s: Dict[str, Any]) -> StaffUserResponse:
    data = dict(s)
    data["id"] = str(data["_id"])
    # Staff: what the owner ticked (everything for accounts made before permissions existed). Owners: everything.
    data["permissions"] = staff_permissions.effective(s.get("permissions")) if s.get("role") == UserRole.STAFF.value else None
    return StaffUserResponse(**data)


def _authorize_staff_change(actor: StaffUserResponse, target: Dict[str, Any]) -> None:
    """Owners manage floor staff in their own cafe; only platform admins touch owners or admins."""
    ensure_same_tenant(actor, target, "Staff member")
    if actor.role == UserRole.OWNER and target.get("role") != UserRole.STAFF.value and str(target["_id"]) != actor.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only a platform admin can change owner or admin accounts")


@router.get("/staff", response_model=List[StaffUserResponse])
async def list_staff(
    cafe_id: Optional[str] = Query(None),
    role: Optional[str] = Query(None, description="owner, staff or platform_admin"),
    current_user: StaffUserResponse = Depends(require_roles(*OWNER_ONLY)),
    db=Depends(get_database),
):
    query: Dict[str, Any] = {}
    scope = resolve_scope(current_user, cafe_id)
    if scope:
        query["cafe_id"] = scope
    if role:
        query["role"] = role.lower().strip()
    staff = await db.staff_users.find(query, {"hashed_password": 0}).sort("created_at", -1).to_list(length=500)
    return [_staff_view(s) for s in staff]


@router.patch("/staff/{staff_id}", response_model=StaffUserResponse)
async def update_staff(
    staff_id: str,
    updates: StaffUserUpdate,
    current_user: StaffUserResponse = Depends(require_roles(*OWNER_ONLY)),
    db=Depends(get_database),
):
    target = await db.staff_users.find_one({"_id": oid(staff_id)}, {"hashed_password": 0})
    _authorize_staff_change(current_user, target)
    changes = updates.model_dump(exclude_unset=True, mode="json")
    if not changes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields provided for update")

    is_self = str(target["_id"]) == current_user.id
    if "role" in changes:
        if is_self:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot change your own role")
        if current_user.role == UserRole.OWNER and changes["role"] != UserRole.STAFF.value:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Owners can only manage staff accounts")
        if changes["role"] == UserRole.PLATFORM_ADMIN.value:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Add platform admins from Admins & Roles in the admin console.")
    if changes.get("is_active") is True and target.get("is_active") is False and target.get("role") == UserRole.STAFF.value \
            and current_user.role != UserRole.PLATFORM_ADMIN:
        current = await db.staff_users.count_documents({"cafe_id": target["cafe_id"], "role": "staff", "is_active": {"$ne": False}})
        await check_count(db, target["cafe_id"], "max_staff", current, 1, "staff logins")
    if changes.get("is_active") is False:
        if is_self:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot deactivate your own account")
        if target.get("role") == UserRole.OWNER.value:
            others = await db.staff_users.count_documents(
                {"cafe_id": target["cafe_id"], "role": UserRole.OWNER.value, "is_active": True, "_id": {"$ne": target["_id"]}}
            )
            if others == 0:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A cafe must keep at least one active owner")
    if "name" in changes:
        changes["name"] = changes["name"].strip()
    if "assigned_tables" in changes:
        changes["assigned_tables"] = sorted({str(t).strip() for t in changes["assigned_tables"] or [] if str(t).strip()})
    if "permissions" in changes:
        if target.get("role") != UserRole.STAFF.value and changes.get("role") != UserRole.STAFF.value:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Owners always have access to everything")
        changes["permissions"] = staff_permissions.to_save(changes["permissions"])

    updated = await db.staff_users.find_one_and_update(
        {"_id": target["_id"]},
        {"$set": {**changes, "updated_at": datetime.now(timezone.utc)}},
        projection={"hashed_password": 0},
        return_document=ReturnDocument.AFTER,
    )
    invalidate_account_cache(str(target["_id"]))
    await audit(db, current_user, "staff.update", "staff", staff_id, changes)
    return _staff_view(updated)


@router.post("/staff/{staff_id}/reset-password")
async def reset_staff_password(
    staff_id: str,
    data: PasswordResetRequest,
    current_user: StaffUserResponse = Depends(require_roles(*OWNER_ONLY)),
    db=Depends(get_database),
):
    target = await db.staff_users.find_one({"_id": oid(staff_id)}, {"hashed_password": 0})
    _authorize_staff_change(current_user, target)
    await db.staff_users.update_one(
        {"_id": target["_id"]},
        {"$set": {"hashed_password": hash_password(data.password), "password_changed_at": datetime.now(timezone.utc)}},
    )
    await audit(db, current_user, "staff.reset_password", "staff", staff_id)
    return {"success": True}


# ----------------------------------------------------------------------------- staff calls

@router.get("/staff-calls", response_model=List[StaffCallResponse])
async def list_staff_calls(
    cafe_id: Optional[str] = Query(None),
    status_filter: Optional[str] = Query("open", alias="status", description="open, acknowledged, resolved, active (open+acknowledged) or all"),
    limit: int = Query(100, ge=1, le=200),
    current_user: StaffUserResponse = Depends(require_roles(*ANY_STAFF)),
    db=Depends(get_database),
):
    calls = await StaffCallRepository(db).get_all_calls_unscoped(
        cafe_id=resolve_scope(current_user, cafe_id), status=status_filter, limit=limit
    )
    return [StaffCallResponse(**serialize_call(c)) for c in calls]


@router.post("/staff-calls/{call_id}/{action}", response_model=StaffCallResponse)
async def act_on_staff_call(
    call_id: str,
    action: str,
    current_user: StaffUserResponse = Depends(require_roles(*ANY_STAFF)),
    db=Depends(get_database),
):
    """Acknowledge or resolve a call. Platform admins act on the call's own cafe."""
    actor = current_user
    if current_user.role == UserRole.PLATFORM_ADMIN:
        call = await db.staff_calls.find_one({"_id": oid(call_id)}, {"cafe_id": 1})
        if not call:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff call not found")
        actor = current_user.model_copy(update={"cafe_id": call["cafe_id"]})
    return StaffCallResponse(**await act_on_call(db, actor, call_id, action))


# ----------------------------------------------------------------------------- menu administration

@router.get("/menu")
async def list_admin_menu(
    cafe_id: Optional[str] = Query(None),
    current_user: StaffUserResponse = Depends(require_roles(*ANY_STAFF)),
    db=Depends(get_database),
):
    """Full menu (categories, items of every status, deals) for the cafe."""
    scope = resolve_scope(current_user, cafe_id)
    query = {"cafe_id": scope} if scope else {}
    if scope:
        await apply_daily_restock(db, scope)
    items = await db.menu_items.find(query).sort("created_at", -1).to_list(length=5000)
    categories = await db.menu_categories.find(query).sort("sort_order", 1).to_list(length=200)
    deals = await db.deals.find(query).sort("created_at", -1).to_list(length=200)
    from app.modules.menu import combos as combo_rules

    by_id = {str(i["_id"]): i for i in items}
    out = []
    for doc in items:
        item = normalize_item(doc)
        if combo_rules.is_combo(doc):
            parts = {i: by_id[i] for i in combo_rules.component_ids(doc) if i in by_id}
            item["combo_info"] = combo_rules.panel_combo(doc, parts)
        out.append(item)
    return {
        "categories": [normalize_doc_id(c) for c in categories],
        "items": out,
        "deals": [normalize_doc_id(d) for d in deals],
        **({"combos_active": await combo_rules.combos_active(db, scope)} if scope else {}),
    }


@router.delete("/menu/items/{item_id}")
async def delete_menu_item(
    item_id: str,
    current_user: StaffUserResponse = Depends(require_roles(*OWNER_ONLY)),
    db=Depends(get_database),
):
    item = ensure_same_tenant(current_user, await db.menu_items.find_one({"_id": oid(item_id)}), "Menu item")
    await db.menu_items.delete_one({"_id": item["_id"]})
    await CafeRepository(db).bump_cache_version(item["cafe_id"])
    return {"deleted": True, "item_id": item_id}


@router.patch("/menu/categories/{cat_id}", response_model=MenuCategoryResponse)
async def update_category(
    cat_id: str,
    updates: AdminCategoryUpdate,
    current_user: StaffUserResponse = Depends(require_roles(*OWNER_ONLY)),
    db=Depends(get_database),
):
    cat = ensure_same_tenant(current_user, await db.menu_categories.find_one({"_id": oid(cat_id)}), "Category")
    upd = updates.model_dump(exclude_unset=True)
    if not upd:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields provided for update")
    if "name" in upd:
        upd["name"] = upd["name"].strip()

    updated = await db.menu_categories.find_one_and_update({"_id": cat["_id"]}, {"$set": upd}, return_document=ReturnDocument.AFTER)
    if "name" in upd and upd["name"] != cat.get("name"):
        # Items reference their category by name too; keep them attached after a rename.
        await db.menu_items.update_many(
            {"cafe_id": cat["cafe_id"], "$or": [{"category_id": str(cat["_id"])}, {"category": cat.get("name")}]},
            {"$set": {"category": upd["name"]}},
        )
    await CafeRepository(db).bump_cache_version(cat["cafe_id"])
    return MenuCategoryResponse(**normalize_doc_id(updated))


@router.delete("/menu/categories/{cat_id}")
async def delete_category(
    cat_id: str,
    current_user: StaffUserResponse = Depends(require_roles(*OWNER_ONLY)),
    db=Depends(get_database),
):
    cat = ensure_same_tenant(current_user, await db.menu_categories.find_one({"_id": oid(cat_id)}), "Category")
    await db.menu_categories.delete_one({"_id": cat["_id"]})
    await CafeRepository(db).bump_cache_version(cat["cafe_id"])
    return {"deleted": True, "cat_id": cat_id}


@router.patch("/menu/deals/{deal_id}", response_model=DealResponse)
async def update_deal(
    deal_id: str,
    updates: DealUpdate,
    current_user: StaffUserResponse = Depends(require_roles(*OWNER_ONLY)),
    db=Depends(get_database),
):
    """Partial update: the UI's on/off toggle sends only is_active."""
    deal = ensure_same_tenant(current_user, await db.deals.find_one({"_id": oid(deal_id)}), "Deal")
    upd = updates.model_dump(exclude_unset=True)
    if upd.get("is_active") is not False:
        await gate(db, current_user, "deals")  # switching a deal off is always allowed
    if not upd:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields provided for update")
    upd["updated_at"] = datetime.now(timezone.utc)
    try:
        updated = await db.deals.find_one_and_update({"_id": deal["_id"]}, {"$set": upd}, return_document=ReturnDocument.AFTER)
    except DuplicateKeyError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"A deal with code '{upd.get('code')}' already exists")
    return DealResponse(**normalize_doc_id(updated))


@router.delete("/menu/deals/{deal_id}")
async def delete_deal(
    deal_id: str,
    current_user: StaffUserResponse = Depends(require_roles(*OWNER_ONLY)),
    db=Depends(get_database),
):
    deal = ensure_same_tenant(current_user, await db.deals.find_one({"_id": oid(deal_id)}), "Deal")
    await db.deals.delete_one({"_id": deal["_id"]})
    return {"deleted": True, "deal_id": deal_id}
