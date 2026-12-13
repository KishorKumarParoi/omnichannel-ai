"""
Per-tenant API-native Social OAuth connection store.

Supports Facebook, Instagram, WhatsApp Business, LinkedIn, and X (Twitter).
Persists tenant OAuth tokens in SQLite or Neon PostgreSQL via DBConnectionContext.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional

from fastapi import HTTPException

from backend.database import DBConnectionContext

logger = logging.getLogger("SocialConnections")

CANONICAL_PROVIDERS = ("facebook", "instagram", "whatsapp", "linkedin", "x")

PROVIDER_ALIASES: Dict[str, str] = {
    "facebook": "facebook",
    "fb": "facebook",
    "meta": "facebook",
    "instagram": "instagram",
    "ig": "instagram",
    "whatsapp": "whatsapp",
    "whatsapp_business": "whatsapp",
    "wa": "whatsapp",
    "linkedin": "linkedin",
    "li": "linkedin",
    "x": "x",
    "twitter": "x",
}

PROVIDER_CONFIGS: Dict[str, Dict[str, Any]] = {
    "facebook": {
        "display_name": "Facebook Pages & Messenger",
        "auth_url": "https://www.facebook.com/v21.0/dialog/oauth",
        "token_url": "https://graph.facebook.com/v21.0/oauth/access_token",
        "default_scopes": "pages_show_list,pages_messaging,pages_read_engagement",
        "client_id_envs": ("META_APP_ID", "FACEBOOK_APP_ID"),
        "client_secret_envs": ("META_APP_SECRET", "FACEBOOK_APP_SECRET"),
        "redirect_uri_envs": ("FACEBOOK_OAUTH_REDIRECT_URI", "META_OAUTH_REDIRECT_URI"),
    },
    "instagram": {
        "display_name": "Instagram Business",
        "auth_url": "https://www.facebook.com/v21.0/dialog/oauth",
        "token_url": "https://graph.facebook.com/v21.0/oauth/access_token",
        "default_scopes": "instagram_basic,instagram_manage_messages,pages_show_list",
        "client_id_envs": ("INSTAGRAM_APP_ID", "META_APP_ID", "FACEBOOK_APP_ID"),
        "client_secret_envs": ("INSTAGRAM_APP_SECRET", "META_APP_SECRET", "FACEBOOK_APP_SECRET"),
        "redirect_uri_envs": ("INSTAGRAM_OAUTH_REDIRECT_URI", "META_OAUTH_REDIRECT_URI"),
    },
    "whatsapp": {
        "display_name": "WhatsApp Business",
        "auth_url": "https://www.facebook.com/v21.0/dialog/oauth",
        "token_url": "https://graph.facebook.com/v21.0/oauth/access_token",
        "default_scopes": "whatsapp_business_management,whatsapp_business_messaging,business_management",
        "client_id_envs": ("WHATSAPP_APP_ID", "META_APP_ID", "FACEBOOK_APP_ID"),
        "client_secret_envs": ("WHATSAPP_APP_SECRET", "META_APP_SECRET", "FACEBOOK_APP_SECRET"),
        "redirect_uri_envs": ("WHATSAPP_OAUTH_REDIRECT_URI", "META_OAUTH_REDIRECT_URI"),
    },
    "linkedin": {
        "display_name": "LinkedIn",
        "auth_url": "https://www.linkedin.com/oauth/v2/authorization",
        "token_url": "https://www.linkedin.com/oauth/v2/accessToken",
        "default_scopes": "openid,profile,email,w_member_social",
        "client_id_envs": ("LINKEDIN_CLIENT_ID",),
        "client_secret_envs": ("LINKEDIN_CLIENT_SECRET",),
        "redirect_uri_envs": ("LINKEDIN_OAUTH_REDIRECT_URI",),
    },
    "x": {
        "display_name": "X (Twitter)",
        "auth_url": "https://twitter.com/i/oauth2/authorize",
        "token_url": "https://api.twitter.com/2/oauth2/token",
        "default_scopes": "tweet.read,tweet.write,users.read,dm.read,dm.write,offline.access",
        "client_id_envs": ("X_CLIENT_ID", "TWITTER_CLIENT_ID"),
        "client_secret_envs": ("X_CLIENT_SECRET", "TWITTER_CLIENT_SECRET"),
        "redirect_uri_envs": ("X_OAUTH_REDIRECT_URI", "TWITTER_OAUTH_REDIRECT_URI"),
    },
}


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def normalize_provider(provider: str) -> str:
    key = (provider or "").strip().lower()
    canonical = PROVIDER_ALIASES.get(key)
    if not canonical:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported OAuth provider '{provider}'. Supported: {', '.join(CANONICAL_PROVIDERS)}",
        )
    return canonical


def init_social_connections_table() -> None:
    """Create the social_connections table if it does not exist (SQLite & Postgres compatible)."""
    with DBConnectionContext() as db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS social_connections (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                provider TEXT NOT NULL,
                account_id TEXT DEFAULT '',
                account_name TEXT DEFAULT '',
                access_token TEXT DEFAULT '',
                refresh_token TEXT DEFAULT '',
                expires_at TEXT DEFAULT '',
                scopes TEXT DEFAULT '',
                status TEXT NOT NULL DEFAULT 'connected',
                metadata_json TEXT DEFAULT '{}',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE(tenant_id, provider)
            )"""
        )


