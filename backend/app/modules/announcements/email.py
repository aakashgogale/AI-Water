"""Plain SMTP email (works with Gmail/Workspace, Zoho, Amazon SES, Brevo, Mailgun and most providers)."""
import asyncio
import html
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import make_msgid
from typing import Optional, Tuple
from app.config import settings
from app.logging import logger


def _send_sync(to: str, subject: str, text: str, html_body: Optional[str]) -> str:
    msg = EmailMessage()
    msg["From"] = settings.SMTP_FROM or settings.SMTP_USER
    msg["To"] = to
    msg["Subject"] = subject
    msg["Message-ID"] = make_msgid()
    msg.set_content(text)
    if html_body:
        msg.add_alternative(html_body, subtype="html")
    context = ssl.create_default_context()
    if settings.SMTP_SSL:
        server = smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, context=context, timeout=20)
    else:
        server = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=20)
    try:
        if not settings.SMTP_SSL:
            server.starttls(context=context)
        if settings.SMTP_USER and settings.SMTP_PASSWORD:
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
        server.send_message(msg)
    finally:
        try:
            server.quit()
        except Exception:
            pass
    return msg["Message-ID"]


async def send_email(to: str, subject: str, text: str, html_body: Optional[str] = None) -> Tuple[bool, str]:
    """(sent, message id or a reason an admin can act on)."""
    if not settings.email_configured:
        return False, "Email is not set up on the server (SMTP_HOST and SMTP_FROM)."
    try:
        return True, await asyncio.to_thread(_send_sync, to, subject, text, html_body)
    except smtplib.SMTPAuthenticationError:
        return False, "The email server refused the login (SMTP_USER / SMTP_PASSWORD)."
    except smtplib.SMTPRecipientsRefused:
        return False, "The email address was refused."
    except Exception as exc:
        logger.warning(f"Email to {to} failed: {type(exc).__name__}: {exc}")
        return False, f"Email failed: {type(exc).__name__}"


def announcement_html(product: str, title: str, body: str, kind_label: str, panel_url: Optional[str]) -> str:
    paragraphs = "".join(f"<p style='margin:0 0 12px'>{html.escape(p)}</p>" for p in body.split("\n\n") if p.strip())
    button = (f"<p style='margin:20px 0 0'><a href='{html.escape(panel_url)}' style='background:#111;color:#fff;padding:10px 18px;"
              f"border-radius:8px;text-decoration:none;font-weight:600'>Open your panel</a></p>") if panel_url else ""
    return f"""<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#18181b">
<div style="max-width:560px;margin:24px auto;background:#fff;border-radius:14px;padding:28px">
<p style="margin:0 0 4px;font-size:12px;color:#71717a;text-transform:uppercase;letter-spacing:.06em">{html.escape(product)} · {html.escape(kind_label)}</p>
<h1 style="margin:0 0 16px;font-size:20px">{html.escape(title)}</h1>
<div style="font-size:15px;line-height:1.55;white-space:pre-line">{paragraphs}</div>{button}
<p style="margin:24px 0 0;font-size:12px;color:#a1a1aa">You get this because your restaurant uses {html.escape(product)}.</p>
</div></body></html>"""
