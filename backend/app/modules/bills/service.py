from datetime import datetime, timezone
from html import escape
from typing import Any, Dict
from motor.motor_asyncio import AsyncIOMotorDatabase
from pymongo import ReturnDocument
from app.modules.auth_tenancy.repository import TenantRepository
from app.modules.cafes.repository import CafeRepository
from app.modules.orders.place import place_label
from app.modules.orders.repository import OrderRepository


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

        bill_number = await self._get_next_bill_number(cafe_id)
        tax_config = cafe.get("tax_config", {})

        taxable_amount = max(0, order["subtotal_paise"] - order.get("discount_paise", 0))

        # Tax calculations
        cgst_paise = 0
        sgst_paise = 0
        if tax_config.get("gst_enabled"):
            total_gst_percent = tax_config.get("gst_rate_percent", 5.0)
            half_percent = total_gst_percent / 2.0
            cgst_paise = int((taxable_amount * half_percent) / 100)
            sgst_paise = int((taxable_amount * half_percent) / 100)

        sc_paise = 0
        if tax_config.get("service_charge_percent", 0.0) > 0:
            sc_rate = tax_config.get("service_charge_percent", 0.0)
            sc_paise = int((taxable_amount * sc_rate) / 100)

        total_tax_paise = cgst_paise + sgst_paise + sc_paise
        final_total = taxable_amount + total_tax_paise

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
            "tax_breakdown": {
                "taxable_amount_paise": taxable_amount,
                "cgst_percent": 2.5,
                "cgst_paise": cgst_paise,
                "sgst_percent": 2.5,
                "sgst_paise": sgst_paise,
                "service_charge_percent": tax_config.get("service_charge_percent", 0.0),
                "service_charge_paise": sc_paise,
                "total_tax_paise": total_tax_paise,
            },
            "total_paise": final_total,
            "gstin": tax_config.get("gstin"),
            "created_at": now,
        }

        bill_id = await self.insert_one(cafe_id, bill_doc)
        bill_doc["_id"] = bill_id
        return bill_doc


def render_bill_html(bill: Dict[str, Any]) -> str:
    """Print-friendly receipt. Every stored string is escaped: item and cafe names are user-controlled."""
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
    <h2>{escape(str(bill.get('cafe_name', '')))}</h2>
    <h3>{escape(str(bill.get('place_label') or ('Table #' + str(bill.get('table_number', '')))))}</h3>
    <p>Bill: {escape(str(bill.get('bill_number', '')))}<br>Date: {when}{gstin}</p>
    <div class="divider"></div>
    <table>{rows}</table>
    <div class="divider"></div>
    <table>
        <tr><td>Subtotal</td><td style="text-align:right">&#8377;{bill.get('subtotal_paise', 0) / 100:.2f}</td></tr>
        <tr><td>Taxes &amp; Charges</td><td style="text-align:right">&#8377;{tax.get('total_tax_paise', 0) / 100:.2f}</td></tr>
        <tr class="total"><td>Total</td><td style="text-align:right">&#8377;{bill.get('total_paise', 0) / 100:.2f}</td></tr>
    </table>
    <div class="divider"></div>
    <p style="text-align:center">Thank you for dining with us!</p>
</body>
</html>"""