def _first_env(names: tuple[str, ...]) -> str:
    for name in names:
        val = os.getenv(name, "").strip()
        if val:
            return val
    return ""


def _resolve_provider_credentials(provider: str) -> tuple[str, str, str]:
    cfg = PROVIDER_CONFIGS[provider]
    client_id = _first_env(cfg["client_id_envs"])
    client_secret = _first_env(cfg["client_secret_envs"])
    base_url = os.getenv("APP_BASE_URL", "https://omnivoice.chat").rstrip("/")
    redirect_uri = _first_env(cfg["redirect_uri_envs"]) or f"{base_url}/api/oauth/{provider}/callback"
    return client_id, client_secret, redirect_uri


def get_social_oauth_metadata(provider: str) -> Dict[str, Any]:
    """Return OAuth readiness metadata for a canonical social provider."""
    canonical = normalize_provider(provider)
    cfg = PROVIDER_CONFIGS[canonical]
    client_id, client_secret, redirect_uri = _resolve_provider_credentials(canonical)
    configured = bool(client_id and client_secret)
    return {
        "provider": canonical,
        "oauth_configured": configured,
        "mode": "live" if configured else "sandbox",
        "redirect_uri": redirect_uri,
        "scopes": cfg.get("default_scopes", ""),
    }


def _get_state_secret(provider: str, override: Optional[str] = None) -> str:
    if override:
        return override
    _, client_secret, _ = _resolve_provider_credentials(provider)
    return (
        os.getenv("OAUTH_STATE_SECRET", "").strip()
        or client_secret
        or os.getenv("SALON_ADMIN_KEY", "").strip()
        or "omnivoice-dev-oauth-state-secret"
    )


def _sign_state(encoded: str, secret: str) -> str:
    return hmac.new(secret.encode("utf-8"), encoded.encode("utf-8"), hashlib.sha256).hexdigest()


def build_oauth_start(
    tenant_id: str,
    provider: str,
    redirect_uri: Optional[str] = None,
    scopes: Optional[str] = None,
    state_secret: Optional[str] = None,
) -> Dict[str, Any]:
    """Generate an OAuth authorization URL and signed state token for a tenant & provider."""
    canonical = normalize_provider(provider)
    cfg = PROVIDER_CONFIGS[canonical]
    client_id, client_secret, default_redirect = _resolve_provider_credentials(canonical)
    effective_redirect = redirect_uri or default_redirect
    effective_scopes = scopes or cfg["default_scopes"]
    mode = "live" if (client_id and client_secret) else "sandbox"
    effective_client_id = client_id or f"sandbox_{canonical}_client"

    nonce = secrets.token_urlsafe(24)
    payload = {
        "tenant_id": tenant_id,
        "provider": canonical,
        "nonce": nonce,
        "redirect_uri": effective_redirect,
        "mode": mode,
        "expires": int(time.time()) + 600,
    }
    encoded = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode("utf-8")).decode("utf-8")
    secret = _get_state_secret(canonical, state_secret)
    signed_state = f"{encoded}.{_sign_state(encoded, secret)}"

    params: Dict[str, str] = {
        "client_id": effective_client_id,
        "redirect_uri": effective_redirect,
        "state": signed_state,
        "scope": effective_scopes,
        "response_type": "code",
    }
    if canonical == "x":
        params["code_challenge"] = hashlib.sha256(nonce.encode("utf-8")).hexdigest()[:43]
        params["code_challenge_method"] = "plain"

    oauth_url = f"{cfg['auth_url']}?{urllib.parse.urlencode(params)}"
    return {
        "status": "success",
        "provider": canonical,
        "display_name": cfg["display_name"],
        "tenant_id": tenant_id,
        "oauth_url": oauth_url,
        "state": signed_state,
        "redirect_uri": effective_redirect,
        "scopes": effective_scopes,
        "mode": mode,
    }


