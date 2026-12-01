"""
Channel adapters (Aggregator Hub, PR 1). One interface per channel; the rest of the hub never knows which platform
it talks to. Until partner access exists every external channel uses `MockAdapter`, which speaks a simple JSON
format of our own. Field names a real platform will send differently are marked TODO(verify).
"""
import hashlib
import hmac
import json
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Dict, List, Optional

from app.timeutil import as_utc, utcnow


class AdapterError(ValueError):
    """The platform sent something we can't use (permanent: retrying won't help)."""


class SignatureError(AdapterError):
    pass


@dataclass
class ChannelLine:
    external_item_id: str
    name: str
    quantity: int
    unit_price_paise: int
    item_id: Optional[str] = None  # our dish, when the channel's item is mapped to one
    variant_id: Optional[str] = None
    add_ons: List[Dict[str, Any]] = field(default_factory=list)  # [{name, price_paise}]
    note: str = ""


@dataclass
class ChannelOrder:
    external_id: str
    kind: str  # "order" | "cancel"
    lines: List[ChannelLine] = field(default_factory=list)
    customer_name: str = "Guest"
    customer_phone: str = ""  # platforms usually mask it: TODO(verify)
    subtotal_paise: int = 0
    tax_paise: int = 0
    packaging_paise: int = 0
    discount_paise: int = 0  # discount the restaurant funds (TODO(verify): platform-funded discounts)
    total_paise: int = 0
    prepaid: bool = True
    delivery_by: str = "platform"  # "platform" | "restaurant"
    address: str = ""
    rider_otp: Optional[str] = None
    placed_at: Optional[datetime] = None
    note: str = ""
    reason: str = ""  # cancellations


class ChannelAdapter:
    """What every channel implements. Outbound calls raise on failure so the job queue retries them."""

    key = "base"

    def verify(self, secret: str, headers: Dict[str, str], body: bytes) -> None:
        raise NotImplementedError

    def parse_order(self, payload: Dict[str, Any]) -> ChannelOrder:
        raise NotImplementedError

    async def send(self, action: str, external_id: str, data: Dict[str, Any], config: Dict[str, Any]) -> Dict[str, Any]:
        """accept | reject | ready | picked_up | publish_menu | set_item_stock | pause | resume."""
        raise NotImplementedError

    def parse_payout(self, rows: List[Dict[str, str]]) -> List[Dict[str, Any]]:
        raise NotImplementedError


def _paise(value: Any, what: str) -> int:
    try:
        n = round(float(value) * 100)
    except (TypeError, ValueError):
        raise AdapterError(f"{what} is not an amount")
    if n < 0:
        raise AdapterError(f"{what} is negative")
    return n


