"""
Authenticator-app codes (TOTP, RFC 6238: 6 digits, 30-second steps, SHA-1, as Google Authenticator,
Microsoft Authenticator, Authy and 1Password expect), plus one-time recovery codes.

The shared secret is stored encrypted with a key derived from SECRET_KEY, so a database dump alone does not
reveal it. Rotating SECRET_KEY therefore means admins must set up 2FA again.
"""
import base64
import hashlib
import hmac
import secrets
import struct
import time
from typing import List, Optional, Tuple
from urllib.parse import quote
from cryptography.fernet import Fernet, InvalidToken
from app.config import settings

STEP_SECONDS = 30
DIGITS = 6
DRIFT_STEPS = 1  # accept the code before and after, for phone clocks a little off
RECOVERY_CODE_COUNT = 10


def _fernet(secret_key: Optional[str] = None) -> Fernet:
    key = hashlib.sha256(f"admin-2fa:{secret_key or settings.SECRET_KEY}".encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def _readers() -> list:
    """Current key first; during a SECRET_KEY rotation also the previous one (see scripts/rotate_secret_key.py)."""
    return [_fernet()] + ([_fernet(settings.SECRET_KEY_PREVIOUS)] if settings.SECRET_KEY_PREVIOUS else [])


def new_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def encrypt_secret(secret: str) -> str:
    return _fernet().encrypt(secret.encode()).decode()


def decrypt_secret(token: Optional[str]) -> Optional[str]:
    if not token:
        return None
    for reader in _readers():
        try:
            return reader.decrypt(token.encode()).decode()
        except (InvalidToken, ValueError):
            continue
    return None


def _code_at(secret: str, step: int) -> str:
    padded = secret + "=" * (-len(secret) % 8)
    key = base64.b32decode(padded, casefold=True)
    digest = hmac.new(key, struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return str(value % (10 ** DIGITS)).zfill(DIGITS)


def current_step(now: Optional[float] = None) -> int:
    return int((time.time() if now is None else now) // STEP_SECONDS)


def code_for(secret: str, now: Optional[float] = None) -> str:
    return _code_at(secret, current_step(now))


def verify_code(secret: str, code: str, last_used_step: Optional[int] = None, now: Optional[float] = None) -> Optional[int]:
    """
    The time step the code belongs to when it is valid, else None. A code whose step is not newer than
    `last_used_step` is refused, so a code seen over someone's shoulder cannot be used a second time.
    """
    code = "".join(ch for ch in str(code or "") if ch.isdigit())
    if len(code) != DIGITS or not secret:
        return None
    step = current_step(now)
    for candidate in range(step - DRIFT_STEPS, step + DRIFT_STEPS + 1):
        if last_used_step is not None and candidate <= last_used_step:
            continue
        if hmac.compare_digest(_code_at(secret, candidate), code):
            return candidate
    return None


def otpauth_uri(secret: str, account: str, issuer: str) -> str:
    label = quote(f"{issuer}:{account}")
    return f"otpauth://totp/{label}?secret={secret}&issuer={quote(issuer)}&algorithm=SHA1&digits={DIGITS}&period={STEP_SECONDS}"


def _hash_recovery(code: str) -> str:
    clean = "".join(ch for ch in code.lower() if ch.isalnum())
    return hashlib.sha256(f"admin-recovery:{clean}".encode()).hexdigest()


def new_recovery_codes() -> Tuple[List[str], List[str]]:
    """(codes to show the admin once, hashes to store)."""
    alphabet = "abcdefghjkmnpqrstuvwxyz23456789"  # no 0/o, 1/l/i look-alikes
    codes = []
    for _ in range(RECOVERY_CODE_COUNT):
        raw = "".join(secrets.choice(alphabet) for _ in range(10))
        codes.append(f"{raw[:5]}-{raw[5:]}")
    return codes, [_hash_recovery(c) for c in codes]


def match_recovery_code(code: str, hashes: List[str]) -> Optional[str]:
    """The stored hash the code matches (to remove it, since each works once), else None."""
    wanted = _hash_recovery(code or "")
    for h in hashes or []:
        if hmac.compare_digest(h, wanted):
            return h
    return None