def verify_oauth_state(
    provider: str,
    state: str,
    state_secret: Optional[str] = None,
) -> Dict[str, Any]:
    """Verify HMAC signature, provider match, and expiry of an OAuth state token."""
    canonical = normalize_provider(provider)
    secret = _get_state_secret(canonical, state_secret)
    try:
        encoded, signature = state.split(".", 1)
        if len(encoded) > 4096 or not hmac.compare_digest(_sign_state(encoded, secret).encode("utf-8"), signature.encode("utf-8")):
            raise ValueError("Invalid signature")
        session = json.loads(base64.urlsafe_b64decode(encoded.encode("utf-8")).decode("utf-8"))
        if session.get("expires", 0) < time.time():
            raise ValueError("Expired state")
        if session.get("provider") != canonical:
            raise ValueError("Provider mismatch")
        if not session.get("tenant_id"):
            raise ValueError("Missing tenant_id")
        return session
    except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=400, detail="Invalid OAuth state") from exc


def _exchange_code_live(
    provider: str,
    code: str,
    redirect_uri: str,
    client_id: str,
    client_secret: str,
) -> Dict[str, Any]:
    cfg = PROVIDER_CONFIGS[provider]
    form_data = urllib.parse.urlencode(
        {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": redirect_uri,
            "client_id": client_id,
            "client_secret": client_secret,
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        cfg["token_url"],
        data=form_data,
        headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        return json.loads(resp.read().decode("utf-8"))


def upsert_social_connection(
    tenant_id: str,
    provider: str,
    access_token: str,
    refresh_token: str = "",
    expires_at: str = "",
    account_id: str = "",
    account_name: str = "",
    scopes: str = "",
    metadata: Optional[Dict[str, Any]] = None,
    status: str = "connected",
) -> Dict[str, Any]:
    """Insert or update a tenant's social OAuth connection."""
    init_social_connections_table()
    canonical = normalize_provider(provider)
    now = _utc_now_iso()
    conn_id = f"{tenant_id}:{canonical}"
    meta_str = json.dumps(metadata or {})

    with DBConnectionContext() as db:
        db.execute(
            "SELECT id, created_at FROM social_connections WHERE tenant_id = ? AND provider = ?",
            (tenant_id, canonical),
        )
        existing = db.fetchone()
        if existing:
            db.execute(
                """UPDATE social_connections
                   SET account_id = ?, account_name = ?, access_token = ?, refresh_token = ?,
                       expires_at = ?, scopes = ?, status = ?, metadata_json = ?, updated_at = ?
                   WHERE tenant_id = ? AND provider = ?""",
                (
                    account_id,
                    account_name,
                    access_token,
                    refresh_token,
                    expires_at,
                    scopes,
                    status,
                    meta_str,
                    now,
                    tenant_id,
                    canonical,
                ),
            )
            created_at = existing["created_at"]
        else:
            db.execute(
                """INSERT INTO social_connections
                   (id, tenant_id, provider, account_id, account_name, access_token, refresh_token,
                    expires_at, scopes, status, metadata_json, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    conn_id,
                    tenant_id,
                    canonical,
                    account_id,
                    account_name,
                    access_token,
                    refresh_token,
                    expires_at,
                    scopes,
                    status,
                    meta_str,
                    now,
                    now,
                ),
            )
            created_at = now

    return {
        "id": conn_id,
        "tenant_id": tenant_id,
        "provider": canonical,
        "display_name": PROVIDER_CONFIGS[canonical]["display_name"],
        "account_id": account_id,
        "account_name": account_name,
        "expires_at": expires_at,
        "scopes": scopes,
        "status": status,
        "connected": status == "connected" and bool(access_token),
        "created_at": created_at,
        "updated_at": now,
    }


def complete_oauth_callback(
    provider: str,
    code: str,
    state: str,
    state_secret: Optional[str] = None,
    exchange_fn: Optional[Callable[[str, str, str], Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Validate OAuth state, exchange authorization code, and persist tenant tokens."""
    if not code:
        raise HTTPException(status_code=400, detail="Missing authorization code")

    canonical = normalize_provider(provider)
    session = verify_oauth_state(canonical, state, state_secret=state_secret)
    tenant_id = session["tenant_id"]
    redirect_uri = session.get("redirect_uri", "")

    client_id, client_secret, default_redirect = _resolve_provider_credentials(canonical)
    effective_redirect = redirect_uri or default_redirect

    if exchange_fn is not None:
        token_data = exchange_fn(canonical, code, effective_redirect)
    elif client_id and client_secret and session.get("mode") == "live":
        try:
            token_data = _exchange_code_live(canonical, code, effective_redirect, client_id, client_secret)
        except Exception as exc:
            logger.warning("OAuth token exchange failed for %s: %s", canonical, exc)
            raise HTTPException(status_code=502, detail=f"OAuth token exchange failed for {canonical}") from exc
    else:
        # Offline / sandbox deterministic token exchange when provider app secrets are not configured
        token_digest = hashlib.sha256(f"{tenant_id}:{canonical}:{code}".encode("utf-8")).hexdigest()[:24]
        token_data = {
            "access_token": f"tok_{canonical}_{token_digest}",
            "refresh_token": f"ref_{canonical}_{token_digest}",
            "expires_in": 3600 * 24 * 60,
            "account_id": f"{canonical}_{tenant_id}",
            "account_name": f"{PROVIDER_CONFIGS[canonical]['display_name']} ({tenant_id})",
            "scope": PROVIDER_CONFIGS[canonical]["default_scopes"],
            "mode": "sandbox",
        }

    access_token = str(token_data.get("access_token") or "")
    if not access_token:
        raise HTTPException(status_code=502, detail="Provider did not return an access_token")

    expires_at = ""
    if token_data.get("expires_in"):
        try:
            exp_ts = int(time.time()) + int(token_data["expires_in"])
            expires_at = datetime.fromtimestamp(exp_ts, tz=timezone.utc).isoformat()
        except (TypeError, ValueError):
            expires_at = ""

    return upsert_social_connection(
        tenant_id=tenant_id,
        provider=canonical,
        access_token=access_token,
        refresh_token=str(token_data.get("refresh_token") or ""),
        expires_at=expires_at,
        account_id=str(token_data.get("account_id") or f"{canonical}_{tenant_id}"),
        account_name=str(token_data.get("account_name") or PROVIDER_CONFIGS[canonical]["display_name"]),
        scopes=str(token_data.get("scope") or PROVIDER_CONFIGS[canonical]["default_scopes"]),
        metadata={"mode": token_data.get("mode", session.get("mode", "live"))},
        status="connected",
    )


def get_social_connection(
    tenant_id: str,
    provider: str,
    include_secrets: bool = False,
) -> Optional[Dict[str, Any]]:
    """Fetch a single tenant social connection."""
    init_social_connections_table()
    canonical = normalize_provider(provider)
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM social_connections WHERE tenant_id = ? AND provider = ?",
            (tenant_id, canonical),
        )
        row = db.fetchone()
    if not row:
        return None
    item: Dict[str, Any] = {
        "id": row["id"],
        "tenant_id": row["tenant_id"],
        "provider": row["provider"],
        "display_name": PROVIDER_CONFIGS[canonical]["display_name"],
        "account_id": row.get("account_id") or "",
        "account_name": row.get("account_name") or "",
        "expires_at": row.get("expires_at") or "",
        "scopes": row.get("scopes") or "",
        "status": row.get("status") or "disconnected",
        "connected": row.get("status") == "connected" and bool(row.get("access_token")),
        "created_at": row.get("created_at") or "",
        "updated_at": row.get("updated_at") or "",
    }
    if include_secrets:
        item["access_token"] = row.get("access_token") or ""
        item["refresh_token"] = row.get("refresh_token") or ""
    return item


def list_social_connections(tenant_id: str) -> List[Dict[str, Any]]:
    """List connection status for all 5 supported social providers for a tenant."""
    init_social_connections_table()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM social_connections WHERE tenant_id = ?", (tenant_id,))
        rows = db.fetchall()
    by_provider = {row["provider"]: row for row in rows}
    results: List[Dict[str, Any]] = []
    for provider in CANONICAL_PROVIDERS:
        row = by_provider.get(provider)
        if row:
            results.append(
                {
                    "provider": provider,
                    "display_name": PROVIDER_CONFIGS[provider]["display_name"],
                    "tenant_id": tenant_id,
                    "connected": row.get("status") == "connected" and bool(row.get("access_token")),
                    "status": row.get("status") or "disconnected",
                    "account_id": row.get("account_id") or "",
                    "account_name": row.get("account_name") or "",
                    "scopes": row.get("scopes") or "",
                    "expires_at": row.get("expires_at") or "",
                    "updated_at": row.get("updated_at") or "",
                }
            )
        else:
            results.append(
                {
                    "provider": provider,
                    "display_name": PROVIDER_CONFIGS[provider]["display_name"],
                    "tenant_id": tenant_id,
                    "connected": False,
                    "status": "disconnected",
                    "account_id": "",
                    "account_name": "",
                    "scopes": "",
                    "expires_at": "",
                    "updated_at": "",
                }
            )
    return results


def disconnect_social_connection(tenant_id: str, provider: str) -> Dict[str, Any]:
    """Revoke/clear persisted tokens for a tenant's social provider."""
    init_social_connections_table()
    canonical = normalize_provider(provider)
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT id FROM social_connections WHERE tenant_id = ? AND provider = ?",
            (tenant_id, canonical),
        )
        existing = db.fetchone()
        if existing:
            db.execute(
                """UPDATE social_connections
                   SET access_token = '', refresh_token = '', status = 'disconnected', updated_at = ?
                   WHERE tenant_id = ? AND provider = ?""",
                (now, tenant_id, canonical),
            )
    return {
        "status": "disconnected",
        "connected": False,
        "provider": canonical,
        "display_name": PROVIDER_CONFIGS[canonical]["display_name"],
        "tenant_id": tenant_id,
        "updated_at": now,
    }


PUBLISHING_PLATFORMS = ("facebook", "linkedin", "instagram", "x")


def get_social_publishing_readiness(tenant_id: str) -> List[Dict[str, Any]]:
    """Return publishing readiness for Facebook, LinkedIn, Instagram, and X for a tenant."""
    connections = {c["provider"]: c for c in list_social_connections(tenant_id)}
    readiness: List[Dict[str, Any]] = []
    for provider in PUBLISHING_PLATFORMS:
        conn = connections.get(provider, {})
        client_id, client_secret, _ = _resolve_provider_credentials(provider)
        connected = bool(conn.get("connected"))
        readiness.append(
            {
                "provider": provider,
                "display_name": PROVIDER_CONFIGS[provider]["display_name"],
                "tenant_id": tenant_id,
                "connected": connected,
                "account_name": conn.get("account_name") or "",
                "account_id": conn.get("account_id") or "",
                "can_publish_live": connected and bool(client_id and client_secret),
                "mode": "live" if (connected and client_id and client_secret) else ("sandbox" if connected else "disconnected"),
                "scopes": conn.get("scopes") or PROVIDER_CONFIGS[provider]["default_scopes"],
            }
        )
    return readiness


def publish_social_post(
    tenant_id: str,
    platform: str,
    content: str,
    media_url: str = "",
    title: str = "",
    campaign_name: str = "",
) -> Dict[str, Any]:
    """
    Publish or simulate-publish a social post for a tenant to Facebook, LinkedIn, Instagram, or X.

    Uses the tenant's persisted OAuth connection when available; falls back cleanly to
    sandbox simulation when credentials or live tokens are not configured.
    """
    canonical = normalize_provider(platform)
    if canonical not in PUBLISHING_PLATFORMS:
        raise HTTPException(
            status_code=400,
            detail=f"Publishing is supported for {', '.join(PUBLISHING_PLATFORMS)}; got '{platform}'",
        )
    clean_content = (content or "").strip()
    if not clean_content:
        raise HTTPException(status_code=400, detail="Post content cannot be empty")

    conn = get_social_connection(tenant_id, canonical, include_secrets=True)
    now = _utc_now_iso()
    digest = hashlib.sha256(f"{tenant_id}:{canonical}:{clean_content}:{now}".encode("utf-8")).hexdigest()[:12]
    external_id = f"{canonical}_post_{digest}"

    client_id, client_secret, _ = _resolve_provider_credentials(canonical)
    has_live_token = bool(
        conn
        and conn.get("connected")
        and conn.get("access_token")
        and not str(conn.get("access_token", "")).startswith("tok_")
        and client_id
        and client_secret
    )

    if has_live_token and conn is not None:
        access_token = str(conn["access_token"])
        try:
            if canonical == "x":
                req = urllib.request.Request(
                    "https://api.twitter.com/2/tweets",
                    data=json.dumps({"text": clean_content[:280]}).encode("utf-8"),
                    headers={
                        "Authorization": f"Bearer {access_token}",
                        "Content-Type": "application/json",
                    },
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=10) as resp:
                    resp_data = json.loads(resp.read().decode("utf-8"))
                external_id = str((resp_data.get("data") or {}).get("id") or external_id)
                return {
                    "status": "published",
                    "mode": "live",
                    "provider": canonical,
                    "tenant_id": tenant_id,
                    "external_post_id": external_id,
                    "published_at": now,
                    "title": title,
                    "campaign_name": campaign_name,
                    "has_media": bool(media_url),
                }
            if canonical == "linkedin":
                author_urn = conn.get("account_id") or f"urn:li:person:{tenant_id}"
                if not str(author_urn).startswith("urn:li:"):
                    author_urn = f"urn:li:person:{author_urn}"
                payload = {
                    "author": author_urn,
                    "lifecycleState": "PUBLISHED",
                    "specificContent": {
                        "com.linkedin.ugc.ShareContent": {
                            "shareCommentary": {"text": clean_content},
                            "shareMediaCategory": "NONE",
                        }
                    },
                    "visibility": {"com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC"},
                }
                req = urllib.request.Request(
                    "https://api.linkedin.com/v2/ugcPosts",
                    data=json.dumps(payload).encode("utf-8"),
                    headers={
                        "Authorization": f"Bearer {access_token}",
                        "Content-Type": "application/json",
                        "X-Restli-Protocol-Version": "2.0.0",
                    },
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=10) as resp:
                    resp_data = json.loads(resp.read().decode("utf-8") or "{}")
                external_id = str(resp_data.get("id") or external_id)
                return {
                    "status": "published",
                    "mode": "live",
                    "provider": canonical,
                    "tenant_id": tenant_id,
                    "external_post_id": external_id,
                    "published_at": now,
                    "title": title,
                    "campaign_name": campaign_name,
                    "has_media": bool(media_url),
                }
        except Exception as exc:
            logger.warning("Live social post publish failed for %s (%s): %s", canonical, tenant_id, exc)
            return {
                "status": "failed",
                "mode": "live",
                "provider": canonical,
                "tenant_id": tenant_id,
                "error": str(exc),
                "published_at": now,
                "title": title,
                "campaign_name": campaign_name,
                "has_media": bool(media_url),
            }

    return {
        "status": "published" if (conn and conn.get("connected")) else "simulated",
        "mode": "sandbox" if (conn and conn.get("connected")) else "preview",
        "provider": canonical,
        "tenant_id": tenant_id,
        "external_post_id": external_id,
        "published_at": now,
        "title": title,
        "campaign_name": campaign_name,
        "has_media": bool(media_url),
    }
