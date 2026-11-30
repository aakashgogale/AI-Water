"""
What kind of document a restaurant's bill is, decided in one place for the printed receipt, the HTML bill and the
bill the diner sees.

  * Composition scheme: "BILL OF SUPPLY" with the composition declaration. Such a restaurant never adds GST to an
    order (orders/totals.compute_totals), whatever its "charge GST" switch says.
  * GST charged and a GSTIN entered: "TAX INVOICE".
  * Otherwise: "BILL".

The declaration wording is a setting (BILL_COMPOSITION_DECLARATION) because it awaits the CA's confirmation
(docs/compliance/CA_QUESTIONS.md, section B): when the CA answers, it changes without a release.
"""
from typing import Any, Dict, Optional

from app.config import settings

BILL_OF_SUPPLY = "bill_of_supply"
TAX_INVOICE = "tax_invoice"
PLAIN_BILL = "bill"
TITLES = {BILL_OF_SUPPLY: "BILL OF SUPPLY", TAX_INVOICE: "TAX INVOICE", PLAIN_BILL: "BILL"}


def is_composition(cafe: Optional[Dict[str, Any]]) -> bool:
    return bool(((cafe or {}).get("tax_config") or {}).get("is_composition_scheme"))


def charges_gst(cafe: Optional[Dict[str, Any]]) -> bool:
    """Whether GST is added to this restaurant's orders: switched on, and not a composition-scheme restaurant."""
    tax = (cafe or {}).get("tax_config") or {}
    return bool(tax.get("gst_enabled")) and not tax.get("is_composition_scheme")


def document_for(cafe: Optional[Dict[str, Any]], gst_paise: int) -> Dict[str, Optional[str]]:
    """{type, title, declaration} for a bill of this restaurant that charged `gst_paise` of GST."""
    tax = (cafe or {}).get("tax_config") or {}
    if is_composition(cafe):
        kind = BILL_OF_SUPPLY
    elif tax.get("gstin") and gst_paise:
        kind = TAX_INVOICE
    else:
        kind = PLAIN_BILL
    declaration = (settings.BILL_COMPOSITION_DECLARATION or "").strip() or None if kind == BILL_OF_SUPPLY else None
    return {"type": kind, "title": TITLES[kind], "declaration": declaration}
