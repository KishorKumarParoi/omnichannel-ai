"""
Built-In OmniVoice MCP Server & AI Account / Token / Owner-Phone Management Router.

Endpoints:
- GET/POST/DELETE /api/mcp/tokens         (SHA-256 hashed `ov_live_...` tokens)
- GET/POST/DELETE /api/mcp/ai-connections (Claude, Codex, Antigravity by email)
- GET/POST/DELETE /api/mcp/owner-phones   (Owner personal WhatsApp phones for Jarvis)
- POST /api/mcp/jarvis/query              (Direct Jarvis Personal Agent query)
- POST /api/mcp                           (JSON-RPC 2.0 MCP protocol endpoint)
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, Header, HTTPException, Query, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from backend.database import DBConnectionContext, init_db
from backend.routers.auth import resolve_authenticated_workspace_tenant
from core.mcp_tools import (
    MCP_TOOL_DEFINITIONS,
    execute_mcp_tool,
    list_mcp_resources,
    read_mcp_resource,
)
from core.personal_agent import handle_owner_jarvis_message
from core.shared_memory import normalize_phone_key, normalize_tenant_id, upsert_shared_memory

logger = logging.getLogger("OmniVoiceMCPServer")
router = APIRouter(prefix="/api/mcp", tags=["OmniVoice MCP Server & AI Connections"])


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _hash_mcp_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _mcp_base_url(request: Optional[Request] = None) -> str:
    configured = (os.getenv("OMNIVOICE_URL") or "").strip().rstrip("/")
    if configured:
        return f"{configured}/api/mcp"
    if request is not None:
        base = str(request.base_url).rstrip("/")
        if base:
            return f"{base}/api/mcp"
    return "https://omnivoice.chat/api/mcp"


def _slugify_tenant_dir(tenant_id: str) -> str:
    """Create a filesystem-safe slug for per-tenant agent isolation folders."""
    cleaned = re.sub(r"[^a-z0-9._-]+", "-", (tenant_id or "workspace").strip().lower()).strip("-.")
    return cleaned or "workspace"


def _resolve_tenant_display_name(tenant_id: str) -> str:
    """Resolve human-readable Business Name for a tenant without falling back to Demo/Sample copy."""
    clean_tenant = normalize_tenant_id(tenant_id)
    try:
        init_db()
        with DBConnectionContext() as db:
            db.execute("SELECT name FROM tenants WHERE id = ? LIMIT 1", (clean_tenant,))
            row = db.fetchone()
            if row and (row.get("name") or "").strip():
                return str(row["name"]).strip()
    except Exception:
        pass
    return clean_tenant


def _build_mcp_client_configs(
    endpoint_url: str,
    token_placeholder: str,
    tenant_id: str = "",
    business_name: str = "",
    owner_email: str = "",
) -> Dict[str, Any]:
    """Generate ready-to-copy, per-tenant isolated MCP configs for Claude, Codex, and Antigravity."""
    clean_tenant = normalize_tenant_id(tenant_id) if tenant_id else ""
    clean_business = (business_name or clean_tenant or "OmniVoice Business Workspace").strip()
    clean_email = (owner_email or "").strip().lower()
    slug = _slugify_tenant_dir(clean_tenant or clean_business)

    headers: Dict[str, str] = {"Authorization": f"Bearer {token_placeholder}"}
    if clean_tenant:
        headers["X-Workspace-ID"] = clean_tenant

    server_entry = {
        "url": endpoint_url,
        "transport": "streamable-http",
        "headers": headers,
    }
    antigravity_mcp = {
        "mcpServers": {
            "omnivoice": {
                "serverUrl": endpoint_url,
                "headers": headers,
            }
        }
    }
    claude_code_mcp = {
        "mcpServers": {
            "omnivoice": {
                "type": "http",
                "url": endpoint_url,
                "headers": headers,
            }
        }
    }
    remote_args = ["-y", "mcp-remote", endpoint_url, "--header", f"Authorization: Bearer {token_placeholder}"]
    if clean_tenant:
        remote_args.extend(["--header", f"X-Workspace-ID: {clean_tenant}"])
    claude_desktop_mcp = {
        "mcpServers": {
            "omnivoice": {
                "command": "npx",
                "args": remote_args,
            }
        }
    }

    http_headers_toml = (
        f'http_headers = {{ "X-Workspace-ID" = "{clean_tenant}" }}\n' if clean_tenant else ""
    )
    codex_config_toml = (
        f"[mcp_servers.omnivoice]\n"
        f'url = "{endpoint_url}"\n'
        f'bearer_token_env_var = "OMNIVOICE_MCP_TOKEN"\n'
        f"{http_headers_toml}"
    )

    workspace_header_flag = f' --header "X-Workspace-ID: {clean_tenant}"' if clean_tenant else ""
    claude_code_cli = (
        f"claude mcp add --transport http omnivoice {endpoint_url}"
        f' --header "Authorization: Bearer {token_placeholder}"'
        f"{workspace_header_flag}"
    )

    isolation_dirs = {
        "slug": slug,
        "claude_config_dir": f"~/.claude-owners/{slug}",
        "codex_home": f"~/.codex-owners/{slug}",
        "antigravity_workspace": f"~/omnivoice-owners/{slug}",
    }

    shell_isolation_env = "\n".join(
        [
            f'export OMNIVOICE_TENANT_ID="{clean_tenant or "<WORKSPACE_ID>"}"',
            f'export OMNIVOICE_OWNER_EMAIL="{clean_email or "<OWNER_EMAIL>"}"',
            f'export OMNIVOICE_MCP_TOKEN="{token_placeholder}"',
            f'export CLAUDE_CONFIG_DIR="$HOME/.claude-owners/{slug}"',
            f'export CODEX_HOME="$HOME/.codex-owners/{slug}"',
            f'export ANTIGRAVITY_OWNER_WORKSPACE="$HOME/omnivoice-owners/{slug}"',
        ]
    )

    owner_rules_md = "\n".join(
        [
            f"# Dedicated Business Owner Agent Rules — {clean_business}",
            "",
            f"- **Tenant Workspace:** `{clean_tenant or '<WORKSPACE_ID>'}` ({clean_business})",
            f"- **Authorized Owner:** `{clean_email or '<OWNER_EMAIL>'}`",
            "- **Primary Backend:** OmniVoice MCP Server (all reads/writes must scope strictly to this tenant).",
            "- **Shared Memory & Recall:** Read via `query_agent_brain` / `search_crm_customers` and persist updates with `write_shared_memory` / `write_crm_customer_insight` so Voice Agents, Claude, Codex, and Antigravity stay synchronized.",
            "- **Strict Isolation:** Never cross-query another tenant, never fall back to Sample Workspace data, and keep all telephony/voice infrastructure white-labelled as OmniVoice.",
        ]
    )

    antigravity_json_str = json.dumps(antigravity_mcp, indent=2)
    claude_json_str = json.dumps(claude_code_mcp, indent=2)
    claude_desktop_json_str = json.dumps(claude_desktop_mcp, indent=2)

    bootstrap_script_sh = "\n".join(
        [
            "#!/usr/bin/env bash",
            "set -euo pipefail",
            f'SLUG="{slug}"',
            f'OWNER_WS="$HOME/omnivoice-owners/{slug}"',
            f'export CLAUDE_CONFIG_DIR="$HOME/.claude-owners/{slug}"',
            f'export CODEX_HOME="$HOME/.codex-owners/{slug}"',
            f'export OMNIVOICE_MCP_TOKEN="{token_placeholder}"',
            'mkdir -p "$OWNER_WS/.agents/rules" "$CLAUDE_CONFIG_DIR" "$CODEX_HOME"',
            "",
            'cat > "$CODEX_HOME/config.toml" <<\'EOF_TOML\'',
            codex_config_toml.rstrip(),
            "EOF_TOML",
            "",
            'cat > "$OWNER_WS/.mcp.json" <<\'EOF_MCP\'',
            claude_json_str,
            "EOF_MCP",
            "",
            'cat > "$OWNER_WS/mcp_config.antigravity.json" <<\'EOF_AGY\'',
            antigravity_json_str,
            "EOF_AGY",
            "",
            'cat > "$OWNER_WS/.agents/rules/owner-workspace.md" <<\'EOF_RULE\'',
            owner_rules_md,
            "EOF_RULE",
            'cp "$OWNER_WS/.agents/rules/owner-workspace.md" "$OWNER_WS/AGENTS.md"',
            'cp "$OWNER_WS/.agents/rules/owner-workspace.md" "$OWNER_WS/CLAUDE.md"',
            f'echo "Dedicated OmniVoice owner workspace ready at $OWNER_WS (tenant={clean_tenant or slug})"',
        ]
    )

    return {
        "endpoint": endpoint_url,
        "tenant_id": clean_tenant,
        "business_name": clean_business,
        "owner_email": clean_email,
        "claude": {"mcpServers": {"omnivoice": server_entry}},
        "codex": {"mcpServers": {"omnivoice": server_entry}},
        "antigravity": antigravity_mcp,
        "antigravity_mcp_json": antigravity_json_str,
        "codex_config_toml": codex_config_toml,
        "claude_code_mcp_json": claude_json_str,
        "claude_code_cli": claude_code_cli,
        "claude_desktop_json": claude_desktop_json_str,
        "isolation_dirs": isolation_dirs,
        "shell_isolation_env": shell_isolation_env,
        "owner_rules_md": owner_rules_md,
        "bootstrap_script_sh": bootstrap_script_sh,
    }


def _resolve_management_tenant(
    explicit_tenant_id: Optional[str] = None,
    authorization: Optional[str] = None,
    x_workspace_id: Optional[str] = None,
    x_tenant_id: Optional[str] = None,
    query_tenant_id: Optional[str] = None,
) -> str:
    return normalize_tenant_id(
        resolve_authenticated_workspace_tenant(
            authorization=authorization,
            x_workspace_id=x_workspace_id,
            x_tenant_id=x_tenant_id,
            query_tenant_id=query_tenant_id,
            explicit_tenant_id=explicit_tenant_id,
            default_tenant="salon",
        )
    )


_DEFAULT_TOKEN_RPM = 60
_DEFAULT_TOKEN_DAILY = 5000
_TOKEN_RPM_WINDOWS: Dict[str, List[float]] = {}
_REVOKED_TOKEN_HASHES: set[str] = set()


def _clamp_int(val: Optional[int], lo: int, hi: int, fallback: int) -> int:
    if val is None:
        return fallback
    try:
        parsed = int(val)
    except (TypeError, ValueError):
        return fallback
    return max(lo, min(hi, parsed))


def _save_token_policy(
    tenant_id: str,
    token_id: str,
    rate_limit_rpm: int,
    rate_limit_daily: int,
    updated_by: str = "org_admin",
) -> Dict[str, Any]:
    policy = {
        "rate_limit_rpm": _clamp_int(rate_limit_rpm, 1, 10000, _DEFAULT_TOKEN_RPM),
        "rate_limit_daily": _clamp_int(rate_limit_daily, 10, 5_000_000, _DEFAULT_TOKEN_DAILY),
        "updated_at": _now_iso(),
    }
    upsert_shared_memory(
        tenant_id=tenant_id,
        scope="mcp_token_policy",
        entity_key=f"tok:{token_id}",
        content=json.dumps(policy),
        updated_by_agent=updated_by[:120],
        dedupe_by_entity=True,
    )
    return policy


def _load_token_policies_map(db: Any, tenant_id: str) -> Dict[str, Dict[str, Any]]:
    db.execute(
        """
        SELECT entity_key, content
        FROM tenant_shared_memory
        WHERE tenant_id = ? AND scope = 'mcp_token_policy'
        """,
        (tenant_id,),
    )
    out: Dict[str, Dict[str, Any]] = {}
    for row in db.fetchall():
        ekey = str(row.get("entity_key") or "").strip()
        if not ekey.startswith("tok:"):
            continue
        tok_id = ekey[len("tok:") :]
        try:
            parsed = json.loads(str(row.get("content") or "{}"))
            if isinstance(parsed, dict):
                out[tok_id] = {
                    "rate_limit_rpm": _clamp_int(parsed.get("rate_limit_rpm"), 1, 10000, _DEFAULT_TOKEN_RPM),
                    "rate_limit_daily": _clamp_int(parsed.get("rate_limit_daily"), 10, 5_000_000, _DEFAULT_TOKEN_DAILY),
                }
        except Exception:
            continue
    return out


def _load_token_daily_usage_map(db: Any, tenant_id: str, today_str: Optional[str] = None) -> Dict[str, int]:
    day = today_str or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    suffix = f":{day}"
    db.execute(
        """
        SELECT entity_key, content
        FROM tenant_shared_memory
        WHERE tenant_id = ? AND scope = 'mcp_token_usage'
        """,
        (tenant_id,),
    )
    out: Dict[str, int] = {}
    for row in db.fetchall():
        ekey = str(row.get("entity_key") or "").strip()
        if not ekey.startswith("tok_day:") or not ekey.endswith(suffix):
            continue
        tok_id = ekey[len("tok_day:") : -len(suffix)]
        try:
            parsed = json.loads(str(row.get("content") or "{}"))
            if isinstance(parsed, dict):
                out[tok_id] = max(0, int(parsed.get("count", 0)))
        except Exception:
            continue
    return out


def _enforce_token_rate_limit(
    tenant_id: str,
    token_id: str,
    rate_limit_rpm: int,
    rate_limit_daily: int,
) -> Dict[str, int]:
    now_mono = time.time()
    cutoff = now_mono - 60.0
    hits = [ts for ts in _TOKEN_RPM_WINDOWS.get(token_id, []) if ts >= cutoff]
    if len(hits) >= rate_limit_rpm:
        retry_after = max(1, int(60 - (now_mono - hits[0])))
        _TOKEN_RPM_WINDOWS[token_id] = hits
        raise HTTPException(
            status_code=429,
            detail=f"Organization API key rate limit exceeded ({rate_limit_rpm} req/min). Retry in {retry_after}s.",
            headers={
                "Retry-After": str(retry_after),
                "X-RateLimit-Limit": str(rate_limit_rpm),
                "X-RateLimit-Remaining": "0",
            },
        )

    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    ekey = f"tok_day:{token_id}:{day}"
    current_daily = 0
    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT content FROM tenant_shared_memory
            WHERE tenant_id = ? AND scope = 'mcp_token_usage' AND entity_key = ?
            LIMIT 1
            """,
            (tenant_id, ekey),
        )
        row = db.fetchone()
        if row:
            try:
                parsed = json.loads(str(row.get("content") or "{}"))
                if isinstance(parsed, dict):
                    current_daily = max(0, int(parsed.get("count", 0)))
            except Exception:
                current_daily = 0

    if current_daily >= rate_limit_daily:
        raise HTTPException(
            status_code=429,
            detail=f"Organization API key daily quota exceeded ({rate_limit_daily} req/day).",
            headers={
                "Retry-After": "3600",
                "X-RateLimit-Limit": str(rate_limit_daily),
                "X-RateLimit-Remaining": "0",
            },
        )

    hits.append(now_mono)
    _TOKEN_RPM_WINDOWS[token_id] = hits
    new_daily = current_daily + 1
    try:
        upsert_shared_memory(
            tenant_id=tenant_id,
            scope="mcp_token_usage",
            entity_key=ekey,
            content=json.dumps({"count": new_daily, "date": day, "updated_at": _now_iso()}),
            updated_by_agent="token_rate_limiter",
            dedupe_by_entity=True,
        )
    except Exception:
        pass

    return {
        "rate_limit_rpm": rate_limit_rpm,
        "rpm_remaining": max(0, rate_limit_rpm - len(hits)),
        "rate_limit_daily": rate_limit_daily,
        "daily_used": new_daily,
        "daily_remaining": max(0, rate_limit_daily - new_daily),
    }


