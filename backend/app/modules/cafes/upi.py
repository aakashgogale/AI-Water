"""The restaurant's own UPI ID, ignoring the placeholder older sign-ups and admin-created restaurants stored."""

from typing import Any, Dict

# Written when a restaurant was created without a UPI ID. It is nobody's account: diners must never be asked to
# pay it, and "pay first" must not wait for a payment to it.
PLACEHOLDER_UPI_IDS = {"cafe@upi"}


def cafe_upi_id(cafe: Dict[str, Any]) -> str:
    """The real UPI ID payments should go to, or '' when the restaurant has not given one."""
    upi = str((cafe or {}).get("upi_id") or "").strip()
    return "" if upi.lower() in PLACEHOLDER_UPI_IDS else upi
