import re
from typing import Optional


def clean_phone(raw: Optional[str]) -> str:
    """
    Canonical phone key shared by orders, customers and consents (last 10 digits, so "+91 98765-43210"
    and "9876543210" are the same diner). Returns '' for blanks or placeholders like 'N/A'.
    """
    digits = re.sub(r"\D", "", raw or "")
    return digits[-10:] if len(digits) >= 10 else ""