def _issue_mcp_token_record(
    tenant_id: str,
    label: str = "Workspace MCP Token",
    scopes: Optional[List[str]] = None,
    rate_limit_rpm: int = _DEFAULT_TOKEN_RPM,
    rate_limit_daily: int = _DEFAULT_TOKEN_DAILY,
) -> Dict[str, Any]:
    clean_tenant = normalize_tenant_id(tenant_id)
    clean_label = (label or "Workspace MCP Token").strip()[:120]
    clean_scopes = [s.strip() for s in (scopes or ["*"]) if s and s.strip()] or ["*"]
    rpm = _clamp_int(rate_limit_rpm, 1, 10000, _DEFAULT_TOKEN_RPM)
    daily = _clamp_int(rate_limit_daily, 10, 5_000_000, _DEFAULT_TOKEN_DAILY)

    plaintext_token = f"ov_live_{secrets.token_hex(20)}"
    token_prefix = plaintext_token[:15]
    token_hash = _hash_mcp_token(plaintext_token)
    token_id = f"mcp_tok_{uuid.uuid4().hex[:14]}"
    now = _now_iso()

    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """
            INSERT INTO tenant_mcp_tokens (
                id, tenant_id, label, token_prefix, token_hash, scopes_json,
                last_used_at, revoked_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, '', '', ?)
            """,
            (
                token_id,
                clean_tenant,
                clean_label,
                token_prefix,
                token_hash,
                json.dumps(clean_scopes),
                now,
            ),
        )
    _save_token_policy(clean_tenant, token_id, rpm, daily, updated_by="token_issue")

    return {
        "record": {
            "id": token_id,
            "tenant_id": clean_tenant,
            "label": clean_label,
            "token_prefix": token_prefix,
            "scopes": clean_scopes,
            "rate_limit_rpm": rpm,
            "rate_limit_daily": daily,
            "requests_used_today": 0,
            "requests_remaining_today": daily,
            "rpm_used_current": 0,
            "last_used_at": "",
            "revoked_at": "",
            "active": True,
            "created_at": now,
        },
        "plaintext_token": plaintext_token,
    }


def _authenticate_bearer_mcp_token(authorization: Optional[str]) -> Dict[str, Any]:
    """Authenticate `Authorization: Bearer ov_live_...`, enforce instant revocation & rate limits."""
    scheme, _, raw_token = (authorization or "").strip().partition(" ")
    token = raw_token.strip()
    if scheme.lower() != "bearer" or not token or not token.startswith("ov_live_"):
        raise HTTPException(
            status_code=401,
            detail="Missing or invalid OmniVoice MCP Bearer token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token_hash = _hash_mcp_token(token)
    if token_hash in _REVOKED_TOKEN_HASHES:
        raise HTTPException(
            status_code=401,
            detail="Invalid or revoked OmniVoice MCP token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT id, tenant_id, label, scopes_json, revoked_at
            FROM tenant_mcp_tokens
            WHERE token_hash = ?
            LIMIT 1
            """,
            (token_hash,),
        )
        row = db.fetchone()
        if not row or (row.get("revoked_at") or "").strip():
            _REVOKED_TOKEN_HASHES.add(token_hash)
            raise HTTPException(
                status_code=401,
                detail="Invalid or revoked OmniVoice MCP token",
                headers={"WWW-Authenticate": "Bearer"},
            )

        clean_tenant = normalize_tenant_id(row["tenant_id"])
        policy = _load_token_policies_map(db, clean_tenant).get(row["id"], {})
        rpm = int(policy.get("rate_limit_rpm", _DEFAULT_TOKEN_RPM))
        daily = int(policy.get("rate_limit_daily", _DEFAULT_TOKEN_DAILY))
        now = _now_iso()
        db.execute(
            "UPDATE tenant_mcp_tokens SET last_used_at = ? WHERE id = ?",
            (now, row["id"]),
        )

    rate_info = _enforce_token_rate_limit(clean_tenant, row["id"], rpm, daily)

    try:
        scopes = json.loads(row.get("scopes_json") or '["*"]')
    except Exception:
        scopes = ["*"]
    if not isinstance(scopes, list):
        scopes = ["*"]

    return {
        "token_id": row["id"],
        "tenant_id": clean_tenant,
        "label": row.get("label", ""),
        "scopes": scopes,
        "rate_limit": rate_info,
    }


# --- Pydantic Payloads ---


class CreateMcpTokenRequest(BaseModel):
    tenant_id: Optional[str] = None
    label: Optional[str] = "Claude / Codex MCP Token"
    name: Optional[str] = None
    scopes: Optional[List[str]] = Field(default_factory=lambda: ["*"])
    rate_limit_rpm: int = _DEFAULT_TOKEN_RPM
    rate_limit_daily: int = _DEFAULT_TOKEN_DAILY


class UpdateMcpTokenPolicyRequest(BaseModel):
    tenant_id: Optional[str] = None
    scopes: Optional[List[str]] = None
    rate_limit_rpm: Optional[int] = None
    rate_limit_daily: Optional[int] = None


_PROVIDER_DEFAULT_MODELS: Dict[str, str] = {
    "claude": "claude-sonnet-4-5",
    "codex": "gpt-5.3-codex",
    "antigravity": "gemini-2.5-pro",
    "gemini": "gemini-2.5-pro",
}
_DEFAULT_PROVIDER_AUTH_MODES: Dict[str, str] = {
    "claude": "mcp_bridge",
    "codex": "mcp_bridge",
    "antigravity": "mcp_bridge",
    "gemini": "mcp_bridge",
}
_ALLOWED_AUTH_MODES = {"api_key", "mcp_bridge", "hybrid"}
_DEFAULT_DAILY_REQUEST_LIMIT = 1000
_DEFAULT_SHARED_MEMORY_LIMIT = 500


def _mask_api_key(raw_key: str) -> str:
    clean = (raw_key or "").strip()
    if not clean:
        return ""
    if len(clean) <= 10:
        return f"{clean[:3]}...{clean[-2:]}" if len(clean) > 4 else "****"
    return f"{clean[:7]}...{clean[-4:]}"


def _seal_secret(raw_key: str) -> str:
    clean = (raw_key or "").strip()
    if not clean:
        return ""
    seed = (
        os.getenv("OMNIVOICE_SECRET_KEY")
        or os.getenv("JWT_SECRET")
        or "omnivoice-ai-conn-seal-v1"
    ).encode("utf-8")
    raw_bytes = clean.encode("utf-8")
    stream = bytearray()
    counter = 0
    while len(stream) < len(raw_bytes):
        digest = hmac.new(seed, counter.to_bytes(4, "big"), hashlib.sha256).digest()
        stream.extend(digest)
        counter += 1
    cipher = bytes(b ^ s for b, s in zip(raw_bytes, stream[: len(raw_bytes)]))
    return "enc_v1_" + base64.urlsafe_b64encode(cipher).decode("ascii")


def _unseal_secret(sealed: str) -> str:
    clean = (sealed or "").strip()
    if not clean.startswith("enc_v1_"):
        return ""
    try:
        cipher = base64.urlsafe_b64decode(clean[len("enc_v1_") :].encode("ascii"))
    except Exception:
        return ""
    seed = (
        os.getenv("OMNIVOICE_SECRET_KEY")
        or os.getenv("JWT_SECRET")
        or "omnivoice-ai-conn-seal-v1"
    ).encode("utf-8")
    stream = bytearray()
    counter = 0
    while len(stream) < len(cipher):
        digest = hmac.new(seed, counter.to_bytes(4, "big"), hashlib.sha256).digest()
        stream.extend(digest)
        counter += 1
    try:
        return bytes(b ^ s for b, s in zip(cipher, stream[: len(cipher)])).decode("utf-8")
    except Exception:
        return ""


def _clamp_daily_limit(raw_limit: Optional[int], fallback: int = _DEFAULT_DAILY_REQUEST_LIMIT) -> int:
    if raw_limit is None:
        return fallback
    try:
        val = int(raw_limit)
    except (TypeError, ValueError):
        return fallback
    return max(10, min(1_000_000, val))


def _parse_optional_int_header(headers: Any, *names: str) -> Optional[int]:
    for name in names:
        val = headers.get(name)
        if val is None or str(val).strip() == "":
            continue
        try:
            return int(float(str(val).strip()))
        except ValueError:
            continue
    return None


def _parse_optional_str_header(headers: Any, *names: str) -> str:
    for name in names:
        val = headers.get(name)
        if val is not None and str(val).strip():
            return str(val).strip()
    return ""


def _extract_upstream_rate_limits(provider: str, headers: Any) -> Dict[str, Any]:
    if provider == "claude":
        return {
            "requests_limit": _parse_optional_int_header(headers, "anthropic-ratelimit-requests-limit"),
            "requests_remaining": _parse_optional_int_header(
                headers, "anthropic-ratelimit-requests-remaining"
            ),
            "tokens_limit": _parse_optional_int_header(headers, "anthropic-ratelimit-tokens-limit"),
            "tokens_remaining": _parse_optional_int_header(
                headers, "anthropic-ratelimit-tokens-remaining"
            ),
            "reset_at": _parse_optional_str_header(
                headers,
                "anthropic-ratelimit-requests-reset",
                "anthropic-ratelimit-tokens-reset",
            ),
        }
    return {
        "requests_limit": _parse_optional_int_header(headers, "x-ratelimit-limit-requests"),
        "requests_remaining": _parse_optional_int_header(
            headers, "x-ratelimit-remaining-requests"
        ),
        "tokens_limit": _parse_optional_int_header(headers, "x-ratelimit-limit-tokens"),
        "tokens_remaining": _parse_optional_int_header(
            headers, "x-ratelimit-remaining-tokens"
        ),
        "reset_at": _parse_optional_str_header(
            headers, "x-ratelimit-reset-requests", "x-ratelimit-reset-tokens"
        ),
    }


def _validate_base_url(base_url: Optional[str]) -> str:
    clean = (base_url or "").strip().rstrip("/")
    if not clean:
        return ""
    if not clean.startswith("https://") or any(ch.isspace() for ch in clean):
        raise HTTPException(status_code=400, detail="Custom base_url must start with https://")
    return clean


def _normalize_auth_mode(provider: str, auth_mode: Optional[str], has_api_key: bool) -> str:
    clean = (auth_mode or "").strip().lower()
    if clean:
        if clean not in _ALLOWED_AUTH_MODES:
            raise HTTPException(
                status_code=400,
                detail="Unsupported auth_mode. Choose api_key, mcp_bridge, or hybrid.",
            )
        return clean
    if has_api_key:
        return "hybrid"
    return _DEFAULT_PROVIDER_AUTH_MODES.get(provider, "mcp_bridge")


def _verify_upstream_provider_api(
    provider: str,
    api_key: str,
    base_url: str = "",
) -> Dict[str, Any]:
    clean_key = (api_key or "").strip()
    if not clean_key:
        return {"verified": False, "error": "Missing API key for upstream verification."}

    clean_base = _validate_base_url(base_url)
    started = time.perf_counter()
    try:
        if provider == "claude":
            url = f"{clean_base or 'https://api.anthropic.com'}/v1/models"
            headers = {
                "x-api-key": clean_key,
                "anthropic-version": "2023-06-01",
            }
        elif provider == "codex":
            url = f"{clean_base or 'https://api.openai.com'}/v1/models"
            headers = {"Authorization": f"Bearer {clean_key}"}
        else:
            url = f"{clean_base or 'https://generativelanguage.googleapis.com'}/v1beta/models"
            headers = {"x-goog-api-key": clean_key}

        with httpx.Client(timeout=8.0) as client:
            resp = client.get(url, headers=headers)
        latency_ms = max(1, int((time.perf_counter() - started) * 1000))
        if resp.status_code != 200:
            detail_msg = ""
            try:
                err_json = resp.json()
                if isinstance(err_json, dict):
                    err_obj = err_json.get("error")
                    if isinstance(err_obj, dict):
                        detail_msg = str(err_obj.get("message") or "").strip()
                    elif err_json.get("message"):
                        detail_msg = str(err_json.get("message") or "").strip()
            except Exception:
                detail_msg = ""
            return {
                "verified": False,
                "http_status": resp.status_code,
                "latency_ms": latency_ms,
                "error": detail_msg or f"Upstream returned HTTP {resp.status_code}",
            }

        models: List[str] = []
        try:
            body = resp.json()
            if isinstance(body, dict):
                raw_items = body.get("data") if isinstance(body.get("data"), list) else body.get("models")
                if isinstance(raw_items, list):
                    for item in raw_items:
                        if isinstance(item, dict):
                            mid = str(item.get("id") or item.get("name") or "").strip()
                            if mid.startswith("models/"):
                                mid = mid[len("models/") :]
                            if mid:
                                models.append(mid)
                        if len(models) >= 12:
                            break
        except Exception:
            pass

        return {
            "verified": True,
            "http_status": 200,
            "latency_ms": latency_ms,
            "models": models,
            "models_count": len(models),
            "rate_limits": _extract_upstream_rate_limits(provider, resp.headers),
            "verified_at": _now_iso(),
        }
    except Exception as exc:
        latency_ms = max(1, int((time.perf_counter() - started) * 1000))
        return {
            "verified": False,
            "http_status": 0,
            "latency_ms": latency_ms,
            "error": str(exc)[:180],
        }


def _load_connection_settings_map(db: Any, tenant_id: str) -> Dict[str, Dict[str, Any]]:
    db.execute(
        """
        SELECT entity_key, content, updated_at
        FROM tenant_shared_memory
        WHERE tenant_id = ? AND scope = 'ai_connection_settings'
        ORDER BY updated_at DESC
        """,
        (tenant_id,),
    )
    out: Dict[str, Dict[str, Any]] = {}
    for row in db.fetchall():
        ekey = str(row.get("entity_key") or "").strip()
        if not ekey.startswith("conn:") or ekey in out:
            continue
        conn_id = ekey[len("conn:") :]
        try:
            parsed = json.loads(str(row.get("content") or "{}"))
            if isinstance(parsed, dict):
                if row.get("updated_at") and not parsed.get("updated_at"):
                    parsed["updated_at"] = row["updated_at"]
                out[conn_id] = parsed
        except Exception:
            continue
    return out


def _utc_today_str() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _next_utc_midnight_iso() -> str:
    now = datetime.now(timezone.utc)
    tomorrow = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return tomorrow.isoformat()


def _load_daily_usage_map(db: Any, tenant_id: str, today_str: Optional[str] = None) -> Dict[str, int]:
    day = today_str or _utc_today_str()
    suffix = f":{day}"
    db.execute(
        """
        SELECT entity_key, content
        FROM tenant_shared_memory
        WHERE tenant_id = ? AND scope = 'ai_usage_daily'
        """,
        (tenant_id,),
    )
    usage: Dict[str, int] = {}
    for row in db.fetchall():
        ekey = str(row.get("entity_key") or "").strip()
        if not ekey.startswith("usage:") or not ekey.endswith(suffix):
            continue
        conn_id = ekey[len("usage:") : -len(suffix)]
        try:
            parsed = json.loads(str(row.get("content") or "{}"))
            if isinstance(parsed, dict):
                usage[conn_id] = int(parsed.get("count", 0))
        except Exception:
            continue
    return usage


def _increment_connection_usage(tenant_id: str, connection_id: str, delta: int = 1) -> int:
    clean_conn_id = (connection_id or "").strip()
    if not clean_conn_id:
        return 0
    day = _utc_today_str()
    ekey = f"usage:{clean_conn_id}:{day}"
    current = 0
    try:
        init_db()
        with DBConnectionContext() as db:
            db.execute(
                """
                SELECT content FROM tenant_shared_memory
                WHERE tenant_id = ? AND scope = 'ai_usage_daily' AND entity_key = ?
                LIMIT 1
                """,
                (tenant_id, ekey),
            )
            row = db.fetchone()
            if row:
                parsed = json.loads(str(row.get("content") or "{}"))
                if isinstance(parsed, dict):
                    current = int(parsed.get("count", 0))
        new_count = max(0, current + delta)
        upsert_shared_memory(
            tenant_id=tenant_id,
            scope="ai_usage_daily",
            entity_key=ekey,
            content=json.dumps({"count": new_count, "date": day, "updated_at": _now_iso()}),
            updated_by_agent="usage_tracker",
            dedupe_by_entity=True,
        )
        return new_count
    except Exception:
        return current


def _build_connection_usage(
    used_today: int,
    raw_settings: Optional[Dict[str, Any]],
    shared_memory_used: int,
) -> Dict[str, Any]:
    data = raw_settings if isinstance(raw_settings, dict) else {}
    daily_limit = _clamp_daily_limit(data.get("daily_request_limit"), _DEFAULT_DAILY_REQUEST_LIMIT)
    safe_used = max(0, int(used_today))
    daily_remaining = max(0, daily_limit - safe_used)
    daily_pct = round(min(100.0, (safe_used / daily_limit) * 100.0), 1) if daily_limit > 0 else 0.0

    mem_limit = _DEFAULT_SHARED_MEMORY_LIMIT
    safe_mem_used = max(0, int(shared_memory_used))
    mem_remaining = max(0, mem_limit - safe_mem_used)

    rate_limits = data.get("upstream_rate_limits")
    rl = rate_limits if isinstance(rate_limits, dict) else {}
    raw_models = data.get("available_models")
    models_count = (
        int(data.get("models_accessible_count"))
        if data.get("models_accessible_count") is not None
        else (len(raw_models) if isinstance(raw_models, list) else 0)
    )
    return {
        "daily_requests_used": safe_used,
        "daily_requests_limit": daily_limit,
        "daily_requests_remaining": daily_remaining,
        "daily_percent_used": daily_pct,
        "resets_at": _next_utc_midnight_iso(),
        "shared_memory_used": safe_mem_used,
        "shared_memory_limit": mem_limit,
        "shared_memory_remaining": mem_remaining,
        "upstream_requests_limit": rl.get("requests_limit"),
        "upstream_requests_remaining": rl.get("requests_remaining"),
        "upstream_tokens_limit": rl.get("tokens_limit"),
        "upstream_tokens_remaining": rl.get("tokens_remaining"),
        "upstream_reset_at": str(rl.get("reset_at") or ""),
        "models_accessible_count": models_count,
    }


def _public_connection_settings(
    raw: Optional[Dict[str, Any]],
    provider: str,
    scopes: List[str],
    memory_sync_enabled: bool,
) -> Dict[str, Any]:
    data = raw if isinstance(raw, dict) else {}
    has_key = bool(data.get("api_key_sealed") or data.get("has_api_key"))
    auth_mode = str(data.get("auth_mode") or _DEFAULT_PROVIDER_AUTH_MODES.get(provider, "mcp_bridge"))
    model = str(data.get("model") or _PROVIDER_DEFAULT_MODELS.get(provider, "claude-sonnet-4-5"))
    raw_models = data.get("available_models")
    available_models = [str(m) for m in raw_models if m] if isinstance(raw_models, list) else []
    daily_limit = _clamp_daily_limit(data.get("daily_request_limit"), _DEFAULT_DAILY_REQUEST_LIMIT)
    return {
        "auth_mode": auth_mode,
        "model": model,
        "base_url": str(data.get("base_url") or ""),
        "has_api_key": has_key,
        "api_key_masked": str(data.get("api_key_masked") or ""),
        "upstream_verified": bool(data.get("upstream_verified", False)),
        "upstream_verified_at": str(data.get("upstream_verified_at") or ""),
        "upstream_latency_ms": data.get("upstream_latency_ms"),
        "available_models": available_models,
        "allow_tool_execution": bool(data.get("allow_tool_execution", True)),
        "daily_request_limit": daily_limit,
        "memory_sync_enabled": memory_sync_enabled,
        "scopes": list(scopes),
        "updated_at": str(data.get("updated_at") or ""),
    }


def _save_connection_settings(
    tenant_id: str,
    connection_id: str,
    settings_payload: Dict[str, Any],
    updated_by: str,
) -> None:
    upsert_shared_memory(
        tenant_id=tenant_id,
        scope="ai_connection_settings",
        entity_key=f"conn:{connection_id}",
        content=json.dumps(settings_payload),
        updated_by_agent=updated_by[:120],
        dedupe_by_entity=True,
    )


class CreateAiConnectionRequest(BaseModel):
    tenant_id: Optional[str] = None
    provider: str
    account_email: Optional[str] = None
    email: Optional[str] = None
    mcp_token_id: Optional[str] = None
    memory_sync_enabled: bool = True
    auto_issue_token: bool = True
    auth_mode: Optional[str] = None
    api_key: Optional[str] = None
    model: Optional[str] = None
    base_url: Optional[str] = None
    allow_tool_execution: bool = True
    daily_request_limit: Optional[int] = None
    scopes: Optional[List[str]] = None
    verify_upstream: bool = True


class UpdateAiConnectionSettingsRequest(BaseModel):
    tenant_id: Optional[str] = None
    account_email: Optional[str] = None
    auth_mode: Optional[str] = None
    api_key: Optional[str] = None
    clear_api_key: bool = False
    model: Optional[str] = None
    base_url: Optional[str] = None
    memory_sync_enabled: Optional[bool] = None
    allow_tool_execution: Optional[bool] = None
    daily_request_limit: Optional[int] = None
    scopes: Optional[List[str]] = None
    verify_upstream: bool = True


class CreateOwnerPhoneRequest(BaseModel):
    tenant_id: Optional[str] = None
    owner_phone_e164: Optional[str] = None
    phone: Optional[str] = None
    phone_number: Optional[str] = None
    owner_name: Optional[str] = "Workspace Owner"
    name: Optional[str] = None
    personal_agent_provider: Optional[str] = "claude"
    active: bool = True


class JarvisQueryRequest(BaseModel):
    tenant_id: Optional[str] = None
    query: Optional[str] = None
    text: Optional[str] = None
    message: Optional[str] = None
    from_phone: Optional[str] = ""


class DedicatedAgentKitProvisionRequest(BaseModel):
    tenant_id: Optional[str] = None
    owner_email: Optional[str] = None
    business_name: Optional[str] = None
    providers: List[str] = Field(default_factory=lambda: ["claude", "codex", "antigravity"])
    scopes: List[str] = Field(
        default_factory=lambda: ["mcp:read", "mcp:write", "crm:write", "messaging:send"]
    )
    label: Optional[str] = None


# --- 1. MCP Token Management (/api/mcp/tokens) ---


@router.get("/tokens")
def list_tenant_mcp_tokens(
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT id, tenant_id, label, token_prefix, scopes_json, last_used_at, revoked_at, created_at
            FROM tenant_mcp_tokens
            WHERE tenant_id = ?
            ORDER BY created_at DESC
            """,
            (resolved_tenant,),
        )
        rows = db.fetchall()
        policies = _load_token_policies_map(db, resolved_tenant)
        usage_map = _load_token_daily_usage_map(db, resolved_tenant)

    now_mono = time.time()
    cutoff = now_mono - 60.0
    tokens = []
    for r in rows:
        try:
            scopes = json.loads(r.get("scopes_json") or '["*"]')
        except Exception:
            scopes = ["*"]
        revoked = (r.get("revoked_at") or "").strip()
        tok_id = r["id"]
        pol = policies.get(tok_id, {})
        rpm = int(pol.get("rate_limit_rpm", _DEFAULT_TOKEN_RPM))
        daily = int(pol.get("rate_limit_daily", _DEFAULT_TOKEN_DAILY))
        used_today = int(usage_map.get(tok_id, 0))
        rpm_used = len([ts for ts in _TOKEN_RPM_WINDOWS.get(tok_id, []) if ts >= cutoff])
        tokens.append(
            {
                "id": tok_id,
                "tenant_id": r["tenant_id"],
                "label": r.get("label", ""),
                "token_prefix": r.get("token_prefix", ""),
                "scopes": scopes if isinstance(scopes, list) else ["*"],
                "rate_limit_rpm": rpm,
                "rate_limit_daily": daily,
                "requests_used_today": used_today,
                "requests_remaining_today": max(0, daily - used_today),
                "rpm_used_current": rpm_used,
                "last_used_at": r.get("last_used_at") or "",
                "revoked_at": revoked,
                "active": not bool(revoked),
                "created_at": r.get("created_at", ""),
            }
        )

    endpoint_url = _mcp_base_url(request)
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "tokens": tokens,
        "count": len(tokens),
        "mcp_endpoint": endpoint_url,
        "mcp_config_template": _build_mcp_client_configs(
            endpoint_url,
            "<YOUR_OV_LIVE_TOKEN>",
            tenant_id=resolved_tenant,
        ),
    }


