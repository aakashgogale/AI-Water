"""The restaurant's own UPI ID, ignoring the placeholder older sign-ups and admin-created restaurants stored."""

from typing import Any, Dict, Optional

# Written when a restaurant was created without a UPI ID. It is nobody's account: diners must never be asked to
# pay it, and "pay first" must not wait for a payment to it.
PLACEHOLDER_UPI_IDS = {"cafe@upi"}


def cafe_upi_id(cafe: Dict[str, Any]) -> str:
    """The real UPI ID payments should go to, or '' when the restaurant has not given one."""
    upi = str((cafe or {}).get("upi_id") or "").strip()
    return "" if upi.lower() in PLACEHOLDER_UPI_IDS else upi


def upi_details(cafe: Dict[str, Any], name: Optional[str] = None) -> Dict[str, Any]:
    """Whom diners pay: the UPI ID and name, plus the restaurant's QR code when it uploaded one."""
    details: Dict[str, Any] = {"payee": cafe_upi_id(cafe), "name": name or cafe.get("name") or "Restaurant"}
    if cafe.get("upi_qr_url"):
        details["qr"] = cafe["upi_qr_url"]
    return details
