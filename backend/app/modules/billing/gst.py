"""GST for subscription invoices: state codes, CGST/SGST vs IGST, financial years and invoice numbers."""
import re
from datetime import datetime
from typing import Dict, Optional
from pymongo import ReturnDocument
from app.timeutil import IST

# GST state / union territory codes (the first two digits of a GSTIN).
STATES: Dict[str, str] = {
    "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
    "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
    "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
    "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal",
    "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
    "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa",
    "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
    "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
}

GSTIN_RE = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")


def valid_gstin(gstin: Optional[str]) -> bool:
    return bool(gstin) and bool(GSTIN_RE.match(gstin.strip().upper())) and gstin.strip()[:2] in STATES


def state_of_gstin(gstin: Optional[str]) -> Optional[str]:
    return gstin.strip()[:2] if valid_gstin(gstin) else None


def with_gst(base_paise: int, rate_percent: float) -> int:
    """The amount charged for a GST-exclusive price."""
    return int(round(base_paise * (1 + rate_percent / 100)))


def split_tax(total_paise: int, rate_percent: float, seller_state: Optional[str], buyer_state: Optional[str]) -> Dict[str, int]:
    """
    Breaks a GST-inclusive amount into taxable value and tax. Same state as the seller: CGST + SGST, half each.
    Another state: IGST. When the buyer's state is unknown the supply is treated as within the seller's state.
    """
    taxable = int(round(total_paise / (1 + rate_percent / 100))) if rate_percent else total_paise
    tax = total_paise - taxable
    intra = not buyer_state or not seller_state or buyer_state == seller_state
    if intra:
        cgst = tax // 2
        return {"taxable_paise": taxable, "cgst_paise": cgst, "sgst_paise": tax - cgst, "igst_paise": 0,
                "tax_paise": tax, "intra_state": True}
    return {"taxable_paise": taxable, "cgst_paise": 0, "sgst_paise": 0, "igst_paise": tax, "tax_paise": tax,
            "intra_state": False}


def financial_year(when: datetime) -> str:
    """Indian financial year (April to March) as 2026-27."""
    local = when.astimezone(IST)
    start = local.year if local.month >= 4 else local.year - 1
    return f"{start}-{str(start + 1)[-2:]}"


async def next_invoice_number(db, prefix: str, when: datetime) -> str:
    """Gapless, per financial year, as GST rules require: HT/2026-27/00001."""
    fy = financial_year(when)
    doc = await db.counters.find_one_and_update(
        {"cafe_id": "platform", "key": f"subscription_invoice:{fy}"},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    clean = re.sub(r"[^A-Za-z0-9-]", "", prefix or "INV")[:6] or "INV"
    return f"{clean}/{fy}/{int(doc['seq']):05d}"
