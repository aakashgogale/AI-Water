from pathlib import Path
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status

from app.config import settings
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
    "image/png": "png",
    "image/webp": "webp",
}

ALLOWED_DOC_TYPES = {
    "application/pdf": "pdf",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}

def _canonical(content_type: str) -> str:
    return "image/jpeg" if content_type == "image/jpg" else content_type


def sniff_content_type(data: bytes) -> Optional[str]:
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    return None


# Ensure base uploads folder exists
LOCAL_UPLOADS_DIR = Path("uploads")
LOCAL_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)


class StorageError(RuntimeError):
    """Cloud storage (R2) is configured but the file could not be saved there."""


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
        if settings.is_production:
            logger.warning("R2 is not configured: uploads are saved on this server's disk, which Render wipes on every deploy.")
        return
    try:
        client = _r2_client()
    except Exception as exc:  # e.g. boto3 missing from the environment
        logger.error(f"R2 is configured but cannot be used: {exc}")
        return
    for label, bucket in (("public", settings.R2_PUBLIC_BUCKET), ("private", settings.R2_PRIVATE_BUCKET)):
        if not bucket:
            continue
        try:
            client.head_bucket(Bucket=bucket)
            logger.info(f"R2 {label} bucket '{bucket}' is ready")
        except Exception as exc:
            logger.error(f"R2 {label} bucket '{bucket}' is not usable ({exc}). Check R2_{label.upper()}_BUCKET.")


async def _save_file(
    cafe_id: str,
    file: UploadFile,
    allowed_types: dict,
    max_bytes: int,
    subfolder: str = "",
    is_public: bool = True,
) -> UploadedFileResponse:
    content_type = (file.content_type or "").lower().strip()
    if content_type not in allowed_types:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid file type '{content_type}'. Allowed types: {list(allowed_types.keys())}",
        )

    # Read at most one byte past the limit so an oversized upload is rejected without buffering all of it.
    contents = await file.read(max_bytes + 1)
    size_bytes = len(contents)
    if size_bytes > max_bytes:
        max_mb = max_bytes // (1024 * 1024)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File exceeds maximum allowed size of {max_mb}MB",
        )

    # The declared Content-Type is client-controlled; the file's real signature must agree with it.
    detected = sniff_content_type(contents)
    if detected is None or detected != _canonical(content_type):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File content does not match its declared type",
        )

    try:
        return store_bytes(cafe_id, contents, allowed_types[content_type], _canonical(content_type), subfolder, is_public)
    except StorageError as e:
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
        # No quiet fallback to this server's disk: on Render it is wiped on every deploy, so the image would
        # vanish later. A failed upload is reported instead, and the startup log says which setting is wrong.
        bucket = settings.R2_PUBLIC_BUCKET if is_public else settings.R2_PRIVATE_BUCKET
        try:
            _r2_client().put_object(Bucket=bucket, Key=key, Body=contents, ContentType=content_type)
        except Exception as e:
            logger.error(f"R2 upload of {key} to bucket '{bucket}' failed: {e}")
            raise StorageError("The image could not be saved to cloud storage. Please try again in a moment.") from e
        if is_public and settings.R2_PUBLIC_URL_BASE:
            url = f"{settings.R2_PUBLIC_URL_BASE.rstrip('/')}/{key}"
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


@router.post("/image", response_model=UploadedFileResponse)
async def upload_image(
    file: UploadFile = File(..., description="Image file (JPEG, PNG, WebP) up to 5MB"),
    current_user: StaffUserResponse = Depends(get_current_user),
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
    )


@router.post("/document", response_model=UploadedFileResponse)
async def upload_document(
    file: UploadFile = File(..., description="Document file (PDF, JPEG, PNG) up to 10MB"),
    current_user: StaffUserResponse = Depends(get_current_user),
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
    )
