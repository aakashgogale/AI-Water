"""Bill format settings (7.5), owner only, with a receipt preview."""
from typing import Any, Dict

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import Response

from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.bills import format as bill_format
from app.modules.platform.service import audit

router = APIRouter(prefix="/v1/bill-format", tags=["Bill format"])
OWNER = require_roles(UserRole.OWNER)


async def _cafe(db, user):
    cafe = await db.cafes.find_one({"_id": ObjectId(user.cafe_id) if ObjectId.is_valid(user.cafe_id) else user.cafe_id})
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Restaurant not found")
    return cafe


@router.get("")
async def get_format(user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    from app.modules.cafes.upi import cafe_upi_id

    cafe = await _cafe(db, user)
    return {**bill_format.format_of(cafe), "has_upi_id": bool(cafe_upi_id(cafe)), "has_logo": bool(cafe.get("logo_url"))}


@router.put("")
async def put_format(changes: Dict[str, Any], user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    try:
        clean = bill_format.clean(changes)
    except bill_format.FormatError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    cafe = await _cafe(db, user)
    if clean:
        await db.cafes.update_one({"_id": cafe["_id"]}, {"$set": {f"bill_format.{k}": v for k, v in clean.items()}})
        await audit(db, user, "bill_format.change", "cafe", user.cafe_id, clean)
    return await get_format(user, db)


@router.get("/preview.png")
async def preview(user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """A sample bill as the receipt printer would print it (the UPI QR prints below it on paper)."""
    from app.modules.printing import kot

    cafe = await _cafe(db, user)
    items = [{"name": "Paneer Butter Masala", "quantity": 1, "unit_price_paise": 28000, "line_total_paise": 28000},
             {"name": "Butter Naan", "quantity": 2, "unit_price_paise": 4500, "line_total_paise": 9000}]
    doc = kot.bill_doc(cafe, place="Table 4", items=items, subtotal_paise=37000, gst_paise=1850, total_paise=38850,
                       bill_no="SAMPLE", customer="Asha", gst_rate_percent=5)
    profile = kot.resolve_profile(None)
    return Response(content=kot.preview_png(doc, profile), media_type="image/png", headers={"Cache-Control": "no-store"})
