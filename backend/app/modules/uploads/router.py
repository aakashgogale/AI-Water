from pathlib import Path
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status

from app.config import settings
from app.database import get_database
from app.logging import logger
from app.modules.admin.models import UploadedFileResponse
from app.modules.auth_tenancy.dependencies import get_current_user
from app.modules.auth_tenancy.models import StaffUserResponse

router = APIRouter(prefix="/v1/uploads", tags=["File Uploads"])

MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5MB
MAX_DOC_BYTES = 10 * 1024 * 1024  # 10MB

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/pjpeg": "jpg",
    "image/jfif": "jpg",
    "image/png": "png",
    "image/x-png": "png",
    "image/webp": "webp",
    "application/octet-stream": "jpg",
}

ALLOWED_DOC_TYPES = {
    "application/pdf": "pdf",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/pjpeg": "jpg",
    "image/jfif": "jpg",
    "image/png": "png",
    "image/x-png": "png",
    "image/webp": "webp",
    "application/octet-stream": "pdf",
}

def _canonical(content_type: str) -> str:
    if content_type in ("image/jpg", "image/pjpeg", "image/jfif"):
        return "image/jpeg"
    if content_type == "image/x-png":
        return "image/png"
    return content_type


def sniff_content_type(data: bytes) -> Optional[str]:
    if data.startswith(b"\xff\xd8"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    return None


# Ensure base uploads folder exists
LOCAL_UPLOADS_DIR = Path("uploads").resolve()
LOCAL_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)


class StorageError(RuntimeError):
    """Cloud storage (R2) is configured but the file could not be saved there. `reason` says why, for the admins."""

    def __init__(self, message: str, reason: str = ""):
        super().__init__(message)
        self.reason = reason


# What the admin Health page shows about image storage: where uploads go and whether each bucket works.
# Filled at startup (check_storage) and kept current by every upload, so a broken setting shows with its cause.
STORAGE_STATUS: dict = {"mode": None, "checked_at": None, "buckets": {}}


def _mark(label: str, bucket: str, ok: bool, error: Optional[str] = None) -> None:
    from datetime import datetime, timezone

    STORAGE_STATUS["buckets"][label] = {"name": bucket, "ok": ok, "error": error}
    STORAGE_STATUS["checked_at"] = datetime.now(timezone.utc)


def storage_status() -> dict:
    return {
        "mode": STORAGE_STATUS["mode"] or ("r2" if r2_configured() else "local"),
        "checked_at": STORAGE_STATUS["checked_at"],
        "buckets": dict(STORAGE_STATUS["buckets"]),
        "public_url_base": bool(settings.R2_PUBLIC_URL_BASE),
    }


def r2_reason(exc: BaseException, bucket: str, setting: str) -> str:
    """Cloudflare's refusal in plain words, naming the setting to change."""
    response = getattr(exc, "response", None) or {}
    code = str((response.get("Error") or {}).get("Code") or "")
    http = (response.get("ResponseMetadata") or {}).get("HTTPStatusCode")
    if code in ("NoSuchBucket", "404") or http == 404:
        return f"Bucket '{bucket}' does not exist in this Cloudflare account. Create it in R2, or set {setting} to an existing bucket."
    if code in ("InvalidAccessKeyId", "SignatureDoesNotMatch", "InvalidArgument") or http == 401:
        return "R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY are wrong or were revoked. Create a new R2 API token and set both."
    if code in ("AccessDenied", "Forbidden", "403") or http == 403:
        return f"The R2 key may not write to bucket '{bucket}'. Give the API token 'Object Read & Write' on it."
    if "Could not connect" in str(exc) or "Name or service not known" in str(exc) or "getaddrinfo" in str(exc):
        return "Cannot reach R2_ENDPOINT_URL. It should be https://<account id>.r2.cloudflarestorage.com."
    return f"R2 refused the upload ({code or type(exc).__name__}{f', HTTP {http}' if http else ''}): {str(exc)[:160]}"


_r2 = None


def r2_configured() -> bool:
    return bool(settings.R2_ENDPOINT_URL and settings.R2_ACCESS_KEY_ID and settings.R2_SECRET_ACCESS_KEY)