@router.post("/tokens", status_code=201)
def create_tenant_mcp_token(
    payload: CreateMcpTokenRequest,
    request: Request,
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_management_tenant(
        explicit_tenant_id=payload.tenant_id,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
    )
    chosen_label = (payload.name or payload.label or "Workspace MCP Token").strip()
    issued = _issue_mcp_token_record(
        tenant_id=resolved_tenant,
        label=chosen_label,
        scopes=payload.scopes,
        rate_limit_rpm=payload.rate_limit_rpm,
        rate_limit_daily=payload.rate_limit_daily,
    )
    endpoint_url = _mcp_base_url(request)
    plaintext = issued["plaintext_token"]

    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "token": issued["record"],
        "plaintext_token": plaintext,
        "mcp_endpoint": endpoint_url,
        "mcp_config": _build_mcp_client_configs(
            endpoint_url,
            plaintext,
            tenant_id=resolved_tenant,
        ),
        "message": "Save this token now — for security, OmniVoice stores only its SHA-256 hash and will not show it again.",
    }


@router.post("/tokens/verify")
def verify_bearer_mcp_token(
    authorization: Optional[str] = Header(default=None),
):
    """Validate an organization API / MCP token and return active scopes and live rate-limit status."""
    ctx = _authenticate_bearer_mcp_token(authorization)
    return {
        "status": "valid",
        "tenant_id": ctx["tenant_id"],
        "token_id": ctx["token_id"],
        "label": ctx["label"],
        "scopes": ctx["scopes"],
        "rate_limit": ctx.get("rate_limit", {}),
    }


@router.post("/tokens/revoke-all")
def revoke_all_tenant_mcp_tokens(
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """Emergency kill-switch: immediately revoke every active token for the organization."""
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    now = _now_iso()
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT id, token_hash FROM tenant_mcp_tokens WHERE tenant_id = ? AND (revoked_at = '' OR revoked_at IS NULL)",
            (resolved_tenant,),
        )
        active_rows = db.fetchall()
        db.execute(
            "UPDATE tenant_mcp_tokens SET revoked_at = ? WHERE tenant_id = ? AND (revoked_at = '' OR revoked_at IS NULL)",
            (now, resolved_tenant),
        )
        revoked_count = db.rowcount

    for row in active_rows:
        tok_hash = str(row.get("token_hash") or "").strip()
        if tok_hash:
            _REVOKED_TOKEN_HASHES.add(tok_hash)
        _TOKEN_RPM_WINDOWS.pop(str(row.get("id") or ""), None)

    _record_mcp_realtime_event(
        resolved_tenant,
        {"token_id": "all", "label": "Org Admin"},
        method="tokens.revoke_all",
        tool_name=str(revoked_count),
    )
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "revoked_count": revoked_count,
        "revoked_at": now,
    }


@router.patch("/tokens/{token_id}")
def update_tenant_mcp_token_policy(
    token_id: str,
    payload: UpdateMcpTokenPolicyRequest,
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """Update scoped access and per-minute/daily rate limits for an active token."""
    resolved_tenant = _resolve_management_tenant(
        explicit_tenant_id=payload.tenant_id,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
    )
    clean_id = token_id.strip()
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT id, scopes_json, revoked_at FROM tenant_mcp_tokens WHERE id = ? AND tenant_id = ? LIMIT 1",
            (clean_id, resolved_tenant),
        )
        row = db.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="MCP token not found")
        if (row.get("revoked_at") or "").strip():
            raise HTTPException(status_code=409, detail="Cannot edit a revoked token")
        existing_pol = _load_token_policies_map(db, resolved_tenant).get(clean_id, {})

        scopes = _parse_scopes_json(row.get("scopes_json"))
        if payload.scopes is not None:
            scopes = [s.strip() for s in payload.scopes if s and s.strip()] or ["*"]
            db.execute(
                "UPDATE tenant_mcp_tokens SET scopes_json = ? WHERE id = ? AND tenant_id = ?",
                (json.dumps(scopes), clean_id, resolved_tenant),
            )

    new_rpm = _clamp_int(
        payload.rate_limit_rpm,
        1,
        10000,
        int(existing_pol.get("rate_limit_rpm", _DEFAULT_TOKEN_RPM)),
    )
    new_daily = _clamp_int(
        payload.rate_limit_daily,
        10,
        5_000_000,
        int(existing_pol.get("rate_limit_daily", _DEFAULT_TOKEN_DAILY)),
    )
    _save_token_policy(resolved_tenant, clean_id, new_rpm, new_daily)
    _record_mcp_realtime_event(
        resolved_tenant,
        {"token_id": clean_id, "label": "Org Admin"},
        method="tokens.update_policy",
        tool_name=f"{new_rpm}rpm/{new_daily}day",
    )
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "token_id": clean_id,
        "scopes": scopes,
        "rate_limit_rpm": new_rpm,
        "rate_limit_daily": new_daily,
    }


