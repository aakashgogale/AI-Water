from typing import Any, Dict, Optional

from app.modules.bills.document import charges_gst


def compute_totals(cafe: Optional[Dict[str, Any]], subtotal: int, discount: int = 0) -> Dict[str, int]:
    """
    GST and service charge on the subtotal after the discount, in whole paise. Used by carts and orders alike.
    A composition-scheme restaurant never adds GST, even with its GST switch on (bills/document.py).
    """
    tax_config = (cafe or {}).get("tax_config", {}) or {}
    taxable = max(0, subtotal - discount)
    tax = int((taxable * tax_config.get("gst_rate_percent", 5.0)) / 100) if charges_gst(cafe) else 0
    service_rate = tax_config.get("service_charge_percent", 0) or 0
    service = int((taxable * service_rate) / 100) if service_rate > 0 else 0
    return {"tax_paise": tax, "service_charge_paise": service, "total_paise": taxable + tax + service}
