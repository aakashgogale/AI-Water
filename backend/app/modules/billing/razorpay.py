"""
Razorpay Subscriptions. Razorpay holds the card / UPI AutoPay mandate, charges every month, retries a
failed charge on its own schedule and tells us what happened through webhooks; we never see card details.

Keys come from the environment (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET). Without
them billing stays switched off and the panels say so.
"""
import hashlib
import hmac
from typing import Any, Dict, Optional
import httpx
from app.config import settings

API = "https://api.razorpay.com/v1"
# Monthly charges for ten years; Razorpay needs an end, and a cancel stops it sooner.
TOTAL_COUNT = 120


class BillingProviderError(Exception):
    """Razorpay refused or could not be reached; the message is safe to show."""


class RazorpayProvider:
    name = "razorpay"

    def __init__(self, key_id: str, key_secret: str, webhook_secret: str):
        self.key_id = key_id
        self._secret = key_secret
        self._webhook_secret = webhook_secret

    async def _call(self, method: str, path: str, json: Optional[Dict[str, Any]] = None, base: str = API) -> Dict[str, Any]:
        try:
            async with httpx.AsyncClient(timeout=20.0, auth=(self.key_id, self._secret)) as client:
                res = await client.request(method, f"{base}{path}", json=json)
        except httpx.HTTPError as exc:
            raise BillingProviderError(f"Could not reach Razorpay: {exc.__class__.__name__}") from exc
        if res.status_code >= 400:
            try:
                detail = res.json().get("error", {}).get("description")
            except ValueError:
                detail = None
            raise BillingProviderError(f"Razorpay: {detail or f'request failed ({res.status_code})'}")
        return res.json()

    async def create_plan(self, name: str, amount_paise: int, description: str, notes: Dict[str, str]) -> str:
        plan = await self._call("POST", "/plans", {
            "period": "monthly",
            "interval": 1,
            "item": {"name": name, "amount": amount_paise, "currency": "INR", "description": description[:240]},
            "notes": notes,
        })
        return plan["id"]

    async def create_subscription(self, plan_id: str, start_at: Optional[int], notes: Dict[str, str]) -> Dict[str, Any]:
        body: Dict[str, Any] = {"plan_id": plan_id, "total_count": TOTAL_COUNT, "quantity": 1, "customer_notify": 1, "notes": notes}
        if start_at:
            body["start_at"] = start_at
        return await self._call("POST", "/subscriptions", body)

    async def fetch_subscription(self, subscription_id: str) -> Dict[str, Any]:
        return await self._call("GET", f"/subscriptions/{subscription_id}")

    async def cancel_subscription(self, subscription_id: str, at_cycle_end: bool) -> Dict[str, Any]:
        return await self._call("POST", f"/subscriptions/{subscription_id}/cancel", {"cancel_at_cycle_end": 1 if at_cycle_end else 0})

    async def pause_subscription(self, subscription_id: str) -> Dict[str, Any]:
        return await self._call("POST", f"/subscriptions/{subscription_id}/pause", {"pause_at": "now"})

    async def resume_subscription(self, subscription_id: str) -> Dict[str, Any]:
        return await self._call("POST", f"/subscriptions/{subscription_id}/resume", {"resume_at": "now"})

    # ----- diner payments with Route (split payments)

    async def create_order(self, amount_paise: int, receipt: str, notes: Dict[str, str], transfers: Optional[list] = None) -> Dict[str, Any]:
        """A Razorpay order the guest pays. Captured automatically; `transfers` (Route splits) only when given."""
        body: Dict[str, Any] = {"amount": amount_paise, "currency": "INR", "receipt": receipt[:40], "notes": notes, "payment_capture": 1}
        if transfers:
            body["transfers"] = transfers
        return await self._call("POST", "/orders", body)

    async def fetch_order_payments(self, order_id: str) -> Dict[str, Any]:
        return await self._call("GET", f"/orders/{order_id}/payments")

    async def capture_payment(self, payment_id: str, amount_paise: int) -> Dict[str, Any]:
        return await self._call("POST", f"/payments/{payment_id}/capture", {"amount": amount_paise, "currency": "INR"})

    async def refund_payment(self, payment_id: str, amount_paise: int, notes: Dict[str, str], receipt: str) -> Dict[str, Any]:
        """Returns part or all of a captured payment to the payer. Razorpay replies with the refund (`status` pending/processed)."""
        return await self._call("POST", f"/payments/{payment_id}/refund",
                                {"amount": amount_paise, "speed": "normal", "notes": notes, "receipt": receipt[:40]})

    async def ping(self) -> None:
        """A cheap call that only succeeds with valid keys."""
        await self._call("GET", "/orders?count=1")

    async def fetch_payment(self, payment_id: str) -> Dict[str, Any]:
        return await self._call("GET", f"/payments/{payment_id}")

    async def fetch_payment_transfers(self, payment_id: str) -> Dict[str, Any]:
        return await self._call("GET", f"/payments/{payment_id}/transfers")

    async def fetch_linked_account(self, account_id: str) -> Dict[str, Any]:
        return await self._call("GET", f"/accounts/{account_id}", base="https://api.razorpay.com/v2")

    def verify_order_payment(self, order_id: str, payment_id: str, signature: str) -> bool:
        expected = hmac.new(self._secret.encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, signature or "")

    def verify_checkout(self, payment_id: str, subscription_id: str, signature: str) -> bool:
        expected = hmac.new(self._secret.encode(), f"{payment_id}|{subscription_id}".encode(), hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, signature or "")

    def verify_webhook(self, body: bytes, signature: str) -> bool:
        if not self._webhook_secret:
            return False
        expected = hmac.new(self._webhook_secret.encode(), body, hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, signature or "")


_override: Optional[Any] = None


def set_provider_override(provider: Optional[Any]) -> None:
    """Tests swap in a fake provider here."""
    global _override
    _override = provider


def get_provider() -> Optional[Any]:
    if _override is not None:
        return _override
    if settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET:
        return RazorpayProvider(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET, settings.RAZORPAY_WEBHOOK_SECRET or "")
    return None
