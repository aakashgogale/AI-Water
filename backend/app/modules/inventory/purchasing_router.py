"""Purchasing API (M5b): vendors, purchase orders, goods received, bill scan, vendor payments, reports."""
from typing import List, Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from app.config import settings
from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.billing.gst import valid_gstin
from app.modules.inventory import bill_scan, purchasing, service
from app.modules.inventory.router import STAFF, _on, _qty, _range, _who
from app.modules.platform.service import audit
from app.ratelimit import check_rate_limit
from app.timeutil import utcnow

router = APIRouter(prefix="/v1/inventory", tags=["Purchasing"])
MAX_SCAN_BYTES = 8 * 1024 * 1024


async def _names(db, cafe_id: str):
    return {str(i["_id"]): (i.get("name"), i.get("base") or "g") async for i in db.ingredients.find({"cafe_id": cafe_id}, {"name": 1, "base": 1})}


# --------------------------------------------------------------------------- vendors

class VendorIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    phone: Optional[str] = Field(default=None, max_length=20)
    gstin: Optional[str] = Field(default=None, max_length=15)
    address: Optional[str] = Field(default=None, max_length=200)


class VendorPatch(VendorIn):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    archived: Optional[bool] = None


def _vendor_view(v, owed: int) -> dict:
    return {"id": str(v["_id"]), "name": v.get("name"), "phone": v.get("phone"), "gstin": v.get("gstin"),
            "address": v.get("address"), "archived": bool(v.get("archived")), "outstanding_paise": owed}


def _check_gstin(gstin: Optional[str]) -> Optional[str]:
    if not gstin:
        return None
    gstin = gstin.strip().upper()
    if not valid_gstin(gstin):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="That GSTIN does not look right (15 characters, e.g. 27ABCDE1234F1Z5)")
    return gstin


