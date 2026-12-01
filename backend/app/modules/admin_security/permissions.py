"""
What each kind of platform admin may do. Every admin endpoint asks for one permission; the admin's role
(read from the database on each request, so a change applies within seconds) decides whether they have it.
"""
from enum import Enum
from typing import Dict, FrozenSet, List, Optional


class AdminRole(str, Enum):
    SUPER_ADMIN = "super_admin"
    SUPPORT = "support"
    FINANCE = "finance"


# permission -> what it allows (shown in the Admins & Roles screen)
PERMISSIONS: Dict[str, str] = {
    "dashboard.view": "See the platform dashboard",
    "restaurants.view": "See restaurants, their tables and QR codes",
    "restaurants.manage": "Add, edit, approve, reject and suspend restaurants",
    "tenant.view": "Read a restaurant's live data (calls, tables, staff)",
    "tenant.operate": "Act inside a restaurant (resolve calls, change staff, menus)",
    "orders.view": "See orders and bills",
    "orders.manage": "Change an order's status",
    "payments.manage": "Mark payments received, generate and settle payouts",
    "finance.view": "See revenue reports and payouts",
    "plans.view": "See subscription plans",
    "plans.manage": "Change plan prices, limits and commission",
    "billing.view": "See restaurant subscriptions, invoices and billing status",
    "billing.manage": "Start trials, cancel, pause or resume subscriptions, give grace days",
    "customers.view": "See diners",
    "customers.manage": "Block or unblock diners",
    "ai.view": "See AI waiter conversations and statistics",
    "catalog.view": "See the shared food catalogue",
    "catalog.manage": "Change and approve catalogue dishes, categories and add-ons",
    "settings.view": "See platform settings",
    "settings.manage": "Change platform settings",
    "audit.view": "See the audit trail",
    "health.view": "See platform health: uptime, errors, AI usage and cost, alerts",
    "health.manage": "Acknowledge alerts, resolve errors and set alert rules",
    "ops.view": "See background jobs, failed (dead) jobs, leases and provider circuit breakers",
    "ops.manage": "Replay or discard failed background jobs",
    "support.view": "See support tickets and internal notes on restaurants",
    "support.manage": "Answer and assign support tickets, write internal notes",
    "support.impersonate": "View a restaurant's panel as they see it (read-only, recorded)",
    "announcements.view": "See announcements sent to restaurants and who read them",
    "announcements.manage": "Write, schedule and send announcements to restaurants",
    "privacy.view": "See diner privacy requests, the diner-data access log and retention rules",
    "privacy.manage": "Act on privacy requests (export, erase, correct) and set retention rules",
    "privacy.reveal": "See a diner's full phone number (with a reason, logged)",
    "security.view": "See every admin's sign-in history",
    "admins.manage": "Add admins, change their roles, reset passwords and 2FA",
}

ALL_PERMISSIONS: FrozenSet[str] = frozenset(PERMISSIONS)

ROLE_PERMISSIONS: Dict[AdminRole, FrozenSet[str]] = {
    AdminRole.SUPER_ADMIN: ALL_PERMISSIONS,
    AdminRole.SUPPORT: frozenset({
        "dashboard.view", "restaurants.view", "restaurants.manage", "tenant.view", "tenant.operate",
        "orders.view", "orders.manage", "customers.view", "customers.manage", "ai.view",
        "catalog.view", "catalog.manage", "plans.view", "billing.view", "health.view", "health.manage",
        "support.view", "support.manage", "support.impersonate", "announcements.view", "announcements.manage",
        "privacy.view", "privacy.reveal", "ops.view",
    }),
    AdminRole.FINANCE: frozenset({
        "dashboard.view", "restaurants.view", "tenant.view", "orders.view", "payments.manage",
        "finance.view", "plans.view", "plans.manage", "settings.view", "billing.view", "billing.manage", "health.view",
        "support.view", "announcements.view",
    }),
}

ROLE_INFO: Dict[AdminRole, Dict[str, str]] = {
    AdminRole.SUPER_ADMIN: {
        "label": "Super admin",
        "description": "Everything, including platform settings, other admins and the audit trail.",
    },
    AdminRole.SUPPORT: {
        "label": "Support",
        "description": "Onboards and helps restaurants: approvals, orders, diners, menus and the AI waiter. No money settings.",
    },
    AdminRole.FINANCE: {
        "label": "Finance",
        "description": "Payments, payouts, plans and revenue reports. Read-only on restaurants.",
    },
}


def normalize_role(value: Optional[str]) -> AdminRole:
    """Admins created before roles existed had full access, so a missing role means super admin."""
    try:
        return AdminRole(value) if value else AdminRole.SUPER_ADMIN
    except ValueError:
        # An unknown stored value never grants anything beyond the narrowest role.
        return AdminRole.SUPPORT


def permissions_for(role: Optional[str]) -> FrozenSet[str]:
    return ROLE_PERMISSIONS[normalize_role(role)]


def has_permission(role: Optional[str], permission: str) -> bool:
    return permission in permissions_for(role)


def roles_catalog() -> List[Dict[str, object]]:
    return [
        {"key": r.value, **ROLE_INFO[r], "permissions": sorted(ROLE_PERMISSIONS[r])}
        for r in AdminRole
    ]