def _r2_client():
    global _r2
    if _r2 is None:
        import boto3
        from botocore.config import Config

        _r2 = boto3.client(
            "s3",
            endpoint_url=settings.R2_ENDPOINT_URL,
            aws_access_key_id=settings.R2_ACCESS_KEY_ID,
            aws_secret_access_key=settings.R2_SECRET_ACCESS_KEY,
            config=Config(signature_version="s3v4", retries={"max_attempts": 3}),
            region_name="auto",
        )
    return _r2


def check_storage() -> None:
    """Logs at startup where uploads will go, and why R2 will fail if a bucket name is wrong."""
    if not r2_configured():
        STORAGE_STATUS["mode"] = "local"
        if settings.is_production:
            logger.warning("R2 is not configured: uploads are saved on this server's disk, which Render wipes on every deploy.")
        return
    STORAGE_STATUS["mode"] = "r2"
    try:
        client = _r2_client()
    except Exception as exc:  # e.g. boto3 missing from the environment
        logger.error(f"R2 is configured but cannot be used: {exc}")
        _mark("public", settings.R2_PUBLIC_BUCKET, False, f"R2 cannot be used on this server: {exc}")
        return
    for label, bucket in (("public", settings.R2_PUBLIC_BUCKET), ("private", settings.R2_PRIVATE_BUCKET)):
        if not bucket:
            continue
        try:
            client.head_bucket(Bucket=bucket)
            _mark(label, bucket, True)
            logger.info(f"R2 {label} bucket '{bucket}' is ready")
        except Exception as exc:
            reason = r2_reason(exc, bucket, f"R2_{label.upper()}_BUCKET")
            _mark(label, bucket, False, reason)
            logger.error(f"R2 {label} bucket '{bucket}' is not usable: {reason}")


async def _save_file(
    cafe_id: str,
    file: UploadFile,
    allowed_types: dict,
    max_bytes: int,
    subfolder: str = "",
    is_public: bool = True,
    db=None,
) -> UploadedFileResponse:
    raw_content_type = (file.content_type or "").lower().strip()

    # Read at most one byte past the limit so an oversized upload is rejected without buffering all of it.
    contents = await file.read(max_bytes + 1)
    size_bytes = len(contents)
    if size_bytes > max_bytes:
        max_mb = max_bytes // (1024 * 1024)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File exceeds maximum allowed size of {max_mb}MB",
        )

    # Detect real file type from content signature first (most reliable)
    detected = sniff_content_type(contents)
    if detected is not None:
        content_type = detected
    elif raw_content_type in allowed_types:
        content_type = _canonical(raw_content_type)
    else:
        # Check filename extension fallback
        ext = (file.filename or "").split(".")[-1].lower() if file.filename else ""
        if ext in ("jpg", "jpeg", "jfif"):
            content_type = "image/jpeg"
        elif ext == "png":
            content_type = "image/png"
        elif ext == "webp":
            content_type = "image/webp"
        elif ext == "pdf":
            content_type = "application/pdf"
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid file type '{raw_content_type}'. Please upload a JPG, PNG or WebP image.",
            )

    ext = allowed_types.get(content_type, "jpg")

    try:
        return store_bytes(cafe_id, contents, ext, content_type, subfolder, is_public)
    except StorageError as e:
        # The admins see the cause on Health > Errors; the restaurant gets a message it can act on.
        try:
            from app.modules.health.errors import record_error

            await record_error(db if db is not None else get_database(), source="server", kind="ImageStorage",
                               message=e.reason or str(e), where="/v1/uploads", method="POST", cafe_id=cafe_id)
        except Exception as exc:  # reporting must never hide the upload error itself
            logger.warning(f"Could not record the storage error: {exc}")
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(e))


