"""
How the restaurant's bills look (7.5): header and footer lines, the logo (browser / PDF bill), the guest's name on the
bill, and a UPI QR for the amount due. Used by the thermal bill, the printable HTML bill and the diner's bill link.
Stored on the cafe as `bill_format`; nothing here changes amounts.
"""
import re
from typing import Any, Dict, List, Optional
from urllib.parse import quote

DEFAULTS: Dict[str, Any] = {
    "header_text": "",
    "footer_text": "Thank you! Please visit again.",
    "show_logo": True,
    "show_customer": True,
    "upi_qr": True,
}
MAX_LINES = 4
MAX_CHARS = 48
_CONTROL = re.compile(r"[\x00-\x09\x0b-\x1f\x7f]")


class FormatError(ValueError):
    pass


def format_of(cafe: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    saved = (cafe or {}).get("bill_format") or {}
    return {**DEFAULTS, **{k: v for k, v in saved.items() if k in DEFAULTS}}


def clean(changes: Dict[str, Any]) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    for key, value in (changes or {}).items():
        if key not in DEFAULTS:
            raise FormatError(f"Unknown bill setting: {key}")
        if isinstance(DEFAULTS[key], bool):
            out[key] = bool(value)
            continue
        lines = [_CONTROL.sub("", line).strip() for line in str(value or "").splitlines()]
        lines = [line for line in lines if line]
        if len(lines) > MAX_LINES:
            raise FormatError(f"Up to {MAX_LINES} lines")
        if any(len(line) > MAX_CHARS for line in lines):
            raise FormatError(f"Up to {MAX_CHARS} characters a line (a receipt is narrow)")
        out[key] = "\n".join(lines)
    return out


def lines(text: str) -> List[str]:
    return [line for line in (text or "").splitlines() if line.strip()]


def upi_link(cafe: Dict[str, Any], amount_paise: int, note: str) -> Optional[str]:
    """upi://pay for the amount due, to the restaurant's own UPI ID; None when off, nothing is due, or no UPI ID."""
    from app.modules.cafes.upi import cafe_upi_id

    upi = cafe_upi_id(cafe)
    if not upi or amount_paise <= 0 or not format_of(cafe)["upi_qr"]:
        return None
    name = str(cafe.get("name") or "Restaurant")[:40]
    return f"upi://pay?pa={quote(upi)}&pn={quote(name)}&am={amount_paise / 100:.2f}&cu=INR&tn={quote(note[:40])}"
