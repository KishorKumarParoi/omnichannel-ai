"""Authenticated Meta account discovery and tenant integration metadata."""

import base64
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import time
from typing import Annotated
from urllib import parse, request

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel

from backend.database import get_tenant_integrations, save_tenant_integrations
from backend.routers.auth import (
    get_current_user_from_token,
    is_internal_session_authorization,
    resolve_user_workspace_tenant,
)
from backend.social_connections import (
    build_oauth_start,
    complete_oauth_callback,
    disconnect_social_connection,
    list_social_connections,
)

logger = logging.getLogger("MetaOAuth")
router = APIRouter(prefix="/api/oauth", tags=["Meta OAuth & Social Connect"])

GRAPH_URL = "https://graph.facebook.com/v21.0"
META_FIELDS = ("whatsapp_phone_number_id", "whatsapp_business_account_id", "meta_page_id", "instagram_account_id")
INTEGRATION_FIELDS = META_FIELDS + (
    "google_calendar_id", "telephony_provider", "telephony_number", "vapi_phone_id", "vapi_assistant_id",
    "telegram_bot_token", "telegram_chat_id", "twitter_api_key", "twitter_bearer_token",
    "linkedin_client_id", "linkedin_access_token", "tiktok_client_key", "tiktok_access_token",
)
STATE_COOKIE = "omni_meta_oauth"
CALLBACK = "/api/oauth/facebook/callback"
CurrentUser = Annotated[dict | None, Depends(get_current_user_from_token)]


class ManualConnectPayload(BaseModel):
    tenant_id: str
    whatsapp_phone_number_id: str | None = None
    whatsapp_business_account_id: str | None = None
    meta_page_id: str | None = None
    instagram_account_id: str | None = None


def authorize_tenant(user: dict | None, tenant_id: str | None, operator_key: str | None) -> str:
    if not user:
        raise HTTPException(401, "Authentication required")
    expected = os.getenv("META_OPERATOR_KEY", "")
    if not expected or not hmac.compare_digest(expected.encode(), (operator_key or "").encode()):
        raise HTTPException(403, "Meta operator authorization required")
    return resolve_user_workspace_tenant(
        user,
        requested_tenant=tenant_id,
        require_user_tenant=True,
    )


def settings():
    app_id = os.getenv("META_APP_ID") or os.getenv("FACEBOOK_APP_ID")
    secret = os.getenv("META_APP_SECRET") or os.getenv("FACEBOOK_APP_SECRET")
    redirect = os.getenv("META_OAUTH_REDIRECT_URI", "https://omnivoice.chat" + CALLBACK)
    if not app_id or not secret:
        raise HTTPException(503, "Meta OAuth is unavailable")
    return app_id, secret, redirect


def sign_state(data: str, secret: str) -> str:
    return hmac.new(secret.encode(), data.encode(), hashlib.sha256).hexdigest()


def save_metadata(tenant_id: str, updates: dict):
    existing = get_tenant_integrations(tenant_id)
    fields = {field: existing[field] for field in INTEGRATION_FIELDS if existing.get(field) is not None}
    fields.update(updates)
    saved = save_tenant_integrations(tenant_id=tenant_id, **fields)
    return {field: saved.get(field) for field in META_FIELDS}


def graph_get(endpoint: str, token: str | None = None):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    req = request.Request(GRAPH_URL + endpoint, headers=headers)
    with request.urlopen(req, timeout=8) as response:
        return json.load(response)


