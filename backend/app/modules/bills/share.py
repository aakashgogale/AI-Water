"""
The bill as a WhatsApp message. Staff tap the WhatsApp icon on a table's bill request (or on an order) and their
WhatsApp opens on the guest's number with the bill written out and a link to the full bill, ready to send.

The text is built here, not in the browser, because the link carries the order's private tracking token and the
guest's number, which the panel's order lists do not expose.
"""

import secrets
from collections import OrderedDict
from typing import Any, Dict, List, Optional

from app.config import settings
from app.modules.cafes.upi import cafe_upi_id
from app.modules.customers.phone import clean_phone
from app.modules.orders.service import make_order_no

PAID = {"paid", "verified"}


def rupees(paise: int) -> str:
    """₹249 for whole rupees, ₹249.50 otherwise."""
    value = int(paise or 0) / 100
    return f"₹{value:,.0f}" if value == int(value) else f"₹{value:,.2f}"


def bill_link(order: Dict[str, Any]) -> str:
    """The diner app's bill page for one order; the tracking token is what lets the guest open it."""
    base = settings.PUBLIC_APP_URL.rstrip("/")
    return f"{base}/bill/{order['_id']}?token={order['public_token']}"


async def ensure_public_token(db, order: Dict[str, Any]) -> Dict[str, Any]:
    """Orders from before tracking tokens existed get one, so their bill can still be shared."""
    if not order.get("public_token"):
        order["public_token"] = secrets.token_urlsafe(18)
        await db.orders.update_one({"_id": order["_id"], "public_token": {"$in": [None, ""]}}, {"$set": {"public_token": order["public_token"]}})
        fresh = await db.orders.find_one({"_id": order["_id"]}, {"public_token": 1})
        order["public_token"] = (fresh or {}).get("public_token") or order["public_token"]
    return order


def _item_label(item: Dict[str, Any]) -> str:
    name = str(item.get("name") or "Item").strip()
    variant = str(item.get("variant_name") or "").strip()
    return f"{name} ({variant})" if variant and variant.lower() not in name.lower() else name


async def build_bill_share(db, cafe: Dict[str, Any], orders: List[Dict[str, Any]], table_number: Optional[str]) -> Dict[str, Any]:
    """WhatsApp-ready bill for these orders: the guest's number (if they gave one) and the message text."""
    orders = [await ensure_public_token(db, o) for o in orders]

    # Same dish across orders becomes one line ("Cold Coffee x3").
    lines: "OrderedDict[str, Dict[str, int]]" = OrderedDict()
    for order in orders:
        for item in order.get("items") or []:
            row = lines.setdefault(_item_label(item), {"qty": 0, "paise": 0})
            row["qty"] += int(item.get("quantity") or 1)
            row["paise"] += int(item.get("line_total_paise") or 0)

    subtotal = sum(int(o.get("subtotal_paise") or 0) for o in orders)
    discount = sum(int(o.get("discount_paise") or 0) for o in orders)
    tax = sum(int(o.get("tax_paise") or 0) for o in orders)
    service_charge = sum(int(o.get("service_charge_paise") or 0) for o in orders)
    total = sum(int(o.get("total_paise") or 0) for o in orders)
    paid = sum(int(o.get("total_paise") or 0) for o in orders if o.get("payment_status") in PAID)
    due = total - paid

    cafe_name = str(cafe.get("name") or "Restaurant").strip()
    where = f"Table {table_number}" if table_number else ""
    out = [f"*{cafe_name}*" + (f" · {where}" if where else ""), "Your bill", ""]
    out += [f"{name} x{row['qty']}  {rupees(row['paise'])}" for name, row in lines.items()]
    out.append("")
    if discount or tax or service_charge:
        out.append(f"Subtotal  {rupees(subtotal)}")
        if discount:
            out.append(f"Discount  -{rupees(discount)}")
        if tax:
            out.append(f"Taxes  {rupees(tax)}")
        if service_charge:
            out.append(f"Service charge  {rupees(service_charge)}")
    out.append(f"*Total  {rupees(total)}*")
    if paid and due > 0:
        out.append(f"Paid  {rupees(paid)} · *Due  {rupees(due)}*")
    elif due <= 0:
        out.append("Paid in full. Thank you!")

    upi = cafe_upi_id(cafe)
    if due > 0 and upi:
        out += ["", f"Pay by UPI: {upi}"]

    links = [bill_link(o) for o in orders]
    out.append("")
    if len(links) == 1:
        out.append(f"Full bill: {links[0]}")
    else:
        out.append("Full bills:")
        out += [f"{o.get('order_no') or make_order_no(o['_id'])}: {link}" for o, link in zip(orders, links)]
    out += ["", f"Thank you for dining at {cafe_name}!"]

    # The most recent number a guest gave at this table (or on this order), in WhatsApp's 91XXXXXXXXXX form.
    phone = next((clean_phone(o.get("customer_phone")) for o in reversed(orders) if clean_phone(o.get("customer_phone"))), "")
    guest = next((str(o.get("customer_name")).strip() for o in reversed(orders)
                  if o.get("customer_name") and str(o.get("customer_name")).strip().lower() != "guest"), "")
    return {
        "phone": f"91{phone}" if phone else None,
        "guest_name": guest or None,
        "text": "\n".join(out),
        "links": links,
        "total_paise": total,
        "due_paise": max(due, 0),
    }
