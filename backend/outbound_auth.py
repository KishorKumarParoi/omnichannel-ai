"""Tenant-scoped authentication guard for outbound PSTN/VoIP call endpoints (Issue #44).

Step 2 Integration Contract for `backend/routers/voice.py` (and any outbound dial routes):
-----------------------------------------------------------------------------------------
On every route that initiates an outbound call (`POST /api/voice/call-user`,
`POST /api/voice/vapi-call`, `POST /api/voice/instant-call`,
`POST /api/voice/call-whatsapp-with-telnyx-fallback`):

1. Accept `OutboundAuthHeaders` via `Depends(get_outbound_auth_headers)` (or pass
   `authorization` / `x_api_key` headers directly) and call:
       `verify_outbound_tenant_auth(payload.tenant_id, headers=auth_headers)`
   BEFORE invoking `notification_dispatcher` or Vapi/Twilio/Telnyx HTTP clients.
2. Behavior:
   - When Clerk org auth (`OMNI_CLERK_*`), `OMNI_OUTBOUND_TENANT_KEYS`,
     `OMNI_OUTBOUND_AUTH_REQUIRED=1`, or split ingress (`OMNI_REQUIRE_INGRESS=1`) is
     configured, authentication is strictly enforced:
       * Missing/invalid credentials -> 401 Unauthorized
       * Misconfigured strict mode with no provider -> 503 Service Unavailable
       * Authenticated tenant != target `tenant_id` -> 403 Forbidden
   - If a caller supplies `Authorization` or `X-Api-Key` / `X-Omnivoice-Api-Key` even in
     an unconfigured local environment, the credential is still validated (never ignored).
   - Only when NO outbound auth env vars are configured AND no auth headers are sent
     does the guard permit unauthenticated local test traffic (`enforced=False`), keeping
     legacy local suites (`tests/test_omnichannel_orchestrator.py`) working out of the box.
"""

from __future__ import annotations

import hmac
import json
import os
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Header, HTTPException

from backend.routers.auth import ACTIVE_SESSIONS
from backend.database import get_user_by_id
from backend.routers.customer_care import require_care_tenant
from backend.webhook_access import split_ingress_enabled
from core.blueprint.tenant_manager import tenant_registry


