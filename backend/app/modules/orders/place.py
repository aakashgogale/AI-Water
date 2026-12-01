"""Where an order is served: a table for QR and dine-in orders, a daily token for parcel and phone orders."""
from typing import Any, Dict

ORDER_TYPES = ("dine_in", "takeaway", "phone")
TOKEN_PREFIX = {"takeaway": "Parcel", "phone": "Phone"}


def place_label(order: Dict[str, Any]) -> str:
    """"Table 4", "Parcel #7" or "Phone #3", for bills, alerts and reports."""
    kind = order.get("order_type")
    channel = order.get("channel") or {}
    if channel.get("key"):  # an online order: "Swiggy #7"
        token = order.get("token_no")
        return f"{channel.get('label') or channel['key'].title()} #{token}" if token else channel.get("label") or channel["key"].title()
    if kind in TOKEN_PREFIX:
        token = order.get("token_no")
        return f"{TOKEN_PREFIX[kind]} #{token}" if token else TOKEN_PREFIX[kind]
    number = order.get("table_number")
    return f"Table {number}" if number else "Counter"