@router.delete("/tokens/{token_id}")
def revoke_tenant_mcp_token(
    token_id: str,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    clean_id = token_id.strip()
    now = _now_iso()
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT token_hash FROM tenant_mcp_tokens WHERE id = ? AND tenant_id = ? LIMIT 1",
            (clean_id, resolved_tenant),
        )
        found = db.fetchone()
        db.execute(
            "UPDATE tenant_mcp_tokens SET revoked_at = ? WHERE id = ? AND tenant_id = ?",
            (now, clean_id, resolved_tenant),
        )
        updated = db.rowcount > 0

    if not updated:
        raise HTTPException(status_code=404, detail="MCP token not found")
    if found and found.get("token_hash"):
        _REVOKED_TOKEN_HASHES.add(str(found["token_hash"]))
    _TOKEN_RPM_WINDOWS.pop(clean_id, None)
    _record_mcp_realtime_event(
        resolved_tenant,
        {"token_id": clean_id, "label": "Org Admin"},
        method="tokens.revoke",
        tool_name=clean_id,
    )
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "revoked_id": clean_id,
        "revoked_at": now,
    }


# --- 2. AI Account Connections (/api/mcp/ai-connections) ---


def _normalize_ai_provider(raw_provider: str) -> str:
    p = (raw_provider or "").strip().lower()
    if "claude" in p or "anthropic" in p:
        return "claude"
    if "codex" in p or "openai" in p or "gpt" in p:
        return "codex"
    if "gemini" in p or "google" in p:
        return "gemini"
    if "antigravity" in p:
        return "antigravity"
    raise HTTPException(
        status_code=400,
        detail="Unsupported AI provider. Supported providers: claude, codex, antigravity, gemini.",
    )


def _parse_scopes_json(raw_scopes: Any) -> List[str]:
    try:
        parsed = json.loads(raw_scopes or '["*"]')
    except Exception:
        parsed = ["*"]
    return parsed if isinstance(parsed, list) else ["*"]


def _format_recent_mcp_event(row: Dict[str, Any]) -> Dict[str, Any]:
    raw_content = str(row.get("content") or "")
    scope = str(row.get("scope") or "general")
    summary = raw_content
    event_type = scope
    tool_name = ""
    latency_ms: Optional[int] = None
    if scope == "mcp_realtime":
        try:
            meta = json.loads(raw_content)
            if isinstance(meta, dict):
                method = str(meta.get("method") or "").strip()
                tool_name = str(meta.get("tool_name") or "").strip()
                if meta.get("latency_ms") is not None:
                    latency_ms = int(meta["latency_ms"])
                if tool_name:
                    event_type = "mcp_tool_call"
                    summary = f"MCP tool executed: {tool_name}"
                elif method:
                    event_type = "mcp_rpc"
                    summary = f"MCP handshake/method: {method}"
                elif meta.get("verified_at"):
                    event_type = "live_heartbeat"
                    tools_n = meta.get("tools_count", "")
                    lat_part = f" ({latency_ms} ms)" if latency_ms is not None else ""
                    tools_part = f" · {tools_n} tools" if tools_n != "" else ""
                    summary = f"Live MCP handshake verified{lat_part}{tools_part}"
        except Exception:
            pass
    return {
        "id": row.get("id", ""),
        "scope": scope,
        "event_type": event_type,
        "entity_key": row.get("entity_key", ""),
        "tool_name": tool_name,
        "latency_ms": latency_ms,
        "summary": summary[:180],
        "updated_by_agent": row.get("updated_by_agent") or "system",
        "updated_at": row.get("updated_at") or "",
    }


def _build_ai_connections_snapshot(
    resolved_tenant: str,
    request: Optional[Request] = None,
) -> Dict[str, Any]:
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT c.id, c.tenant_id, c.provider, c.account_email, c.status, c.mcp_token_id,
                   c.memory_sync_enabled, c.created_at,
                   t.token_prefix, t.last_used_at, t.revoked_at, t.scopes_json
            FROM tenant_ai_connections c
            LEFT JOIN tenant_mcp_tokens t
              ON t.id = c.mcp_token_id AND t.tenant_id = c.tenant_id
            WHERE c.tenant_id = ?
            ORDER BY c.created_at DESC
            """,
            (resolved_tenant,),
        )
        rows = db.fetchall()

        db.execute(
            """
            SELECT entity_key, content, updated_at
            FROM tenant_shared_memory
            WHERE tenant_id = ? AND scope = 'mcp_realtime'
            ORDER BY updated_at DESC
            """,
            (resolved_tenant,),
        )
        hb_rows = db.fetchall()

        db.execute(
            """
            SELECT id, scope, entity_key, content, updated_by_agent, updated_at
            FROM tenant_shared_memory
            WHERE tenant_id = ?
            ORDER BY updated_at DESC
            LIMIT 8
            """,
            (resolved_tenant,),
        )
        event_rows = db.fetchall()

        db.execute(
            "SELECT COUNT(*) AS cnt FROM tenant_shared_memory WHERE tenant_id = ? AND scope NOT IN ('ai_usage_daily', 'ai_connection_settings')",
            (resolved_tenant,),
        )
        shared_mem_count = int((db.fetchone() or {}).get("cnt", 0))
        settings_map = _load_connection_settings_map(db, resolved_tenant)
        usage_map = _load_daily_usage_map(db, resolved_tenant)

    heartbeats: Dict[str, Dict[str, Any]] = {}
    for hb in hb_rows:
        ekey = str(hb.get("entity_key") or "").strip().lower()
        if not ekey.startswith("heartbeat:") or ekey in heartbeats:
            continue
        try:
            meta = json.loads(str(hb.get("content") or "{}"))
            if isinstance(meta, dict):
                heartbeats[ekey] = meta
        except Exception:
            continue

    connections: List[Dict[str, Any]] = []
    for r in rows:
        provider = str(r.get("provider") or "").strip().lower()
        email = str(r.get("account_email") or "").strip().lower()
        token_prefix = str(r.get("token_prefix") or "")
        last_used_at = str(r.get("last_used_at") or "")
        revoked_at = str(r.get("revoked_at") or "")
        token_revoked = bool(revoked_at.strip())

        conn_status = str(r.get("status") or "pending_verification").strip().lower()
        conn_settings_raw = settings_map.get(str(r["id"])) or {}
        auth_mode = str(conn_settings_raw.get("auth_mode") or "").strip().lower()
        upstream_verified = bool(conn_settings_raw.get("upstream_verified"))

        hb_meta = heartbeats.get(f"heartbeat:{provider}:{email}", {})
        if token_revoked:
            live_status = "token_revoked"
        elif conn_status == "verification_failed":
            live_status = "awaiting_handshake"
        elif last_used_at.strip() or (
            conn_status == "connected" and auth_mode == "api_key" and upstream_verified
        ):
            live_status = "live_verified"
        else:
            live_status = "awaiting_handshake"

        scopes = _parse_scopes_json(r.get("scopes_json"))
        tools_count = hb_meta.get("tools_count")
        if tools_count is None:
            tools_count = len(
                [t for t in MCP_TOOL_DEFINITIONS if _scope_allows_tool(scopes, t["name"])]
            )

        connections.append(
            {
                "id": r["id"],
                "tenant_id": r["tenant_id"],
                "provider": r["provider"],
                "account_email": r["account_email"],
                "status": r.get("status", "pending_verification"),
                "mcp_token_id": r.get("mcp_token_id") or "",
                "token_prefix": token_prefix,
                "token_revoked": token_revoked,
                "last_used_at": last_used_at,
                "live_status": live_status,
                "last_latency_ms": hb_meta.get("latency_ms") or conn_settings_raw.get("upstream_latency_ms"),
                "last_verified_at": (
                    hb_meta.get("verified_at")
                    or last_used_at
                    or (str(conn_settings_raw.get("upstream_verified_at") or "") if upstream_verified else "")
                ),
                "tools_count": int(tools_count) if tools_count is not None else len(MCP_TOOL_DEFINITIONS),
                "memory_sync_enabled": bool(int(r.get("memory_sync_enabled", 1))),
                "settings": _public_connection_settings(
                    conn_settings_raw,
                    provider=provider,
                    scopes=scopes,
                    memory_sync_enabled=bool(int(r.get("memory_sync_enabled", 1))),
                ),
                "usage": _build_connection_usage(
                    used_today=usage_map.get(str(r["id"]), 0),
                    raw_settings=conn_settings_raw,
                    shared_memory_used=shared_mem_count,
                ),
                "created_at": r.get("created_at", ""),
            }
        )

    endpoint_url = _mcp_base_url(request)
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "connections": connections,
        "count": len(connections),
        "shared_memory_entries": shared_mem_count,
        "recent_events": [_format_recent_mcp_event(ev) for ev in event_rows],
        "mcp_endpoint": endpoint_url,
        "server_time": _now_iso(),
    }


@router.get("/ai-connections")
def list_tenant_ai_connections(
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    return _build_ai_connections_snapshot(resolved_tenant, request=request)


@router.get("/ai-connections/stream")
async def stream_tenant_ai_connections(
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )

    async def event_generator():
        yield "retry: 3000\n\n"
        prev_sig = ""
        for idx in range(7):
            if await request.is_disconnected():
                break
            snap = _build_ai_connections_snapshot(resolved_tenant, request=request)
            sig = json.dumps(
                {
                    "connections": snap["connections"],
                    "recent_events": snap["recent_events"],
                    "shared_memory_entries": snap["shared_memory_entries"],
                },
                sort_keys=True,
            )
            if idx == 0 or sig != prev_sig:
                yield f"event: snapshot\ndata: {json.dumps(snap)}\n\n"
                prev_sig = sig
            else:
                yield f": ping {snap['server_time']}\n\n"
            if idx < 6:
                await asyncio.sleep(2.0)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/ai-connections/{connection_id}/verify")
def verify_tenant_ai_connection(
    connection_id: str,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """Run a live tenant-isolated MCP handshake & shared-memory round-trip probe."""
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    clean_conn_id = connection_id.strip()
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT c.id, c.tenant_id, c.provider, c.account_email, c.mcp_token_id,
                   c.memory_sync_enabled, t.token_prefix, t.revoked_at, t.scopes_json
            FROM tenant_ai_connections c
            LEFT JOIN tenant_mcp_tokens t
              ON t.id = c.mcp_token_id AND t.tenant_id = c.tenant_id
            WHERE c.id = ? AND c.tenant_id = ?
            LIMIT 1
            """,
            (clean_conn_id, resolved_tenant),
        )
        row = db.fetchone()
        existing_raw_settings = (
            _load_connection_settings_map(db, resolved_tenant).get(clean_conn_id, {})
            if row
            else {}
        )
        db.execute(
            "SELECT COUNT(*) AS cnt FROM tenant_shared_memory WHERE tenant_id = ? AND scope NOT IN ('ai_usage_daily', 'ai_connection_settings')",
            (resolved_tenant,),
        )
        shared_mem_count = int((db.fetchone() or {}).get("cnt", 0))

    if not row:
        raise HTTPException(status_code=404, detail="AI account connection not found")

    if (row.get("revoked_at") or "").strip():
        raise HTTPException(
            status_code=409,
            detail="Linked MCP token has been revoked. Reconnect to issue a new token.",
        )

    provider = str(row.get("provider") or "").strip().lower()
    email = str(row.get("account_email") or "").strip().lower()
    token_id = str(row.get("mcp_token_id") or "").strip()
    token_prefix = str(row.get("token_prefix") or "").strip()
    memory_sync_enabled = bool(int(row.get("memory_sync_enabled", 1)))
    scopes = _parse_scopes_json(row.get("scopes_json"))
    tools_count = len(
        [t for t in MCP_TOOL_DEFINITIONS if _scope_allows_tool(scopes, t["name"])]
    )

    t0 = time.perf_counter()
    verified_at = _now_iso()
    auth_mode = (
        str(existing_raw_settings.get("auth_mode") or "").strip().lower()
        or _DEFAULT_PROVIDER_AUTH_MODES.get(provider, "mcp_bridge")
    )
    upstream_verification: Optional[Dict[str, Any]] = None
    sealed_key = str(existing_raw_settings.get("api_key_sealed") or "")
    if sealed_key or auth_mode == "api_key":
        plain_key = _unseal_secret(sealed_key) if sealed_key else ""
        if not plain_key:
            upstream_verification = {
                "verified": False,
                "error": "Missing API key for upstream verification.",
            }
        else:
            upstream_verification = _verify_upstream_provider_api(
                provider,
                plain_key,
                str(existing_raw_settings.get("base_url") or ""),
            )
        is_upstream_ok = bool(upstream_verification.get("verified"))
        updated_settings = {
            **existing_raw_settings,
            "upstream_verified": is_upstream_ok,
            "upstream_verified_at": (
                upstream_verification.get("verified_at") or verified_at
                if is_upstream_ok
                else existing_raw_settings.get("upstream_verified_at", "")
            ),
            "upstream_latency_ms": upstream_verification.get("latency_ms"),
            "upstream_error": "" if is_upstream_ok else str(upstream_verification.get("error") or ""),
            "updated_at": verified_at,
        }
        if upstream_verification.get("models"):
            updated_settings["available_models"] = upstream_verification["models"]
            updated_settings["models_accessible_count"] = upstream_verification.get(
                "models_count", len(upstream_verification["models"])
            )
        if upstream_verification.get("rate_limits"):
            updated_settings["upstream_rate_limits"] = upstream_verification["rate_limits"]
        _save_connection_settings(
            resolved_tenant,
            clean_conn_id,
            updated_settings,
            updated_by=f"{provider}:{email}",
        )
        existing_raw_settings = updated_settings

        if not is_upstream_ok:
            with DBConnectionContext() as db:
                db.execute(
                    "UPDATE tenant_ai_connections SET status = 'verification_failed' WHERE id = ? AND tenant_id = ?",
                    (clean_conn_id, resolved_tenant),
                )
            err_msg = str(
                upstream_verification.get("error")
                or f"{provider.title()} API verification failed"
            )
            return JSONResponse(
                status_code=422,
                content={
                    "status": "verification_failed",
                    "verified": False,
                    "live_status": "awaiting_handshake",
                    "connection_id": clean_conn_id,
                    "tenant_id": resolved_tenant,
                    "provider": provider,
                    "account_email": email,
                    "error": err_msg,
                    "detail": err_msg,
                    "upstream_verification": upstream_verification,
                },
            )

    overview = execute_mcp_tool(
        tenant_id=resolved_tenant,
        tool_name="get_workspace_overview",
        arguments={},
    )
    if not isinstance(overview, dict):
        raise HTTPException(status_code=502, detail="Workspace overview MCP probe failed")

    shared_memory_verified = False
    if memory_sync_enabled:
        heartbeat_key = f"heartbeat:{provider}:{email}"
        probe_ms = max(1, round((time.perf_counter() - t0) * 1000))
        hb_payload = {
            "entity_key": heartbeat_key,
            "provider": provider,
            "account_email": email,
            "protocol_version": "2024-11-05",
            "tools_count": tools_count,
            "latency_ms": probe_ms,
            "verified_at": verified_at,
        }
        execute_mcp_tool(
            tenant_id=resolved_tenant,
            tool_name="write_shared_memory",
            arguments={
                "scope": "mcp_realtime",
                "entity_key": heartbeat_key,
                "content": json.dumps(hb_payload),
                "agent_name": f"{provider}:{email}",
            },
        )
        recall = execute_mcp_tool(
            tenant_id=resolved_tenant,
            tool_name="query_agent_brain",
            arguments={
                "scope": "mcp_realtime",
                "query": heartbeat_key,
                "limit": 5,
            },
        )
        entries = recall.get("memories") or []
        shared_memory_verified = any(
            str(e.get("entity_key") or "").strip().lower() == heartbeat_key
            or verified_at in str(e.get("content") or "")
            for e in entries
            if isinstance(e, dict)
        )

    latency_ms = max(1, round((time.perf_counter() - t0) * 1000))
    if memory_sync_enabled:
        heartbeat_key = f"heartbeat:{provider}:{email}"
        upsert_shared_memory(
            tenant_id=resolved_tenant,
            scope="mcp_realtime",
            entity_key=heartbeat_key,
            content=json.dumps(
                {
                    "entity_key": heartbeat_key,
                    "provider": provider,
                    "account_email": email,
                    "protocol_version": "2024-11-05",
                    "tools_count": tools_count,
                    "latency_ms": latency_ms,
                    "verified_at": verified_at,
                }
            ),
            updated_by_agent=f"{provider}:{email}",
            dedupe_by_entity=True,
        )

    with DBConnectionContext() as db:
        if token_id:
            db.execute(
                "UPDATE tenant_mcp_tokens SET last_used_at = ? WHERE id = ? AND tenant_id = ?",
                (verified_at, token_id, resolved_tenant),
            )
        db.execute(
            "UPDATE tenant_ai_connections SET status = 'connected' WHERE id = ? AND tenant_id = ?",
            (clean_conn_id, resolved_tenant),
        )

    used_today = _increment_connection_usage(resolved_tenant, clean_conn_id, delta=1)
    usage_summary = _build_connection_usage(
        used_today=used_today,
        raw_settings=existing_raw_settings,
        shared_memory_used=shared_mem_count,
    )

    return {
        "status": "success",
        "verified": True,
        "live_status": "live_verified",
        "connection_id": clean_conn_id,
        "tenant_id": resolved_tenant,
        "provider": provider,
        "account_email": email,
        "protocol_version": "2024-11-05",
        "latency_ms": latency_ms,
        "tools_count": tools_count,
        "shared_memory_verified": shared_memory_verified,
        "last_verified_at": verified_at,
        "token_prefix": token_prefix,
        "upstream_verification": upstream_verification,
        "usage": usage_summary,
    }