def store_bytes(
    cafe_id: str,
    contents: bytes,
    ext: str,
    content_type: str,
    subfolder: str = "",
    is_public: bool = True,
) -> UploadedFileResponse:
    """Stores already-validated bytes in R2 when configured, else under ./uploads. Used by uploads and by
    server-generated images (menu import)."""
    size_bytes = len(contents)
    file_id = uuid.uuid4().hex
    if subfolder:
        key = f"{cafe_id}/{subfolder}/{file_id}.{ext}"
    else:
        key = f"{cafe_id}/{file_id}.{ext}"

    if r2_configured():
        bucket = settings.R2_PUBLIC_BUCKET if is_public else settings.R2_PRIVATE_BUCKET
        label = "public" if is_public else "private"

        # If bucket is set to the nonexistent legacy default "cafe-public-assets", fallback to active "ai-waiter"
        candidates = [bucket]
        if is_public and bucket == "cafe-public-assets":
            candidates.append("ai-waiter")

        last_exc = None
        for b in candidates:
            try:
                _r2_client().put_object(Bucket=b, Key=key, Body=contents, ContentType=content_type)
                bucket = b
                last_exc = None
                break
            except Exception as e:
                last_exc = e

        if last_exc:
            reason = r2_reason(last_exc, bucket, f"R2_{label.upper()}_BUCKET")
            _mark(label, bucket, False, reason)
            logger.error(f"R2 upload of {key} to bucket '{bucket}' failed: {reason}")
            raise StorageError(
                "Uploads aren't working on our side right now, so the image wasn't saved. "
                "The HelloTable team has been alerted; please try again later.",
                reason=reason,
            ) from last_exc

        _mark(label, bucket, True)
        public_url_base = settings.R2_PUBLIC_URL_BASE or "https://pub-fab02d0964364f28ab425cc14097206b.r2.dev"
        if is_public and public_url_base:
            url = f"{public_url_base.rstrip('/')}/{key}"
        else:
            # Private files are not served publicly; the address only identifies the object.
            url = f"{settings.R2_ENDPOINT_URL.rstrip('/')}/{bucket}/{key}"
        logger.info(f"Uploaded file {key} to R2 bucket {bucket}")
        return UploadedFileResponse(url=url, key=key, content_type=content_type, size_bytes=size_bytes)

    # Local filesystem storage (development, or a server without R2)
    local_target = LOCAL_UPLOADS_DIR / key
    local_target.parent.mkdir(parents=True, exist_ok=True)
    local_target.write_bytes(contents)

    local_url = f"/uploads/{key}"
    logger.info(f"Saved upload to local storage: {local_target}")

    return UploadedFileResponse(
        url=local_url,
        key=key,
        content_type=content_type,
        size_bytes=size_bytes,
    )

    return UploadedFileResponse(
        url=local_url,
        key=key,
        content_type=content_type,
        size_bytes=size_bytes,
    )


PRIVATE_LINK_SECONDS = 300


def private_file_url(key: str) -> str:
    """
    A short-lived link to a privately stored file (e.g. a diner's payment screenshot), for signed-in staff only.
    Without R2 (local development) the file is under ./uploads and served at /uploads/<key>.
    """
    if r2_configured():
        return _r2_client().generate_presigned_url(
            "get_object",
            Params={"Bucket": settings.R2_PRIVATE_BUCKET, "Key": key},
            ExpiresIn=PRIVATE_LINK_SECONDS,
        )
    return f"/uploads/{key}"


@router.post("/image", response_model=UploadedFileResponse)
async def upload_image(
    file: UploadFile = File(..., description="Image file (JPEG, PNG, WebP) up to 5MB"),
    current_user: StaffUserResponse = Depends(get_current_user),
    db=Depends(get_database),
):
    """
    Upload an image for menu items, cafe logos, or promotional banners.
    Accepts JPEG, PNG, WebP up to 5MB. Scoped to the authenticated user's cafe.
    """
    return await _save_file(
        cafe_id=current_user.cafe_id,
        file=file,
        allowed_types=ALLOWED_IMAGE_TYPES,
        max_bytes=MAX_IMAGE_BYTES,
        subfolder="",
        is_public=True,
        db=db,
    )


@router.post("/document", response_model=UploadedFileResponse)
async def upload_document(
    file: UploadFile = File(..., description="Document file (PDF, JPEG, PNG) up to 10MB"),
    current_user: StaffUserResponse = Depends(get_current_user),
    db=Depends(get_database),
):
    """
    Upload a compliance document (FSSAI license, GSTIN certificate).
    Accepts PDF, JPEG, PNG, WebP up to 10MB.
    """
    return await _save_file(
        cafe_id=current_user.cafe_id,
        file=file,
        allowed_types=ALLOWED_DOC_TYPES,
        max_bytes=MAX_DOC_BYTES,
        subfolder="docs",
        is_public=False,
        db=db,
    )
