from datetime import datetime, timezone
from html import escape
from typing import Any, Dict, Optional
from motor.motor_asyncio import AsyncIOMotorDatabase
from pymongo import ReturnDocument
from app.modules.auth_tenancy.repository import TenantRepository
from app.modules.cafes.repository import CafeRepository
from app.modules.orders.place import place_label
from app.modules.orders.repository import OrderRepository
from app.modules.orders.totals import compute_totals


class BillService(TenantRepository):
    def __init__(
        self,
        db: AsyncIOMotorDatabase,
        order_repo: OrderRepository,
        cafe_repo: CafeRepository,
    ):
        super().__init__(db, "bills")
        self.order_repo = order_repo
        self.cafe_repo = cafe_repo

    async def _get_next_bill_number(self, cafe_id: str) -> str:
        """Atomically increments sequential bill counter per cafe."""
        now = datetime.now(timezone.utc)
        # Financial year string (e.g. FY26)
        year_str = f"FY{now.strftime('%y')}"
        counter_key = f"bill_{year_str}"

        counter_doc = await self.db.counters.find_one_and_update(
            {"cafe_id": cafe_id, "key": counter_key},
            {"$inc": {"seq": 1}},
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        seq_num = counter_doc.get("seq", 1)
        return f"{year_str}-{seq_num:05d}"

    async def get_or_generate_bill(self, cafe_id: str, order_id: str) -> Dict[str, Any]:
        # Check if bill already exists
        existing = await self.find_one(cafe_id, {"order_id": order_id})
        if existing:
            return existing

        order = await self.order_repo.get_by_id(cafe_id, order_id)
        if not order:
            raise ValueError("Order not found")

        cafe = await self.cafe_repo.get_by_id(cafe_id)
        if not cafe:
            raise ValueError("Cafe not found")

        bill_doc = self._bill_doc(cafe, order, order_id, await self._get_next_bill_number(cafe_id))
        bill_id = await self.insert_one(cafe_id, bill_doc)
        bill_doc["_id"] = bill_id
        return bill_doc

    async def refresh_bill(self, cafe_id: str, order_id: str) -> None:
        """After an order changed (a dish taken off), a bill already made shows the new items and total, same number."""
        existing = await self.find_one(cafe_id, {"order_id": order_id})
        if not existing:
            return
        order = await self.order_repo.get_by_id(cafe_id, order_id)
        cafe = await self.cafe_repo.get_by_id(cafe_id)
        if not order or not cafe:
            return
        fresh = self._bill_doc(cafe, order, order_id, existing["bill_number"])
        fresh.pop("created_at", None)
        fresh["updated_at"] = datetime.now(timezone.utc)
        await self.collection.update_one({"_id": existing["_id"]}, {"$set": fresh})

    def _bill_doc(self, cafe: Dict[str, Any], order: Dict[str, Any], order_id: str, bill_number: str) -> Dict[str, Any]:
        cafe_id = str(cafe["_id"])
        tax_config = cafe.get("tax_config") or {}
        subtotal = int(order.get("subtotal_paise") or 0)
        discount = int(order.get("discount_paise") or 0)
        taxable_amount = max(0, subtotal - discount)

        # The bill shows what the order charged. Only orders saved before tax was stored on them are priced again,
        # with the same function that prices carts and orders.
        if "tax_paise" in order and "total_paise" in order:
            gst_paise = int(order.get("tax_paise") or 0)
            sc_paise = int(order.get("service_charge_paise") or 0)
            final_total = int(order["total_paise"])
        else:
            totals = compute_totals(cafe, subtotal, discount)
            gst_paise, sc_paise, final_total = totals["tax_paise"], totals["service_charge_paise"], totals["total_paise"]
        cgst_paise = gst_paise // 2
        sgst_paise = gst_paise - cgst_paise  # an odd paisa goes to SGST so the halves always add up
        gst_rate = float(tax_config.get("gst_rate_percent") or 0) if gst_paise else 0.0
        sc_rate = float(tax_config.get("service_charge_percent") or 0) if sc_paise else 0.0
        total_tax_paise = gst_paise + sc_paise

        now = datetime.now(timezone.utc)
        bill_doc: Dict[str, Any] = {
            "cafe_id": cafe_id,
            "cafe_name": cafe.get("name", "Cafe"),
            "bill_number": bill_number,
            "order_id": order_id,
            "table_number": order.get("table_number", "1"),
            "place_label": place_label(order),
            "items": order.get("items", []),
            "subtotal_paise": order["subtotal_paise"],
            "discount_paise": order.get("discount_paise", 0),
            "delivery_fee_paise": int(order.get("delivery_fee_paise") or 0),
            "tax_breakdown": {
                "taxable_amount_paise": taxable_amount,
                "gst_rate_percent": gst_rate,
                "cgst_percent": gst_rate / 2,
                "cgst_paise": cgst_paise,
                "sgst_percent": gst_rate / 2,
                "sgst_paise": sgst_paise,
                "service_charge_percent": sc_rate,
                "service_charge_paise": sc_paise,
                "total_tax_paise": total_tax_paise,
            },
            "total_paise": final_total,
            "gstin": tax_config.get("gstin"),
            "created_at": now,
        }
        return bill_doc


def render_bill_html(bill: Dict[str, Any], cafe: Optional[Dict[str, Any]] = None) -> str:
    """Print-friendly receipt. Every stored string is escaped: item and cafe names are user-controlled."""
    from app.modules.bills import format as bill_format

    fmt = bill_format.format_of(cafe)
    header = "".join(f"<br>{escape(line)}" for line in bill_format.lines(fmt["header_text"]))
    footer = "".join(f"<p style='text-align:center'>{escape(line)}</p>" for line in bill_format.lines(fmt["footer_text"]))
    logo_url = (cafe or {}).get("logo_url") if fmt["show_logo"] else None
    logo = f"<p style='text-align:center'><img src='{escape(str(logo_url))}' alt='' style='max-width:160px;max-height:80px'></p>" if logo_url else ""
    disc = int(bill.get("discount_paise") or 0)
    discount = f"<tr><td>Discount</td><td style='text-align:right'>-&#8377;{disc / 100:.2f}</td></tr>" if disc else ""
    rows = "".join(
        f"<tr><td>{escape(str(i.get('name', '')))} x{int(i.get('quantity', 1))}</td>"
        f"<td style='text-align:right'>&#8377;{i.get('line_total_paise', 0) / 100:.2f}</td></tr>"
        for i in bill.get("items", [])
    )
    tax = bill.get("tax_breakdown", {})
    created = bill.get("created_at")
    when = created.strftime("%Y-%m-%d %H:%M") if hasattr(created, "strftime") else ""
    gstin = f"<br>GSTIN: {escape(str(bill['gstin']))}" if bill.get("gstin") else ""
    return f"""<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>Bill #{escape(str(bill.get('bill_number', '')))}</title>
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
    {logo}<h2>{escape(str(bill.get('cafe_name', '')))}</h2>
    <p style="text-align:center;margin:0">{header}</p>
    <h3>{escape(str(bill.get('place_label') or ('Table #' + str(bill.get('table_number', '')))))}</h3>
    <p>Bill: {escape(str(bill.get('bill_number', '')))}<br>Date: {when}{gstin}</p>
    <div class="divider"></div>
    <table>{rows}</table>
    <div class="divider"></div>
    <table>
        <tr><td>Subtotal</td><td style="text-align:right">&#8377;{bill.get('subtotal_paise', 0) / 100:.2f}</td></tr>
        {discount}
        <tr><td>Taxes &amp; Charges</td><td style="text-align:right">&#8377;{tax.get('total_tax_paise', 0) / 100:.2f}</td></tr>
        <tr class="total"><td>Total</td><td style="text-align:right">&#8377;{bill.get('total_paise', 0) / 100:.2f}</td></tr>
    </table>
    <div class="divider"></div>
    {footer}
</body>
</html>"""


async def bill_html(db, bill: Dict[str, Any]) -> str:
    """The printable bill with the restaurant's bill format (header, footer, logo)."""
    from bson import ObjectId

    cafe_id = bill.get("cafe_id")
    cafe = await db.cafes.find_one({"_id": ObjectId(cafe_id) if isinstance(cafe_id, str) and ObjectId.is_valid(cafe_id) else cafe_id})
    return render_bill_html(bill, cafe)
