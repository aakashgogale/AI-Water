"""
Front-of-house screens (M15): what each kind of screen may be set to, and the token board built from orders.
Pure functions: no database.
"""
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional

from app.timeutil import as_utc

KINDS = ("token_board", "menu_board", "kiosk", "button_hub")
LABELS = {"token_board": "Token display", "menu_board": "Menu board", "kiosk": "Kiosk", "button_hub": "Table buttons"}
BUTTON_ACTIONS = {"call": "waiter", "water": "water", "bill": "bill"}

DEFAULTS: Dict[str, Dict[str, Any]] = {
    "token_board": {"order_types": ["takeaway", "phone"], "ready_minutes": 20, "title": "", "chime": True},
    "menu_board": {"categories": [], "rotate_seconds": 12, "show_images": True, "show_descriptions": False, "theme": "dark", "title": "",
                   "offers": True, "combos": True, "slots": []},  # slots: [{from "07:00", to "11:00", categories: [...]}]
    "kiosk": {"idle_seconds": 90, "pay_counter": True, "pay_upi": True, "ask_phone": True, "welcome": "",
              "mode": "simple", "exit_pin": ""},  # mode: simple (big-button kiosk) | diner_app (the full diner app, locked)
    "button_hub": {"adapter": "mock", "buttons": {}},
}


class ScreenError(ValueError):
    pass


def config_of(kind: str, saved: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    base = DEFAULTS[kind]
    return {**base, **{k: v for k, v in (saved or {}).items() if k in base}}


def clean_config(kind: str, changes: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if kind not in KINDS:
        raise ScreenError(f"Unknown screen kind: {kind}")
    out: Dict[str, Any] = {}
    for key, value in (changes or {}).items():
        if key not in DEFAULTS[kind]:
            raise ScreenError(f"Unknown setting for a {LABELS[kind].lower()}: {key}")
        default = DEFAULTS[kind][key]
        if key == "order_types":
            types = [t for t in value or [] if t in ("takeaway", "phone")]
            if not types:
                raise ScreenError("Pick parcel, phone or both")
            out[key] = types
        elif key == "categories":
            out[key] = [str(c).strip()[:80] for c in (value or []) if str(c).strip()][:50]
        elif key == "buttons":
            out[key] = clean_buttons(value)
        elif key == "slots":
            out[key] = clean_slots(value)
        elif key == "mode":
            if value not in ("simple", "diner_app"):
                raise ScreenError("mode is simple or diner_app")
            out[key] = value
        elif key == "exit_pin":
            pin = str(value or "")
            if pin and (not pin.isdigit() or not 4 <= len(pin) <= 6):
                raise ScreenError("The exit PIN is 4 to 6 digits")
            out[key] = pin
        elif key == "theme":
            if value not in ("dark", "light"):
                raise ScreenError("theme is dark or light")
            out[key] = value
        elif key == "adapter":
            if value != "mock":
                raise ScreenError("Only the mock button adapter is available until a hardware partner is chosen")
            out[key] = value
        elif isinstance(default, bool):
            out[key] = bool(value)
        elif isinstance(default, int):
            n = int(value)
            lo, hi = {"ready_minutes": (1, 240), "rotate_seconds": (5, 120), "idle_seconds": (20, 600)}[key]
            if not lo <= n <= hi:
                raise ScreenError(f"{key} must be between {lo} and {hi}")
            out[key] = n
        else:
            out[key] = str(value or "").strip()[:80]
    if kind == "kiosk" and out.get("pay_counter") is False and out.get("pay_upi") is False:
        raise ScreenError("Keep at least one way to pay")
    return out


def clean_slots(value: Any) -> List[Dict[str, Any]]:
    """A board's time slots: during each, only those sections show (breakfast 07:00-11:00 ...)."""
    import re

    if not isinstance(value, list) or len(value) > 8:
        raise ScreenError("Up to 8 time slots")
    hhmm = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
    out = []
    for slot in value:
        start, end = str((slot or {}).get("from") or ""), str((slot or {}).get("to") or "")
        if not hhmm.match(start) or not hhmm.match(end) or start == end:
            raise ScreenError("Each slot needs a from and to time, like 07:00 and 11:00")
        cats = [str(c).strip()[:80] for c in (slot.get("categories") or []) if str(c).strip()][:50]
        if not cats:
            raise ScreenError("Pick the sections for each time slot")
        out.append({"from": start, "to": end, "categories": cats})
    return out


def clean_buttons(value: Any) -> Dict[str, Dict[str, str]]:
    if not isinstance(value, dict) or len(value) > 200:
        raise ScreenError("Up to 200 buttons")
    out: Dict[str, Dict[str, str]] = {}
    for button, spec in value.items():
        bid = str(button).strip()[:32]
        table = str((spec or {}).get("table") or "").strip()[:10]
        if not bid or not table:
            raise ScreenError("Each button needs a table")
        out[bid] = {"table": table}
    return out


def ready_at(order: Dict[str, Any]) -> datetime:
    for h in reversed(order.get("status_history") or []):
        if h.get("status") == "order:ready" and h.get("timestamp"):
            return as_utc(h["timestamp"])
    return as_utc(order.get("updated_at")) or as_utc(order.get("created_at"))


def token_board(orders: List[Dict[str, Any]], cfg: Dict[str, Any], now: datetime) -> Dict[str, Any]:
    """Preparing (oldest first) and ready (newest first) tokens. Numbers only: never names."""
    keep = timedelta(minutes=int(cfg["ready_minutes"]))
    preparing, ready = [], []
    for o in orders:
        if not o.get("token_no") or o.get("order_type") not in cfg["order_types"]:
            continue
        if o.get("order_status") in ("new", "preparing", "awaiting_payment"):
            preparing.append((as_utc(o.get("created_at")) or now, int(o["token_no"])))
        elif o.get("order_status") == "ready":
            at = ready_at(o)
            if now - at <= keep:
                ready.append((at, int(o["token_no"])))
    preparing.sort()
    ready.sort(reverse=True)
    return {"preparing": [t for _, t in preparing], "ready": [t for _, t in ready],
            "latest_ready_at": ready[0][0] if ready else None}
