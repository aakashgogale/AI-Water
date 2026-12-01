from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel


class BillTaxBreakdown(BaseModel):
    taxable_amount_paise: int
    gst_rate_percent: float = 0.0
    cgst_percent: float = 0.0
    cgst_paise: int = 0
    sgst_percent: float = 0.0
    sgst_paise: int = 0
    service_charge_percent: float = 0.0
    service_charge_paise: int = 0
    total_tax_paise: int = 0


class BillResponse(BaseModel):
    id: str
    cafe_id: str
    cafe_name: str
    bill_number: str
    order_id: str
    table_number: str
    items: List[Dict[str, Any]]
    subtotal_paise: int
    discount_paise: int
    delivery_fee_paise: int = 0
    tax_breakdown: BillTaxBreakdown
    total_paise: int
    gstin: Optional[str] = None
    created_at: datetime