@router.post("/ai-connections", status_code=201)
def connect_tenant_ai_account(
    payload: CreateAiConnectionRequest,
    request: Request,
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_management_tenant(
        explicit_tenant_id=payload.tenant_id,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
    )
    provider = _normalize_ai_provider(payload.provider)
    email = (payload.account_email or payload.email or "").strip().lower()
    if not email or "@" not in email:
        raise HTTPException(status_code=400, detail="Valid account_email is required")

    raw_api_key = (payload.api_key or "").strip()
    clean_base_url = _validate_base_url(payload.base_url)
    auth_mode = _normalize_auth_mode(provider, payload.auth_mode, bool(raw_api_key))
    if auth_mode == "api_key" and not raw_api_key:
        raise HTTPException(
            status_code=400,
            detail=f"{provider.title()} API Key mode requires a valid API key, or switch to MCP Bridge mode.",
        )

    upstream_verification: Optional[Dict[str, Any]] = None
    if raw_api_key and payload.verify_upstream:
        upstream_verification = _verify_upstream_provider_api(provider, raw_api_key, clean_base_url)
        if not upstream_verification.get("verified"):
            raise HTTPException(
                status_code=400,
                detail=f"{provider.title()} API verification failed: {upstream_verification.get('error', 'Unauthorized')}",
            )

    chosen_scopes = [s.strip() for s in (payload.scopes or ["*"]) if s and s.strip()] or ["*"]
    chosen_model = (payload.model or "").strip() or _PROVIDER_DEFAULT_MODELS.get(provider, "claude-sonnet-4-5")

    plaintext_token: Optional[str] = None
    mcp_token_id = (payload.mcp_token_id or "").strip()
    if not mcp_token_id and payload.auto_issue_token:
        issued = _issue_mcp_token_record(
            tenant_id=resolved_tenant,
            label=f"{provider.title()} ({email})",
            scopes=chosen_scopes,
        )
        mcp_token_id = issued["record"]["id"]
        plaintext_token = issued["plaintext_token"]

    now = _now_iso()
    sync_flag = 1 if payload.memory_sync_enabled else 0
    init_db()
    existing_raw_settings: Dict[str, Any] = {}
    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT id FROM tenant_ai_connections
            WHERE tenant_id = ? AND provider = ? AND LOWER(account_email) = ?
            LIMIT 1
            """,
            (resolved_tenant, provider, email),
        )
        existing = db.fetchone()
        if existing:
            conn_id = existing["id"]
            existing_raw_settings = _load_connection_settings_map(db, resolved_tenant).get(conn_id, {})
            db.execute(
                """
                UPDATE tenant_ai_connections
                SET status = 'pending_verification', mcp_token_id = ?, memory_sync_enabled = ?
                WHERE id = ? AND tenant_id = ?
                """,
                (mcp_token_id, sync_flag, conn_id, resolved_tenant),
            )
        else:
            conn_id = f"aiconn_{uuid.uuid4().hex[:14]}"
            db.execute(
                """
                INSERT INTO tenant_ai_connections (
                    id, tenant_id, provider, account_email, status,
                    mcp_token_id, memory_sync_enabled, created_at
                ) VALUES (?, ?, ?, ?, 'pending_verification', ?, ?, ?)
                """,
                (conn_id, resolved_tenant, provider, email, mcp_token_id, sync_flag, now),
            )

    raw_settings: Dict[str, Any] = {
        **existing_raw_settings,
        "auth_mode": auth_mode,
        "model": chosen_model,
        "base_url": clean_base_url,
        "allow_tool_execution": bool(payload.allow_tool_execution),
        "daily_request_limit": _clamp_daily_limit(
            payload.daily_request_limit,
            _clamp_daily_limit(existing_raw_settings.get("daily_request_limit"), _DEFAULT_DAILY_REQUEST_LIMIT),
        ),
        "updated_at": now,
    }
    if raw_api_key:
        raw_settings["api_key_sealed"] = _seal_secret(raw_api_key)
        raw_settings["api_key_masked"] = _mask_api_key(raw_api_key)
        if upstream_verification:
            raw_settings["upstream_verified"] = bool(upstream_verification.get("verified"))
            raw_settings["upstream_verified_at"] = upstream_verification.get("verified_at", now)
            raw_settings["upstream_latency_ms"] = upstream_verification.get("latency_ms")
            if upstream_verification.get("models"):
                raw_settings["available_models"] = upstream_verification["models"]
                raw_settings["models_accessible_count"] = upstream_verification.get("models_count", len(upstream_verification["models"]))
            if upstream_verification.get("rate_limits"):
                raw_settings["upstream_rate_limits"] = upstream_verification["rate_limits"]

    _save_connection_settings(
        resolved_tenant,
        conn_id,
        raw_settings,
        updated_by=f"{provider}:{email}",
    )
    used_today = _increment_connection_usage(resolved_tenant, conn_id, delta=1)
    with DBConnectionContext() as db:
        db.execute(
            "SELECT COUNT(*) AS cnt FROM tenant_shared_memory WHERE tenant_id = ? AND scope NOT IN ('ai_usage_daily', 'ai_connection_settings')",
            (resolved_tenant,),
        )
        shared_mem_count = int((db.fetchone() or {}).get("cnt", 0))

    _record_mcp_realtime_event(
        resolved_tenant,
        {"token_id": mcp_token_id or conn_id, "label": f"{provider.title()} ({email})"},
        method="ai_account.connect",
        tool_name=auth_mode,
    )
    public_settings = _public_connection_settings(
        raw_settings,
        provider=provider,
        scopes=chosen_scopes,
        memory_sync_enabled=bool(sync_flag),
    )
    usage_summary = _build_connection_usage(
        used_today=used_today,
        raw_settings=raw_settings,
        shared_memory_used=shared_mem_count,
    )

    endpoint_url = _mcp_base_url(request)
    connection = {
        "id": conn_id,
        "tenant_id": resolved_tenant,
        "provider": provider,
        "account_email": email,
        "status": "pending_verification",
        "live_status": "awaiting_handshake",
        "mcp_token_id": mcp_token_id,
        "memory_sync_enabled": bool(sync_flag),
        "settings": public_settings,
        "usage": usage_summary,
        "created_at": now,
    }
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "connection": connection,
        "settings": public_settings,
        "usage": usage_summary,
        "upstream_verification": upstream_verification,
        "plaintext_token": plaintext_token,
        "mcp_endpoint": endpoint_url,
        "mcp_config": _build_mcp_client_configs(
            endpoint_url,
            plaintext_token or "<YOUR_OV_LIVE_TOKEN>",
            tenant_id=resolved_tenant,
            owner_email=email,
        ),
        "message": f"Connected {provider.title()} account ({email}) to shared workspace memory and OmniVoice MCP.",
    }


@router.patch("/ai-connections/{connection_id}/settings")
def update_tenant_ai_connection_settings(
    connection_id: str,
    payload: UpdateAiConnectionSettingsRequest,
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """Update backend settings, upstream API key verification, model & scopes for an AI account."""
    resolved_tenant = _resolve_management_tenant(
        explicit_tenant_id=payload.tenant_id,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
    )
    clean_conn_id = connection_id.strip()
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT c.id, c.tenant_id, c.provider, c.account_email, c.mcp_token_id,
                   c.memory_sync_enabled, t.scopes_json
            FROM tenant_ai_connections c
            LEFT JOIN tenant_mcp_tokens t
              ON t.id = c.mcp_token_id AND t.tenant_id = c.tenant_id
            WHERE c.id = ? AND c.tenant_id = ?
            LIMIT 1
            """,
            (clean_conn_id, resolved_tenant),
        )
        row = db.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="AI account connection not found")
        existing_raw = _load_connection_settings_map(db, resolved_tenant).get(clean_conn_id, {})

    provider = str(row.get("provider") or "claude").strip().lower()
    email = (payload.account_email or row.get("account_email") or "").strip().lower()
    if not email or "@" not in email:
        raise HTTPException(status_code=400, detail="Valid account_email is required")

    raw_api_key = (payload.api_key or "").strip()
    base_url = (
        _validate_base_url(payload.base_url)
        if payload.base_url is not None
        else str(existing_raw.get("base_url") or "")
    )
    will_have_key = False if payload.clear_api_key else bool(raw_api_key or existing_raw.get("api_key_sealed"))
    auth_mode = _normalize_auth_mode(
        provider,
        payload.auth_mode if payload.auth_mode is not None else existing_raw.get("auth_mode"),
        will_have_key,
    )
    if auth_mode == "api_key" and not will_have_key:
        raise HTTPException(
            status_code=400,
            detail=f"{provider.title()} API Key mode requires an API key, or choose MCP Bridge mode.",
        )

    upstream_verification: Optional[Dict[str, Any]] = None
    if raw_api_key and payload.verify_upstream:
        upstream_verification = _verify_upstream_provider_api(provider, raw_api_key, base_url)
        if not upstream_verification.get("verified"):
            raise HTTPException(
                status_code=400,
                detail=f"{provider.title()} API verification failed: {upstream_verification.get('error', 'Unauthorized')}",
            )

    now = _now_iso()
    sync_enabled = (
        bool(payload.memory_sync_enabled)
        if payload.memory_sync_enabled is not None
        else bool(int(row.get("memory_sync_enabled", 1)))
    )
    scopes = (
        [s.strip() for s in payload.scopes if s and s.strip()] or ["*"]
        if payload.scopes is not None
        else _parse_scopes_json(row.get("scopes_json"))
    )

    with DBConnectionContext() as db:
        db.execute(
            """
            UPDATE tenant_ai_connections
            SET account_email = ?, memory_sync_enabled = ?
            WHERE id = ? AND tenant_id = ?
            """,
            (email, 1 if sync_enabled else 0, clean_conn_id, resolved_tenant),
        )
        mcp_token_id = str(row.get("mcp_token_id") or "").strip()
        if mcp_token_id and payload.scopes is not None:
            db.execute(
                "UPDATE tenant_mcp_tokens SET scopes_json = ? WHERE id = ? AND tenant_id = ?",
                (json.dumps(scopes), mcp_token_id, resolved_tenant),
            )

    raw_settings: Dict[str, Any] = {
        **existing_raw,
        "auth_mode": auth_mode,
        "model": (
            payload.model.strip()
            if payload.model and payload.model.strip()
            else str(existing_raw.get("model") or _PROVIDER_DEFAULT_MODELS.get(provider, "claude-sonnet-4-5"))
        ),
        "base_url": base_url,
        "allow_tool_execution": (
            bool(payload.allow_tool_execution)
            if payload.allow_tool_execution is not None
            else bool(existing_raw.get("allow_tool_execution", True))
        ),
        "daily_request_limit": _clamp_daily_limit(
            payload.daily_request_limit,
            _clamp_daily_limit(existing_raw.get("daily_request_limit"), _DEFAULT_DAILY_REQUEST_LIMIT),
        ),
        "updated_at": now,
    }
    if payload.clear_api_key:
        raw_settings.pop("api_key_sealed", None)
        raw_settings.pop("upstream_rate_limits", None)
        raw_settings.pop("models_accessible_count", None)
        raw_settings["api_key_masked"] = ""
        raw_settings["upstream_verified"] = False
        raw_settings["upstream_verified_at"] = ""
        raw_settings["upstream_latency_ms"] = None
    elif raw_api_key:
        raw_settings["api_key_sealed"] = _seal_secret(raw_api_key)
        raw_settings["api_key_masked"] = _mask_api_key(raw_api_key)
        if upstream_verification:
            raw_settings["upstream_verified"] = bool(upstream_verification.get("verified"))
            raw_settings["upstream_verified_at"] = upstream_verification.get("verified_at", now)
            raw_settings["upstream_latency_ms"] = upstream_verification.get("latency_ms")
            if upstream_verification.get("models"):
                raw_settings["available_models"] = upstream_verification["models"]
                raw_settings["models_accessible_count"] = upstream_verification.get("models_count", len(upstream_verification["models"]))
            if upstream_verification.get("rate_limits"):
                raw_settings["upstream_rate_limits"] = upstream_verification["rate_limits"]

    _save_connection_settings(
        resolved_tenant,
        clean_conn_id,
        raw_settings,
        updated_by=f"{provider}:{email}",
    )
    with DBConnectionContext() as db:
        usage_map = _load_daily_usage_map(db, resolved_tenant)
        db.execute(
            "SELECT COUNT(*) AS cnt FROM tenant_shared_memory WHERE tenant_id = ? AND scope NOT IN ('ai_usage_daily', 'ai_connection_settings')",
            (resolved_tenant,),
        )
        shared_mem_count = int((db.fetchone() or {}).get("cnt", 0))

    _record_mcp_realtime_event(
        resolved_tenant,
        {"token_id": row.get("mcp_token_id") or clean_conn_id, "label": f"{provider.title()} ({email})"},
        method="ai_settings.update",
        tool_name=auth_mode,
    )
    public_settings = _public_connection_settings(
        raw_settings,
        provider=provider,
        scopes=scopes,
        memory_sync_enabled=sync_enabled,
    )
    usage_summary = _build_connection_usage(
        used_today=usage_map.get(clean_conn_id, 0),
        raw_settings=raw_settings,
        shared_memory_used=shared_mem_count,
    )
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "connection_id": clean_conn_id,
        "account_email": email,
        "settings": public_settings,
        "usage": usage_summary,
        "upstream_verification": upstream_verification,
    }


