"""Owner call reporting with tenant identity from a verified Clerk session."""

import json
import os
from typing import Annotated

import jwt
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response

from backend.call_report_store import (
    find_verified_call_report,
    list_verified_call_reports,
    list_workspace_call_reports,
    verified_call_analytics,
)

router = APIRouter(tags=["Customer care"])


def require_care_tenant(
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
) -> str:
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(401, "A Clerk organization session is required", headers={"WWW-Authenticate": "Bearer"})

    if token.strip().startswith(("tok_", "clerk_sess_")):
        # OmniVoice-issued logged-in session (email/password or Clerk sync); validate against the session store.
        from backend.routers.auth import get_current_user_from_token, resolve_user_workspace_tenant

        user = get_current_user_from_token(authorization)
        if user is None:
            raise HTTPException(401, "Invalid Clerk session", headers={"WWW-Authenticate": "Bearer"})
        return resolve_user_workspace_tenant(user, requested_tenant=x_workspace_id, default_tenant="default")

    issuer = os.getenv("OMNI_CLERK_ISSUER", "")
    public_key = os.getenv("OMNI_CLERK_JWT_PUBLIC_KEY", "").replace("\\n", "\n")
    origins = set(os.getenv("OMNI_CLERK_AUTHORIZED_PARTIES", "").split())
    try:
        tenants = json.loads(os.getenv("OMNI_CLERK_ORG_TENANTS", "{}"))
    except json.JSONDecodeError:
        tenants = None
    if not issuer or not public_key or not origins or not isinstance(tenants, dict) or not tenants:
        raise HTTPException(503, "Owner call reporting is not configured")

    try:
        claims = jwt.decode(
            token,
            public_key,
            algorithms=["RS256"],
            issuer=issuer,
            options={"require": ["exp", "nbf", "iat", "iss", "sub", "sid", "azp"], "verify_aud": False},
        )
    except jwt.InvalidKeyError:
        raise HTTPException(503, "Owner call reporting is not configured") from None
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid Clerk session", headers={"WWW-Authenticate": "Bearer"}) from None

    if claims.get("v") != 2 or claims.get("sts") == "pending":
        raise HTTPException(403, "An active Clerk v2 session is required")
    party = claims["azp"]
    if not isinstance(party, str) or party not in origins:
        raise HTTPException(403, "Session origin is not authorized")
    if not all(isinstance(claims[name], str) and claims[name] for name in ("sub", "sid")):
        raise HTTPException(401, "Invalid Clerk session", headers={"WWW-Authenticate": "Bearer"})
    org = claims.get("o")
    if not isinstance(org, dict) or org.get("rol") != "admin":
        raise HTTPException(403, "A Clerk organization admin is required")
    organization_id = org.get("id")
    tenant = tenants.get(organization_id) if isinstance(organization_id, str) else None
    if not isinstance(tenant, str) or not tenant:
        raise HTTPException(403, "Organization has no reporting workspace")
    return tenant


CareTenant = Annotated[str, Depends(require_care_tenant)]


def needs_follow_up(sentiment: str, outcome: str, analysis: object) -> bool:
    return (
        sentiment.casefold() in {"negative", "frustrated", "angry", "upset", "dissatisfied"}
        or outcome.casefold() in {"escalated", "disputed"}
        or (isinstance(analysis, dict) and analysis.get("escalation_needed") is True)
    )


def _list_tenant_care_reports(tenant: str, limit: int) -> list[dict]:
    """Use verified HMAC-namespaced call reports when storage key is configured,
    otherwise fall back safely to tenant-scoped workspace call reports."""
    if len(os.getenv("OMNI_VAPI_REPORT_STORAGE_KEY", "").encode()) >= 32:
        return list_verified_call_reports(tenant_id=tenant, limit=limit)
    return list_workspace_call_reports(tenant_id=tenant, limit=limit)


@router.get("/api/owner/call-reports")
def owner_call_reports(
    tenant: CareTenant, response: Response, limit: Annotated[int, Query(ge=1, le=100)] = 20
):
    response.headers["Cache-Control"] = "private, no-store"
    reports = []
    for row in _list_tenant_care_reports(tenant=tenant, limit=limit):
        sentiment = row.get("sentiment") or "unknown"
        outcome = row.get("call_outcome") or "unknown"
        reports.append({
            "call_id": row["call_id"],
            "caller_name": row.get("caller_name") or "Guest",
            "service_inquired": row.get("service_name") or "Unspecified service",
            "sentiment": sentiment,
            "sentiment_source": "provider_analysis",
            "outcome": outcome,
            "duration_seconds": row.get("duration_seconds"),
            "timestamp": row.get("created_at"),
            "needs_follow_up": needs_follow_up(sentiment, outcome, row.get("structured_data")),
        })
    return {"status": "success", "reports": reports}


@router.get("/admin/call-logs")
def admin_call_logs(
    tenant: CareTenant, response: Response, limit: Annotated[int, Query(ge=1, le=100)] = 50
):
    response.headers["Cache-Control"] = "private, no-store"
    logs = list_verified_call_reports(tenant_id=tenant, limit=limit)
    return {
        "status": "success",
        "total_returned": len(logs),
        "analytics": verified_call_analytics(tenant_id=tenant),
        "call_logs": logs,
    }


@router.get("/admin/call-logs/{call_id}")
def admin_call_log(call_id: str, tenant: CareTenant, response: Response):
    log = find_verified_call_report(tenant_id=tenant, call_id=call_id)
    if not log:
        raise HTTPException(404, "Call log not found")
    response.headers["Cache-Control"] = "private, no-store"
    return {"status": "success", "call_log": log}