@router.get("/facebook/login")
def get_facebook_login_url(
    request: Request, user: CurrentUser, tenant_id: str | None = None, format: str | None = None,
    x_meta_operator_key: Annotated[str | None, Header()] = None,
):
    tenant = authorize_tenant(user, tenant_id, x_meta_operator_key)
    app_id, secret, redirect = settings()
    nonce = secrets.token_urlsafe(32)
    data = base64.urlsafe_b64encode(json.dumps(
        {"tenant_id": tenant, "nonce": nonce, "expires": int(time.time()) + 600}
    ).encode()).decode()
    params = {
        "client_id": app_id, "redirect_uri": redirect, "state": data + "." + sign_state(data, secret),
        "scope": "pages_show_list,pages_messaging,pages_read_engagement,instagram_basic,instagram_manage_messages",
        "response_type": "code",
    }
    url = "https://www.facebook.com/v21.0/dialog/oauth?" + parse.urlencode(params)
    if format == "redirect" or (format is None and "text/html" in request.headers.get("accept", "")):
        response = RedirectResponse(url)
    else:
        response = JSONResponse({"status": "success", "tenant_id": tenant, "oauth_url": url, "provider": "meta_business"})
    response.set_cookie(STATE_COOKIE, nonce, httponly=True, secure=True, samesite="lax", max_age=600, path=CALLBACK)
    response.headers["Cache-Control"] = "no-store"
    return response


@router.get("/facebook/callback")
def handle_facebook_oauth_callback(req: Request, code: str | None = None, state: str = "", error: str | None = None):
    app_id, secret, redirect = settings()
    try:
        encoded, signature = state.split(".", 1)
        if len(encoded) > 2048 or not hmac.compare_digest(sign_state(encoded, secret).encode(), signature.encode()):
            raise ValueError
        session = json.loads(base64.urlsafe_b64decode(encoded))
        if session["expires"] < time.time() or not hmac.compare_digest(
            session["nonce"].encode(), req.cookies.get(STATE_COOKIE, "").encode()
        ):
            raise ValueError
    except (ValueError, KeyError, TypeError):
        raise HTTPException(400, "Invalid OAuth state") from None

    tenant = session["tenant_id"]
    destination = "/site/" + parse.quote(tenant, safe="")
    status = "oauth_error=meta_connection_failed"
    if code and not error:
        try:
            query = parse.urlencode({"client_id": app_id, "client_secret": secret, "redirect_uri": redirect, "code": code})
            user_token = graph_get("/oauth/access_token?" + query)["access_token"]
            pages = graph_get("/me/accounts?fields=id,instagram_business_account", user_token)
            if len(pages.get("data", [])) != 1 or pages.get("paging", {}).get("next"):
                status = "oauth_error=select_page_manually"
            else:
                page = pages["data"][0]
                page_id = str(page["id"])
                instagram_id = str((page.get("instagram_business_account") or {}).get("id", ""))
                if not re.fullmatch(r"[0-9]+", page_id) or (instagram_id and not re.fullmatch(r"[0-9]+", instagram_id)):
                    raise ValueError("Invalid account ID")
                save_metadata(tenant, {"meta_page_id": page_id, "instagram_account_id": instagram_id})
                status = "meta_accounts_discovered=true"
        except Exception:
            logger.warning("Meta OAuth discovery failed")
    response = RedirectResponse(destination + "?" + status, status_code=303)
    response.delete_cookie(STATE_COOKIE, path=CALLBACK, secure=True, httponly=True, samesite="lax")
    response.headers["Cache-Control"] = "no-store"
    return response


@router.post("/meta/manual-connect")
def manual_connect_social_accounts(
    payload: ManualConnectPayload, user: CurrentUser,
    x_meta_operator_key: Annotated[str | None, Header()] = None,
):
    tenant = authorize_tenant(user, payload.tenant_id, x_meta_operator_key)
    updates = payload.model_dump(include=set(META_FIELDS), exclude_none=True)
    if any(value and not re.fullmatch(r"[0-9]{1,40}", value) for value in updates.values()):
        raise HTTPException(422, "Meta account IDs must be numeric")
    return {"status": "success", "integrations": save_metadata(tenant, updates)}


# --- API-Native Multi-Provider Social OAuth (FB, IG, WhatsApp, LinkedIn, X) ---


class OAuthStartPayload(BaseModel):
    tenant_id: str | None = None
    redirect_uri: str | None = None
    scopes: str | None = None


class OAuthCallbackPayload(BaseModel):
    code: str
    state: str


class OAuthDisconnectPayload(BaseModel):
    tenant_id: str | None = None


