from datetime import datetime, timezone
from enum import Enum
from typing import Optional
from pydantic import BaseModel, EmailStr, Field


class UserRole(str, Enum):
    OWNER = "owner"
    STAFF = "staff"
    PLATFORM_ADMIN = "platform_admin"


class StaffUserBase(BaseModel):
    email: EmailStr
    name: str
    role: UserRole = UserRole.STAFF
    cafe_id: str
    is_active: bool = True


class StaffUserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    name: str = Field(min_length=1, max_length=80)
    role: UserRole = UserRole.STAFF
    cafe_id: Optional[str] = None


class StaffUserUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    role: Optional[UserRole] = None
    is_active: Optional[bool] = None
    phone: Optional[str] = Field(default=None, max_length=20)


class PasswordResetRequest(BaseModel):
    password: str = Field(min_length=6, max_length=128)


class OwnerRegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128, description="Password (at least 6 characters)")
    name: str = Field(min_length=1, max_length=80, description="Owner full name")
    phone: Optional[str] = None
    cafe_name: str = Field(min_length=2, max_length=120, description="Name of the restaurant or cafe")
    cafe_slug: Optional[str] = None
    business_type: Optional[str] = Field(default="restaurant", description="Type: restaurant, cafe, qsr, bakery, bar, cloud_kitchen")
    cuisine: Optional[str] = Field(default="Multi-Cuisine", description="Cuisine specialty")
    tagline: Optional[str] = None
    city: Optional[str] = Field(default="Bengaluru", description="Operating city")
    address: Optional[str] = None
    pincode: Optional[str] = None
    opening_time: Optional[str] = Field(default="10:00 AM", description="Opening time")
    closing_time: Optional[str] = Field(default="11:00 PM", description="Closing time")
    upi_id: Optional[str] = Field(default="cafe@upi", description="Cafe UPI ID for manual payments")
    fssai_no: Optional[str] = Field(default=None, description="14-digit FSSAI license")
    gstin: Optional[str] = Field(default=None, description="15-character GSTIN number")
    bank_name: Optional[str] = None
    account_number: Optional[str] = None
    ifsc_code: Optional[str] = None
    tables_count: Optional[int] = Field(default=8, description="Number of dining tables to provision")
    plan: Optional[str] = "free"


class StaffUserResponse(BaseModel):
    id: str
    email: EmailStr
    name: str
    role: UserRole
    cafe_id: str
    is_active: bool
    phone: Optional[str] = None
    created_at: Optional[datetime] = None


class TokenResponse(BaseModel):
    access_token: Optional[str] = ""
    token_type: str = "bearer"
    role: UserRole
    cafe_id: str
    name: str
    cafe_name: Optional[str] = None
    cafe_slug: Optional[str] = None
    business_type: Optional[str] = None
    status: Optional[str] = "approved"
    message: Optional[str] = None


class CustomerSessionInfo(BaseModel):
    session_id: str
    cafe_id: str
    table_id: str
    table_number: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    expires_at: Optional[datetime] = None


class CustomerSessionResponse(BaseModel):
    session_token: str
    session_id: str
    cafe_id: str
    table_id: str
    table_number: str
    cafe_name: Optional[str] = None
    expires_at: Optional[datetime] = None  # fixed end of the session, 4 hours after the scan