@router.delete("/ai-connections/{connection_id}")
def delete_tenant_ai_connection(
    connection_id: str,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    clean_conn_id = connection_id.strip()
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            "DELETE FROM tenant_ai_connections WHERE id = ? AND tenant_id = ?",
            (clean_conn_id, resolved_tenant),
        )
        deleted = db.rowcount > 0
        if deleted:
            db.execute(
                "DELETE FROM tenant_shared_memory WHERE tenant_id = ? AND scope = 'ai_connection_settings' AND entity_key = ?",
                (resolved_tenant, f"conn:{clean_conn_id}"),
            )

    if not deleted:
        raise HTTPException(status_code=404, detail="AI account connection not found")
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "deleted_id": clean_conn_id,
    }


# --- 3. Owner Personal Phones & Jarvis Query (/api/mcp/owner-phones, /api/mcp/jarvis/query) ---


@router.get("/owner-phones")
def list_tenant_owner_phones(
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT id, tenant_id, owner_phone_e164, owner_name,
                   personal_agent_provider, active, created_at
            FROM tenant_owner_phones
            WHERE tenant_id = ?
            ORDER BY created_at DESC
            """,
            (resolved_tenant,),
        )
        rows = db.fetchall()

    items = [
        {
            "id": r["id"],
            "tenant_id": r["tenant_id"],
            "owner_phone_e164": r["owner_phone_e164"],
            "owner_name": r.get("owner_name") or "",
            "personal_agent_provider": r.get("personal_agent_provider") or "claude",
            "active": bool(int(r.get("active", 1))),
            "created_at": r.get("created_at", ""),
        }
        for r in rows
    ]
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "owner_phones": items,
        "phones": items,
        "count": len(items),
    }


@router.post("/owner-phones", status_code=201)
def register_tenant_owner_phone(
    payload: CreateOwnerPhoneRequest,
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_management_tenant(
        explicit_tenant_id=payload.tenant_id,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
    )
    raw_phone = payload.owner_phone_e164 or payload.phone or payload.phone_number or ""
    norm_phone = normalize_phone_key(raw_phone)
    if not norm_phone or len(norm_phone) < 8:
        raise HTTPException(status_code=400, detail="Valid E.164 owner phone number is required")

    owner_name = (payload.name or payload.owner_name or "Workspace Owner").strip()
    provider = _normalize_ai_provider(payload.personal_agent_provider or "claude")
    active_int = 1 if payload.active else 0
    now = _now_iso()

    init_db()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT id FROM tenant_owner_phones WHERE tenant_id = ? AND owner_phone_e164 = ? LIMIT 1",
            (resolved_tenant, norm_phone),
        )
        existing = db.fetchone()
        if existing:
            rec_id = existing["id"]
            db.execute(
                """
                UPDATE tenant_owner_phones
                SET owner_name = ?, personal_agent_provider = ?, active = ?
                WHERE id = ? AND tenant_id = ?
                """,
                (owner_name, provider, active_int, rec_id, resolved_tenant),
            )
        else:
            rec_id = f"ownph_{uuid.uuid4().hex[:14]}"
            db.execute(
                """
                INSERT INTO tenant_owner_phones (
                    id, tenant_id, owner_phone_e164, owner_name,
                    personal_agent_provider, active, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (rec_id, resolved_tenant, norm_phone, owner_name, provider, active_int, now),
            )

    record = {
        "id": rec_id,
        "tenant_id": resolved_tenant,
        "owner_phone_e164": norm_phone,
        "owner_name": owner_name,
        "personal_agent_provider": provider,
        "active": bool(active_int),
        "created_at": now,
    }
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "owner_phone": record,
        "phone": record,
        "message": f"Registered {norm_phone} for Jarvis Personal Agent WhatsApp operations.",
    }


@router.delete("/owner-phones/{phone_id}")
def delete_tenant_owner_phone(
    phone_id: str,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            "DELETE FROM tenant_owner_phones WHERE id = ? AND tenant_id = ?",
            (phone_id.strip(), resolved_tenant),
        )
        deleted = db.rowcount > 0

    if not deleted:
        raise HTTPException(status_code=404, detail="Owner phone record not found")
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "deleted_id": phone_id.strip(),
    }


@router.post("/jarvis/query")
def query_owner_jarvis_personal_agent(
    payload: JarvisQueryRequest,
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_management_tenant(
        explicit_tenant_id=payload.tenant_id,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
    )
    query_text = (payload.query or payload.text or payload.message or "").strip()
    if not query_text:
        raise HTTPException(status_code=400, detail="query text is required")

    return handle_owner_jarvis_message(
        tenant_id=resolved_tenant,
        from_phone=payload.from_phone or "",
        text=query_text,
    )


# --- 3b. Replicable Per-Tenant Dedicated Agent Kit (/api/mcp/dedicated-agent-kit) ---


def _upsert_tenant_ai_connection(
    tenant_id: str,
    provider: str,
    email: str,
    mcp_token_id: str,
    sync_flag: int = 1,
) -> Dict[str, Any]:
    now = _now_iso()
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT id FROM tenant_ai_connections
            WHERE tenant_id = ? AND provider = ? AND LOWER(account_email) = ?
            LIMIT 1
            """,
            (tenant_id, provider, email),
        )
        existing = db.fetchone()
        if existing:
            conn_id = existing["id"]
            db.execute(
                """
                UPDATE tenant_ai_connections
                SET status = 'connected', mcp_token_id = ?, memory_sync_enabled = ?
                WHERE id = ? AND tenant_id = ?
                """,
                (mcp_token_id, sync_flag, conn_id, tenant_id),
            )
        else:
            conn_id = f"aiconn_{uuid.uuid4().hex[:14]}"
            db.execute(
                """
                INSERT INTO tenant_ai_connections (
                    id, tenant_id, provider, account_email, status,
                    mcp_token_id, memory_sync_enabled, created_at
                ) VALUES (?, ?, ?, ?, 'connected', ?, ?, ?)
                """,
                (conn_id, tenant_id, provider, email, mcp_token_id, sync_flag, now),
            )
    return {
        "id": conn_id,
        "tenant_id": tenant_id,
        "provider": provider,
        "account_email": email,
        "status": "connected",
        "mcp_token_id": mcp_token_id,
        "memory_sync_enabled": bool(sync_flag),
        "created_at": now,
    }


@router.get("/dedicated-agent-kit")
def get_dedicated_agent_kit(
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    owner_email: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """Return a replicable per-tenant setup & isolation kit for Antigravity, Codex, and Claude."""
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT id, tenant_id, provider, account_email, status, mcp_token_id,
                   memory_sync_enabled, created_at
            FROM tenant_ai_connections
            WHERE tenant_id = ?
            ORDER BY created_at DESC
            """,
            (resolved_tenant,),
        )
        conn_rows = db.fetchall()
        db.execute(
            """
            SELECT COUNT(*) AS cnt FROM tenant_mcp_tokens
            WHERE tenant_id = ? AND (revoked_at IS NULL OR revoked_at = '')
            """,
            (resolved_tenant,),
        )
        active_tokens_count = int((db.fetchone() or {}).get("cnt", 0))

    clean_owner_email = (
        (owner_email or "").strip().lower()
        or (str(conn_rows[0].get("account_email") or "").strip().lower() if conn_rows else "")
    )
    business_name = _resolve_tenant_display_name(resolved_tenant)
    endpoint_url = _mcp_base_url(request)
    configs = _build_mcp_client_configs(
        endpoint_url=endpoint_url,
        token_placeholder="ov_live_YOUR_TOKEN",
        tenant_id=resolved_tenant,
        business_name=business_name,
        owner_email=clean_owner_email,
    )
    connected_accounts = [
        {
            "id": r["id"],
            "tenant_id": r["tenant_id"],
            "provider": r["provider"],
            "account_email": r["account_email"],
            "status": r.get("status", "connected"),
            "mcp_token_id": r.get("mcp_token_id") or "",
            "memory_sync_enabled": bool(int(r.get("memory_sync_enabled", 1))),
            "created_at": r.get("created_at", ""),
        }
        for r in conn_rows
    ]
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "business_name": business_name,
        "owner_email": clean_owner_email,
        "mcp_endpoint": endpoint_url,
        "active_tokens_count": active_tokens_count,
        "connected_accounts": connected_accounts,
        "configs": configs,
    }


@router.post("/dedicated-agent-kit/provision", status_code=201)
def provision_dedicated_agent_kit(
    payload: DedicatedAgentKitProvisionRequest,
    request: Request,
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """
    One-click replicable provisioning for ANY Business Owner / tenant:
    issues a scoped `ov_live_*` token, links Claude/Codex/Antigravity to shared memory,
    and returns ready-to-run per-tenant configs and bootstrap script.
    """
    resolved_tenant = _resolve_management_tenant(
        explicit_tenant_id=payload.tenant_id,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
    )
    clean_email = (payload.owner_email or "").strip().lower()
    if clean_email and "@" not in clean_email:
        raise HTTPException(status_code=400, detail="Valid owner_email is required when provided")

    business_name = (payload.business_name or "").strip() or _resolve_tenant_display_name(resolved_tenant)
    providers: List[str] = []
    for raw_p in payload.providers or ["claude", "codex", "antigravity"]:
        norm_p = _normalize_ai_provider(raw_p)
        if norm_p not in providers:
            providers.append(norm_p)
    if not providers:
        providers = ["claude", "codex", "antigravity"]

    token_label = (
        (payload.label or "").strip()
        or f"Dedicated Agent Kit ({clean_email or resolved_tenant})"
    )
    issued = _issue_mcp_token_record(
        tenant_id=resolved_tenant,
        label=token_label,
        scopes=payload.scopes,
    )
    plaintext_token = issued["plaintext_token"]
    token_id = issued["record"]["id"]

    connections: List[Dict[str, Any]] = []
    if clean_email:
        for prov in providers:
            connections.append(
                _upsert_tenant_ai_connection(
                    tenant_id=resolved_tenant,
                    provider=prov,
                    email=clean_email,
                    mcp_token_id=token_id,
                    sync_flag=1,
                )
            )

    endpoint_url = _mcp_base_url(request)
    configs = _build_mcp_client_configs(
        endpoint_url=endpoint_url,
        token_placeholder=plaintext_token,
        tenant_id=resolved_tenant,
        business_name=business_name,
        owner_email=clean_email,
    )
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "business_name": business_name,
        "owner_email": clean_email,
        "token": issued["record"],
        "plaintext_token": plaintext_token,
        "connections": connections,
        "mcp_endpoint": endpoint_url,
        "configs": configs,
        "message": f"Provisioned dedicated Antigravity, Codex, and Claude agent kit for {business_name}.",
    }


# --- 4. JSON-RPC 2.0 Built-In OmniVoice MCP Endpoint (POST /api/mcp) ---


def _jsonrpc_error(req_id: Any, code: int, message: str) -> Dict[str, Any]:
    return {
        "jsonrpc": "2.0",
        "id": req_id,
        "error": {"code": code, "message": message},
    }


def _scope_allows_tool(scopes: List[str], tool_name: str) -> bool:
    norm_scopes = {str(s or "").strip().lower() for s in scopes if str(s or "").strip()}
    clean_tool = str(tool_name or "").strip().lower()
    if not clean_tool:
        return False
    if "*" in norm_scopes or "all" in norm_scopes or clean_tool in norm_scopes:
        return True

    is_read_tool = clean_tool.startswith(("get_", "list_", "query_", "search_"))
    if is_read_tool and (
        "read" in norm_scopes
        or "mcp:read" in norm_scopes
        or "workspace:read" in norm_scopes
    ):
        return True
    if "crm:read" in norm_scopes and "crm" in clean_tool and is_read_tool:
        return True
    if "bookings:read" in norm_scopes and ("booking" in clean_tool or "sales" in clean_tool) and is_read_tool:
        return True
    if "bookings:write" in norm_scopes and ("booking" in clean_tool or "appointment" in clean_tool):
        return True
    if "knowledge:upload" in norm_scopes and ("brain" in clean_tool or "knowledge" in clean_tool):
        return True
    if "calls:read" in norm_scopes and "call" in clean_tool and is_read_tool:
        return True
    if "memory:read" in norm_scopes and ("brain" in clean_tool or "memory" in clean_tool) and is_read_tool:
        return True

    if ("write" in norm_scopes or "mcp:write" in norm_scopes) and clean_tool.startswith(
        ("write_", "send_", "manage_", "reply_")
    ):
        return True
    if "crm:write" in norm_scopes and clean_tool.startswith("write_crm_"):
        return True
    if "memory:write" in norm_scopes and clean_tool == "write_shared_memory":
        return True
    if ("messaging:send" in norm_scopes or "messages:send" in norm_scopes) and clean_tool in (
        "send_customer_message",
        "reply_omnichannel_conversation",
    ):
        return True
    return False