@router.get("/vendors")
async def list_vendors(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    owed = await purchasing.outstanding(db, user.cafe_id)
    return [_vendor_view(v, owed.get(str(v["_id"]), 0)) async for v in db.vendors.find({"cafe_id": user.cafe_id}).sort("name_lower", 1)]


@router.post("/vendors")
async def create_vendor(data: VendorIn, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    doc = {"cafe_id": user.cafe_id, "name": data.name.strip(), "name_lower": data.name.strip().lower(), "phone": data.phone,
           "gstin": _check_gstin(data.gstin), "address": data.address, "created_at": utcnow()}
    try:
        doc["_id"] = (await db.vendors.insert_one(doc)).inserted_id
    except DuplicateKeyError:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"'{doc['name']}' is already a vendor")
    return _vendor_view(doc, 0)


@router.patch("/vendors/{vendor_id}")
async def update_vendor(vendor_id: str, data: VendorPatch, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    vendor = await purchasing.get_vendor(db, user.cafe_id, vendor_id)
    changes = data.model_dump(exclude_unset=True)
    if "name" in changes:
        changes.update(name=changes["name"].strip(), name_lower=changes["name"].strip().lower())
    if "gstin" in changes:
        changes["gstin"] = _check_gstin(changes["gstin"])
    try:
        await db.vendors.update_one({"_id": vendor["_id"]}, {"$set": changes})
    except DuplicateKeyError:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Another vendor has that name")
    owed = (await purchasing.outstanding(db, user.cafe_id, vendor_id)).get(vendor_id, 0)
    return _vendor_view(await purchasing.get_vendor(db, user.cafe_id, vendor_id), owed)


@router.get("/vendors/{vendor_id}/ledger")
async def vendor_ledger(vendor_id: str, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    await purchasing.get_vendor(db, user.cafe_id, vendor_id)
    rows = await db.vendor_ledger.find({"cafe_id": user.cafe_id, "vendor_id": vendor_id}).sort("at", -1).to_list(500)
    owed = sum(int(r["amount_paise"]) for r in rows)
    return {"outstanding_paise": owed, "entries": [{"id": str(r["_id"]), "kind": r["kind"], "amount_paise": r["amount_paise"],
                                                     "ref": r.get("ref") or {}, "at": r.get("at"), "by": r.get("by")} for r in rows]}


class PaymentIn(BaseModel):
    amount_paise: int = Field(gt=0, le=100_000_000)
    method: Literal["cash", "upi", "bank", "cheque", "card"] = "bank"
    reference: Optional[str] = Field(default=None, max_length=60)
    client_ref: str = Field(min_length=4, max_length=64)


@router.post("/vendors/{vendor_id}/payments")
async def pay_vendor(vendor_id: str, data: PaymentIn, user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    """Money paid to a vendor (owner only). Sent twice with the same client_ref, recorded once."""
    await _on(db, user)
    await purchasing.get_vendor(db, user.cafe_id, vendor_id)
    posted = await purchasing.ledger_entry(db, user.cafe_id, vendor_id, "payment", -data.amount_paise, f"pay:{data.client_ref}",
                                           {"method": data.method, "reference": data.reference}, _who(user))
    if posted:
        await audit(db, user, "vendor.paid", "vendor", vendor_id, {"amount_paise": data.amount_paise, "method": data.method})
    owed = (await purchasing.outstanding(db, user.cafe_id, vendor_id)).get(vendor_id, 0)
    return {"recorded": posted, "outstanding_paise": owed}


# --------------------------------------------------------------------------- purchase orders

class LineIn(BaseModel):
    ingredient_id: str = Field(min_length=1, max_length=40)
    quantity: str = Field(min_length=1, max_length=20)
    unit: Optional[str] = Field(default=None, max_length=10)
    amount_paise: int = Field(ge=0, le=100_000_000)


class PurchaseOrderIn(BaseModel):
    vendor_id: str = Field(min_length=1, max_length=40)
    lines: List[LineIn] = Field(min_length=1, max_length=100)
    notes: Optional[str] = Field(default=None, max_length=300)
    expected_on: Optional[str] = Field(default=None, max_length=10)
    client_ref: Optional[str] = Field(default=None, max_length=64)


async def _lines(db, cafe_id: str, lines: List[LineIn], merge: bool) -> List[dict]:
    out: dict = {}
    for line in lines:
        ing = await service.get_ingredient(db, cafe_id, line.ingredient_id)
        qty = _qty(line.quantity, line.unit, ing)
        if qty <= 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Enter a quantity for {ing.get('name')}")
        key = line.ingredient_id if merge else len(out)
        prev = out.get(key)
        out[key] = {"ingredient_id": line.ingredient_id, "qty_milli": qty + (prev["qty_milli"] if prev else 0),
                    "amount_paise": line.amount_paise + (prev["amount_paise"] if prev else 0)}
    return list(out.values())


@router.get("/purchase-orders")
async def list_purchase_orders(status_: Optional[str] = Query(default=None, alias="status"), user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    query = {"cafe_id": user.cafe_id, **({"status": status_} if status_ else {})}
    names = await _names(db, user.cafe_id)
    return [purchasing.po_view(p, names) async for p in db.purchase_orders.find(query).sort("_id", -1).limit(200)]


@router.post("/purchase-orders")
async def create_purchase_order(data: PurchaseOrderIn, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    await purchasing.get_vendor(db, user.cafe_id, data.vendor_id)
    if data.client_ref:
        again = await db.purchase_orders.find_one({"cafe_id": user.cafe_id, "client_ref": data.client_ref})
        if again:
            return purchasing.po_view(again, await _names(db, user.cafe_id))
    lines = await _lines(db, user.cafe_id, data.lines, merge=True)
    doc = {"cafe_id": user.cafe_id, "po_no": await purchasing.next_no(db, user.cafe_id, "po_no", "PO"), "vendor_id": data.vendor_id,
           "status": "draft", "lines": [{**l, "received_milli": 0} for l in lines], "total_paise": sum(l["amount_paise"] for l in lines),
           "notes": data.notes or "", "expected_on": data.expected_on, "created_by": _who(user), "created_at": utcnow(), "updated_at": utcnow()}
    if data.client_ref:
        doc["client_ref"] = data.client_ref
    try:
        doc["_id"] = (await db.purchase_orders.insert_one(doc)).inserted_id
    except DuplicateKeyError:
        doc = await db.purchase_orders.find_one({"cafe_id": user.cafe_id, "client_ref": data.client_ref})
    return purchasing.po_view(doc, await _names(db, user.cafe_id))


@router.post("/purchase-orders/{po_id}/{action}")
async def change_purchase_order(po_id: str, action: Literal["send", "cancel"], user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """send: draft -> sent (and a message to share with the vendor). cancel: anything not fully received."""
    await _on(db, user)
    allowed = {"send": ["draft"], "cancel": ["draft", "sent", "partly_received"]}[action]
    new_status = "sent" if action == "send" else "cancelled"
    po = await db.purchase_orders.find_one_and_update(
        {"_id": ObjectId(po_id) if ObjectId.is_valid(po_id) else po_id, "cafe_id": user.cafe_id, "status": {"$in": allowed}},
        {"$set": {"status": new_status, "updated_at": utcnow(), f"{new_status}_by": _who(user)}}, return_document=True)
    if not po:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"This purchase order cannot be {'sent' if action == 'send' else 'cancelled'} now")
    view = purchasing.po_view(po, await _names(db, user.cafe_id))
    if action == "send":
        vendor = await purchasing.get_vendor(db, user.cafe_id, po["vendor_id"])
        rows = "\n".join(f"- {l['name']}: {l['qty_text']}" for l in view["lines"])
        view["share_text"] = f"Purchase order {po['po_no']} for {vendor.get('name')}:\n{rows}" + (f"\nNeeded by {po['expected_on']}" if po.get("expected_on") else "")
    return view


# --------------------------------------------------------------------------- goods received

class ReceiptIn(BaseModel):
    vendor_id: str = Field(min_length=1, max_length=40)
    po_id: Optional[str] = Field(default=None, max_length=40)
    invoice_no: Optional[str] = Field(default=None, max_length=40)
    invoice_date: Optional[str] = Field(default=None, max_length=10)
    lines: List[LineIn] = Field(min_length=1, max_length=100)
    tax_paise: int = Field(default=0, ge=0, le=100_000_000)
    client_ref: str = Field(min_length=4, max_length=64)


@router.get("/receipts")
async def list_receipts(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    names = await _names(db, user.cafe_id)
    out = []
    async for g in db.goods_receipts.find({"cafe_id": user.cafe_id}).sort("_id", -1).limit(200):
        out.append({"id": str(g["_id"]), "grn_no": g.get("grn_no"), "vendor_id": g.get("vendor_id"), "po_id": g.get("po_id"),
                    "invoice_no": g.get("invoice_no"), "invoice_date": g.get("invoice_date"), "total_paise": g.get("total_paise"),
                    "received_at": g.get("received_at"), "by": g.get("by"),
                    "lines": [{**l, "name": names.get(l["ingredient_id"], ("?", "g"))[0],
                               "qty_text": service.show(l["qty_milli"], names.get(l["ingredient_id"], ("?", "g"))[1])} for l in g.get("lines") or []]})
    return out


@router.post("/receipts")
async def receive_goods(data: ReceiptIn, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Goods arrived (with the bill): stock goes up at the price paid, the vendor's balance goes up. Safe to retry."""
    await _on(db, user)
    await purchasing.get_vendor(db, user.cafe_id, data.vendor_id)
    if data.po_id:
        po = await db.purchase_orders.find_one({"_id": ObjectId(data.po_id) if ObjectId.is_valid(data.po_id) else data.po_id, "cafe_id": user.cafe_id})
        if not po or po.get("vendor_id") != data.vendor_id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="That purchase order is not from this vendor")
        if po.get("status") in ("cancelled", "draft"):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Send the purchase order before receiving against it")
    lines = await _lines(db, user.cafe_id, data.lines, merge=False)
    grn = await purchasing.receive(db, user.cafe_id, {
        "vendor_id": data.vendor_id, "po_id": data.po_id, "invoice_no": (data.invoice_no or "").strip() or None,
        "invoice_date": data.invoice_date, "lines": lines, "tax_paise": data.tax_paise,
        "total_paise": sum(l["amount_paise"] for l in lines) + data.tax_paise, "client_ref": data.client_ref}, _who(user))
    return {"id": str(grn["_id"]), "grn_no": grn["grn_no"], "total_paise": grn["total_paise"], "already_recorded": grn["already_recorded"]}


@router.post("/receipts/scan")
async def scan_bill(file: UploadFile = File(...), user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """A photo of the supplier's bill -> a draft to check. Nothing is saved until the receipt is submitted."""
    await _on(db, user)
    wait = check_rate_limit(f"bill-scan:{user.cafe_id}", settings.RATE_LIMIT_MENU_IMPORT_PER_HOUR, 3600)
    if wait is not None:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many bill scans this hour. Enter this one by hand.",
                            headers={"Retry-After": str(wait)})
    data = await file.read(MAX_SCAN_BYTES + 1)
    if len(data) > MAX_SCAN_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="The photo is too large (8 MB at most)")
    from app.modules.uploads.router import sniff_content_type

    content_type = sniff_content_type(data)
    if content_type not in ("image/jpeg", "image/png", "image/webp"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Send a photo (JPG, PNG or WebP)")
    try:
        raw = await bill_scan.read_bill(data, content_type)
    except bill_scan.ScanError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc))
    ingredients = await db.ingredients.find({"cafe_id": user.cafe_id, "archived": {"$ne": True}}).to_list(2000)
    draft = bill_scan.normalize(raw, ingredients)
    if draft.get("vendor_name"):
        vendor = await db.vendors.find_one({"cafe_id": user.cafe_id, "name_lower": draft["vendor_name"].strip().lower()})
        draft["vendor_id"] = str(vendor["_id"]) if vendor else None
    return draft


# --------------------------------------------------------------------------- reports

@router.get("/reports/variance")
async def report_variance(start: Optional[str] = None, end: Optional[str] = None, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    return await purchasing.variance(db, user.cafe_id, *_range(start, end))


@router.get("/reports/dead-stock")
async def report_dead_stock(days: int = Query(default=14, ge=1, le=365), user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    return await purchasing.dead_stock(db, user.cafe_id, days)


@router.get("/reports/purchases")
async def report_purchases(start: Optional[str] = None, end: Optional[str] = None, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    return await purchasing.purchases_by_vendor(db, user.cafe_id, *_range(start, end))
