from typing import Any, Dict, Optional
from fastapi import HTTPException, status
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole


def resolve_scope(user: StaffUserResponse, requested_cafe_id: Optional[str] = None) -> Optional[str]:
    """
    Tenant scope for an admin-style query. Owners and staff are always pinned to their own cafe, whatever
    they ask for. Platform admins see everything unless they narrow to one cafe (None means all cafes).
    """
    if user.role == UserRole.PLATFORM_ADMIN:
        return requested_cafe_id or None
    return user.cafe_id


def require_cafe_scope(user: StaffUserResponse, requested_cafe_id: Optional[str] = None) -> str:
    """Like resolve_scope but for operations that only make sense inside a single cafe."""
    scope = resolve_scope(user, requested_cafe_id)
    if not scope:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="cafe_id is required")
    return scope


def ensure_same_tenant(user: StaffUserResponse, doc: Optional[Dict[str, Any]], what: str = "Resource") -> Dict[str, Any]:
    """404 (not 403) for other tenants' documents so their existence is never revealed."""
    if not doc or (user.role != UserRole.PLATFORM_ADMIN and doc.get("cafe_id") != user.cafe_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{what} not found")
    return doc
