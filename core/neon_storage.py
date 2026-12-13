"""Neon S3-compatible Object Storage client and per-user folder provisioning.

All user-scoped objects live under `<clerk_user_id>/` inside the configured
Neon Object Storage bucket (default: `uploads`). Path-style addressing and
SigV4 are enforced for Neon compatibility.
"""

from __future__ import annotations

from datetime import datetime, timezone
import json
import logging
import os
import re
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger("NeonStorage")

_CLERK_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,128}$")
_PROVISIONED_FOLDERS: set[Tuple[str, str]] = set()
_CACHED_CLIENT: Optional[Tuple[Tuple[str, str, str], Any]] = None


def _s3_settings() -> Tuple[str, str, str, str, str]:
    endpoint = (os.getenv("AWS_ENDPOINT_URL_S3") or "").strip()
    access_key = (os.getenv("AWS_ACCESS_KEY_ID") or "").strip()
    secret_key = (os.getenv("AWS_SECRET_ACCESS_KEY") or "").strip()
    region = (os.getenv("AWS_REGION") or "us-east-2").strip() or "us-east-2"
    bucket = (os.getenv("NEON_S3_BUCKET") or "uploads").strip() or "uploads"
    return endpoint, access_key, secret_key, region, bucket


def is_neon_s3_configured() -> bool:
    """Return True when Neon S3 endpoint and credentials are present in env."""
    endpoint, access_key, secret_key, _, _ = _s3_settings()
    return bool(endpoint and access_key and secret_key)


def _get_s3_client():
    global _CACHED_CLIENT
    endpoint, access_key, secret_key, region, _ = _s3_settings()
    if not (endpoint and access_key and secret_key):
        raise RuntimeError("Neon S3 object storage credentials are not configured.")
    key = (endpoint, access_key, region)
    if _CACHED_CLIENT is not None and _CACHED_CLIENT[0] == key:
        return _CACHED_CLIENT[1]
    import boto3
    from botocore.config import Config

    client = boto3.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        region_name=region,
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
    )
    _CACHED_CLIENT = (key, client)
    return client


def sanitize_clerk_user_id(clerk_user_id: str) -> str:
    """Validate and return a safe Clerk user ID suitable as an S3 root folder."""
    clean = (clerk_user_id or "").strip()
    if not _CLERK_ID_RE.match(clean):
        raise ValueError("Invalid clerk_user_id for S3 folder isolation.")
    return clean


def user_folder_prefix(clerk_user_id: str) -> str:
    """Return the canonical S3 folder prefix (`<clerk_user_id>/`)."""
    return f"{sanitize_clerk_user_id(clerk_user_id)}/"


def user_object_key(clerk_user_id: str, *parts: str) -> str:
    """Build a traversal-safe S3 object key scoped inside `<clerk_user_id>/`."""
    prefix = user_folder_prefix(clerk_user_id)
    cleaned: List[str] = []
    for raw in parts:
        for seg in str(raw or "").split("/"):
            seg = seg.strip()
            if not seg or seg in (".", ".."):
                raise ValueError("Invalid S3 object key segment.")
            cleaned.append(seg)
    if not cleaned:
        raise ValueError("At least one object key segment is required.")
    return prefix + "/".join(cleaned)