_TRUTHY = {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class OutboundAuthHeaders:
    authorization: str | None = None
    x_api_key: str | None = None
    x_omnivoice_api_key: str | None = None


@dataclass(frozen=True)
class OutboundAuthIdentity:
    tenant_id: str
    scheme: str
    principal: str
    enforced: bool


def get_outbound_auth_headers(
    authorization: Annotated[str | None, Header()] = None,
    x_api_key: Annotated[str | None, Header(alias="X-Api-Key")] = None,
    x_omnivoice_api_key: Annotated[str | None, Header(alias="X-Omnivoice-Api-Key")] = None,
) -> OutboundAuthHeaders:
    return OutboundAuthHeaders(
        authorization=authorization,
        x_api_key=x_api_key,
        x_omnivoice_api_key=x_omnivoice_api_key,
    )


def _clerk_configured() -> bool:
    issuer = os.getenv("OMNI_CLERK_ISSUER", "").strip()
    pub_key = os.getenv("OMNI_CLERK_JWT_PUBLIC_KEY", "").strip()
    parties = os.getenv("OMNI_CLERK_AUTHORIZED_PARTIES", "").strip()
    raw_tenants = os.getenv("OMNI_CLERK_ORG_TENANTS", "").strip()
    if not (issuer and pub_key and parties and raw_tenants):
        return False
    try:
        parsed = json.loads(raw_tenants)
    except json.JSONDecodeError:
        return True  # Misconfigured JSON should fail closed via require_care_tenant (503)
    return isinstance(parsed, dict) and bool(parsed)


def _load_tenant_api_keys() -> dict[str, list[str]]:
    """Parse `OMNI_OUTBOUND_TENANT_KEYS` JSON mapping `tenant_id -> key | [keys]`."""
    raw = os.getenv("OMNI_OUTBOUND_TENANT_KEYS", "").strip()
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        raise HTTPException(503, "Outbound call tenant API keys are misconfigured") from None
    if not isinstance(parsed, dict):
        raise HTTPException(503, "Outbound call tenant API keys are misconfigured")

    normalized: dict[str, list[str]] = {}
    for tenant_id, secret_or_list in parsed.items():
        if not isinstance(tenant_id, str) or not tenant_id.strip():
            raise HTTPException(503, "Outbound call tenant API keys are misconfigured")
        tid = tenant_id.strip()
        if isinstance(secret_or_list, str) and len(secret_or_list.strip()) >= 16:
            normalized[tid] = [secret_or_list.strip()]
        elif isinstance(secret_or_list, list) and secret_or_list and all(
            isinstance(item, str) and len(item.strip()) >= 16 for item in secret_or_list
        ):
            normalized[tid] = [item.strip() for item in secret_or_list]
        else:
            raise HTTPException(503, "Outbound call tenant API keys must be at least 16 characters")
    return normalized


def outbound_auth_configured() -> bool:
    if os.getenv("OMNI_OUTBOUND_AUTH_REQUIRED", "").strip().lower() in _TRUTHY:
        return True
    if split_ingress_enabled():
        return True
    if _clerk_configured():
        return True
    if os.getenv("OMNI_OUTBOUND_TENANT_KEYS", "").strip():
        return True
    return False


def _tenants_match(authenticated_tenant: str, target_tenant: str) -> bool:
    auth_clean = authenticated_tenant.strip().lower()
    target_clean = target_tenant.strip().lower()
    if not auth_clean or not target_clean:
        return False
    if auth_clean == target_clean:
        return True
    # Allow explicit registry aliases that point to the exact same BusinessProfile object
    # (e.g., "salon" <-> "salon_luxe") without ever falling back to the default tenant.
    auth_profile = tenant_registry.tenants.get(auth_clean)
    target_profile = tenant_registry.tenants.get(target_clean)
    if auth_profile is not None and auth_profile is target_profile:
        return True
    return False


def _match_api_key(supplied_key: str, tenant_keys: dict[str, list[str]]) -> str | None:
    matched_tenant: str | None = None
    supplied_bytes = supplied_key.encode("utf-8")
    for tenant_id, keys in tenant_keys.items():
        for candidate in keys:
            if hmac.compare_digest(candidate.encode("utf-8"), supplied_bytes):
                matched_tenant = tenant_id
    return matched_tenant


def verify_outbound_tenant_auth(
    target_tenant_id: str | None,
    *,
    headers: OutboundAuthHeaders | None = None,
    authorization: str | None = None,
    x_api_key: str | None = None,
) -> OutboundAuthIdentity:
    """Verify caller authority to place an outbound call on behalf of `target_tenant_id`."""
    resolved_target = (target_tenant_id or "salon").strip()
    if not resolved_target:
        resolved_target = "salon"

    eff_auth = authorization if authorization is not None else (headers.authorization if headers else None)
    eff_api_key = (
        x_api_key
        if x_api_key is not None
        else ((headers.x_omnivoice_api_key or headers.x_api_key) if headers else None)
    )

    has_supplied_credentials = bool((eff_auth and eff_auth.strip()) or (eff_api_key and eff_api_key.strip()))
    configured = outbound_auth_configured()

    if not configured and not has_supplied_credentials:
        return OutboundAuthIdentity(
            tenant_id=resolved_target,
            scheme="unconfigured_local",
            principal="anonymous_local",
            enforced=False,
        )

    tenant_keys = _load_tenant_api_keys()
    clerk_ready = _clerk_configured()

    if (
        os.getenv("OMNI_OUTBOUND_AUTH_REQUIRED", "").strip().lower() in _TRUTHY
        and not clerk_ready
        and not tenant_keys
    ):
        raise HTTPException(503, "Outbound call authentication is required but no auth provider is configured")

    authenticated_tenant: str | None = None
    scheme_used = ""
    principal = ""

    # 1. Explicit API key header (`X-Omnivoice-Api-Key` / `X-Api-Key`)
    if eff_api_key and eff_api_key.strip():
        if not tenant_keys:
            raise HTTPException(401, "Invalid outbound API key", headers={"WWW-Authenticate": "Bearer"})
        matched = _match_api_key(eff_api_key.strip(), tenant_keys)
        if not matched:
            raise HTTPException(401, "Invalid outbound API key", headers={"WWW-Authenticate": "Bearer"})
        authenticated_tenant = matched
        scheme_used = "tenant_api_key"
        principal = f"apikey:{matched}"
    elif eff_auth and eff_auth.strip():
        auth_scheme, _, raw_token = eff_auth.strip().partition(" ")
        token = raw_token.strip()
        if auth_scheme.lower() not in {"bearer", "apikey"} or not token:
            raise HTTPException(
                401,
                "Outbound call authorization header must use Bearer or ApiKey scheme",
                headers={"WWW-Authenticate": "Bearer"},
            )

        if auth_scheme.lower() == "apikey":
            matched = _match_api_key(token, tenant_keys) if tenant_keys else None
            if not matched:
                raise HTTPException(401, "Invalid outbound API key", headers={"WWW-Authenticate": "Bearer"})
            authenticated_tenant = matched
            scheme_used = "tenant_api_key"
            principal = f"apikey:{matched}"
        else:
            # Bearer token: check tenant API keys first if configured, then active app session, then Clerk JWT
            matched_key_tenant = _match_api_key(token, tenant_keys) if tenant_keys else None
            if matched_key_tenant:
                authenticated_tenant = matched_key_tenant
                scheme_used = "tenant_api_key"
                principal = f"apikey:{matched_key_tenant}"
            elif token.startswith("tok_") and token in ACTIVE_SESSIONS:
                user_id = ACTIVE_SESSIONS.get(token)
                user = get_user_by_id(user_id) if user_id else None
                if not user or not user.get("tenant_id"):
                    raise HTTPException(401, "Invalid outbound session token", headers={"WWW-Authenticate": "Bearer"})
                authenticated_tenant = str(user["tenant_id"])
                scheme_used = "app_session"
                principal = f"user:{user['id']}"
            elif clerk_ready:
                authenticated_tenant = require_care_tenant(eff_auth)
                scheme_used = "clerk_org_jwt"
                principal = f"clerk_tenant:{authenticated_tenant}"
            else:
                raise HTTPException(
                    401,
                    "Invalid or unconfigured outbound Bearer token",
                    headers={"WWW-Authenticate": "Bearer"},
                )
    else:
        raise HTTPException(
            401,
            "Authentication is required to trigger outbound calls",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not _tenants_match(authenticated_tenant, resolved_target):
        raise HTTPException(
            status_code=403,
            detail=f"Authenticated tenant '{authenticated_tenant}' is not authorized to place outbound calls for '{resolved_target}'",
        )

    return OutboundAuthIdentity(
        tenant_id=authenticated_tenant,
        scheme=scheme_used,
        principal=principal,
        enforced=True,
    )


OutboundCallAuth = Annotated[OutboundAuthHeaders, Depends(get_outbound_auth_headers)]