def _resolve_social_tenant(
    user: dict | None,
    tenant_id: str | None,
    authorization: str | None = None,
    x_workspace_id: str | None = None,
) -> str:
    if authorization and is_internal_session_authorization(authorization) and user is None:
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired session token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    requested = (tenant_id or "").strip() or (x_workspace_id or "").strip() or None
    if user:
        return resolve_user_workspace_tenant(
            user,
            requested_tenant=requested,
            default_tenant="salon",
        )
    return requested or "salon"


@router.get("/connections")
def get_social_connections_status(
    user: CurrentUser,
    tenant_id: str | None = None,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
):
    """Return connection status for Facebook, Instagram, WhatsApp Business, LinkedIn, and X."""
    tenant = _resolve_social_tenant(user, tenant_id, authorization=authorization, x_workspace_id=x_workspace_id)
    return {
        "status": "success",
        "tenant_id": tenant,
        "connections": list_social_connections(tenant),
    }


@router.get("/{provider}/start")
def start_social_oauth_get(
    provider: str,
    user: CurrentUser,
    tenant_id: str | None = None,
    redirect_uri: str | None = None,
    scopes: str | None = None,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
):
    """Start API-native OAuth flow for Facebook, Instagram, WhatsApp, LinkedIn, or X."""
    tenant = _resolve_social_tenant(user, tenant_id, authorization=authorization, x_workspace_id=x_workspace_id)
    return build_oauth_start(tenant_id=tenant, provider=provider, redirect_uri=redirect_uri, scopes=scopes)


@router.post("/{provider}/start")
def start_social_oauth_post(
    provider: str,
    payload: OAuthStartPayload,
    user: CurrentUser,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
):
    """Start API-native OAuth flow via POST JSON."""
    tenant = _resolve_social_tenant(user, payload.tenant_id, authorization=authorization, x_workspace_id=x_workspace_id)
    return build_oauth_start(
        tenant_id=tenant,
        provider=provider,
        redirect_uri=payload.redirect_uri,
        scopes=payload.scopes,
    )


@router.get("/{provider}/callback")
def complete_social_oauth_get(
    provider: str,
    code: str | None = None,
    state: str = "",
    error: str | None = None,
    format: str | None = None,
):
    """Handle OAuth callback via GET query params and persist tenant tokens."""
    if error:
        raise HTTPException(400, f"OAuth provider returned error: {error}")
    connection = complete_oauth_callback(provider=provider, code=code or "", state=state)
    if format == "redirect":
        destination = f"/site/{parse.quote(connection['tenant_id'], safe='')}?oauth_connected={parse.quote(connection['provider'], safe='')}"
        return RedirectResponse(destination, status_code=303)
    return {"status": "connected", "connection": connection}


@router.post("/{provider}/callback")
def complete_social_oauth_post(
    provider: str,
    payload: OAuthCallbackPayload,
):
    """Handle OAuth callback via POST JSON and persist tenant tokens."""
    connection = complete_oauth_callback(provider=provider, code=payload.code, state=payload.state)
    return {"status": "connected", "connection": connection}


@router.post("/{provider}/disconnect")
def disconnect_social_oauth_post(
    provider: str,
    user: CurrentUser,
    payload: OAuthDisconnectPayload | None = None,
    tenant_id: str | None = None,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
):
    """Disconnect a tenant's social OAuth connection."""
    requested_tenant = payload.tenant_id if payload else tenant_id
    tenant = _resolve_social_tenant(user, requested_tenant, authorization=authorization, x_workspace_id=x_workspace_id)
    return disconnect_social_connection(tenant_id=tenant, provider=provider)


@router.delete("/{provider}")
def disconnect_social_oauth_delete(
    provider: str,
    user: CurrentUser,
    tenant_id: str | None = None,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
):
    """Disconnect a tenant's social OAuth connection via DELETE."""
    tenant = _resolve_social_tenant(user, tenant_id, authorization=authorization, x_workspace_id=x_workspace_id)
    return disconnect_social_connection(tenant_id=tenant, provider=provider)
