"""
The HelloTable Print Android app, hosted in the public R2 bucket so restaurants download it from the
Printers page instead of being sent the APK by hand.

Layout in the bucket:
    apps/print-android/hellotable-print-<version>.apk   every published version (old links keep working)
    apps/print-android/latest.json                       which one the Printers page offers

Publish a new build with `python -m scripts.publish_print_app` from backend/.
"""

import asyncio
import json
import time
from pathlib import Path
from typing import Any, Dict, Optional

from app.config import settings
from app.logging import logger
from app.modules.uploads.router import _r2_client, r2_configured
from app.timeutil import utcnow

PREFIX = "apps/print-android"
MANIFEST_KEY = f"{PREFIX}/latest.json"
APK_TYPE = "application/vnd.android.package-archive"
CACHE_SECONDS = 300

_cache: Dict[str, Any] = {"at": 0.0, "value": None}


def _public_url(key: str) -> str:
    base = settings.R2_PUBLIC_URL_BASE or "https://pub-fab02d0964364f28ab425cc14097206b.r2.dev"
    return f"{base.rstrip('/')}/{key}"


def _read_manifest() -> Optional[Dict[str, Any]]:
    try:
        obj = _r2_client().get_object(Bucket=settings.R2_PUBLIC_BUCKET, Key=MANIFEST_KEY)
        data = json.loads(obj["Body"].read())
    except Exception as exc:  # not published yet, or R2 unreachable: the page just doesn't offer the download
        if "NoSuchKey" not in str(exc):
            logger.warning(f"Could not read the print app manifest: {exc}")
        return None
    if not data.get("key") or not data.get("version"):
        return None
    return {
        "version": data["version"],
        "version_code": data.get("version_code"),
        "url": _public_url(data["key"]),
        "size_bytes": data.get("size_bytes"),
        "published_at": data.get("published_at"),
    }


async def latest_android_app() -> Optional[Dict[str, Any]]:
    """The newest published APK, or None. Cached for a few minutes: the Printers page polls the overview."""
    if not r2_configured():
        return None
    now = time.monotonic()
    if _cache["at"] and now - _cache["at"] < CACHE_SECONDS:
        return _cache["value"]
    value = await asyncio.to_thread(_read_manifest)
    _cache.update(at=now, value=value)
    return value


def publish_android_app(apk: Path, version: str, version_code: Optional[int]) -> Dict[str, Any]:
    """Uploads the APK, then points latest.json at it. The manifest goes last, so nobody is offered a half-uploaded file."""
    if not r2_configured():
        raise RuntimeError("R2 is not configured: set R2_ENDPOINT_URL, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY in backend/.env.")
    data = apk.read_bytes()
    if data[:2] != b"PK":
        raise RuntimeError(f"{apk} is not an APK.")
    filename = f"hellotable-print-{version}.apk"
    key = f"{PREFIX}/{filename}"
    client = _r2_client()
    client.put_object(
        Bucket=settings.R2_PUBLIC_BUCKET, Key=key, Body=data, ContentType=APK_TYPE,
        ContentDisposition=f'attachment; filename="{filename}"',
    )
    manifest = {
        "version": version, "version_code": version_code, "key": key,
        "size_bytes": len(data), "published_at": utcnow().isoformat(),
    }
    client.put_object(
        Bucket=settings.R2_PUBLIC_BUCKET, Key=MANIFEST_KEY, Body=json.dumps(manifest).encode(),
        ContentType="application/json", CacheControl="no-cache",
    )
    _cache.update(at=0.0, value=None)
    return {**manifest, "url": _public_url(key)}
