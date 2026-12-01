"""
The channel registry (Aggregator Hub): every way an order can arrive, as data. External channels get an adapter;
internal ones (QR, counter, kiosk, website, WhatsApp, phone) already create orders directly and are listed so the
inbox can badge and filter them. Adding a channel = one entry here (and an adapter for an external one).
"""
from typing import Any, Dict, Optional

from app.modules.hub.adapters import ChannelAdapter, MockAdapter

CHANNELS: Dict[str, Dict[str, Any]] = {
    "swiggy": {"label": "Swiggy", "external": True, "colour": "orange", "prep_minutes": 15, "partner": False},
    "zomato": {"label": "Zomato", "external": True, "colour": "red", "prep_minutes": 15, "partner": False},
    "ondc": {"label": "ONDC", "external": True, "colour": "blue", "prep_minutes": 20, "partner": False},
    "website": {"label": "Website", "external": False, "colour": "violet"},
    "whatsapp": {"label": "WhatsApp", "external": False, "colour": "green"},
    "phone": {"label": "Phone", "external": False, "colour": "gray"},
    "qr": {"label": "QR menu", "external": False, "colour": "gray"},
    "pos": {"label": "Counter", "external": False, "colour": "gray"},
    "kiosk": {"label": "Kiosk", "external": False, "colour": "gray"},
}
EXTERNAL = [k for k, v in CHANNELS.items() if v["external"]]

_adapters: Dict[str, ChannelAdapter] = {}


def adapter(key: str) -> Optional[ChannelAdapter]:
    """The adapter for an external channel: the mock until a real one is registered with `use`."""
    if key not in EXTERNAL:
        return None
    return _adapters.get(key) or MockAdapter(key)


def use(key: str, impl: ChannelAdapter) -> None:
    """Plugs in a real adapter (after partner access), or a test double."""
    _adapters[key] = impl


def reset() -> None:
    _adapters.clear()


def label(key: Optional[str]) -> str:
    return CHANNELS.get(key or "", {}).get("label") or (key or "").title()
