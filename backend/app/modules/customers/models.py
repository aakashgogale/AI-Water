from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field, field_validator

from app.modules.customers.phone import clean_phone


class CustomerContactCreate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=80, description="Customer name")
    phone: str = Field(max_length=24, description="Customer phone number (e.g. 10-digit Indian mobile number)")
    marketing_consent: bool = Field(default=False, description="Separate explicit consent for receiving promotional offers")
    consent_wording_version: str = Field(default="v1.0", max_length=20, description="Version of the consent disclaimer text presented to the customer")

    @field_validator("phone")
    @classmethod
    def valid_phone(cls, v: str) -> str:
        cleaned = clean_phone(v)
        if not cleaned:
            raise ValueError("Enter a valid 10-digit mobile number")
        return cleaned


class CustomerContactResponse(BaseModel):
    id: str
    cafe_id: str
    name: Optional[str]
    phone: str
    marketing_consent: bool
    created_at: datetime