def _record_mcp_realtime_event(
    tenant_id: str,
    token_ctx: Dict[str, Any],
    method: str,
    tool_name: str = "",
) -> None:
    try:
        tok_id = str(token_ctx.get("token_id") or "unknown").strip()
        upsert_shared_memory(
            tenant_id=tenant_id,
            scope="mcp_realtime",
            entity_key=f"mcp_call:{tok_id}",
            content=json.dumps(
                {
                    "method": method,
                    "tool_name": tool_name,
                    "at": _now_iso(),
                }
            ),
            updated_by_agent=str(token_ctx.get("label") or "mcp_client"),
            dedupe_by_entity=True,
        )
        if method in ("initialize", "ping", "tools/call", "resources/read") and tok_id != "unknown":
            with DBConnectionContext() as db:
                db.execute(
                    "SELECT id FROM tenant_ai_connections WHERE tenant_id = ? AND mcp_token_id = ?",
                    (tenant_id, tok_id),
                )
                matched = db.fetchall()
            for m in matched:
                _increment_connection_usage(tenant_id, str(m.get("id") or ""), delta=1)
    except Exception as exc:
        logger.debug("Non-fatal MCP realtime telemetry write skipped: %s", exc)


@router.post("")
@router.post("/", include_in_schema=False)
async def handle_mcp_jsonrpc(
    request: Request,
    authorization: Optional[str] = Header(default=None),
):
    """
    Built-In OmniVoice JSON-RPC 2.0 MCP endpoint (`initialize`, `tools/list`,
    `tools/call`, `resources/list`, `resources/read`) strictly scoped to ONE
    tenant resolved from `Authorization: Bearer ov_live_...`.
    """
    token_ctx = _authenticate_bearer_mcp_token(authorization)
    auth_tenant = token_ctx["tenant_id"]
    scopes = token_ctx["scopes"]

    try:
        body = await request.json()
    except Exception:
        return _jsonrpc_error(None, -32700, "Parse error: invalid JSON payload")

    if not isinstance(body, dict):
        return _jsonrpc_error(None, -32600, "Invalid Request: expected JSON-RPC object")

    req_id = body.get("id")
    method = str(body.get("method") or "").strip()
    params = body.get("params") or {}
    if not isinstance(params, dict):
        params = {}

    if method == "initialize":
        _record_mcp_realtime_event(auth_tenant, token_ctx, method="initialize")
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": {
                    "tools": {"listChanged": False},
                    "resources": {"subscribe": False, "listChanged": False},
                },
                "serverInfo": {
                    "name": "omnivoice-mcp-server",
                    "version": "2.0.0",
                },
                "workspace": {
                    "tenant_id": auth_tenant,
                },
            },
        }

    if method in ("notifications/initialized", "ping"):
        if method == "ping":
            _record_mcp_realtime_event(auth_tenant, token_ctx, method="ping")
        return {"jsonrpc": "2.0", "id": req_id, "result": {}}

    if method == "tools/list":
        allowed_tools = [
            t for t in MCP_TOOL_DEFINITIONS if _scope_allows_tool(scopes, t["name"])
        ]
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {"tools": allowed_tools},
        }

    if method == "tools/call":
        tool_name = str(params.get("name") or "").strip()
        if not tool_name:
            return _jsonrpc_error(req_id, -32602, "Invalid params: 'name' is required")
        if not _scope_allows_tool(scopes, tool_name):
            return _jsonrpc_error(req_id, -32603, f"Token scope does not permit tool '{tool_name}'")

        raw_args = params.get("arguments") or {}
        if not isinstance(raw_args, dict):
            return _jsonrpc_error(req_id, -32602, "Invalid params: 'arguments' must be an object")

        try:
            tool_output = execute_mcp_tool(
                tenant_id=auth_tenant,
                tool_name=tool_name,
                arguments=raw_args,
            )
        except KeyError as exc:
            return _jsonrpc_error(req_id, -32601, str(exc))
        except ValueError as exc:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [{"type": "text", "text": json.dumps({"error": str(exc)})}],
                    "isError": True,
                },
            }

        if tool_name != "write_shared_memory":
            _record_mcp_realtime_event(
                auth_tenant,
                token_ctx,
                method="tools/call",
                tool_name=tool_name,
            )

        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "content": [{"type": "text", "text": json.dumps(tool_output)}],
                "structuredContent": tool_output,
                "isError": False,
            },
        }

    if method == "resources/list":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {"resources": list_mcp_resources(auth_tenant)},
        }

    if method == "resources/read":
        uri = str(params.get("uri") or "").strip()
        if not uri:
            return _jsonrpc_error(req_id, -32602, "Invalid params: 'uri' is required")
        try:
            resource_data = read_mcp_resource(auth_tenant, uri)
        except KeyError as exc:
            return _jsonrpc_error(req_id, -32602, str(exc))

        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "contents": [
                    {
                        "uri": uri,
                        "mimeType": "application/json",
                        "text": json.dumps(resource_data),
                    }
                ]
            },
        }

    return _jsonrpc_error(req_id, -32601, f"Method not found: {method}")


# ---------------------------------------------------------------------------
# Central Master AI Accounts (Antigravity / Codex / Claude) + Per-User Partitions
# ---------------------------------------------------------------------------

CENTRAL_AI_PROVIDERS = ("antigravity", "codex", "claude")


class CentralAiAccountUpsertPayload(BaseModel):
    provider: str = Field(min_length=2, max_length=32)
    account_email: str = Field(min_length=3, max_length=200)
    auth_mode: str = Field(default="mcp_bridge", max_length=32)
    default_model: str = Field(default="", max_length=120)
    api_key: str = Field(default="", max_length=500)
    global_daily_limit: int = Field(default=50000, ge=100, le=10000000)
    default_user_daily_limit: int = Field(default=1000, ge=10, le=500000)
    status: str = Field(default="active", max_length=32)


class TenantPartitionUpdatePayload(BaseModel):
    provider: str = Field(min_length=2, max_length=32)
    daily_limit: Optional[int] = Field(default=None, ge=0, le=500000)
    status: Optional[str] = Field(default=None, max_length=32)


class CentralAiToggleAllPayload(BaseModel):
    enabled: bool
    provider: Optional[str] = Field(default=None, max_length=32)
    account_email: Optional[str] = Field(default=None, max_length=200)


def _central_secret_key() -> bytes:
    raw = (
        os.getenv("OMNI_CENTRAL_KEY_SECRET")
        or os.getenv("CLERK_SECRET_KEY")
        or os.getenv("SESSION_SECRET")
        or "omnivoice-central-ai-pool-key"
    )
    return hashlib.sha256(raw.encode("utf-8")).digest()