def ensure_user_folder(
    clerk_user_id: str,
    email: str = "",
    tenant_id: str = "",
    org_id: str = "",
) -> Dict[str, Any]:
    """Idempotently provision `<clerk_user_id>/` and `.workspace.json` in Neon S3."""
    safe_id = sanitize_clerk_user_id(clerk_user_id)
    _, _, _, _, bucket = _s3_settings()
    prefix = f"{safe_id}/"
    manifest_key = f"{prefix}.workspace.json"

    if (bucket, safe_id) in _PROVISIONED_FOLDERS:
        return {
            "provisioned": True,
            "created": False,
            "cached": True,
            "bucket": bucket,
            "prefix": prefix,
        }

    if not is_neon_s3_configured():
        return {
            "provisioned": False,
            "skipped": True,
            "reason": "s3_not_configured",
            "bucket": bucket,
            "prefix": prefix,
        }

    try:
        from botocore.exceptions import ClientError

        client = _get_s3_client()
        try:
            client.head_object(Bucket=bucket, Key=manifest_key)
            _PROVISIONED_FOLDERS.add((bucket, safe_id))
            return {
                "provisioned": True,
                "created": False,
                "bucket": bucket,
                "prefix": prefix,
            }
        except ClientError as exc:
            code = str(exc.response.get("Error", {}).get("Code", ""))
            status = exc.response.get("ResponseMetadata", {}).get("HTTPStatusCode")
            if code not in ("404", "NoSuchKey", "NotFound") and status != 404:
                raise

        client.put_object(
            Bucket=bucket,
            Key=prefix,
            Body=b"",
            ContentType="application/x-directory",
        )
        manifest = {
            "clerk_user_id": safe_id,
            "tenant_id": tenant_id,
            "org_id": org_id,
            "email": email,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "folders": ["knowledge", "documents", "exports"],
        }
        client.put_object(
            Bucket=bucket,
            Key=manifest_key,
            Body=json.dumps(manifest, separators=(",", ":")).encode("utf-8"),
            ContentType="application/json",
        )
        _PROVISIONED_FOLDERS.add((bucket, safe_id))
        return {
            "provisioned": True,
            "created": True,
            "bucket": bucket,
            "prefix": prefix,
            "manifest_key": manifest_key,
        }
    except Exception as exc:
        logger.warning(f"Failed provisioning Neon S3 folder for {safe_id}: {exc}")
        return {
            "provisioned": False,
            "error": str(exc),
            "bucket": bucket,
            "prefix": prefix,
        }


def upload_user_bytes(
    clerk_user_id: str,
    relative_key: str,
    data: bytes,
    content_type: str = "application/octet-stream",
) -> Dict[str, Any]:
    """Upload bytes under `<clerk_user_id>/<relative_key>`."""
    _, _, _, _, bucket = _s3_settings()
    key = user_object_key(clerk_user_id, relative_key)
    client = _get_s3_client()
    client.put_object(Bucket=bucket, Key=key, Body=data, ContentType=content_type)
    return {"bucket": bucket, "key": key, "size": len(data), "content_type": content_type}


def list_user_objects(
    clerk_user_id: str,
    subprefix: str = "",
    max_keys: int = 100,
) -> List[Dict[str, Any]]:
    """List objects strictly under `<clerk_user_id>/` (or a child subprefix)."""
    _, _, _, _, bucket = _s3_settings()
    prefix = (
        f"{user_object_key(clerk_user_id, subprefix).rstrip('/')}/"
        if subprefix.strip("/")
        else user_folder_prefix(clerk_user_id)
    )
    client = _get_s3_client()
    resp = client.list_objects_v2(Bucket=bucket, Prefix=prefix, MaxKeys=max_keys)
    items: List[Dict[str, Any]] = []
    for obj in resp.get("Contents") or []:
        last_mod = obj.get("LastModified")
        items.append(
            {
                "key": obj.get("Key", ""),
                "size": obj.get("Size", 0),
                "last_modified": last_mod.isoformat() if last_mod else None,
            }
        )
    return items


def generate_presigned_get_url(
    clerk_user_id: str,
    relative_key: str,
    expires_in: int = 3600,
) -> str:
    """Generate a temporary SigV4 presigned GET URL for a user-scoped object."""
    _, _, _, _, bucket = _s3_settings()
    key = user_object_key(clerk_user_id, relative_key)
    client = _get_s3_client()
    return client.generate_presigned_url(
        "get_object",
        Params={"Bucket": bucket, "Key": key},
        ExpiresIn=expires_in,
    )


def delete_user_object(clerk_user_id: str, relative_key: str) -> Dict[str, str]:
    """Delete an object strictly inside `<clerk_user_id>/`."""
    _, _, _, _, bucket = _s3_settings()
    key = user_object_key(clerk_user_id, relative_key)
    client = _get_s3_client()
    client.delete_object(Bucket=bucket, Key=key)
    return {"bucket": bucket, "key": key}