class MockAdapter(ChannelAdapter):
    """
    Our own format, used until partner access (and by "Simulate an order"):
      {"event": "order.placed" | "order.cancelled", "order_id", "placed_at", "customer": {"name", "phone"},
       "items": [{"id", "name", "quantity", "price", "item_id"?, "addons": [{"name", "price"}]}],
       "charges": {"subtotal", "tax", "packaging", "discount", "total"}, "payment": "prepaid" | "cod",
       "delivery": {"by": "platform" | "restaurant", "address", "rider_otp"}, "instructions", "reason"}
    Amounts in rupees (real platforms: TODO(verify) rupees vs paise). Signed with HMAC-SHA256 of the raw body in the
    X-Hub-Signature header (real platforms: TODO(verify) header name and scheme).
    """

    def __init__(self, key: str):
        self.key = key

    def verify(self, secret: str, headers: Dict[str, str], body: bytes) -> None:
        sent = (headers.get("x-hub-signature") or "").removeprefix("sha256=")
        want = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
        if not sent or not hmac.compare_digest(sent, want):
            raise SignatureError("Bad signature")

    @staticmethod
    def sign(secret: str, body: bytes) -> str:
        return "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()

    def parse_order(self, payload: Dict[str, Any]) -> ChannelOrder:
        event = payload.get("event")
        ext = str(payload.get("order_id") or "").strip()[:64]
        if not ext:
            raise AdapterError("No order id")
        if event == "order.cancelled":
            return ChannelOrder(external_id=ext, kind="cancel", reason=str(payload.get("reason") or "")[:200])
        if event != "order.placed":
            raise AdapterError(f"Unknown event: {event}")
        lines = []
        for raw in payload.get("items") or []:
            qty = int(raw.get("quantity") or 0)
            if qty <= 0 or qty > 100:
                raise AdapterError("Bad quantity")
            lines.append(ChannelLine(
                external_item_id=str(raw.get("id") or "")[:64], name=str(raw.get("name") or "Item")[:120], quantity=qty,
                unit_price_paise=_paise(raw.get("price"), "price"), item_id=str(raw["item_id"]) if raw.get("item_id") else None,
                add_ons=[{"name": str(a.get("name") or "")[:60], "price_paise": _paise(a.get("price") or 0, "add-on price")} for a in raw.get("addons") or []],
                note=str(raw.get("note") or "")[:200]))
        if not lines:
            raise AdapterError("An order without items")
        ch = payload.get("charges") or {}
        delivery = payload.get("delivery") or {}
        customer = payload.get("customer") or {}
        placed = payload.get("placed_at")
        try:
            placed_at = as_utc(datetime.fromisoformat(str(placed).replace("Z", "+00:00"))) if placed else utcnow()
        except ValueError:
            placed_at = utcnow()
        order = ChannelOrder(
            external_id=ext, kind="order", lines=lines, customer_name=str(customer.get("name") or "Guest")[:60],
            customer_phone=str(customer.get("phone") or "")[:20],
            subtotal_paise=_paise(ch.get("subtotal", 0), "subtotal"), tax_paise=_paise(ch.get("tax", 0), "tax"),
            packaging_paise=_paise(ch.get("packaging", 0), "packaging"), discount_paise=_paise(ch.get("discount", 0), "discount"),
            total_paise=_paise(ch.get("total", 0), "total"), prepaid=payload.get("payment", "prepaid") != "cod",
            delivery_by="restaurant" if delivery.get("by") == "restaurant" else "platform", address=str(delivery.get("address") or "")[:300],
            rider_otp=str(delivery["rider_otp"])[:8] if delivery.get("rider_otp") else None, placed_at=placed_at,
            note=str(payload.get("instructions") or "")[:300])
        lines_total = sum(line.unit_price_paise * line.quantity + sum(a["price_paise"] for a in line.add_ons) * line.quantity for line in lines)
        if order.subtotal_paise == 0:
            order.subtotal_paise = lines_total
        if order.total_paise == 0:
            order.total_paise = order.subtotal_paise + order.tax_paise + order.packaging_paise - order.discount_paise
        return order

    async def send(self, action: str, external_id: str, data: Dict[str, Any], config: Dict[str, Any]) -> Dict[str, Any]:
        if config.get("mock_fail"):  # lets tests (and an owner trying the hub) see a failing channel
            raise ConnectionError(f"{self.key} is not answering (mock)")
        return {"ok": True, "action": action, "external_id": external_id, "echo": json.loads(json.dumps(data, default=str))}

    def parse_payout(self, rows: List[Dict[str, str]]) -> List[Dict[str, Any]]:
        # Columns: order_id, order_total, commission, commission_gst, fees, net_payout (TODO(verify) per platform)
        out = []
        for r in rows:
            out.append({"external_id": (r.get("order_id") or "").strip(), "gross_paise": _paise(r.get("order_total") or 0, "order_total"),
                        "commission_paise": _paise(r.get("commission") or 0, "commission"),
                        "commission_gst_paise": _paise(r.get("commission_gst") or 0, "commission_gst"),
                        "fees_paise": _paise(r.get("fees") or 0, "fees"), "net_paise": _paise(r.get("net_payout") or 0, "net_payout")})
        return out