def _encrypt_central_secret(plaintext: str) -> str:
    clean = (plaintext or "").strip()
    if not clean:
        return ""
    nonce = secrets.token_bytes(16)
    key = _central_secret_key()
    data = clean.encode("utf-8")
    out = bytearray()
    for idx, b in enumerate(data):
        if idx % 32 == 0:
            block = hashlib.sha256(key + nonce + (idx // 32).to_bytes(4, "big")).digest()
        out.append(b ^ block[idx % 32])
    return "enc1:" + base64.urlsafe_b64encode(nonce + bytes(out)).decode("ascii")


def _decrypt_central_secret(ciphertext: str) -> str:
    raw = (ciphertext or "").strip()
    if not raw or not raw.startswith("enc1:"):
        return ""
    try:
        blob = base64.urlsafe_b64decode(raw[5:].encode("ascii"))
        if len(blob) <= 16:
            return ""
        nonce, payload = blob[:16], blob[16:]
        key = _central_secret_key()
        out = bytearray()
        for idx, b in enumerate(payload):
            if idx % 32 == 0:
                block = hashlib.sha256(key + nonce + (idx // 32).to_bytes(4, "big")).digest()
            out.append(b ^ block[idx % 32])
        return out.decode("utf-8")
    except Exception:
        return ""


def _ensure_central_ai_tables(db: Any) -> None:
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS platform_central_ai_accounts (
            provider TEXT PRIMARY KEY,
            account_email TEXT NOT NULL,
            auth_mode TEXT DEFAULT 'mcp_bridge',
            default_model TEXT DEFAULT '',
            secret_masked TEXT DEFAULT '',
            secret_hash TEXT DEFAULT '',
            secret_encrypted TEXT DEFAULT '',
            global_daily_limit INTEGER DEFAULT 50000,
            default_user_daily_limit INTEGER DEFAULT 1000,
            status TEXT DEFAULT 'active',
            connected_by TEXT DEFAULT '',
            updated_at TEXT NOT NULL
        )
        """
    )
    if getattr(db, "is_pg", False):
        db.execute("ALTER TABLE platform_central_ai_accounts ADD COLUMN IF NOT EXISTS secret_encrypted TEXT DEFAULT ''")
    else:
        try:
            db.execute("ALTER TABLE platform_central_ai_accounts ADD COLUMN secret_encrypted TEXT DEFAULT ''")
        except Exception:
            pass
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS tenant_ai_partitions (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            provider TEXT NOT NULL,
            partition_key TEXT UNIQUE NOT NULL,
            memory_namespace TEXT NOT NULL,
            mcp_token_id TEXT DEFAULT '',
            daily_limit INTEGER DEFAULT 1000,
            used_today INTEGER DEFAULT 0,
            usage_date TEXT DEFAULT '',
            status TEXT DEFAULT 'active',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )


def get_central_ai_pool_status(tenant_id: str) -> Dict[str, Any]:
    """Return central master AI provider states, secrets (server-side only), and tenant partitions."""
    init_db()
    clean_tenant = normalize_tenant_id(tenant_id)
    with DBConnectionContext() as db:
        _ensure_central_ai_tables(db)
        db.execute("SELECT * FROM platform_central_ai_accounts ORDER BY provider ASC")
        raw_central = {str(r["provider"]).lower(): r for r in (db.fetchall() or [])}
        partitions = _ensure_tenant_partitions_from_central(db, clean_tenant)

    part_by_provider = {str(p["provider"]).lower(): p for p in partitions}
    providers: Dict[str, Dict[str, Any]] = {}
    any_configured = len(raw_central) > 0
    any_active = False

    for prov in CENTRAL_AI_PROVIDERS:
        c_row = raw_central.get(prov)
        info = _central_row_to_dict(c_row, prov)
        part = part_by_provider.get(prov)
        central_status = str(info.get("status") or "not_connected").lower()
        partition_status = str((part or {}).get("status") or "active").lower()
        if central_status == "active":
            any_active = True
        providers[prov] = {
            **info,
            "api_key_decrypted": _decrypt_central_secret(str((c_row or {}).get("secret_encrypted") or "")),
            "partition": part,
            "partition_status": partition_status,
            "is_usable": (
                (central_status == "active" and partition_status == "active")
                if any_configured
                else (prov == "antigravity" and partition_status == "active")
            ),
        }

    return {
        "tenant_id": clean_tenant,
        "has_central_config": any_configured,
        "central_pool_enabled": any_active if any_configured else True,
        "providers": providers,
    }


def consume_central_partition_quota(tenant_id: str, provider: str) -> Dict[str, Any]:
    """Validate central provider + tenant partition status and increment used_today."""
    prov = (provider or "").strip().lower()
    if prov not in CENTRAL_AI_PROVIDERS:
        return {"allowed": True, "reason": ""}

    init_db()
    clean_tenant = normalize_tenant_id(tenant_id)
    now = _now_iso()
    today = now[:10]

    with DBConnectionContext() as db:
        _ensure_central_ai_tables(db)
        db.execute("SELECT COUNT(*) AS cnt FROM platform_central_ai_accounts")
        cnt_row = db.fetchone() or {}
        has_any_central = int(cnt_row.get("cnt") or 0) > 0

        if not has_any_central:
            # Default fresh DB fallback: allow centralized antigravity without blocking legacy tests
            return {"allowed": True, "reason": ""}

        db.execute(
            "SELECT * FROM platform_central_ai_accounts WHERE provider = ? LIMIT 1",
            (prov,),
        )
        c_row = db.fetchone()
        if not c_row or str(c_row.get("status") or "").lower() != "active":
            return {
                "allowed": False,
                "reason": f"Central {prov.title()} is currently turned off by the platform Founder. Connect your own {prov.title()} or any model in Connections Hub to continue in realtime.",
            }

        _ensure_tenant_partitions_from_central(db, clean_tenant)
        db.execute(
            "SELECT * FROM tenant_ai_partitions WHERE tenant_id = ? AND provider = ? LIMIT 1",
            (clean_tenant, prov),
        )
        p_row = db.fetchone()
        if not p_row:
            return {
                "allowed": False,
                "reason": f"No active {prov.title()} partition found for workspace {clean_tenant}.",
            }
        if str(p_row.get("status") or "").lower() != "active":
            return {
                "allowed": False,
                "reason": f"Your workspace's central {prov.title()} partition is paused by the platform admin. Connect your own model in Connections Hub to continue.",
            }

        used_today = int(p_row.get("used_today") or 0)
        usage_date = str(p_row.get("usage_date") or "")
        daily_limit = int(p_row.get("daily_limit") or 1000)
        if usage_date != today:
            used_today = 0

        if daily_limit > 0 and used_today >= daily_limit:
            return {
                "allowed": False,
                "reason": f"Daily central {prov.title()} quota ({daily_limit}/day) reached for this workspace. Connect your own model in Connections Hub for unlimited BYOM usage.",
            }

        next_used = used_today + 1
        db.execute(
            "UPDATE tenant_ai_partitions SET used_today = ?, usage_date = ?, updated_at = ? WHERE id = ?",
            (next_used, today, now, p_row["id"]),
        )
        return {
            "allowed": True,
            "reason": "",
            "used_today": next_used,
            "daily_limit": daily_limit,
            "partition_key": p_row.get("partition_key") or "",
        }


def _is_platform_admin(
    tenant_id: str,
    account_email: str = "",
    request: Optional[Request] = None,
) -> bool:
    admin_email = (os.getenv("OMNI_PLATFORM_ADMIN_EMAIL") or "kishor.ruet.cse@gmail.com").strip().lower()
    admin_org = (os.getenv("OMNI_PLATFORM_ADMIN_ORG_ID") or "org_3NDgic1J1wgbalBcsUxzP3MMkgd").strip()
    if tenant_id in (admin_org, "default", "salon"):
        return True
    emails_to_check = [account_email]
    if request is not None:
        emails_to_check.extend(
            [
                request.headers.get("x-admin-email", ""),
                request.headers.get("x-workspace-owner-email", ""),
            ]
        )
    for email in emails_to_check:
        if email and email.strip().lower() == admin_email:
            return True
    return False


def _insert_partition_mcp_token(db: Any, clean_tenant: str, prov: str, now: str) -> str:
    """Create a scoped tenant MCP token inside an existing DB transaction (no nested SQLite lock)."""
    plaintext_token = f"ov_live_{secrets.token_hex(20)}"
    token_prefix = plaintext_token[:15]
    token_hash = _hash_mcp_token(plaintext_token)
    token_id = f"mcp_tok_{uuid.uuid4().hex[:14]}"
    scopes = ["mcp:read", "mcp:write", "crm:write", "messaging:send"]
    db.execute(
        """
        INSERT INTO tenant_mcp_tokens (
            id, tenant_id, label, token_prefix, token_hash, scopes_json,
            last_used_at, revoked_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, '', '', ?)
        """,
        (
            token_id,
            clean_tenant,
            f"Central {prov.title()} Partition",
            token_prefix,
            token_hash,
            json.dumps(scopes),
            now,
        ),
    )
    return token_id


def _ensure_tenant_partitions_from_central(db: Any, tenant_id: str) -> List[Dict[str, Any]]:
    _ensure_central_ai_tables(db)
    clean_tenant = normalize_tenant_id(tenant_id)
    now = _now_iso()
    today = now[:10]
    memory_ns = f"tenant:{clean_tenant}:brain"

    db.execute(
        "SELECT * FROM platform_central_ai_accounts WHERE status = 'active' ORDER BY provider ASC"
    )
    central_rows = db.fetchall() or []

    db.execute(
        "SELECT * FROM tenant_ai_partitions WHERE tenant_id = ? ORDER BY provider ASC",
        (clean_tenant,),
    )
    existing_by_provider = {
        str(r.get("provider") or "").lower(): r for r in (db.fetchall() or [])
    }

    for c_row in central_rows:
        prov = str(c_row.get("provider") or "").strip().lower()
        if prov not in CENTRAL_AI_PROVIDERS:
            continue
        if prov in existing_by_provider:
            part = existing_by_provider[prov]
            if not part.get("mcp_token_id"):
                tok_id = _insert_partition_mcp_token(db, clean_tenant, prov, now)
                db.execute(
                    "UPDATE tenant_ai_partitions SET mcp_token_id = ?, updated_at = ? WHERE id = ?",
                    (tok_id, now, part["id"]),
                )
            continue

        part_digest = hashlib.sha256(f"{clean_tenant}:{prov}".encode("utf-8")).hexdigest()[:12]
        partition_key = f"part_{part_digest}_{prov}"
        part_id = f"prt_{uuid.uuid4().hex[:12]}"
        tok_id = _insert_partition_mcp_token(db, clean_tenant, prov, now)
        default_limit = int(c_row.get("default_user_daily_limit") or 1000)
        db.execute(
            """
            INSERT INTO tenant_ai_partitions (
                id, tenant_id, provider, partition_key, memory_namespace,
                mcp_token_id, daily_limit, used_today, usage_date, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'active', ?, ?)
            """,
            (
                part_id,
                clean_tenant,
                prov,
                partition_key,
                memory_ns,
                tok_id,
                default_limit,
                today,
                now,
                now,
            ),
        )

    db.execute(
        "SELECT * FROM tenant_ai_partitions WHERE tenant_id = ? ORDER BY provider ASC",
        (clean_tenant,),
    )
    rows = db.fetchall() or []
    return [_partition_row_to_dict(r) for r in rows]


def _central_row_to_dict(row: Optional[Dict[str, Any]], provider: str) -> Dict[str, Any]:
    defaults = {
        "antigravity": "gemini-2.5-pro",
        "codex": "codex-mini-latest",
        "claude": "claude-sonnet-4-20250514",
    }
    if not row:
        return {
            "provider": provider,
            "connected": False,
            "account_email": "",
            "auth_mode": "mcp_bridge",
            "default_model": defaults.get(provider, ""),
            "has_secret": False,
            "secret_masked": "",
            "global_daily_limit": 50000,
            "default_user_daily_limit": 1000,
            "status": "not_connected",
            "updated_at": "",
        }
    return {
        "provider": row["provider"],
        "connected": str(row.get("status") or "").lower() == "active",
        "account_email": row.get("account_email") or "",
        "auth_mode": row.get("auth_mode") or "mcp_bridge",
        "default_model": row.get("default_model") or defaults.get(provider, ""),
        "has_secret": bool(row.get("secret_masked") or row.get("secret_hash")),
        "secret_masked": row.get("secret_masked") or "",
        "global_daily_limit": int(row.get("global_daily_limit") or 50000),
        "default_user_daily_limit": int(row.get("default_user_daily_limit") or 1000),
        "status": row.get("status") or "active",
        "updated_at": row.get("updated_at") or "",
    }


def _partition_row_to_dict(row: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "tenant_id": row["tenant_id"],
        "provider": row["provider"],
        "partition_key": row["partition_key"],
        "memory_namespace": row["memory_namespace"],
        "mcp_token_id": row.get("mcp_token_id") or "",
        "daily_limit": int(row.get("daily_limit") or 1000),
        "used_today": int(row.get("used_today") or 0),
        "usage_date": row.get("usage_date") or "",
        "status": row.get("status") or "active",
        "created_at": row.get("created_at") or "",
        "updated_at": row.get("updated_at") or "",
    }


@router.get("/central-accounts")
def get_central_ai_accounts(
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    init_db()
    is_admin = _is_platform_admin(resolved_tenant, request=request)

    with DBConnectionContext() as db:
        my_partitions = _ensure_tenant_partitions_from_central(db, resolved_tenant)
        db.execute("SELECT * FROM platform_central_ai_accounts ORDER BY provider ASC")
        c_rows = {str(r["provider"]).lower(): r for r in (db.fetchall() or [])}
        central_accounts = [_central_row_to_dict(c_rows.get(p), p) for p in CENTRAL_AI_PROVIDERS]

        all_partitions: List[Dict[str, Any]] = []
        if is_admin:
            db.execute(
                "SELECT * FROM tenant_ai_partitions ORDER BY updated_at DESC, tenant_id ASC, provider ASC LIMIT 200"
            )
            all_partitions = [_partition_row_to_dict(r) for r in (db.fetchall() or [])]

    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "is_platform_admin": is_admin,
        "central_accounts": central_accounts,
        "my_partitions": my_partitions,
        "all_partitions": all_partitions,
    }


@router.post("/central-accounts")
def upsert_central_ai_account(
    payload: CentralAiAccountUpsertPayload,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    if not _is_platform_admin(resolved_tenant, account_email=payload.account_email, request=request):
        raise HTTPException(status_code=403, detail="Platform admin privileges required to configure central AI pool.")

    prov = payload.provider.strip().lower()
    if prov not in CENTRAL_AI_PROVIDERS:
        raise HTTPException(status_code=400, detail=f"Provider must be one of {', '.join(CENTRAL_AI_PROVIDERS)}")

    now = _now_iso()
    raw_key = payload.api_key.strip()
    secret_masked = f"••••{raw_key[-4:]}" if len(raw_key) >= 4 else ("••••" if raw_key else "")
    secret_hash = _hash_mcp_token(raw_key) if raw_key else ""
    secret_encrypted = _encrypt_central_secret(raw_key) if raw_key else ""
    status_val = "paused" if payload.status.strip().lower() == "paused" else "active"

    init_db()
    with DBConnectionContext() as db:
        _ensure_central_ai_tables(db)
        db.execute("SELECT * FROM platform_central_ai_accounts WHERE provider = ? LIMIT 1", (prov,))
        existing = db.fetchone()
        if existing:
            keep_masked = secret_masked or str(existing.get("secret_masked") or "")
            keep_hash = secret_hash or str(existing.get("secret_hash") or "")
            keep_encrypted = secret_encrypted or str(existing.get("secret_encrypted") or "")
            db.execute(
                """
                UPDATE platform_central_ai_accounts
                SET account_email = ?, auth_mode = ?, default_model = ?, secret_masked = ?,
                    secret_hash = ?, secret_encrypted = ?, global_daily_limit = ?, default_user_daily_limit = ?,
                    status = ?, connected_by = ?, updated_at = ?
                WHERE provider = ?
                """,
                (
                    payload.account_email.strip().lower(),
                    payload.auth_mode.strip().lower() or "mcp_bridge",
                    payload.default_model.strip(),
                    keep_masked,
                    keep_hash,
                    keep_encrypted,
                    payload.global_daily_limit,
                    payload.default_user_daily_limit,
                    status_val,
                    resolved_tenant,
                    now,
                    prov,
                ),
            )
        else:
            db.execute(
                """
                INSERT INTO platform_central_ai_accounts (
                    provider, account_email, auth_mode, default_model, secret_masked, secret_hash,
                    secret_encrypted, global_daily_limit, default_user_daily_limit, status, connected_by, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    prov,
                    payload.account_email.strip().lower(),
                    payload.auth_mode.strip().lower() or "mcp_bridge",
                    payload.default_model.strip(),
                    secret_masked,
                    secret_hash,
                    secret_encrypted,
                    payload.global_daily_limit,
                    payload.default_user_daily_limit,
                    status_val,
                    resolved_tenant,
                    now,
                ),
            )
        my_partitions = _ensure_tenant_partitions_from_central(db, resolved_tenant)
        db.execute("SELECT * FROM platform_central_ai_accounts WHERE provider = ? LIMIT 1", (prov,))
        saved = db.fetchone()

    return {
        "status": "success",
        "central_account": _central_row_to_dict(saved, prov),
        "my_partitions": my_partitions,
    }


@router.post("/central-accounts/toggle-all")
def toggle_central_ai_pool(
    payload: CentralAiToggleAllPayload,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """Founder master switch to turn Central Claude / Codex / Antigravity ON or OFF for all users."""
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    if not _is_platform_admin(
        resolved_tenant,
        account_email=payload.account_email or "",
        request=request,
    ):
        raise HTTPException(status_code=403, detail="Platform admin privileges required.")

    target_providers = list(CENTRAL_AI_PROVIDERS)
    if payload.provider:
        prov = payload.provider.strip().lower()
        if prov not in CENTRAL_AI_PROVIDERS:
            raise HTTPException(status_code=400, detail=f"Provider must be one of {', '.join(CENTRAL_AI_PROVIDERS)}")
        target_providers = [prov]

    next_status = "active" if payload.enabled else "paused"
    now = _now_iso()
    admin_email = (
        (payload.account_email or "").strip().lower()
        or (os.getenv("OMNI_PLATFORM_ADMIN_EMAIL") or "kishor.ruet.cse@gmail.com").strip().lower()
    )
    defaults = {
        "antigravity": "gemini-2.5-pro",
        "codex": "codex-mini-latest",
        "claude": "claude-sonnet-4-20250514",
    }

    init_db()
    with DBConnectionContext() as db:
        _ensure_central_ai_tables(db)
        for prov in target_providers:
            db.execute("SELECT provider FROM platform_central_ai_accounts WHERE provider = ? LIMIT 1", (prov,))
            existing = db.fetchone()
            if existing:
                db.execute(
                    "UPDATE platform_central_ai_accounts SET status = ?, updated_at = ? WHERE provider = ?",
                    (next_status, now, prov),
                )
            else:
                db.execute(
                    """
                    INSERT INTO platform_central_ai_accounts (
                        provider, account_email, auth_mode, default_model, secret_masked, secret_hash,
                        secret_encrypted, global_daily_limit, default_user_daily_limit, status, connected_by, updated_at
                    ) VALUES (?, ?, 'mcp_bridge', ?, '', '', '', 50000, 1000, ?, ?, ?)
                    """,
                    (prov, admin_email, defaults.get(prov, ""), next_status, resolved_tenant, now),
                )
        my_partitions = _ensure_tenant_partitions_from_central(db, resolved_tenant)
        db.execute("SELECT * FROM platform_central_ai_accounts ORDER BY provider ASC")
        c_rows = {str(r["provider"]).lower(): r for r in (db.fetchall() or [])}
        central_accounts = [_central_row_to_dict(c_rows.get(p), p) for p in CENTRAL_AI_PROVIDERS]

    return {
        "status": "success",
        "enabled": payload.enabled,
        "central_accounts": central_accounts,
        "my_partitions": my_partitions,
    }


@router.post("/central-accounts/provision-all")
def provision_all_existing_tenants_central_partitions(
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """Backfill isolated Central Claude / Codex / Antigravity partitions for all known workspaces."""
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    if not _is_platform_admin(resolved_tenant, request=request):
        raise HTTPException(status_code=403, detail="Platform admin privileges required.")

    init_db()
    discovered: set[str] = {normalize_tenant_id(resolved_tenant)}
    admin_org = (os.getenv("OMNI_PLATFORM_ADMIN_ORG_ID") or "org_3NDgic1J1wgbalBcsUxzP3MMkgd").strip()
    if admin_org:
        discovered.add(admin_org)

    tenant_tables = (
        "workspace_model_accounts",
        "tenant_ai_connections",
        "tenant_shared_memory",
        "tenant_mcp_tokens",
        "tenant_ai_partitions",
        "workspace_sites",
    )
    for tbl in tenant_tables:
        try:
            with DBConnectionContext() as scan_db:
                scan_db.execute(
                    f"SELECT DISTINCT tenant_id FROM {tbl} WHERE tenant_id IS NOT NULL AND tenant_id != '' LIMIT 500"
                )
                for row in scan_db.fetchall() or []:
                    tid = str(row.get("tenant_id") or "").strip()
                    if tid:
                        discovered.add(normalize_tenant_id(tid))
        except Exception:
            continue

    with DBConnectionContext() as db:
        _ensure_central_ai_tables(db)
        provisioned_tenants = 0
        for tid in sorted(discovered):
            _ensure_tenant_partitions_from_central(db, tid)
            provisioned_tenants += 1

        db.execute(
            "SELECT * FROM tenant_ai_partitions ORDER BY updated_at DESC, tenant_id ASC, provider ASC LIMIT 200"
        )
        all_partitions = [_partition_row_to_dict(r) for r in (db.fetchall() or [])]

    return {
        "status": "success",
        "provisioned_tenants": provisioned_tenants,
        "all_partitions": all_partitions,
    }


@router.post("/central-accounts/provision-me")
def provision_my_central_partitions(
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    init_db()
    with DBConnectionContext() as db:
        partitions = _ensure_tenant_partitions_from_central(db, resolved_tenant)
    return {"status": "success", "tenant_id": resolved_tenant, "my_partitions": partitions}


@router.post("/central-accounts/partitions/{target_tenant_id}")
def update_tenant_ai_partition(
    target_tenant_id: str,
    payload: TenantPartitionUpdatePayload,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_management_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    if not _is_platform_admin(resolved_tenant, request=request):
        raise HTTPException(status_code=403, detail="Platform admin privileges required.")

    prov = payload.provider.strip().lower()
    clean_target = normalize_tenant_id(target_tenant_id)
    now = _now_iso()
    init_db()
    with DBConnectionContext() as db:
        _ensure_central_ai_tables(db)
        db.execute(
            "SELECT * FROM tenant_ai_partitions WHERE tenant_id = ? AND provider = ? LIMIT 1",
            (clean_target, prov),
        )
        row = db.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Tenant partition not found")

        new_limit = payload.daily_limit if payload.daily_limit is not None else int(row.get("daily_limit") or 1000)
        new_status = (
            payload.status.strip().lower()
            if payload.status and payload.status.strip().lower() in ("active", "paused")
            else str(row.get("status") or "active")
        )
        db.execute(
            "UPDATE tenant_ai_partitions SET daily_limit = ?, status = ?, updated_at = ? WHERE id = ?",
            (new_limit, new_status, now, row["id"]),
        )
        db.execute("SELECT * FROM tenant_ai_partitions WHERE id = ? LIMIT 1", (row["id"],))
        updated = db.fetchone()

    return {"status": "success", "partition": _partition_row_to_dict(updated)}
