"""
Sends the daily summary through the WhatsApp Cloud API (Meta).

WhatsApp only lets a business start a conversation with a template Meta has approved, so the summary goes out as
the template named by WHATSAPP_BRIEF_TEMPLATE with five text values (see briefs.service.template_params).
"""
from typing import List, Optional, Tuple

import httpx

from app.config import settings
from app.logging import logger

TIMEOUT = httpx.Timeout(20.0, connect=8.0)


async def send_template(to: str, params: List[str], template: Optional[str] = None) -> Tuple[bool, str]:
    """Returns (sent, message id or a reason the owner can act on). `template` defaults to the daily summary's."""
    if not settings.whatsapp_configured:
        return False, "WhatsApp sending is not set up on the server (WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID)."
    url = f"https://graph.facebook.com/{settings.WHATSAPP_API_VERSION}/{settings.WHATSAPP_PHONE_NUMBER_ID}/messages"
    body = {
        "messaging_product": "whatsapp",
        "to": to,
        "type": "template",
        "template": {
            "name": template or settings.WHATSAPP_BRIEF_TEMPLATE,
            "language": {"code": settings.WHATSAPP_TEMPLATE_LANG},
            "components": [{"type": "body", "parameters": [{"type": "text", "text": p} for p in params]}],
        },
    }
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            res = await client.post(url, json=body, headers={"Authorization": f"Bearer {settings.WHATSAPP_TOKEN}"})
    except httpx.HTTPError as exc:
        logger.warning(f"WhatsApp send failed: {type(exc).__name__}: {exc}")
        return False, "Could not reach WhatsApp. It will not be retried automatically today; use Send now."
    if res.status_code >= 400:
        try:
            err = res.json().get("error", {})
            reason = err.get("error_data", {}).get("details") or err.get("message") or res.text
        except Exception:
            reason = res.text
        logger.warning(f"WhatsApp rejected the daily summary ({res.status_code}): {reason}")
        return False, f"WhatsApp refused the message: {str(reason)[:200]}"
    try:
        return True, res.json()["messages"][0]["id"]
    except Exception:
        return True, ""
