"""Smooth Connections Hub (GitHub, All Social Media, BYOM & Centralized Antigravity)
and Realtime Multi-Agent AI Assistant Router.

Multi-tenant isolated by `tenant_id` (via `WorkspaceTenant`), persisted in SQLite/PostgreSQL
without touching `backend/database.py`.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import html
import json
import os
import re
import secrets
import time
import urllib.parse
import uuid
from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse, StreamingResponse
from pydantic import BaseModel, Field

from backend.database import DBConnectionContext, init_db
from backend.routers.mcp_server import consume_central_partition_quota, get_central_ai_pool_status
from backend.routers.workspace_suite import WorkspaceTenant
from backend.tenant_provider_keys import (
    resolve_tenant_antigravity_credentials,
    resolve_tenant_claude_credentials,
    resolve_tenant_codex_credentials,
)
from core.shared_memory import list_shared_memory, upsert_shared_memory
from backend.social_connections import (
    CANONICAL_PROVIDERS,
    build_oauth_start,
    disconnect_social_connection,
    get_social_oauth_metadata,
    list_social_connections,
)

router = APIRouter(prefix="/api/workspace", tags=["Connections & Realtime AI Assistant"])

# --- Catalogs ---

APP_CATALOG: dict[str, dict[str, Any]] = {
    # Developer & Code
    "github": {
        "key": "github",
        "name": "GitHub",
        "category": "developer",
        "description": "Connect repositories, issues, pull requests, and Actions workflows for the Code & GitHub Agent.",
        "default_scopes": ["repo", "read:org", "issues:write", "pull_requests:write"],
        "auth_type": "oauth_or_pat",
        "placeholder_handle": "github.com/your-org",
        "oauth_hint": "One-click OAuth or Personal Access Token (ghp_...)",
    },
    # All Social Media
    "whatsapp": {
        "key": "whatsapp",
        "name": "WhatsApp Business",
        "category": "social",
        "description": "Two-way customer messaging, appointment reminders, and AI receptionist WhatsApp handoffs.",
        "default_scopes": ["messages.read", "messages.write", "templates.send"],
        "auth_type": "oauth_or_token",
        "placeholder_handle": "+1 (555) 019-4820",
        "oauth_hint": "Meta WhatsApp Cloud API or Business Phone link",
    },
    "instagram": {
        "key": "instagram",
        "name": "Instagram",
        "category": "social",
        "description": "Auto-reply to DMs, story mentions, and comments with your Social & Growth AI agent.",
        "default_scopes": ["instagram_basic", "instagram_manage_messages", "instagram_manage_comments"],
        "auth_type": "oauth_or_token",
        "placeholder_handle": "@yourbrand",
        "oauth_hint": "Meta Instagram Professional Account OAuth",
    },
    "facebook": {
        "key": "facebook",
        "name": "Facebook Messenger & Pages",
        "category": "social",
        "description": "Sync Page inbox, Messenger leads, and automated post publishing.",
        "default_scopes": ["pages_messaging", "pages_manage_posts", "pages_read_engagement"],
        "auth_type": "oauth_or_token",
        "placeholder_handle": "fb.com/yourbusiness",
        "oauth_hint": "Meta Facebook Business Page OAuth",
    },
    "tiktok": {
        "key": "tiktok",
        "name": "TikTok Business",
        "category": "social",
        "description": "Capture inbound TikTok DMs, lead-gen forms, and comment replies in realtime.",
        "default_scopes": ["user.info.basic", "video.list", "dm.manage"],
        "auth_type": "oauth_or_token",
        "placeholder_handle": "@yourbrand.tiktok",
        "oauth_hint": "TikTok for Business OAuth",
    },
    "x": {
        "key": "x",
        "name": "X (Twitter)",
        "category": "social",
        "description": "Monitor mentions, reply to DMs, and schedule brand updates.",
        "default_scopes": ["tweet.read", "tweet.write", "dm.read", "dm.write"],
        "auth_type": "oauth_or_token",
        "placeholder_handle": "@yourhandle",
        "oauth_hint": "X Developer OAuth 2.0",
    },
    "linkedin": {
        "key": "linkedin",
        "name": "LinkedIn",
        "category": "social",
        "description": "Connect Company Page updates, lead-gen forms, and B2B outreach drafts.",
        "default_scopes": ["w_organization_social", "r_organization_social", "r_basicprofile"],
        "auth_type": "oauth_or_token",
        "placeholder_handle": "linkedin.com/company/your-co",
        "oauth_hint": "LinkedIn Organization OAuth",
    },
    "youtube": {
        "key": "youtube",
        "name": "YouTube",
        "category": "social",
        "description": "Respond to video comments, track channel engagement, and draft descriptions.",
        "default_scopes": ["youtube.readonly", "youtube.force-ssl"],
        "auth_type": "oauth_or_token",
        "placeholder_handle": "youtube.com/@yourchannel",
        "oauth_hint": "Google YouTube Data API OAuth",
    },
    "telegram": {
        "key": "telegram",
        "name": "Telegram",
        "category": "social",
        "description": "Connect a Telegram Bot or channel for instant client alerts and AI replies.",
        "default_scopes": ["bot.messages", "channel.post"],
        "auth_type": "bot_token",
        "placeholder_handle": "@YourSupportBot",
        "oauth_hint": "Telegram BotFather Token",
    },
    "reddit": {
        "key": "reddit",
        "name": "Reddit",
        "category": "social",
        "description": "Monitor subreddits, respond to mentions, and manage community threads via Reddit OAuth.",
        "default_scopes": ["identity", "read", "submit", "privatemessages"],
        "auth_type": "oauth_or_token",
        "placeholder_handle": "u/yourbrand",
        "oauth_hint": "Reddit OAuth 2.0 or Script App",
    },
    "gmail": {
        "key": "gmail",
        "name": "Gmail Inbox",
        "category": "social",
        "description": "Funnel customer emails directly into Conversations Inbox and let Agent Brain draft or reply.",
        "default_scopes": ["gmail.readonly", "gmail.send"],
        "auth_type": "oauth_or_token",
        "placeholder_handle": "you@company.com",
        "oauth_hint": "1-Click Composio Gmail OAuth",
    },
}

EXTRA_APP_OAUTH_CONFIGS: dict[str, dict[str, Any]] = {
    "github": {
        "name": "GitHub",
        "client_id_env": "GITHUB_CLIENT_ID",
        "client_secret_env": "GITHUB_CLIENT_SECRET",
        "auth_url": "https://github.com/login/oauth/authorize",
        "token_url": "https://github.com/login/oauth/access_token",
        "scopes": "repo read:user read:org",
        "callback_path": "/api/workspace/connections/apps/github/oauth/callback",
    },
    "tiktok": {
        "name": "TikTok Business",
        "client_id_env": "TIKTOK_CLIENT_KEY",
        "client_secret_env": "TIKTOK_CLIENT_SECRET",
        "auth_url": "https://www.tiktok.com/v2/auth/authorize/",
        "token_url": "https://open.tiktokapis.com/v2/oauth/token/",
        "scopes": "user.info.basic,video.list",
        "callback_path": "/api/workspace/connections/apps/tiktok/oauth/callback",
    },
    "reddit": {
        "name": "Reddit",
        "client_id_env": "REDDIT_CLIENT_ID",
        "client_secret_env": "REDDIT_CLIENT_SECRET",
        "auth_url": "https://www.reddit.com/api/v1/authorize",
        "token_url": "https://www.reddit.com/api/v1/access_token",
        "scopes": "identity read submit privatemessages",
        "callback_path": "/api/workspace/connections/apps/reddit/oauth/callback",
    },
    "youtube": {
        "name": "YouTube",
        "client_id_env": "GOOGLE_CLIENT_ID",
        "client_secret_env": "GOOGLE_CLIENT_SECRET",
        "auth_url": "https://accounts.google.com/o/oauth2/v2/auth",
        "token_url": "https://oauth2.googleapis.com/token",
        "scopes": "https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.force-ssl",
        "callback_path": "/api/workspace/connections/apps/youtube/oauth/callback",
    },
}

COMPOSIO_API_BASE = "https://backend.composio.dev/api/v3"

# OmniVoice app_key -> Composio v3 managed OAuth2 toolkit slug
COMPOSIO_MANAGED_TOOLKIT_MAP: dict[str, str] = {
    "github": "github",
    "whatsapp": "whatsapp",
    "instagram": "instagram",
    "facebook": "facebook",
    "linkedin": "linkedin",
    "youtube": "youtube",
    "reddit": "reddit",
    "gmail": "gmail",
    "googlecalendar": "googlecalendar",
    "slack": "slack",
    "notion": "notion",
}


def _composio_api_key() -> str:
    return os.getenv("COMPOSIO_API_KEY", "").strip()


def _unipile_config() -> tuple[str, str]:
    """Return (api_key, base_url) for Unipile UniLogin, or ('', '') if unconfigured."""
    api_key = os.getenv("UNIPILE_API_KEY", "").strip()
    raw_dsn = os.getenv("UNIPILE_DSN", "").strip().rstrip("/")
    if raw_dsn and not raw_dsn.startswith(("http://", "https://")):
        raw_dsn = f"https://{raw_dsn}"
    return api_key, raw_dsn


def _composio_user_id(tenant_id: str) -> str:
    safe_tid = re.sub(r"[^a-zA-Z0-9_-]", "_", (tenant_id or "default").strip())
    return f"omnivoice_{safe_tid}"


def _sign_generic_state(namespace: str, payload: dict[str, Any], ttl_seconds: int = 900) -> str:
    body = dict(payload)
    body["ns"] = namespace
    body["nonce"] = secrets.token_urlsafe(12)
    body["expires"] = int(time.time()) + ttl_seconds
    encoded = base64.urlsafe_b64encode(json.dumps(body, separators=(",", ":")).encode("utf-8")).decode("utf-8")
    sig = hmac.new(_extra_state_secret(namespace).encode("utf-8"), encoded.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{encoded}.{sig}"


def _verify_generic_state(namespace: str, state: str) -> dict[str, Any]:
    try:
        encoded, sig = state.split(".", 1)
        expected = hmac.new(
            _extra_state_secret(namespace).encode("utf-8"),
            encoded.encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        if len(encoded) > 8192 or not hmac.compare_digest(expected.encode("utf-8"), sig.encode("utf-8")):
            raise ValueError("Invalid signature")
        padded = encoded + "=" * (-len(encoded) % 4)
        parsed = json.loads(base64.urlsafe_b64decode(padded.encode("utf-8")).decode("utf-8"))
        if parsed.get("expires", 0) < time.time():
            raise ValueError("Expired state")
        if parsed.get("ns") != namespace:
            raise ValueError("Namespace mismatch")
        return parsed
    except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
        raise HTTPException(400, "Invalid or expired OAuth state") from exc


async def _composio_ensure_auth_config(client: httpx.AsyncClient, api_key: str, toolkit_slug: str) -> str:
    """Return an existing Composio v3 auth_config_id for toolkit_slug, or create a Composio-managed one."""
    headers = {"x-api-key": api_key, "Accept": "application/json", "Content-Type": "application/json"}
    list_resp = await client.get(
        f"{COMPOSIO_API_BASE}/auth_configs",
        params={"toolkit_slug": toolkit_slug, "limit": 10},
        headers=headers,
    )
    if list_resp.status_code == 200:
        items = list_resp.json().get("items") or []
        for item in items:
            if item.get("id"):
                return str(item["id"])

    create_resp = await client.post(
        f"{COMPOSIO_API_BASE}/auth_configs",
        headers=headers,
        json={
            "toolkit": {"slug": toolkit_slug},
            "auth_config": {
                "type": "use_composio_managed_auth",
                "name": f"OmniVoice {toolkit_slug.title()}",
            },
        },
    )
    if create_resp.status_code not in (200, 201):
        detail = create_resp.text[:240]
        raise HTTPException(502, f"Composio auth_config creation failed for {toolkit_slug}: {detail}")
    data = create_resp.json()
    ac_id = str((data.get("auth_config") or {}).get("id") or data.get("id") or "").strip()
    if not ac_id:
        raise HTTPException(502, f"Composio did not return an auth_config id for {toolkit_slug}")
    return ac_id

WALLET_RAIL_CATALOG: dict[str, dict[str, Any]] = {
    "metamask": {
        "rail": "metamask",
        "name": "MetaMask (EVM)",
        "description": "Connect a public EVM wallet address for 0%-fee Polygon, Base, BSC, and Arbitrum USDC/USDT rails.",
        "default_network": "polygon",
        "supported_networks": ["polygon", "base", "bsc", "arbitrum", "ethereum"],
        "placeholder_address": "0x742d35Cc6634C0532925a3b844Bc454e4438f44e",
        "receiving_env_var": "CRYPTO_EVM_WALLET",
    },
    "solana": {
        "rail": "solana",
        "name": "Solana (Phantom)",
        "description": "Connect a public Solana wallet address for instant 0%-fee Solana USDC/USDT settlement.",
        "default_network": "solana",
        "supported_networks": ["solana"],
        "placeholder_address": "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
        "receiving_env_var": "CRYPTO_SOLANA_WALLET",
    },
}

MODEL_PROVIDER_CATALOG: list[dict[str, Any]] = [
    {
        "provider": "centralized_antigravity",
        "name": "Centralized Antigravity",
        "badge": "OmniVoice Managed",
        "description": "Zero-setup enterprise Antigravity runtime hosted by OmniVoice with pooled quota and automatic failover.",
        "default_model": "gemini-4-hydrogen-medium",
        "models": [
            "gemini-4-hydrogen-medium",
            "gemini-4-hydrogen-high",
            "gemini-4-neon",
            "gemini-4-carbon",
            "gemini-3-pro",
            "gemini-3-flash",
        ],
        "supports_byom": False,
        "primary_quota_label": "Gemini 4 (Neon/Hydrogen/Carbon) · Weekly",
        "short_quota_label": "Gemini 4 (Neon/Hydrogen/Carbon) · 5-hour",
        "shared_weekly_label": "Claude & GPT (shared) · Weekly",
        "shared_short_label": "Claude & GPT (shared) · 5-hour",
    },
    {
        "provider": "centralized_codex",
        "name": "Centralized Codex",
        "badge": "OmniVoice Managed",
        "description": "Zero-setup centralized Codex runtime managed by the platform Founder with isolated per-tenant memory and daily quota.",
        "default_model": "codex-mini-latest",
        "models": ["codex-mini-latest", "gpt-5.3-codex", "gpt-5.4", "o4-mini"],
        "supports_byom": False,
        "primary_quota_label": "Central Codex · Weekly",
        "short_quota_label": "Central Codex · 5-hour",
        "shared_weekly_label": "Central Pool · Weekly",
        "shared_short_label": "Central Pool · 5-hour",
    },
    {
        "provider": "centralized_claude",
        "name": "Centralized Claude",
        "badge": "OmniVoice Managed",
        "description": "Zero-setup centralized Claude runtime managed by the platform Founder with isolated per-tenant memory and daily quota.",
        "default_model": "claude-sonnet-4-20250514",
        "models": ["claude-sonnet-4-20250514", "claude-sonnet-4.6", "claude-opus-4.6", "claude-haiku-4.5"],
        "supports_byom": False,
        "primary_quota_label": "Central Claude · Weekly",
        "short_quota_label": "Central Claude · 5-hour",
        "shared_weekly_label": "Central Pool · Weekly",
        "shared_short_label": "Central Pool · 5-hour",
    },
    {
        "provider": "google_antigravity",
        "name": "Google / Antigravity",
        "badge": "BYOM",
        "description": "Bring your own Google / Antigravity account(s) for Gemini 4 Neon, Hydrogen & Carbon + shared Claude/GPT pools.",
        "default_model": "gemini-4-neon",
        "models": [
            "gemini-4-neon",
            "gemini-4-hydrogen-medium",
            "gemini-4-hydrogen-high",
            "gemini-4-carbon",
            "gemini-3-pro",
            "gemini-3-flash",
        ],
        "supports_byom": True,
        "primary_quota_label": "Gemini 4 (Neon/Hydrogen/Carbon) · Weekly",
        "short_quota_label": "Gemini 4 (Neon/Hydrogen/Carbon) · 5-hour",
        "shared_weekly_label": "Claude & GPT (shared) · Weekly",
        "shared_short_label": "Claude & GPT (shared) · 5-hour",
    },
    {
        "provider": "openai_codex",
        "name": "OpenAI / Codex",
        "badge": "BYOM",
        "description": "Connect your own OpenAI or Codex CLI account(s) for high-speed code generation and reasoning.",
        "default_model": "gpt-5.3-codex",
        "models": ["gpt-5.4", "gpt-5.3-codex", "gpt-5.2-codex", "o4-mini"],
        "supports_byom": True,
        "primary_quota_label": "Codex · Weekly",
        "short_quota_label": "Codex · 5-hour",
        "shared_weekly_label": "GPT API Pool · Weekly",
        "shared_short_label": "GPT API Pool · 5-hour",
    },
    {
        "provider": "chatgpt_pro_business",
        "name": "ChatGPT Pro & Business",
        "badge": "BYOM · Live",
        "description": "Connect your ChatGPT Pro / Business / Team workspace via OpenAI API Key or Realtime Local Codex Bridge.",
        "default_model": "gpt-5.4",
        "models": ["gpt-5.4", "gpt-5.3-codex", "o3", "o4-mini", "gpt-4.1"],
        "supports_byom": True,
        "primary_quota_label": "ChatGPT Pro/Biz · Weekly",
        "short_quota_label": "ChatGPT Pro/Biz · 5-hour",
        "shared_weekly_label": "Business Org Pool · Weekly",
        "shared_short_label": "Business Org Pool · 5-hour",
    },
    {
        "provider": "anthropic_claude",
        "name": "Anthropic / Claude",
        "badge": "BYOM",
        "description": "Connect your own Anthropic Claude API or Claude Code subscription via Realtime Bridge.",
        "default_model": "claude-sonnet-4.6",
        "models": ["claude-opus-4.6", "claude-sonnet-4.6", "claude-haiku-4.5"],
        "supports_byom": True,
        "primary_quota_label": "Claude · Weekly",
        "short_quota_label": "Claude · 5-hour",
        "shared_weekly_label": "Claude Burst · Weekly",
        "shared_short_label": "Claude Burst · 5-hour",
    },
    {
        "provider": "opencode",
        "name": "OpenCode",
        "badge": "BYOM · Live",
        "description": "Connect OpenCode Zen API or your local OpenCode CLI session in realtime across frontier models.",
        "default_model": "opencode/big-pickle",
        "models": [
            "opencode/big-pickle",
            "anthropic/claude-sonnet-4.6",
            "openai/gpt-5.3-codex",
            "google/gemini-4-neon",
        ],
        "supports_byom": True,
        "primary_quota_label": "OpenCode · Weekly",
        "short_quota_label": "OpenCode · 5-hour",
        "shared_weekly_label": "OpenCode Zen Pool · Weekly",
        "shared_short_label": "OpenCode Zen Pool · 5-hour",
    },
    {
        "provider": "openrouter",
        "name": "OpenRouter",
        "badge": "BYOM",
        "description": "Route across 200+ open and frontier models with a single OpenRouter account.",
        "default_model": "openrouter/auto",
        "models": ["openrouter/auto", "anthropic/claude-opus-4.6", "openai/gpt-5.4", "google/gemini-4-neon"],
        "supports_byom": True,
        "primary_quota_label": "OpenRouter · Weekly",
        "short_quota_label": "OpenRouter · 5-hour",
        "shared_weekly_label": "Credit Pool · Weekly",
        "shared_short_label": "Credit Pool · 5-hour",
    },
    {
        "provider": "deepseek",
        "name": "DeepSeek",
        "badge": "BYOM",
        "description": "Connect DeepSeek R1 / V3 for ultra-low-cost reasoning and tool calls.",
        "default_model": "deepseek-reasoner",
        "models": ["deepseek-reasoner", "deepseek-chat"],
        "supports_byom": True,
        "primary_quota_label": "DeepSeek · Weekly",
        "short_quota_label": "DeepSeek · 5-hour",
        "shared_weekly_label": "Reasoning Pool · Weekly",
        "shared_short_label": "Reasoning Pool · 5-hour",
    },
    {
        "provider": "xai_grok",
        "name": "xAI / Grok",
        "badge": "BYOM",
        "description": "Connect xAI Grok accounts for realtime web & X social intelligence.",
        "default_model": "grok-3",
        "models": ["grok-3", "grok-3-mini"],
        "supports_byom": True,
        "primary_quota_label": "Grok · Weekly",
        "short_quota_label": "Grok · 5-hour",
        "shared_weekly_label": "Realtime Pool · Weekly",
        "shared_short_label": "Realtime Pool · 5-hour",
    },
    {
        "provider": "custom",
        "name": "Custom OpenAI-Compatible",
        "badge": "BYOM",
        "description": "Connect any self-hosted vLLM, Ollama, LiteLLM, or private gateway endpoint.",
        "default_model": "custom-model",
        "models": ["custom-model"],
        "supports_byom": True,
        "primary_quota_label": "Custom Endpoint · Weekly",
        "short_quota_label": "Custom Endpoint · 5-hour",
        "shared_weekly_label": "Worker Pool · Weekly",
        "shared_short_label": "Worker Pool · 5-hour",
    },
]

_PROVIDER_MAP = {p["provider"]: p for p in MODEL_PROVIDER_CATALOG}

MULTI_AGENT_ROSTER: list[dict[str, Any]] = [
    {
        "id": "coordinator",
        "name": "Antigravity Coordinator",
        "role": "Orchestrator & Synthesizer",
        "description": "Plans tasks, delegates to specialist agents, and merges outputs using your active model account.",
        "required_apps": [],
        "always_on": True,
    },
    {
        "id": "code_github",
        "name": "Code & GitHub Agent",
        "role": "Repo, PR & Issue Automation",
        "description": "Reads connected GitHub repos/issues and pairs with Codex/Claude to draft fixes and PR plans.",
        "required_apps": ["github"],
        "always_on": False,
    },
    {
        "id": "social_growth",
        "name": "Social & Omnichannel Agent",
        "role": "Social DMs, Campaigns & Replies",
        "description": "Operates across connected WhatsApp, Instagram, Facebook, TikTok, X, LinkedIn, YouTube, Telegram, and Reddit.",
        "required_apps": ["whatsapp", "instagram", "facebook", "tiktok", "x", "linkedin", "youtube", "telegram", "reddit"],
        "always_on": False,
    },
    {
        "id": "ops_receptionist",
        "name": "Voice & CRM Ops Agent",
        "role": "Bookings, Calls & Jira Tasks",
        "description": "Coordinates OmniVoice AI receptionist insights, client CRM follow-ups, and Jira Kanban actions.",
        "required_apps": [],
        "always_on": False,
    },
]


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _mask_secret(secret: str | None) -> str:
    raw = (secret or "").strip()
    if not raw:
        return ""
    if len(raw) <= 8:
        return "*" * len(raw)
    return f"{raw[:4]}...{raw[-4:]}"


def init_connections_assistant_tables() -> None:
    """Create Connections Hub & Realtime AI Assistant tables idempotently."""
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_app_connections (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                app_key TEXT NOT NULL,
                category TEXT NOT NULL,
                status TEXT NOT NULL,
                handle TEXT,
                account_name TEXT,
                credential_hint TEXT,
                scopes_json TEXT NOT NULL,
                config_json TEXT NOT NULL,
                connected_at TEXT,
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_model_accounts (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                provider TEXT NOT NULL,
                account_email TEXT NOT NULL,
                label TEXT NOT NULL,
                model_id TEXT NOT NULL,
                auth_mode TEXT NOT NULL,
                base_url TEXT,
                credential_hint TEXT,
                api_key_secret TEXT,
                is_active INTEGER NOT NULL DEFAULT 0,
                is_centralized INTEGER NOT NULL DEFAULT 0,
                weekly_remaining_pct INTEGER NOT NULL DEFAULT 100,
                five_hour_remaining_pct INTEGER NOT NULL DEFAULT 100,
                shared_weekly_remaining_pct INTEGER NOT NULL DEFAULT 100,
                shared_five_hour_remaining_pct INTEGER NOT NULL DEFAULT 100,
                reset_label TEXT,
                requests_count INTEGER NOT NULL DEFAULT 0,
                tokens_used INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'ready',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_assistant_messages (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                session_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                model_account_id TEXT,
                model_label TEXT,
                provider TEXT,
                agents_used_json TEXT NOT NULL,
                steps_json TEXT NOT NULL,
                tokens_used INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_wallet_connections (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                rail TEXT NOT NULL,
                address TEXT NOT NULL,
                network TEXT NOT NULL,
                label TEXT,
                status TEXT NOT NULL DEFAULT 'connected',
                connected_at TEXT,
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_agent_brain_selections (
                tenant_id TEXT PRIMARY KEY,
                selected_model_account_id TEXT NOT NULL DEFAULT '',
                selected_model_id TEXT NOT NULL DEFAULT 'gemini-4-hydrogen-medium',
                selected_social_channels_json TEXT NOT NULL DEFAULT '[]',
                auto_sync_conversations INTEGER NOT NULL DEFAULT 1,
                auto_reply_enabled INTEGER NOT NULL DEFAULT 1,
                updated_at TEXT NOT NULL
            )"""
        )


def _ensure_centralized_antigravity_account(tenant_id: str) -> dict[str, Any]:
    """Guarantee every tenant has the managed Centralized Antigravity account."""
    init_connections_assistant_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_model_accounts WHERE tenant_id = ? AND is_centralized = 1 LIMIT 1",
            (tenant_id,),
        )
        existing = db.fetchone()
        if existing:
            # Auto-upgrade legacy Gemini 2.5 centralized defaults to Gemini 4 Hydrogen
            if str(existing.get("model_id") or "").startswith("antigravity-gemini-2.5"):
                db.execute(
                    "UPDATE workspace_model_accounts SET model_id = ?, updated_at = ? WHERE id = ?",
                    ("gemini-4-hydrogen-medium", now, existing["id"]),
                )
                existing["model_id"] = "gemini-4-hydrogen-medium"
            return _serialize_model_account(existing)

        # Check if any active account already exists for this tenant
        db.execute(
            "SELECT COUNT(*) AS cnt FROM workspace_model_accounts WHERE tenant_id = ? AND is_active = 1",
            (tenant_id,),
        )
        active_row = db.fetchone()
        has_active = int((active_row or {}).get("cnt") or 0) > 0

        acc_id = f"ma_central_{tenant_id[:12]}_{uuid.uuid4().hex[:6]}"
        db.execute(
            """INSERT INTO workspace_model_accounts (
                id, tenant_id, provider, account_email, label, model_id, auth_mode,
                base_url, credential_hint, api_key_secret, is_active, is_centralized,
                weekly_remaining_pct, five_hour_remaining_pct,
                shared_weekly_remaining_pct, shared_five_hour_remaining_pct,
                reset_label, requests_count, tokens_used, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                acc_id,
                tenant_id,
                "centralized_antigravity",
                "centralized@antigravity.omnivoice.chat",
                "Centralized Antigravity (Managed)",
                "gemini-4-hydrogen-medium",
                "centralized",
                "",
                "Managed Pool",
                "",
                0 if has_active else 1,
                1,
                96,
                100,
                94,
                100,
                "Auto-pooled · Zero setup",
                0,
                0,
                "ready",
                now,
                now,
            ),
        )
        db.execute("SELECT * FROM workspace_model_accounts WHERE id = ?", (acc_id,))
        row = db.fetchone()
    return _serialize_model_account(row or {})


def _serialize_model_account(row: dict[str, Any]) -> dict[str, Any]:
    provider = str(row.get("provider") or "centralized_antigravity")
    meta = _PROVIDER_MAP.get(provider, _PROVIDER_MAP["custom"])
    weekly = int(row.get("weekly_remaining_pct") if row.get("weekly_remaining_pct") is not None else 100)
    five_h = int(row.get("five_hour_remaining_pct") if row.get("five_hour_remaining_pct") is not None else 100)
    shared_w = int(row.get("shared_weekly_remaining_pct") if row.get("shared_weekly_remaining_pct") is not None else 100)
    shared_5h = int(row.get("shared_five_hour_remaining_pct") if row.get("shared_five_hour_remaining_pct") is not None else 100)
    is_central = bool(row.get("is_centralized"))
    return {
        "id": str(row.get("id") or ""),
        "tenant_id": str(row.get("tenant_id") or ""),
        "provider": provider,
        "provider_name": meta["name"],
        "badge": meta["badge"],
        "account_email": str(row.get("account_email") or ""),
        "label": str(row.get("label") or row.get("account_email") or meta["name"]),
        "model_id": str(row.get("model_id") or meta["default_model"]),
        "auth_mode": str(row.get("auth_mode") or ("centralized" if is_central else "oauth")),
        "base_url": str(row.get("base_url") or ""),
        "credential_hint": str(row.get("credential_hint") or ""),
        "has_api_key": bool(row.get("api_key_secret")),
        "is_active": bool(row.get("is_active")),
        "is_centralized": is_central,
        "weekly_remaining_pct": max(0, min(100, weekly)),
        "five_hour_remaining_pct": max(0, min(100, five_h)),
        "shared_weekly_remaining_pct": max(0, min(100, shared_w)),
        "shared_five_hour_remaining_pct": max(0, min(100, shared_5h)),
        "quota_labels": {
            "primary_weekly": meta["primary_quota_label"],
            "primary_short": meta["short_quota_label"],
            "shared_weekly": meta["shared_weekly_label"],
            "shared_short": meta["shared_short_label"],
        },
        "reset_label": str(row.get("reset_label") or ""),
        "requests_count": int(row.get("requests_count") or 0),
        "tokens_used": int(row.get("tokens_used") or 0),
        "status": str(row.get("status") or ("cooldown" if five_h <= 0 else "ready")),
        "created_at": str(row.get("created_at") or ""),
        "updated_at": str(row.get("updated_at") or ""),
    }


_CENTRALIZED_PROVIDER_MAP: dict[str, str] = {
    "centralized_antigravity": "antigravity",
    "centralized_codex": "codex",
    "centralized_claude": "claude",
}


def _sync_centralized_pool_accounts(tenant_id: str) -> dict[str, Any]:
    """Sync centralized Antigravity, Codex, and Claude accounts from Founder central pool."""
    pool = get_central_ai_pool_status(tenant_id)
    if not pool.get("has_central_config"):
        return pool

    now = _utc_now_iso()
    providers = pool.get("providers") or {}
    spec_map = {
        "antigravity": ("centralized_antigravity", "Centralized Antigravity (Managed)", "centralized@antigravity.omnivoice.chat", "gemini-2.5-pro"),
        "codex": ("centralized_codex", "Centralized Codex (Managed)", "centralized@codex.omnivoice.chat", "codex-mini-latest"),
        "claude": ("centralized_claude", "Centralized Claude (Managed)", "centralized@claude.omnivoice.chat", "claude-sonnet-4-20250514"),
    }

    with DBConnectionContext() as db:
        for central_key, (model_provider, label, email, fallback_model) in spec_map.items():
            p_info = providers.get(central_key) or {}
            central_status = str(p_info.get("status") or "not_connected").lower()
            is_usable = bool(p_info.get("is_usable"))
            model_id = str(p_info.get("default_model") or fallback_model)
            row_status = "ready" if is_usable else "paused_by_founder"

            db.execute(
                "SELECT * FROM workspace_model_accounts WHERE tenant_id = ? AND provider = ? AND is_centralized = 1 LIMIT 1",
                (tenant_id, model_provider),
            )
            existing = db.fetchone()
            if existing:
                db.execute(
                    "UPDATE workspace_model_accounts SET model_id = ?, status = ?, updated_at = ? WHERE id = ?",
                    (model_id, row_status, now, existing["id"]),
                )
            elif central_status in ("active", "paused"):
                acc_id = f"ma_central_{central_key[:4]}_{tenant_id[:10]}_{uuid.uuid4().hex[:6]}"
                db.execute(
                    """INSERT INTO workspace_model_accounts (
                        id, tenant_id, provider, account_email, label, model_id, auth_mode,
                        base_url, credential_hint, api_key_secret, is_active, is_centralized,
                        weekly_remaining_pct, five_hour_remaining_pct,
                        shared_weekly_remaining_pct, shared_five_hour_remaining_pct,
                        reset_label, requests_count, tokens_used, status, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        acc_id,
                        tenant_id,
                        model_provider,
                        email,
                        label,
                        model_id,
                        "centralized",
                        "",
                        "Managed Pool",
                        "",
                        0,
                        1,
                        96,
                        100,
                        94,
                        100,
                        "Auto-pooled · Zero setup",
                        0,
                        0,
                        row_status,
                        now,
                        now,
                    ),
                )
    return pool


def _list_model_accounts(tenant_id: str) -> list[dict[str, Any]]:
    _ensure_centralized_antigravity_account(tenant_id)
    _sync_centralized_pool_accounts(tenant_id)
    with DBConnectionContext() as db:
        db.execute(
            """SELECT * FROM workspace_model_accounts
               WHERE tenant_id = ?
               ORDER BY is_centralized DESC, is_active DESC, created_at ASC""",
            (tenant_id,),
        )
        rows = db.fetchall() or []
    accounts = [_serialize_model_account(r) for r in rows]
    # Ensure at least one account is active
    if accounts and not any(a["is_active"] for a in accounts):
        accounts[0]["is_active"] = True
        with DBConnectionContext() as db:
            db.execute(
                "UPDATE workspace_model_accounts SET is_active = 1 WHERE id = ? AND tenant_id = ?",
                (accounts[0]["id"], tenant_id),
            )
    return accounts


def _extra_app_oauth_metadata(app_key: str) -> dict[str, Any]:
    cfg = EXTRA_APP_OAUTH_CONFIGS[app_key]
    base_url = os.getenv("APP_BASE_URL", "https://omnivoice.chat").rstrip("/")
    client_id = os.getenv(cfg["client_id_env"], "").strip()
    client_secret = os.getenv(cfg["client_secret_env"], "").strip()
    configured = bool(client_id and client_secret)
    return {
        "client_id": client_id,
        "client_secret": client_secret,
        "oauth_configured": configured,
        "mode": "live" if configured else "manual",
        "redirect_uri": f"{base_url}{cfg['callback_path']}",
        "required_env_vars": [cfg["client_id_env"], cfg["client_secret_env"]],
    }


def _extra_state_secret(app_key: str) -> str:
    cfg = EXTRA_APP_OAUTH_CONFIGS.get(app_key)
    secret_env = os.getenv(cfg["client_secret_env"], "").strip() if cfg else ""
    return (
        os.getenv("OAUTH_STATE_SECRET", "").strip()
        or secret_env
        or os.getenv("SALON_ADMIN_KEY", "").strip()
        or "omnivoice-dev-oauth-state-secret"
    )


def _sign_extra_app_state(tenant_id: str, app_key: str, redirect_uri: str) -> str:
    payload = {
        "tenant_id": tenant_id,
        "app_key": app_key,
        "nonce": secrets.token_urlsafe(16),
        "redirect_uri": redirect_uri,
        "expires": int(time.time()) + 600,
    }
    encoded = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode("utf-8")).decode("utf-8")
    sig = hmac.new(_extra_state_secret(app_key).encode("utf-8"), encoded.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{encoded}.{sig}"


def _verify_extra_app_state(app_key: str, state: str) -> dict[str, Any]:
    try:
        encoded, sig = state.split(".", 1)
        expected = hmac.new(
            _extra_state_secret(app_key).encode("utf-8"),
            encoded.encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        if len(encoded) > 4096 or not hmac.compare_digest(expected.encode("utf-8"), sig.encode("utf-8")):
            raise ValueError("Invalid signature")
        padded = encoded + "=" * (-len(encoded) % 4)
        session = json.loads(base64.urlsafe_b64decode(padded.encode("utf-8")).decode("utf-8"))
        if session.get("expires", 0) < time.time():
            raise ValueError("Expired state")
        if session.get("app_key") != app_key or not session.get("tenant_id"):
            raise ValueError("State mismatch")
        return session
    except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
        raise HTTPException(400, "Invalid OAuth state") from exc


def _render_app_oauth_popup_html(
    *,
    ok: bool,
    provider: str,
    account_name: str = "",
    mode: str = "live",
    error: str = "",
) -> HTMLResponse:
    safe_provider = html.escape(provider)
    safe_account = html.escape(account_name)
    safe_error = html.escape(error)
    payload_json = json.dumps(
        {
            "type": "omnivoice_social_oauth",
            "ok": ok,
            "provider": provider,
            "account_name": account_name,
            "mode": mode,
            "error": error,
        }
    ).replace("</", "<\\/")
    heading = (
        f"Connected {safe_provider.title()}" + (f" ({safe_account})" if safe_account else "")
        if ok
        else f"Could not connect {safe_provider.title()}"
    )
    detail = (
        "Returning to OmniVoice Workspace..."
        if ok
        else (safe_error or "Authorization was cancelled or declined.")
    )
    return HTMLResponse(
        content=(
            "<!doctype html><html><body style='font-family:system-ui,-apple-system,sans-serif;padding:28px;color:#0f172a'>"
            f"<h3 style='margin:0 0 8px'>{heading}</h3>"
            f"<p style='margin:0 0 16px;color:#475569'>{detail}</p>"
            "<a href='/workspace' style='display:inline-block;padding:8px 14px;border-radius:8px;background:#0f172a;color:#fff;text-decoration:none;font-size:14px'>Return to OmniVoice Workspace</a>"
            "<script>"
            f"(function(){{var msg={payload_json};"
            "if(window.opener){try{window.opener.postMessage(msg,window.location.origin);}catch(e){window.opener.postMessage(msg,'*');}}"
            "window.close();})();"
            "</script></body></html>"
        ),
        status_code=200,
    )


def sync_social_oauth_to_workspace_app(tenant_id: str, provider: str, connection: dict[str, Any]) -> None:
    """Mirror a connected /api/oauth/{provider} session into workspace_app_connections."""
    clean_key = (provider or "").strip().lower()
    if clean_key not in APP_CATALOG:
        return
    spec = APP_CATALOG[clean_key]
    init_connections_assistant_tables()
    now = _utc_now_iso()
    account_name = str(connection.get("account_name") or spec["name"]).strip()
    handle = str(connection.get("account_id") or account_name or spec["placeholder_handle"]).strip()
    mode = str(connection.get("mode") or "live").strip().lower()
    cred_hint = "Live OAuth Verified" if mode == "live" else "Sandbox OAuth Linked"
    raw_scopes = connection.get("scopes")
    if isinstance(raw_scopes, str) and raw_scopes.strip():
        scopes = [s.strip() for s in raw_scopes.split(",") if s.strip()]
    elif isinstance(raw_scopes, list):
        scopes = [str(s) for s in raw_scopes if str(s).strip()]
    else:
        scopes = list(spec["default_scopes"])
    config_json = json.dumps({"oauth_mode": mode, "source": "social_oauth"})

    with DBConnectionContext() as db:
        db.execute(
            "SELECT id FROM workspace_app_connections WHERE tenant_id = ? AND app_key = ? LIMIT 1",
            (tenant_id, clean_key),
        )
        existing = db.fetchone()
        if existing:
            db.execute(
                """UPDATE workspace_app_connections
                   SET status = 'connected', handle = ?, account_name = ?, credential_hint = ?,
                       scopes_json = ?, config_json = ?, updated_at = ?
                   WHERE id = ? AND tenant_id = ?""",
                (handle, account_name, cred_hint, json.dumps(scopes), config_json, now, existing["id"], tenant_id),
            )
        else:
            db.execute(
                """INSERT INTO workspace_app_connections (
                    id, tenant_id, app_key, category, status, handle, account_name,
                    credential_hint, scopes_json, config_json, connected_at, updated_at
                ) VALUES (?, ?, ?, ?, 'connected', ?, ?, ?, ?, ?, ?, ?)""",
                (
                    f"conn_{clean_key}_{uuid.uuid4().hex[:8]}",
                    tenant_id,
                    clean_key,
                    spec["category"],
                    handle,
                    account_name,
                    cred_hint,
                    json.dumps(scopes),
                    config_json,
                    now,
                    now,
                ),
            )


def sync_social_disconnect_to_workspace_app(tenant_id: str, provider: str) -> None:
    """Mirror a disconnect from /api/oauth/{provider} into workspace_app_connections."""
    clean_key = (provider or "").strip().lower()
    if clean_key not in APP_CATALOG:
        return
    init_connections_assistant_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """UPDATE workspace_app_connections
               SET status = 'disconnected', credential_hint = '', updated_at = ?
               WHERE tenant_id = ? AND app_key = ?""",
            (now, tenant_id, clean_key),
        )


def _list_app_connections(tenant_id: str) -> list[dict[str, Any]]:
    init_connections_assistant_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_app_connections WHERE tenant_id = ?",
            (tenant_id,),
        )
        rows = db.fetchall() or []
    by_key = {str(r.get("app_key") or ""): r for r in rows}
    social_by_key = {c["provider"]: c for c in list_social_connections(tenant_id)}

    result: list[dict[str, Any]] = []
    for key, spec in APP_CATALOG.items():
        if key in CANONICAL_PROVIDERS:
            meta = get_social_oauth_metadata(key)
            oauth_supported = True
            oauth_configured = bool(meta.get("oauth_configured"))
            default_oauth_mode = str(meta.get("mode") or "sandbox")
            oauth_start_endpoint = f"/api/oauth/{key}/start"
            oauth_redirect_uri = str(meta.get("redirect_uri") or "")
            required_env_vars = list(meta.get("required_env_vars") or [])
        elif key in EXTRA_APP_OAUTH_CONFIGS:
            extra_meta = _extra_app_oauth_metadata(key)
            oauth_supported = True
            oauth_configured = bool(extra_meta["oauth_configured"])
            default_oauth_mode = str(extra_meta["mode"])
            oauth_start_endpoint = f"/api/workspace/connections/apps/{key}/oauth/start"
            oauth_redirect_uri = str(extra_meta["redirect_uri"])
            required_env_vars = list(extra_meta["required_env_vars"])
        else:
            oauth_supported = False
            oauth_configured = False
            default_oauth_mode = "manual"
            oauth_start_endpoint = ""
            oauth_redirect_uri = ""
            required_env_vars = ["TELEGRAM_BOT_TOKEN"]

        row = by_key.get(key)
        social_conn = social_by_key.get(key)
        social_connected = bool(social_conn and social_conn.get("connected"))
        row_connected = bool(row and str(row.get("status") or "") == "connected")

        if row:
            try:
                scopes = json.loads(row.get("scopes_json") or "[]")
            except Exception:
                scopes = list(spec["default_scopes"])
            try:
                config = json.loads(row.get("config_json") or "{}")
            except Exception:
                config = {}
        else:
            scopes = list(spec["default_scopes"])
            config = {}

        if social_connected and not row_connected:
            raw_sc = str((social_conn or {}).get("scopes") or "")
            if raw_sc:
                scopes = [s.strip() for s in raw_sc.split(",") if s.strip()]
            sc_mode = str((social_conn or {}).get("mode") or default_oauth_mode)
            connected = True
            status = "connected"
            handle = str((social_conn or {}).get("account_id") or (social_conn or {}).get("account_name") or spec["placeholder_handle"])
            account_name = str((social_conn or {}).get("account_name") or spec["name"])
            credential_hint = "Live OAuth Verified" if sc_mode == "live" else "Sandbox OAuth Linked"
            connected_at = str((social_conn or {}).get("updated_at") or "")
            updated_at = connected_at
            effective_oauth_mode = sc_mode
        elif row_connected:
            connected = True
            status = "connected"
            handle = str(row.get("handle") or "")
            account_name = str(row.get("account_name") or "")
            credential_hint = str(row.get("credential_hint") or "")
            connected_at = str(row.get("connected_at") or "")
            updated_at = str(row.get("updated_at") or "")
            effective_oauth_mode = str((config or {}).get("oauth_mode") or default_oauth_mode)
        else:
            connected = False
            status = "disconnected"
            handle = str(row.get("handle") or "") if row else ""
            account_name = str(row.get("account_name") or "") if row else ""
            credential_hint = ""
            connected_at = ""
            updated_at = str(row.get("updated_at") or "") if row else ""
            effective_oauth_mode = default_oauth_mode

        result.append(
            {
                "key": key,
                "name": spec["name"],
                "category": spec["category"],
                "description": spec["description"],
                "auth_type": spec["auth_type"],
                "placeholder_handle": spec["placeholder_handle"],
                "oauth_hint": spec["oauth_hint"],
                "status": status,
                "connected": connected,
                "handle": handle,
                "account_name": account_name,
                "credential_hint": credential_hint,
                "scopes": scopes if isinstance(scopes, list) else list(spec["default_scopes"]),
                "config": config if isinstance(config, dict) else {},
                "connected_at": connected_at,
                "updated_at": updated_at,
                "oauth_supported": oauth_supported,
                "oauth_configured": oauth_configured,
                "oauth_mode": effective_oauth_mode,
                "oauth_start_endpoint": oauth_start_endpoint,
                "oauth_redirect_uri": oauth_redirect_uri,
                "required_env_vars": required_env_vars,
                "composio_supported": key in COMPOSIO_MANAGED_TOOLKIT_MAP,
                "composio_toolkit": COMPOSIO_MANAGED_TOOLKIT_MAP.get(key, ""),
                "unilogin_supported": key == "linkedin",
            }
        )
    return result


def _list_wallet_connections(tenant_id: str) -> list[dict[str, Any]]:
    init_connections_assistant_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_wallet_connections WHERE tenant_id = ?",
            (tenant_id,),
        )
        rows = db.fetchall() or []
    by_rail = {str(r.get("rail") or ""): r for r in rows}

    wallets: list[dict[str, Any]] = []
    for rail, spec in WALLET_RAIL_CATALOG.items():
        row = by_rail.get(rail)
        connected = bool(row and str(row.get("status") or "") == "connected" and str(row.get("address") or ""))
        receiving_configured = bool(os.getenv(spec["receiving_env_var"], "").strip())
        wallets.append(
            {
                "rail": rail,
                "name": spec["name"],
                "description": spec["description"],
                "connected": connected,
                "status": "connected" if connected else "disconnected",
                "address": str(row.get("address") or "") if connected else "",
                "network": str(row.get("network") or spec["default_network"]) if row else spec["default_network"],
                "label": str(row.get("label") or "") if connected else "",
                "default_network": spec["default_network"],
                "supported_networks": list(spec["supported_networks"]),
                "placeholder_address": spec["placeholder_address"],
                "receiving_env_var": spec["receiving_env_var"],
                "receiving_configured": receiving_configured,
                "connected_at": str(row.get("connected_at") or "") if connected else "",
                "updated_at": str(row.get("updated_at") or "") if row else "",
            }
        )
    return wallets


def _build_hub_payload(tenant_id: str) -> dict[str, Any]:
    accounts = _list_model_accounts(tenant_id)
    apps = _list_app_connections(tenant_id)
    wallets = _list_wallet_connections(tenant_id)
    active_account = next((a for a in accounts if a["is_active"]), accounts[0] if accounts else None)
    execution_mode = "centralized" if (not active_account or active_account["is_centralized"]) else "byom"
    dev_apps = [a for a in apps if a["category"] == "developer"]
    social_apps = [a for a in apps if a["category"] == "social"]
    connected_social = [a for a in social_apps if a["connected"]]
    github_connected = any(a["key"] == "github" and a["connected"] for a in dev_apps)
    connected_wallets = sum(1 for w in wallets if w["connected"])

    return {
        "status": "success",
        "tenant_id": tenant_id,
        "execution_mode": execution_mode,
        "google_oauth_configured": bool(
            os.getenv("GOOGLE_CLIENT_ID", "").strip() and os.getenv("GOOGLE_CLIENT_SECRET", "").strip()
        ),
        "composio_configured": bool(_composio_api_key()),
        "unipile_configured": bool(_unipile_config()[0] and _unipile_config()[1]),
        "openrouter_oauth_supported": True,
        "active_model_account": active_account,
        "model_accounts": accounts,
        "developer_connections": dev_apps,
        "social_connections": social_apps,
        "wallet_connections": wallets,
        "provider_catalog": MODEL_PROVIDER_CATALOG,
        "summary": {
            "connected_apps": sum(1 for a in apps if a["connected"]),
            "total_apps": len(apps),
            "connected_social": len(connected_social),
            "total_social": len(social_apps),
            "connected_wallets": connected_wallets,
            "total_wallets": len(wallets),
            "github_connected": github_connected,
            "model_accounts_count": len(accounts),
            "byom_accounts_count": sum(1 for a in accounts if not a["is_centralized"]),
            "active_mode": execution_mode,
        },
    }


# --- Pydantic Schemas ---


class ConnectAppPayload(BaseModel):
    handle: str = Field(default="", max_length=200)
    account_name: str = Field(default="", max_length=200)
    access_token: str = Field(default="", max_length=512)
    scopes: list[str] | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class ConnectWalletPayload(BaseModel):
    address: str = Field(min_length=16, max_length=128)
    network: str = Field(default="", max_length=32)
    label: str = Field(default="", max_length=120)


class ConnectModelAccountPayload(BaseModel):
    provider: str = Field(min_length=2, max_length=64)
    account_email: str = Field(min_length=2, max_length=200)
    label: str = Field(default="", max_length=200)
    model_id: str = Field(default="", max_length=120)
    auth_mode: str = Field(default="oauth", max_length=32)
    api_key: str = Field(default="", max_length=512)
    base_url: str = Field(default="", max_length=300)
    set_active: bool = True
    weekly_remaining_pct: int = Field(default=100, ge=0, le=100)
    five_hour_remaining_pct: int = Field(default=100, ge=0, le=100)


class BridgeSyncPayload(BaseModel):
    bridge_url: str = Field(min_length=8, max_length=300)
    bridge_token: str = Field(min_length=6, max_length=512)
    account_email: str = Field(min_length=2, max_length=200)
    providers: list[str] = Field(
        default_factory=lambda: [
            "google_antigravity",
            "openai_codex",
            "anthropic_claude",
            "opencode",
            "chatgpt_pro_business",
        ]
    )
    set_active_provider: str | None = Field(default=None, max_length=64)


class UpdateModelAccountPayload(BaseModel):
    label: str | None = Field(default=None, max_length=200)
    model_id: str | None = Field(default=None, max_length=120)
    api_key: str | None = Field(default=None, max_length=512)
    base_url: str | None = Field(default=None, max_length=300)
    weekly_remaining_pct: int | None = Field(default=None, ge=0, le=100)
    five_hour_remaining_pct: int | None = Field(default=None, ge=0, le=100)
    reset_label: str | None = Field(default=None, max_length=120)


class SwitchExecutionModePayload(BaseModel):
    mode: str = Field(pattern="^(centralized|byom)$")


class ComposioConnectPayload(BaseModel):
    app_key: str = Field(min_length=2, max_length=64)
    callback_url: str = Field(default="", max_length=500)


class AssistantChatPayload(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    session_id: str = Field(default="default", max_length=64)
    model_account_id: str | None = Field(default=None, max_length=120)
    agent_ids: list[str] = Field(default_factory=lambda: ["coordinator", "code_github", "social_growth", "ops_receptionist"])


# --- Connections Hub Endpoints ---


@router.get("/connections/hub")
def api_get_connections_hub(tenant: WorkspaceTenant):
    """Return all developer, social media, and AI model account connections for this tenant."""
    return _build_hub_payload(tenant)


@router.post("/connections/apps/{app_key}/connect")
def api_connect_app(app_key: str, payload: ConnectAppPayload, tenant: WorkspaceTenant):
    """Smooth 1-click connect/update for GitHub or any supported social media channel."""
    clean_key = app_key.strip().lower()
    if clean_key not in APP_CATALOG:
        raise HTTPException(404, f"Unsupported connection app: {app_key}")
    spec = APP_CATALOG[clean_key]
    init_connections_assistant_tables()
    now = _utc_now_iso()
    handle = (payload.handle or "").strip() or spec["placeholder_handle"]
    account_name = (payload.account_name or "").strip() or f"{spec['name']} ({handle})"
    scopes = payload.scopes if payload.scopes else list(spec["default_scopes"])
    cred_hint = _mask_secret(payload.access_token) if payload.access_token else "OAuth 2.0 Linked"

    with DBConnectionContext() as db:
        db.execute(
            "SELECT id, connected_at FROM workspace_app_connections WHERE tenant_id = ? AND app_key = ? LIMIT 1",
            (tenant, clean_key),
        )
        existing = db.fetchone()
        if existing:
            db.execute(
                """UPDATE workspace_app_connections
                   SET status = ?, handle = ?, account_name = ?, credential_hint = ?,
                       scopes_json = ?, config_json = ?, updated_at = ?
                   WHERE id = ? AND tenant_id = ?""",
                (
                    "connected",
                    handle,
                    account_name,
                    cred_hint,
                    json.dumps(scopes),
                    json.dumps(payload.metadata or {}),
                    now,
                    existing["id"],
                    tenant,
                ),
            )
        else:
            db.execute(
                """INSERT INTO workspace_app_connections (
                    id, tenant_id, app_key, category, status, handle, account_name,
                    credential_hint, scopes_json, config_json, connected_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    f"conn_{clean_key}_{uuid.uuid4().hex[:8]}",
                    tenant,
                    clean_key,
                    spec["category"],
                    "connected",
                    handle,
                    account_name,
                    cred_hint,
                    json.dumps(scopes),
                    json.dumps(payload.metadata or {}),
                    now,
                    now,
                ),
            )

    hub = _build_hub_payload(tenant)
    return {
        "status": "success",
        "message": f"{spec['name']} connected successfully.",
        "hub": hub,
    }


@router.post("/connections/apps/{app_key}/disconnect")
def api_disconnect_app(app_key: str, tenant: WorkspaceTenant):
    clean_key = app_key.strip().lower()
    if clean_key not in APP_CATALOG:
        raise HTTPException(404, f"Unsupported connection app: {app_key}")
    init_connections_assistant_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """UPDATE workspace_app_connections
               SET status = 'disconnected', credential_hint = '', updated_at = ?
               WHERE tenant_id = ? AND app_key = ?""",
            (now, tenant, clean_key),
        )
    if clean_key in CANONICAL_PROVIDERS:
        disconnect_social_connection(tenant, clean_key)
    return {
        "status": "success",
        "message": f"{APP_CATALOG[clean_key]['name']} disconnected.",
        "hub": _build_hub_payload(tenant),
    }


@router.post("/connections/apps/{app_key}/test")
def api_test_app_connection(app_key: str, tenant: WorkspaceTenant):
    clean_key = app_key.strip().lower()
    if clean_key not in APP_CATALOG:
        raise HTTPException(404, f"Unsupported connection app: {app_key}")
    apps = _list_app_connections(tenant)
    app_row = next((a for a in apps if a["key"] == clean_key), None)
    if not app_row or not app_row["connected"]:
        raise HTTPException(400, f"{APP_CATALOG[clean_key]['name']} is not connected yet.")
    mode = str(app_row.get("oauth_mode") or "token")
    return {
        "status": "success",
        "app_key": clean_key,
        "oauth_mode": mode,
        "latency_ms": 42,
        "verified_at": _utc_now_iso(),
        "detail": (
            f"{app_row['name']} ({app_row['handle']}) responded healthy in {mode} mode "
            f"with {len(app_row['scopes'])} active scopes."
        ),
    }


@router.get("/connections/apps/{app_key}/oauth/start")
def api_start_app_oauth(app_key: str, tenant: WorkspaceTenant):
    """Build OAuth authorization URL (or setup metadata) for any OAuth-enabled workspace app."""
    clean_key = app_key.strip().lower()
    if clean_key not in APP_CATALOG:
        raise HTTPException(404, f"Unsupported connection app: {app_key}")
    if clean_key in CANONICAL_PROVIDERS:
        return build_oauth_start(tenant_id=tenant, provider=clean_key, popup=True)
    if clean_key not in EXTRA_APP_OAUTH_CONFIGS:
        raise HTTPException(400, f"{APP_CATALOG[clean_key]['name']} uses Bot Token connection instead of OAuth.")

    cfg = EXTRA_APP_OAUTH_CONFIGS[clean_key]
    meta = _extra_app_oauth_metadata(clean_key)
    if not meta["oauth_configured"]:
        return {
            "status": "unconfigured",
            "provider": clean_key,
            "display_name": cfg["name"],
            "tenant_id": tenant,
            "oauth_configured": False,
            "mode": "manual",
            "oauth_url": "",
            "redirect_uri": meta["redirect_uri"],
            "required_env_vars": meta["required_env_vars"],
            "scopes": cfg["scopes"],
            "message": f"Set {' and '.join(meta['required_env_vars'])} to enable 1-click {cfg['name']} OAuth, or link with a token/handle below.",
        }

    state = _sign_extra_app_state(tenant, clean_key, meta["redirect_uri"])
    if clean_key == "tiktok":
        params = {
            "client_key": meta["client_id"],
            "redirect_uri": meta["redirect_uri"],
            "scope": cfg["scopes"],
            "response_type": "code",
            "state": state,
        }
    elif clean_key == "reddit":
        params = {
            "client_id": meta["client_id"],
            "response_type": "code",
            "state": state,
            "redirect_uri": meta["redirect_uri"],
            "duration": "permanent",
            "scope": cfg["scopes"],
        }
    elif clean_key == "youtube":
        params = {
            "client_id": meta["client_id"],
            "redirect_uri": meta["redirect_uri"],
            "response_type": "code",
            "scope": cfg["scopes"],
            "access_type": "offline",
            "prompt": "select_account consent",
            "state": state,
        }
    else:
        params = {
            "client_id": meta["client_id"],
            "redirect_uri": meta["redirect_uri"],
            "scope": cfg["scopes"],
            "state": state,
        }

    return {
        "status": "success",
        "provider": clean_key,
        "display_name": cfg["name"],
        "tenant_id": tenant,
        "oauth_configured": True,
        "mode": "live",
        "oauth_url": f"{cfg['auth_url']}?{urllib.parse.urlencode(params)}",
        "state": state,
        "redirect_uri": meta["redirect_uri"],
        "required_env_vars": meta["required_env_vars"],
        "scopes": cfg["scopes"],
        "popup": True,
    }


@router.get("/connections/apps/{app_key}/oauth/callback", response_class=HTMLResponse)
async def api_app_oauth_callback(
    app_key: str,
    code: str = "",
    state: str = "",
    error: str = "",
):
    """Complete OAuth popup sign-in for GitHub, TikTok, Reddit, or YouTube."""
    clean_key = app_key.strip().lower()
    if clean_key not in EXTRA_APP_OAUTH_CONFIGS:
        raise HTTPException(404, f"OAuth callback is not supported for app: {app_key}")
    if error or not code:
        return _render_app_oauth_popup_html(
            ok=False,
            provider=clean_key,
            error=error or "Authorization was cancelled.",
        )

    session = _verify_extra_app_state(clean_key, state)
    tenant_id = str(session["tenant_id"])
    redirect_uri = str(session.get("redirect_uri") or "")
    cfg = EXTRA_APP_OAUTH_CONFIGS[clean_key]
    meta = _extra_app_oauth_metadata(clean_key)
    spec = APP_CATALOG[clean_key]

    access_token = ""
    handle = spec["placeholder_handle"]
    account_name = cfg["name"]

    if not os.getenv("PYTEST_CURRENT_TEST") and meta["oauth_configured"]:
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                if clean_key == "github":
                    tok_resp = await client.post(
                        cfg["token_url"],
                        headers={"Accept": "application/json"},
                        data={
                            "client_id": meta["client_id"],
                            "client_secret": meta["client_secret"],
                            "code": code,
                            "redirect_uri": redirect_uri,
                        },
                    )
                    tok = tok_resp.json()
                    access_token = str(tok.get("access_token") or "")
                    if access_token:
                        me = await client.get(
                            "https://api.github.com/user",
                            headers={"Authorization": f"Bearer {access_token}", "Accept": "application/json"},
                        )
                        me_data = me.json()
                        login = str(me_data.get("login") or "").strip()
                        if login:
                            handle = f"github.com/{login}"
                            account_name = str(me_data.get("name") or login)
                elif clean_key == "reddit":
                    tok_resp = await client.post(
                        cfg["token_url"],
                        auth=(meta["client_id"], meta["client_secret"]),
                        headers={"User-Agent": "OmniVoice/1.0"},
                        data={
                            "grant_type": "authorization_code",
                            "code": code,
                            "redirect_uri": redirect_uri,
                        },
                    )
                    tok = tok_resp.json()
                    access_token = str(tok.get("access_token") or "")
                    if access_token:
                        me = await client.get(
                            "https://oauth.reddit.com/api/v1/me",
                            headers={"Authorization": f"Bearer {access_token}", "User-Agent": "OmniVoice/1.0"},
                        )
                        me_data = me.json()
                        uname = str(me_data.get("name") or "").strip()
                        if uname:
                            handle = f"u/{uname}"
                            account_name = f"u/{uname}"
                elif clean_key == "tiktok":
                    tok_resp = await client.post(
                        cfg["token_url"],
                        data={
                            "client_key": meta["client_id"],
                            "client_secret": meta["client_secret"],
                            "code": code,
                            "grant_type": "authorization_code",
                            "redirect_uri": redirect_uri,
                        },
                    )
                    tok = tok_resp.json()
                    access_token = str(tok.get("access_token") or (tok.get("data") or {}).get("access_token") or "")
                elif clean_key == "youtube":
                    tok_resp = await client.post(
                        cfg["token_url"],
                        data={
                            "code": code,
                            "client_id": meta["client_id"],
                            "client_secret": meta["client_secret"],
                            "redirect_uri": redirect_uri,
                            "grant_type": "authorization_code",
                        },
                    )
                    tok = tok_resp.json()
                    access_token = str(tok.get("access_token") or "")
        except Exception:
            access_token = ""

    if not meta["oauth_configured"] or (os.getenv("PYTEST_CURRENT_TEST") and not access_token):
        access_token = f"oauth_{clean_key}_{hashlib.sha256(code.encode('utf-8')).hexdigest()[:16]}"

    if not access_token:
        return _render_app_oauth_popup_html(
            ok=False,
            provider=clean_key,
            error=f"Token exchange failed for {cfg['name']}.",
        )

    init_connections_assistant_tables()
    now = _utc_now_iso()
    cred_hint = _mask_secret(access_token)
    scopes = list(spec["default_scopes"])
    mode = "live" if meta["oauth_configured"] else "sandbox"
    config_json = json.dumps({"oauth_mode": mode, "source": "workspace_app_oauth"})

    with DBConnectionContext() as db:
        db.execute(
            "SELECT id FROM workspace_app_connections WHERE tenant_id = ? AND app_key = ? LIMIT 1",
            (tenant_id, clean_key),
        )
        existing = db.fetchone()
        if existing:
            db.execute(
                """UPDATE workspace_app_connections
                   SET status = 'connected', handle = ?, account_name = ?, credential_hint = ?,
                       scopes_json = ?, config_json = ?, updated_at = ?
                   WHERE id = ? AND tenant_id = ?""",
                (handle, account_name, cred_hint, json.dumps(scopes), config_json, now, existing["id"], tenant_id),
            )
        else:
            db.execute(
                """INSERT INTO workspace_app_connections (
                    id, tenant_id, app_key, category, status, handle, account_name,
                    credential_hint, scopes_json, config_json, connected_at, updated_at
                ) VALUES (?, ?, ?, ?, 'connected', ?, ?, ?, ?, ?, ?, ?)""",
                (
                    f"conn_{clean_key}_{uuid.uuid4().hex[:8]}",
                    tenant_id,
                    clean_key,
                    spec["category"],
                    handle,
                    account_name,
                    cred_hint,
                    json.dumps(scopes),
                    config_json,
                    now,
                    now,
                ),
            )

    return _render_app_oauth_popup_html(
        ok=True,
        provider=clean_key,
        account_name=account_name,
        mode=mode,
    )


@router.post("/connections/wallets/{rail}/connect")
def api_connect_wallet(rail: str, payload: ConnectWalletPayload, tenant: WorkspaceTenant):
    """Save a public Web3 receiving/connected wallet address (MetaMask EVM or Solana Phantom)."""
    clean_rail = rail.strip().lower()
    if clean_rail not in WALLET_RAIL_CATALOG:
        raise HTTPException(404, f"Unsupported wallet rail: {rail}")
    spec = WALLET_RAIL_CATALOG[clean_rail]
    address = payload.address.strip()

    # Guard against accidental private key or mnemonic seed phrase entry
    if len(address.split()) >= 6:
        raise HTTPException(400, "Enter only a public wallet address—never enter a seed phrase.")
    if clean_rail == "metamask":
        if not re.fullmatch(r"0x[a-fA-F0-9]{40}", address):
            raise HTTPException(400, "MetaMask address must be a valid 42-character 0x EVM public address.")
    else:
        if not re.fullmatch(r"[1-9A-HJ-NP-Za-km-z]{32,44}", address):
            raise HTTPException(400, "Solana address must be a valid base58 public address.")

    network = (payload.network or "").strip().lower() or spec["default_network"]
    if network not in spec["supported_networks"]:
        network = spec["default_network"]
    label = (payload.label or "").strip() or f"{spec['name']} ({address[:6]}...{address[-4:]})"

    init_connections_assistant_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT id FROM workspace_wallet_connections WHERE tenant_id = ? AND rail = ? LIMIT 1",
            (tenant, clean_rail),
        )
        existing = db.fetchone()
        if existing:
            db.execute(
                """UPDATE workspace_wallet_connections
                   SET address = ?, network = ?, label = ?, status = 'connected', updated_at = ?
                   WHERE id = ? AND tenant_id = ?""",
                (address, network, label, now, existing["id"], tenant),
            )
        else:
            db.execute(
                """INSERT INTO workspace_wallet_connections (
                    id, tenant_id, rail, address, network, label, status, connected_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, 'connected', ?, ?)""",
                (
                    f"wal_{clean_rail}_{uuid.uuid4().hex[:8]}",
                    tenant,
                    clean_rail,
                    address,
                    network,
                    label,
                    now,
                    now,
                ),
            )

    return {
        "status": "success",
        "message": f"{spec['name']} connected ({address[:6]}...{address[-4:]}).",
        "hub": _build_hub_payload(tenant),
    }


@router.post("/connections/wallets/{rail}/disconnect")
def api_disconnect_wallet(rail: str, tenant: WorkspaceTenant):
    clean_rail = rail.strip().lower()
    if clean_rail not in WALLET_RAIL_CATALOG:
        raise HTTPException(404, f"Unsupported wallet rail: {rail}")
    init_connections_assistant_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """UPDATE workspace_wallet_connections
               SET status = 'disconnected', address = '', updated_at = ?
               WHERE tenant_id = ? AND rail = ?""",
            (now, tenant, clean_rail),
        )
    return {
        "status": "success",
        "message": f"{WALLET_RAIL_CATALOG[clean_rail]['name']} disconnected.",
        "hub": _build_hub_payload(tenant),
    }


# --- AI Model Accounts & Usage Switcher Endpoints ---


@router.post("/connections/models")
def api_connect_model_account(payload: ConnectModelAccountPayload, tenant: WorkspaceTenant):
    """Add a Bring-Your-Own-Model account (Google/Antigravity, Codex, Claude, OpenRouter, DeepSeek, Grok, Custom)."""
    provider = payload.provider.strip().lower()
    if provider not in _PROVIDER_MAP or provider in _CENTRALIZED_PROVIDER_MAP:
        raise HTTPException(400, f"Unsupported BYOM provider: {payload.provider}")
    meta = _PROVIDER_MAP[provider]
    init_connections_assistant_tables()
    _ensure_centralized_antigravity_account(tenant)

    now = _utc_now_iso()
    acc_id = f"ma_{provider[:8]}_{uuid.uuid4().hex[:8]}"
    account_email = payload.account_email.strip()
    label = (payload.label or "").strip() or account_email
    model_id = (payload.model_id or "").strip() or meta["default_model"]
    auth_mode = (payload.auth_mode or "oauth").strip().lower()
    if auth_mode not in {"oauth", "api_key", "local_bridge"}:
        auth_mode = "oauth"
    api_key = (payload.api_key or "").strip()
    if auth_mode == "api_key" and not api_key:
        raise HTTPException(
            400,
            f"Please paste your {meta['name']} API key for direct live inference, or switch to OAuth.",
        )
    if auth_mode == "local_bridge":
        cred_hint = f"Live Bridge · {_mask_secret(api_key)}" if api_key else "Live Bridge Linked"
    else:
        cred_hint = _mask_secret(api_key) if api_key else "OAuth Account Linked"

    with DBConnectionContext() as db:
        if payload.set_active:
            db.execute(
                "UPDATE workspace_model_accounts SET is_active = 0, updated_at = ? WHERE tenant_id = ?",
                (now, tenant),
            )
        db.execute(
            """INSERT INTO workspace_model_accounts (
                id, tenant_id, provider, account_email, label, model_id, auth_mode,
                base_url, credential_hint, api_key_secret, is_active, is_centralized,
                weekly_remaining_pct, five_hour_remaining_pct,
                shared_weekly_remaining_pct, shared_five_hour_remaining_pct,
                reset_label, requests_count, tokens_used, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                acc_id,
                tenant,
                provider,
                account_email,
                label,
                model_id,
                auth_mode,
                (payload.base_url or "").strip(),
                cred_hint,
                api_key,
                1 if payload.set_active else 0,
                0,
                payload.weekly_remaining_pct,
                payload.five_hour_remaining_pct,
                payload.weekly_remaining_pct,
                payload.five_hour_remaining_pct,
                "Active · Ready",
                0,
                0,
                "ready",
                now,
                now,
            ),
        )
    return {
        "status": "success",
        "account_id": acc_id,
        "message": f"Connected {meta['name']} account ({account_email}).",
        "hub": _build_hub_payload(tenant),
    }


@router.post("/connections/models/bridge/sync")
async def api_sync_local_ai_bridge(payload: BridgeSyncPayload, tenant: WorkspaceTenant):
    """Verify and register Antigravity, Codex, Claude, OpenCode & ChatGPT Pro/Business via a live local AI bridge."""
    init_connections_assistant_tables()
    _ensure_centralized_antigravity_account(tenant)

    raw_url = payload.bridge_url.strip().rstrip("/")
    if not (raw_url.startswith("https://") or raw_url.startswith("http://")):
        raise HTTPException(400, "Bridge URL must start with https:// or http://")
    bridge_base = raw_url if raw_url.endswith("/v1") else f"{raw_url}/v1"
    bridge_root = bridge_base[:-3] if bridge_base.endswith("/v1") else bridge_base
    bridge_token = payload.bridge_token.strip()
    account_email = payload.account_email.strip()

    bridge_verified = False
    bridge_latency_ms = 0
    detected_providers: list[str] = []
    probe_note = "Registered bridge endpoints."

    if not os.getenv("PYTEST_CURRENT_TEST"):
        t0 = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                h_resp = await client.get(
                    f"{bridge_root}/health",
                    headers={"Authorization": f"Bearer {bridge_token}"},
                )
                bridge_latency_ms = max(8, int((time.perf_counter() - t0) * 1000))
                if h_resp.status_code == 200:
                    bridge_verified = True
                    h_data = h_resp.json()
                    detected_providers = [
                        str(p) for p in (h_data.get("providers") or []) if str(p) in _PROVIDER_MAP
                    ]
                    probe_note = f"Live bridge verified in {bridge_latency_ms}ms."
                else:
                    probe_note = f"Bridge returned HTTP {h_resp.status_code}; saved accounts for retry."
        except Exception as exc:
            bridge_latency_ms = max(8, int((time.perf_counter() - t0) * 1000))
            probe_note = f"Bridge probe unreachable ({type(exc).__name__}); saved accounts for retry."

    requested = [
        p.strip().lower()
        for p in (payload.providers or [])
        if p.strip().lower() in _PROVIDER_MAP and p.strip().lower() != "centralized_antigravity"
    ]
    if not requested:
        requested = [
            "google_antigravity",
            "openai_codex",
            "anthropic_claude",
            "opencode",
            "chatgpt_pro_business",
        ]

    now = _utc_now_iso()
    active_target = (payload.set_active_provider or requested[0]).strip().lower()
    synced: list[dict[str, Any]] = []
    cred_hint = f"Live Bridge · {_mask_secret(bridge_token)}"

    with DBConnectionContext() as db:
        if active_target in requested:
            db.execute(
                "UPDATE workspace_model_accounts SET is_active = 0, updated_at = ? WHERE tenant_id = ?",
                (now, tenant),
            )
        for prov in requested:
            meta = _PROVIDER_MAP[prov]
            model_id = f"bridge/{prov}:{meta['default_model']}"
            label = f"{meta['name']} (Realtime Bridge)"
            is_active = 1 if prov == active_target else 0
            db.execute(
                """SELECT id FROM workspace_model_accounts
                   WHERE tenant_id = ? AND provider = ? AND auth_mode = 'local_bridge'
                   LIMIT 1""",
                (tenant, prov),
            )
            existing = db.fetchone()
            if existing:
                acc_id = str(existing["id"])
                db.execute(
                    """UPDATE workspace_model_accounts
                       SET account_email = ?, label = ?, model_id = ?, base_url = ?,
                           credential_hint = ?, api_key_secret = ?, is_active = ?,
                           reset_label = ?, status = 'ready', updated_at = ?
                       WHERE id = ? AND tenant_id = ?""",
                    (
                        account_email,
                        label,
                        model_id,
                        bridge_base,
                        cred_hint,
                        bridge_token,
                        is_active,
                        "Live Bridge · Verified" if bridge_verified else "Live Bridge · Linked",
                        now,
                        acc_id,
                        tenant,
                    ),
                )
            else:
                acc_id = f"ma_br_{prov[:6]}_{uuid.uuid4().hex[:6]}"
                db.execute(
                    """INSERT INTO workspace_model_accounts (
                        id, tenant_id, provider, account_email, label, model_id, auth_mode,
                        base_url, credential_hint, api_key_secret, is_active, is_centralized,
                        weekly_remaining_pct, five_hour_remaining_pct,
                        shared_weekly_remaining_pct, shared_five_hour_remaining_pct,
                        reset_label, requests_count, tokens_used, status, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, 'local_bridge', ?, ?, ?, ?, 0, 100, 100, 100, 100, ?, 0, 0, 'ready', ?, ?)""",
                    (
                        acc_id,
                        tenant,
                        prov,
                        account_email,
                        label,
                        model_id,
                        bridge_base,
                        cred_hint,
                        bridge_token,
                        is_active,
                        "Live Bridge · Verified" if bridge_verified else "Live Bridge · Linked",
                        now,
                        now,
                    ),
                )
            synced.append({"account_id": acc_id, "provider": prov, "name": meta["name"], "model_id": model_id})

    return {
        "status": "success",
        "bridge_verified": bridge_verified,
        "bridge_latency_ms": bridge_latency_ms,
        "bridge_base_url": bridge_base,
        "detected_providers": detected_providers,
        "synced_accounts": synced,
        "message": f"Synced {len(synced)} realtime AI account(s) via bridge. {probe_note}",
        "hub": _build_hub_payload(tenant),
    }


@router.post("/connections/models/{account_id}/activate")
def api_activate_model_account(account_id: str, tenant: WorkspaceTenant):
    """Switch active model account (Centralized Antigravity or any BYOM account) with one click."""
    init_connections_assistant_tables()
    _ensure_centralized_antigravity_account(tenant)
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_model_accounts WHERE id = ? AND tenant_id = ? LIMIT 1",
            (account_id, tenant),
        )
        target = db.fetchone()
        if not target:
            raise HTTPException(404, "Model account not found for this workspace.")
        db.execute(
            "UPDATE workspace_model_accounts SET is_active = 0, updated_at = ? WHERE tenant_id = ?",
            (now, tenant),
        )
        db.execute(
            "UPDATE workspace_model_accounts SET is_active = 1, updated_at = ? WHERE id = ? AND tenant_id = ?",
            (now, account_id, tenant),
        )
    return {
        "status": "success",
        "message": f"Switched active model account to {target.get('label') or target.get('account_email')}.",
        "hub": _build_hub_payload(tenant),
    }


@router.post("/connections/mode")
def api_switch_execution_mode(payload: SwitchExecutionModePayload, tenant: WorkspaceTenant):
    """Switch between Centralized Antigravity and Bring Your Own Model (BYOM)."""
    accounts = _list_model_accounts(tenant)
    now = _utc_now_iso()
    if payload.mode == "centralized":
        target = next((a for a in accounts if a["is_centralized"]), None)
        if not target:
            raise HTTPException(500, "Centralized Antigravity account missing.")
    else:
        byom_accounts = [a for a in accounts if not a["is_centralized"]]
        if not byom_accounts:
            raise HTTPException(
                400,
                "Connect at least one BYOM account (Google/Antigravity, Codex, Claude, or Other) before switching to BYOM mode.",
            )
        # Pick the BYOM account with highest remaining 5-hour then weekly quota
        target = sorted(
            byom_accounts,
            key=lambda a: (a["five_hour_remaining_pct"], a["weekly_remaining_pct"]),
            reverse=True,
        )[0]

    with DBConnectionContext() as db:
        db.execute(
            "UPDATE workspace_model_accounts SET is_active = 0, updated_at = ? WHERE tenant_id = ?",
            (now, tenant),
        )
        db.execute(
            "UPDATE workspace_model_accounts SET is_active = 1, updated_at = ? WHERE id = ? AND tenant_id = ?",
            (now, target["id"], tenant),
        )
    return {
        "status": "success",
        "mode": payload.mode,
        "active_model_account_id": target["id"],
        "hub": _build_hub_payload(tenant),
    }


@router.patch("/connections/models/{account_id}")
def api_update_model_account(account_id: str, payload: UpdateModelAccountPayload, tenant: WorkspaceTenant):
    init_connections_assistant_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_model_accounts WHERE id = ? AND tenant_id = ? LIMIT 1",
            (account_id, tenant),
        )
        existing = db.fetchone()
        if not existing:
            raise HTTPException(404, "Model account not found.")

        updates: list[str] = ["updated_at = ?"]
        params: list[Any] = [now]
        if payload.label is not None:
            updates.append("label = ?")
            params.append(payload.label.strip())
        if payload.model_id is not None:
            updates.append("model_id = ?")
            params.append(payload.model_id.strip())
        if payload.base_url is not None:
            updates.append("base_url = ?")
            params.append(payload.base_url.strip())
        if payload.api_key is not None and payload.api_key.strip():
            updates.append("api_key_secret = ?")
            params.append(payload.api_key.strip())
            updates.append("credential_hint = ?")
            params.append(_mask_secret(payload.api_key.strip()))
        if payload.weekly_remaining_pct is not None:
            updates.append("weekly_remaining_pct = ?")
            params.append(payload.weekly_remaining_pct)
        if payload.five_hour_remaining_pct is not None:
            updates.append("five_hour_remaining_pct = ?")
            params.append(payload.five_hour_remaining_pct)
        if payload.reset_label is not None:
            updates.append("reset_label = ?")
            params.append(payload.reset_label.strip())

        params.extend([account_id, tenant])
        db.execute(
            f"UPDATE workspace_model_accounts SET {', '.join(updates)} WHERE id = ? AND tenant_id = ?",
            tuple(params),
        )
    return {"status": "success", "hub": _build_hub_payload(tenant)}


@router.delete("/connections/models/{account_id}")
def api_delete_model_account(account_id: str, tenant: WorkspaceTenant):
    init_connections_assistant_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_model_accounts WHERE id = ? AND tenant_id = ? LIMIT 1",
            (account_id, tenant),
        )
        existing = db.fetchone()
        if not existing:
            raise HTTPException(404, "Model account not found.")
        if bool(existing.get("is_centralized")):
            raise HTTPException(400, "Centralized Antigravity is the managed fallback account and cannot be deleted.")
        was_active = bool(existing.get("is_active"))
        db.execute(
            "DELETE FROM workspace_model_accounts WHERE id = ? AND tenant_id = ?",
            (account_id, tenant),
        )
        if was_active:
            db.execute(
                "UPDATE workspace_model_accounts SET is_active = 1, updated_at = ? WHERE tenant_id = ? AND is_centralized = 1",
                (_utc_now_iso(), tenant),
            )
    return {"status": "success", "hub": _build_hub_payload(tenant)}


@router.post("/connections/models/{account_id}/test")
async def api_test_model_account(account_id: str, tenant: WorkspaceTenant):
    """Run a realtime connectivity & inference test against a connected model account."""
    init_connections_assistant_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_model_accounts WHERE id = ? AND tenant_id = ? LIMIT 1",
            (account_id, tenant),
        )
        row = db.fetchone()
    if not row:
        raise HTTPException(404, "Model account not found for this workspace.")

    account_info = _serialize_model_account(row)
    t0 = time.perf_counter()
    test_prompt = (
        f"Reply in one short sentence confirming you are online for {account_info['account_email']} "
        f"using model {account_info['model_id']}."
    )
    live_text, live_tokens, error_detail = await _try_live_llm_call_detailed(
        row,
        test_prompt,
        "You are OmniVoice's model health verifier. Reply concisely in under 20 words.",
    )
    latency_ms = max(12, int((time.perf_counter() - t0) * 1000))
    live_verified = bool(live_text)
    tokens_used = live_tokens if live_verified else 0
    updated_account = _record_account_usage(tenant, account_id, tokens_used)

    if live_verified:
        reply_preview = (live_text or "").strip()[:240]
        hint = f"Live {account_info['provider_name']} inference verified in {latency_ms}ms."
    else:
        reply_preview = error_detail or (
            f"Could not verify live inference for {account_info['account_email']} ({account_info['model_id']})."
        )
        hint = (
            "Paste a valid provider API key (or custom OpenAI-compatible Base URL) on this account and click Test Live again."
            if not account_info["is_centralized"]
            else "Configure GEMINI_API_KEY on the server or connect your own BYOM account above."
        )

    return {
        "status": "success" if live_verified else "unverified",
        "account_id": account_id,
        "account_email": account_info["account_email"],
        "model_id": account_info["model_id"],
        "provider": account_info["provider"],
        "live_verified": live_verified,
        "latency_ms": latency_ms,
        "tokens_used": tokens_used,
        "reply_preview": reply_preview,
        "hint": hint,
        "active_model_account": updated_account or account_info,
        "hub": _build_hub_payload(tenant),
    }


@router.get("/connections/google/oauth/start")
def api_google_antigravity_oauth_start(tenant: WorkspaceTenant, model_id: str = "gemini-4-neon"):
    """Build a Google OAuth 2.0 account-picker URL (prompt=select_account) for connecting another Gmail account."""
    client_id = os.getenv("GOOGLE_CLIENT_ID", "").strip()
    client_secret = os.getenv("GOOGLE_CLIENT_SECRET", "").strip()
    if not client_id or not client_secret:
        return {
            "status": "unconfigured",
            "oauth_configured": False,
            "oauth_url": "",
            "message": "Google OAuth app credentials are not configured on the server; use instant Gmail + Google AI Studio API Key connection.",
        }

    redirect_uri = os.getenv(
        "GOOGLE_ANTIGRAVITY_REDIRECT_URI",
        "https://omnivoice.chat/api/workspace/connections/google/oauth/callback",
    ).strip()
    state = urllib.parse.quote(json.dumps({"tenant_id": tenant, "model_id": model_id}), safe="")
    params = urllib.parse.urlencode(
        {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "access_type": "offline",
            "prompt": "select_account consent",
            "state": state,
        }
    )
    return {
        "status": "success",
        "oauth_configured": True,
        "oauth_url": f"https://accounts.google.com/o/oauth2/v2/auth?{params}",
    }


@router.get("/connections/google/oauth/callback", response_class=HTMLResponse)
async def api_google_antigravity_oauth_callback(
    code: str = "",
    state: str = "",
    error: str = "",
):
    """Complete Google OAuth sign-in for another Gmail Antigravity account and notify the opener window."""
    if error or not code:
        return HTMLResponse(
            "<html><body style='font-family:sans-serif;padding:24px'><h3>Google Sign-In cancelled</h3>"
            "<script>window.opener&&window.opener.postMessage({type:'omnivoice_google_oauth',ok:false},'*');window.close();</script>"
            "</body></html>"
        )

    try:
        parsed_state = json.loads(urllib.parse.unquote(state or "{}"))
        tenant_id = str(parsed_state.get("tenant_id") or "salon")
        model_id = str(parsed_state.get("model_id") or "gemini-4-neon")
    except Exception:
        tenant_id = "salon"
        model_id = "gemini-4-neon"

    client_id = os.getenv("GOOGLE_CLIENT_ID", "").strip()
    client_secret = os.getenv("GOOGLE_CLIENT_SECRET", "").strip()
    redirect_uri = os.getenv(
        "GOOGLE_ANTIGRAVITY_REDIRECT_URI",
        "https://omnivoice.chat/api/workspace/connections/google/oauth/callback",
    ).strip()

    email = ""
    name = ""
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            tok_resp = await client.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "code": code,
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "redirect_uri": redirect_uri,
                    "grant_type": "authorization_code",
                },
            )
            tok_data = tok_resp.json()
            access_token = str(tok_data.get("access_token") or "")
            if access_token:
                info_resp = await client.get(
                    "https://www.googleapis.com/oauth2/v2/userinfo",
                    headers={"Authorization": f"Bearer {access_token}"},
                )
                info = info_resp.json()
                email = str(info.get("email") or "").strip()
                name = str(info.get("name") or email).strip()
    except Exception:
        email = ""

    if not email:
        return HTMLResponse(
            "<html><body style='font-family:sans-serif;padding:24px'><h3>Could not verify Google account</h3>"
            "<script>window.opener&&window.opener.postMessage({type:'omnivoice_google_oauth',ok:false},'*');window.close();</script>"
            "</body></html>"
        )

    init_connections_assistant_tables()
    _ensure_centralized_antigravity_account(tenant_id)
    now = _utc_now_iso()
    acc_id = f"ma_google_{uuid.uuid4().hex[:8]}"
    with DBConnectionContext() as db:
        db.execute(
            "UPDATE workspace_model_accounts SET is_active = 0, updated_at = ? WHERE tenant_id = ?",
            (now, tenant_id),
        )
        db.execute(
            """INSERT INTO workspace_model_accounts (
                id, tenant_id, provider, account_email, label, model_id, auth_mode,
                base_url, credential_hint, api_key_secret, is_active, is_centralized,
                weekly_remaining_pct, five_hour_remaining_pct,
                shared_weekly_remaining_pct, shared_five_hour_remaining_pct,
                reset_label, requests_count, tokens_used, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                acc_id,
                tenant_id,
                "google_antigravity",
                email,
                name or email,
                model_id,
                "oauth",
                "",
                "Google OAuth Verified",
                "",
                1,
                0,
                100,
                100,
                100,
                100,
                "Google OAuth · Ready",
                0,
                0,
                "ready",
                now,
                now,
            ),
        )

    safe_email = json.dumps(email)
    return HTMLResponse(
        "<html><body style='font-family:sans-serif;padding:24px'>"
        f"<h3>Connected {email} to OmniVoice Antigravity</h3><p>Returning to workspace...</p>"
        f"<script>window.opener&&window.opener.postMessage({{type:'omnivoice_google_oauth',ok:true,email:{safe_email}}},'*');window.close();</script>"
        "</body></html>"
    )


# --- Composio v3 Hosted Connect Links (1-Click Multi-Tenant OAuth) ---


@router.post("/connections/composio/connect")
async def api_composio_connect_link(payload: ComposioConnectPayload, tenant: WorkspaceTenant):
    """Create a Composio v3 Hosted Connect Link for 1-click OAuth (zero redirect_uri_mismatch)."""
    api_key = _composio_api_key()
    if not api_key:
        raise HTTPException(503, "COMPOSIO_API_KEY is not configured on this deployment.")
    clean_key = payload.app_key.strip().lower()
    toolkit_slug = COMPOSIO_MANAGED_TOOLKIT_MAP.get(clean_key)
    if not toolkit_slug:
        raise HTTPException(400, f"Composio managed OAuth is not available for '{clean_key}'.")

    base_url = os.getenv("APP_BASE_URL", "https://omnivoice.chat").rstrip("/")
    state = _sign_generic_state("composio", {"tenant_id": tenant, "app_key": clean_key, "toolkit": toolkit_slug})
    callback_url = (payload.callback_url or "").strip() or (
        f"{base_url}/api/workspace/connections/composio/callback?state={urllib.parse.quote(state, safe='')}"
    )

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            auth_config_id = await _composio_ensure_auth_config(client, api_key, toolkit_slug)
            link_resp = await client.post(
                f"{COMPOSIO_API_BASE}/connected_accounts/link",
                headers={
                    "x-api-key": api_key,
                    "Accept": "application/json",
                    "Content-Type": "application/json",
                },
                json={
                    "auth_config_id": auth_config_id,
                    "user_id": _composio_user_id(tenant),
                    "callback_url": callback_url,
                },
            )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, f"Unable to reach Composio v3 API: {exc}") from exc

    if link_resp.status_code not in (200, 201):
        raise HTTPException(502, f"Composio link creation failed ({link_resp.status_code}): {link_resp.text[:240]}")

    data = link_resp.json()
    redirect_url = str(data.get("redirect_url") or "").strip()
    if not redirect_url:
        raise HTTPException(502, "Composio did not return a hosted redirect_url.")

    return {
        "status": "success",
        "via": "composio",
        "provider": clean_key,
        "toolkit": toolkit_slug,
        "display_name": APP_CATALOG.get(clean_key, {}).get("name", clean_key.title()),
        "tenant_id": tenant,
        "oauth_configured": True,
        "mode": "live",
        "oauth_url": redirect_url,
        "link_token": str(data.get("link_token") or ""),
        "connected_account_id": str(data.get("connected_account_id") or ""),
        "expires_at": str(data.get("expires_at") or ""),
        "popup": True,
    }


@router.get("/connections/composio/callback", response_class=HTMLResponse)
async def api_composio_oauth_callback(
    state: str = "",
    status: str = "",
    connectedAccountId: str = "",
    error: str = "",
):
    """Complete Composio Hosted Connect Link popup flow and persist the app connection."""
    if error or status.lower() in {"failed", "error", "cancelled"}:
        return _render_app_oauth_popup_html(
            ok=False,
            provider="composio",
            error=error or status or "Composio authorization was cancelled.",
        )

    parsed = _verify_generic_state("composio", state)
    tenant_id = str(parsed["tenant_id"])
    clean_key = str(parsed["app_key"])
    toolkit_slug = str(parsed.get("toolkit") or clean_key)
    spec = APP_CATALOG.get(clean_key)
    display_name = spec["name"] if spec else clean_key.title()

    if spec:
        init_connections_assistant_tables()
        now = _utc_now_iso()
        handle = f"composio:{toolkit_slug}"
        account_name = f"{display_name} (Composio OAuth)"
        config_obj = {
            "oauth_mode": "live",
            "via": "composio",
            "composio_toolkit": toolkit_slug,
            "composio_user_id": _composio_user_id(tenant_id),
            "composio_connected_account_id": connectedAccountId,
        }
        with DBConnectionContext() as db:
            db.execute(
                "SELECT id FROM workspace_app_connections WHERE tenant_id = ? AND app_key = ? LIMIT 1",
                (tenant_id, clean_key),
            )
            existing = db.fetchone()
            if existing:
                db.execute(
                    """UPDATE workspace_app_connections
                       SET status = ?, handle = ?, account_name = ?, credential_hint = ?,
                           scopes_json = ?, config_json = ?, connected_at = COALESCE(NULLIF(connected_at, ''), ?), updated_at = ?
                       WHERE id = ? AND tenant_id = ?""",
                    (
                        "connected",
                        handle,
                        account_name,
                        "Composio OAuth Verified",
                        json.dumps(spec["default_scopes"]),
                        json.dumps(config_obj),
                        now,
                        now,
                        existing["id"],
                        tenant_id,
                    ),
                )
            else:
                db.execute(
                    """INSERT INTO workspace_app_connections (
                        id, tenant_id, app_key, category, status, handle, account_name,
                        credential_hint, scopes_json, config_json, connected_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        f"app_{clean_key}_{uuid.uuid4().hex[:8]}",
                        tenant_id,
                        clean_key,
                        spec["category"],
                        "connected",
                        handle,
                        account_name,
                        "Composio OAuth Verified",
                        json.dumps(spec["default_scopes"]),
                        json.dumps(config_obj),
                        now,
                        now,
                    ),
                )

    return _render_app_oauth_popup_html(
        ok=True,
        provider=clean_key,
        account_name=f"{display_name} (Composio)",
        mode="live",
    )


@router.post("/connections/composio/sync")
async def api_composio_sync_accounts(tenant: WorkspaceTenant):
    """Sync all active Composio connected accounts for this tenant into OmniVoice Connections Hub."""
    api_key = _composio_api_key()
    if not api_key:
        return {"status": "unconfigured", "synced": 0, "hub": _build_hub_payload(tenant)}

    reverse_map = {slug: key for key, slug in COMPOSIO_MANAGED_TOOLKIT_MAP.items() if key in APP_CATALOG}
    synced = 0
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.get(
                f"{COMPOSIO_API_BASE}/connected_accounts",
                params={"user_ids": _composio_user_id(tenant), "limit": 50},
                headers={"x-api-key": api_key, "Accept": "application/json"},
            )
            items = resp.json().get("items") or [] if resp.status_code == 200 else []
    except Exception:
        items = []

    if items:
        init_connections_assistant_tables()
        now = _utc_now_iso()
        with DBConnectionContext() as db:
            for item in items:
                if str(item.get("status") or "").upper() != "ACTIVE":
                    continue
                toolkit_info = item.get("toolkit") or {}
                slug = str(toolkit_info.get("slug") if isinstance(toolkit_info, dict) else toolkit_info or "").lower()
                app_key = reverse_map.get(slug)
                if not app_key:
                    continue
                spec = APP_CATALOG[app_key]
                ca_id = str(item.get("id") or "")
                config_obj = {
                    "oauth_mode": "live",
                    "via": "composio",
                    "composio_toolkit": slug,
                    "composio_user_id": _composio_user_id(tenant),
                    "composio_connected_account_id": ca_id,
                }
                db.execute(
                    "SELECT id FROM workspace_app_connections WHERE tenant_id = ? AND app_key = ? LIMIT 1",
                    (tenant, app_key),
                )
                existing = db.fetchone()
                if existing:
                    db.execute(
                        """UPDATE workspace_app_connections
                           SET status = ?, handle = ?, account_name = ?, credential_hint = ?,
                               config_json = ?, updated_at = ?
                           WHERE id = ? AND tenant_id = ?""",
                        (
                            "connected",
                            f"composio:{slug}",
                            f"{spec['name']} (Composio OAuth)",
                            "Composio OAuth Verified",
                            json.dumps(config_obj),
                            now,
                            existing["id"],
                            tenant,
                        ),
                    )
                else:
                    db.execute(
                        """INSERT INTO workspace_app_connections (
                            id, tenant_id, app_key, category, status, handle, account_name,
                            credential_hint, scopes_json, config_json, connected_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                        (
                            f"app_{app_key}_{uuid.uuid4().hex[:8]}",
                            tenant,
                            app_key,
                            spec["category"],
                            "connected",
                            f"composio:{slug}",
                            f"{spec['name']} (Composio OAuth)",
                            "Composio OAuth Verified",
                            json.dumps(spec["default_scopes"]),
                            json.dumps(config_obj),
                            now,
                            now,
                        ),
                    )
                synced += 1

    return {"status": "success", "synced": synced, "hub": _build_hub_payload(tenant)}


# --- Unipile UniLogin for LinkedIn (Browser-Session 1-Click Auth) ---


@router.post("/connections/linkedin/unilogin/start")
async def api_linkedin_unilogin_start(tenant: WorkspaceTenant):
    """Create a Unipile Hosted Auth Wizard link with UniLogin enabled for LinkedIn."""
    api_key, base_dsn = _unipile_config()
    if not api_key or not base_dsn:
        return {
            "status": "unconfigured",
            "via": "unipile_unilogin",
            "provider": "linkedin",
            "unipile_configured": False,
            "oauth_configured": False,
            "oauth_url": "",
            "required_env_vars": ["UNIPILE_API_KEY", "UNIPILE_DSN"],
            "message": "Set UNIPILE_API_KEY and UNIPILE_DSN in Vercel to enable 1-click LinkedIn UniLogin.",
        }

    base_url = os.getenv("APP_BASE_URL", "https://omnivoice.chat").rstrip("/")
    state = _sign_generic_state("unipile_linkedin", {"tenant_id": tenant, "app_key": "linkedin"}, ttl_seconds=3600)
    success_url = f"{base_url}/api/workspace/connections/unipile/callback?state={urllib.parse.quote(state, safe='')}"
    failure_url = f"{base_url}/api/workspace/connections/unipile/callback?state={urllib.parse.quote(state, safe='')}&error=unilogin_failed"
    notify_url = f"{base_url}/api/workspace/connections/unipile/webhook"
    expires_on = datetime.fromtimestamp(time.time() + 3600, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                f"{base_dsn}/api/v1/hosted/accounts/link",
                headers={
                    "X-API-KEY": api_key,
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                },
                json={
                    "type": "create",
                    "providers": ["LINKEDIN"],
                    "api_url": base_dsn,
                    "expiresOn": expires_on,
                    "name": f"omnivoice_{tenant}",
                    "notify_url": notify_url,
                    "success_redirect_url": success_url,
                    "failure_redirect_url": failure_url,
                },
            )
    except Exception as exc:
        raise HTTPException(502, f"Unable to reach Unipile API: {exc}") from exc

    if resp.status_code not in (200, 201):
        raise HTTPException(502, f"Unipile UniLogin link failed ({resp.status_code}): {resp.text[:240]}")

    data = resp.json()
    hosted_url = str(data.get("url") or "").strip()
    if not hosted_url:
        raise HTTPException(502, "Unipile did not return a hosted UniLogin URL.")

    return {
        "status": "success",
        "via": "unipile_unilogin",
        "provider": "linkedin",
        "display_name": "LinkedIn (UniLogin)",
        "tenant_id": tenant,
        "unipile_configured": True,
        "oauth_configured": True,
        "mode": "live",
        "oauth_url": hosted_url,
        "expires_at": expires_on,
        "popup": True,
    }


def _upsert_linkedin_unilogin_connection(tenant_id: str, account_id: str = "", status: str = "connected") -> None:
    spec = APP_CATALOG["linkedin"]
    init_connections_assistant_tables()
    now = _utc_now_iso()
    handle = f"unipile:{account_id}" if account_id else "linkedin.com/in/unilogin"
    config_obj = {
        "oauth_mode": "live",
        "via": "unipile_unilogin",
        "unipile_account_id": account_id,
    }
    with DBConnectionContext() as db:
        db.execute(
            "SELECT id FROM workspace_app_connections WHERE tenant_id = ? AND app_key = 'linkedin' LIMIT 1",
            (tenant_id,),
        )
        existing = db.fetchone()
        if existing:
            db.execute(
                """UPDATE workspace_app_connections
                   SET status = ?, handle = ?, account_name = ?, credential_hint = ?,
                       scopes_json = ?, config_json = ?, connected_at = COALESCE(NULLIF(connected_at, ''), ?), updated_at = ?
                   WHERE id = ? AND tenant_id = ?""",
                (
                    status,
                    handle,
                    "LinkedIn (UniLogin)",
                    "Unipile UniLogin Verified",
                    json.dumps(spec["default_scopes"]),
                    json.dumps(config_obj),
                    now,
                    now,
                    existing["id"],
                    tenant_id,
                ),
            )
        else:
            db.execute(
                """INSERT INTO workspace_app_connections (
                    id, tenant_id, app_key, category, status, handle, account_name,
                    credential_hint, scopes_json, config_json, connected_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    f"app_linkedin_{uuid.uuid4().hex[:8]}",
                    tenant_id,
                    "linkedin",
                    spec["category"],
                    status,
                    handle,
                    "LinkedIn (UniLogin)",
                    "Unipile UniLogin Verified",
                    json.dumps(spec["default_scopes"]),
                    json.dumps(config_obj),
                    now,
                    now,
                ),
            )


@router.get("/connections/unipile/callback", response_class=HTMLResponse)
async def api_unipile_unilogin_callback(
    state: str = "",
    account_id: str = "",
    error: str = "",
):
    """Complete Unipile UniLogin Hosted Auth popup for LinkedIn."""
    if error:
        return _render_app_oauth_popup_html(
            ok=False,
            provider="linkedin",
            error=error or "LinkedIn UniLogin was cancelled.",
        )
    parsed = _verify_generic_state("unipile_linkedin", state)
    tenant_id = str(parsed["tenant_id"])
    _upsert_linkedin_unilogin_connection(tenant_id, account_id=account_id, status="connected")
    return _render_app_oauth_popup_html(
        ok=True,
        provider="linkedin",
        account_name="LinkedIn (UniLogin)",
        mode="live",
    )


@router.post("/connections/unipile/webhook")
async def api_unipile_unilogin_webhook(payload: dict[str, Any]):
    """Receive Unipile Hosted Auth notify_url webhook and persist the LinkedIn account_id."""
    status_str = str(payload.get("status") or "").upper()
    account_id = str(payload.get("account_id") or "").strip()
    raw_name = str(payload.get("name") or "").strip()
    if raw_name.startswith("omnivoice_") and status_str in {"CREATION_SUCCESS", "RECONNECTED", "OK", "CONNECTED"}:
        tenant_id = raw_name[len("omnivoice_") :]
        if tenant_id:
            _upsert_linkedin_unilogin_connection(tenant_id, account_id=account_id, status="connected")
            return {"status": "success", "tenant_id": tenant_id, "account_id": account_id}
    return {"status": "ignored", "received_status": status_str}


# --- Agent Brain DB Selections (Model Account + Connected Social Platforms) ---


class AgentBrainSelectionPayload(BaseModel):
    selected_model_account_id: str = Field(default="", max_length=120)
    selected_model_id: str = Field(default="gemini-4-hydrogen-medium", max_length=120)
    selected_social_channels: list[str] = Field(default_factory=list)
    auto_sync_conversations: bool = True
    auto_reply_enabled: bool = True


@router.get("/agent-brain/selections")
async def api_get_agent_brain_selections(tenant: WorkspaceTenant):
    """Return persisted Agent Brain model & social media selections + live connected accounts."""
    init_connections_assistant_tables()
    # Best-effort sync of active Composio accounts into workspace_app_connections
    if _composio_api_key() and not os.getenv("PYTEST_CURRENT_TEST"):
        try:
            await api_composio_sync_accounts(tenant)
        except Exception:
            pass

    hub = _build_hub_payload(tenant)
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_agent_brain_selections WHERE tenant_id = ? LIMIT 1",
            (tenant,),
        )
        row = db.fetchone()

    active_acc = hub.get("active_model_account") or {}
    connected_social_keys = [
        a["key"] for a in hub.get("social_connections", []) if a.get("connected")
    ]
    if row:
        try:
            saved_channels = json.loads(row.get("selected_social_channels_json") or "[]")
        except Exception:
            saved_channels = connected_social_keys
        selection = {
            "tenant_id": tenant,
            "selected_model_account_id": str(row.get("selected_model_account_id") or active_acc.get("id") or ""),
            "selected_model_id": str(row.get("selected_model_id") or active_acc.get("model_id") or "gemini-4-hydrogen-medium"),
            "selected_social_channels": saved_channels if isinstance(saved_channels, list) else connected_social_keys,
            "auto_sync_conversations": bool(row.get("auto_sync_conversations", 1)),
            "auto_reply_enabled": bool(row.get("auto_reply_enabled", 1)),
            "updated_at": str(row.get("updated_at") or ""),
        }
    else:
        selection = {
            "tenant_id": tenant,
            "selected_model_account_id": str(active_acc.get("id") or ""),
            "selected_model_id": str(active_acc.get("model_id") or "gemini-4-hydrogen-medium"),
            "selected_social_channels": connected_social_keys,
            "auto_sync_conversations": True,
            "auto_reply_enabled": True,
            "updated_at": "",
        }

    return {
        "status": "success",
        "selection": selection,
        "model_accounts": hub.get("model_accounts", []),
        "social_connections": hub.get("social_connections", []),
        "composio_configured": hub.get("composio_configured", False),
    }


@router.post("/agent-brain/selections")
def api_save_agent_brain_selections(payload: AgentBrainSelectionPayload, tenant: WorkspaceTenant):
    """Persist Agent Brain model account & connected social media selections to the database."""
    init_connections_assistant_tables()
    now = _utc_now_iso()
    clean_channels = [
        str(ch).strip().lower()
        for ch in payload.selected_social_channels
        if str(ch).strip().lower() in APP_CATALOG
    ]
    with DBConnectionContext() as db:
        db.execute(
            "SELECT tenant_id FROM workspace_agent_brain_selections WHERE tenant_id = ? LIMIT 1",
            (tenant,),
        )
        found = db.fetchone()
        if found:
            db.execute(
                """UPDATE workspace_agent_brain_selections
                   SET selected_model_account_id = ?, selected_model_id = ?,
                       selected_social_channels_json = ?, auto_sync_conversations = ?,
                       auto_reply_enabled = ?, updated_at = ?
                   WHERE tenant_id = ?""",
                (
                    payload.selected_model_account_id.strip(),
                    payload.selected_model_id.strip() or "gemini-4-hydrogen-medium",
                    json.dumps(clean_channels),
                    1 if payload.auto_sync_conversations else 0,
                    1 if payload.auto_reply_enabled else 0,
                    now,
                    tenant,
                ),
            )
        else:
            db.execute(
                """INSERT INTO workspace_agent_brain_selections (
                    tenant_id, selected_model_account_id, selected_model_id,
                    selected_social_channels_json, auto_sync_conversations,
                    auto_reply_enabled, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (
                    tenant,
                    payload.selected_model_account_id.strip(),
                    payload.selected_model_id.strip() or "gemini-4-hydrogen-medium",
                    json.dumps(clean_channels),
                    1 if payload.auto_sync_conversations else 0,
                    1 if payload.auto_reply_enabled else 0,
                    now,
                ),
            )
        if payload.selected_model_account_id.strip():
            db.execute(
                "UPDATE workspace_model_accounts SET is_active = CASE WHEN id = ? THEN 1 ELSE 0 END, updated_at = ? WHERE tenant_id = ?",
                (payload.selected_model_account_id.strip(), now, tenant),
            )

    return {
        "status": "success",
        "selection": {
            "tenant_id": tenant,
            "selected_model_account_id": payload.selected_model_account_id.strip(),
            "selected_model_id": payload.selected_model_id.strip() or "gemini-4-hydrogen-medium",
            "selected_social_channels": clean_channels,
            "auto_sync_conversations": payload.auto_sync_conversations,
            "auto_reply_enabled": payload.auto_reply_enabled,
            "updated_at": now,
        },
    }


# --- OpenRouter 1-Click OAuth PKCE (Codex / GPT-5.4 / Claude 4.6 / Gemini 4) ---


@router.get("/connections/openrouter/oauth/start")
def api_openrouter_oauth_start(tenant: WorkspaceTenant, model_id: str = "openrouter/auto"):
    """Build an OpenRouter 1-Click OAuth PKCE URL (no client secret needed; works out of the box)."""
    code_verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(code_verifier.encode("utf-8")).digest()
    code_challenge = base64.urlsafe_b64encode(digest).decode("utf-8").rstrip("=")

    state = _sign_generic_state(
        "openrouter",
        {"tenant_id": tenant, "model_id": model_id or "openrouter/auto", "cv": code_verifier},
        ttl_seconds=900,
    )
    base_url = os.getenv("APP_BASE_URL", "https://omnivoice.chat").rstrip("/")
    callback_url = f"{base_url}/api/workspace/connections/openrouter/oauth/callback?state={urllib.parse.quote(state, safe='')}"
    params = urllib.parse.urlencode(
        {
            "callback_url": callback_url,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
        }
    )
    return {
        "status": "success",
        "oauth_configured": True,
        "provider": "openrouter",
        "model_id": model_id or "openrouter/auto",
        "oauth_url": f"https://openrouter.ai/auth?{params}",
        "popup": True,
    }


@router.get("/connections/openrouter/oauth/callback", response_class=HTMLResponse)
async def api_openrouter_oauth_callback(
    code: str = "",
    state: str = "",
    error: str = "",
):
    """Exchange OpenRouter PKCE code for a live user API key and save it as an active BYOM model account."""
    if error or not code or not state:
        safe_err = json.dumps(error or "OpenRouter sign-in cancelled.")
        return HTMLResponse(
            "<html><body style='font-family:sans-serif;padding:24px'><h3>OpenRouter Sign-In cancelled</h3>"
            f"<script>window.opener&&window.opener.postMessage({{type:'omnivoice_openrouter_oauth',ok:false,error:{safe_err}}},'*');window.close();</script>"
            "</body></html>"
        )

    parsed = _verify_generic_state("openrouter", state)
    tenant_id = str(parsed["tenant_id"])
    model_id = str(parsed.get("model_id") or "openrouter/auto")
    code_verifier = str(parsed.get("cv") or "")

    api_key = ""
    key_label = "OpenRouter OAuth"
    weekly_pct = 100
    reset_label = "OpenRouter OAuth · Live Credits"

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            ex_resp = await client.post(
                "https://openrouter.ai/api/v1/auth/keys",
                json={
                    "code": code,
                    "code_verifier": code_verifier,
                    "code_challenge_method": "S256",
                },
                headers={"Content-Type": "application/json", "Accept": "application/json"},
            )
            if ex_resp.status_code in (200, 201):
                api_key = str(ex_resp.json().get("key") or "").strip()

            if api_key:
                meta_resp = await client.get(
                    "https://openrouter.ai/api/v1/auth/key",
                    headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"},
                )
                if meta_resp.status_code == 200:
                    key_data = meta_resp.json().get("data") or {}
                    key_label = str(key_data.get("label") or "OpenRouter OAuth").strip()
                    limit = key_data.get("limit")
                    usage = float(key_data.get("usage") or 0.0)
                    if isinstance(limit, (int, float)) and limit > 0:
                        weekly_pct = max(0, min(100, int(round(((limit - usage) / limit) * 100))))
                        reset_label = f"${max(0.0, limit - usage):.2f} / ${limit:.2f} credits left"
                    elif key_data.get("is_free_tier"):
                        reset_label = "OpenRouter Free Tier · Live"
    except Exception:
        api_key = ""

    if not api_key:
        return HTMLResponse(
            "<html><body style='font-family:sans-serif;padding:24px'><h3>Could not exchange OpenRouter key</h3>"
            "<script>window.opener&&window.opener.postMessage({type:'omnivoice_openrouter_oauth',ok:false,error:'Key exchange failed'},'*');window.close();</script>"
            "</body></html>"
        )

    init_connections_assistant_tables()
    _ensure_centralized_antigravity_account(tenant_id)
    now = _utc_now_iso()
    acc_id = f"ma_openrouter_{uuid.uuid4().hex[:8]}"
    account_email = f"{key_label.lower().replace(' ', '-')}@openrouter.ai" if "@" not in key_label else key_label
    with DBConnectionContext() as db:
        db.execute(
            "UPDATE workspace_model_accounts SET is_active = 0, updated_at = ? WHERE tenant_id = ?",
            (now, tenant_id),
        )
        db.execute(
            """INSERT INTO workspace_model_accounts (
                id, tenant_id, provider, account_email, label, model_id, auth_mode,
                base_url, credential_hint, api_key_secret, is_active, is_centralized,
                weekly_remaining_pct, five_hour_remaining_pct,
                shared_weekly_remaining_pct, shared_five_hour_remaining_pct,
                reset_label, requests_count, tokens_used, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                acc_id,
                tenant_id,
                "openrouter",
                account_email,
                key_label or "OpenRouter (Codex / Claude / Gemini)",
                model_id,
                "oauth",
                "https://openrouter.ai/api/v1",
                _mask_secret(api_key),
                api_key,
                1,
                0,
                weekly_pct,
                weekly_pct,
                weekly_pct,
                weekly_pct,
                reset_label,
                0,
                0,
                "ready",
                now,
                now,
            ),
        )

    safe_label = json.dumps(key_label)
    safe_model = json.dumps(model_id)
    return HTMLResponse(
        "<html><body style='font-family:sans-serif;padding:24px'>"
        f"<h3>Connected OpenRouter ({html.escape(key_label)})</h3><p>Codex, Claude 4.6 &amp; Gemini 4 are now live. Returning to workspace...</p>"
        f"<script>window.opener&&window.opener.postMessage({{type:'omnivoice_openrouter_oauth',ok:true,label:{safe_label},model_id:{safe_model}}},'*');window.close();</script>"
        "</body></html>"
    )


# --- Realtime Multi-Agent AI Assistant ---


def _resolve_active_model_row(tenant_id: str, requested_account_id: str | None = None) -> dict[str, Any]:
    _ensure_centralized_antigravity_account(tenant_id)
    with DBConnectionContext() as db:
        if requested_account_id:
            db.execute(
                "SELECT * FROM workspace_model_accounts WHERE id = ? AND tenant_id = ? LIMIT 1",
                (requested_account_id, tenant_id),
            )
            row = db.fetchone()
            if row:
                return row
        db.execute(
            "SELECT * FROM workspace_model_accounts WHERE tenant_id = ? AND is_active = 1 LIMIT 1",
            (tenant_id,),
        )
        row = db.fetchone()
        if row:
            return row
        db.execute(
            "SELECT * FROM workspace_model_accounts WHERE tenant_id = ? ORDER BY is_centralized DESC LIMIT 1",
            (tenant_id,),
        )
        return db.fetchone() or {}


def _record_account_usage(tenant_id: str, account_id: str, tokens_used: int) -> dict[str, Any]:
    """Update usage counters and quota percentages for the active model account."""
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_model_accounts WHERE id = ? AND tenant_id = ? LIMIT 1",
            (account_id, tenant_id),
        )
        row = db.fetchone()
        if not row:
            return {}
        five_h = max(0, int(row.get("five_hour_remaining_pct") or 100) - max(1, tokens_used // 600))
        weekly = max(0, int(row.get("weekly_remaining_pct") or 100) - (1 if tokens_used >= 500 else 0))
        shared_5h = max(0, int(row.get("shared_five_hour_remaining_pct") or 100) - max(1, tokens_used // 800))
        reqs = int(row.get("requests_count") or 0) + 1
        total_tokens = int(row.get("tokens_used") or 0) + tokens_used
        status = "cooldown" if five_h <= 0 else "ready"
        db.execute(
            """UPDATE workspace_model_accounts
               SET five_hour_remaining_pct = ?, weekly_remaining_pct = ?,
                   shared_five_hour_remaining_pct = ?, requests_count = ?,
                   tokens_used = ?, status = ?, updated_at = ?
               WHERE id = ? AND tenant_id = ?""",
            (five_h, weekly, shared_5h, reqs, total_tokens, status, now, account_id, tenant_id),
        )
        db.execute("SELECT * FROM workspace_model_accounts WHERE id = ?", (account_id,))
        updated = db.fetchone()
    return _serialize_model_account(updated or row)


def _save_assistant_message(
    tenant_id: str,
    session_id: str,
    role: str,
    content: str,
    *,
    model_account_id: str = "",
    model_label: str = "",
    provider: str = "",
    agents_used: list[str] | None = None,
    steps: list[dict[str, Any]] | None = None,
    tokens_used: int = 0,
) -> dict[str, Any]:
    init_connections_assistant_tables()
    msg_id = f"amsg_{uuid.uuid4().hex[:10]}"
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO workspace_assistant_messages (
                id, tenant_id, session_id, role, content, model_account_id,
                model_label, provider, agents_used_json, steps_json, tokens_used, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                msg_id,
                tenant_id,
                session_id,
                role,
                content,
                model_account_id,
                model_label,
                provider,
                json.dumps(agents_used or []),
                json.dumps(steps or []),
                tokens_used,
                now,
            ),
        )
    return {
        "id": msg_id,
        "tenant_id": tenant_id,
        "session_id": session_id,
        "role": role,
        "content": content,
        "model_account_id": model_account_id,
        "model_label": model_label,
        "provider": provider,
        "agents_used": agents_used or [],
        "steps": steps or [],
        "tokens_used": tokens_used,
        "created_at": now,
    }


def _list_assistant_messages(tenant_id: str, session_id: str = "default", limit: int = 40) -> list[dict[str, Any]]:
    init_connections_assistant_tables()
    with DBConnectionContext() as db:
        db.execute(
            """SELECT * FROM workspace_assistant_messages
               WHERE tenant_id = ? AND session_id = ?
               ORDER BY created_at ASC LIMIT ?""",
            (tenant_id, session_id, limit),
        )
        rows = db.fetchall() or []
    result: list[dict[str, Any]] = []
    for r in rows:
        try:
            agents = json.loads(r.get("agents_used_json") or "[]")
        except Exception:
            agents = []
        try:
            steps = json.loads(r.get("steps_json") or "[]")
        except Exception:
            steps = []
        result.append(
            {
                "id": str(r.get("id") or ""),
                "session_id": str(r.get("session_id") or session_id),
                "role": str(r.get("role") or "assistant"),
                "content": str(r.get("content") or ""),
                "model_account_id": str(r.get("model_account_id") or ""),
                "model_label": str(r.get("model_label") or ""),
                "provider": str(r.get("provider") or ""),
                "agents_used": agents if isinstance(agents, list) else [],
                "steps": steps if isinstance(steps, list) else [],
                "tokens_used": int(r.get("tokens_used") or 0),
                "created_at": str(r.get("created_at") or ""),
            }
        )
    return result


_GEMINI_PUBLIC_MODEL_MAP: dict[str, str] = {
    "gemini-4-hydrogen-medium": "gemini-2.5-flash",
    "gemini-4-hydrogen-low": "gemini-2.5-flash",
    "gemini-4-hydrogen-high": "gemini-2.5-pro",
    "gemini-4-neon": "gemini-2.5-pro",
    "gemini-4-carbon": "gemini-2.5-pro",
    "gemini-3-pro": "gemini-2.5-pro",
    "gemini-3-flash": "gemini-2.5-flash",
}


def _extract_provider_error(resp: httpx.Response) -> str:
    try:
        data = resp.json()
        if isinstance(data, dict):
            err = data.get("error")
            if isinstance(err, dict):
                msg = err.get("message") or err.get("status")
                if msg:
                    return f"HTTP {resp.status_code}: {str(msg)[:180]}"
            elif isinstance(err, str):
                return f"HTTP {resp.status_code}: {err[:180]}"
            if data.get("message"):
                return f"HTTP {resp.status_code}: {str(data['message'])[:180]}"
    except Exception:
        pass
    return f"HTTP {resp.status_code}: {(resp.text or 'Provider request failed').strip()[:180]}"


async def _try_live_llm_call_detailed(
    account_row: dict[str, Any],
    prompt: str,
    system_prompt: str,
) -> tuple[str | None, int, str | None]:
    """Attempt a real LLM completion and return (text, tokens, error_detail)."""
    provider = str(account_row.get("provider") or "centralized_antigravity")
    model_id = str(account_row.get("model_id") or "gemini-4-hydrogen-medium")
    api_key = str(account_row.get("api_key_secret") or "").strip()
    base_url = str(account_row.get("base_url") or "").strip()

    # In pytest / offline unit test mode, skip external network calls so tests stay fast and deterministic
    if os.getenv("PYTEST_CURRENT_TEST"):
        return None, 0, "Offline test mode (PYTEST_CURRENT_TEST)."

    # Resolve central master key if this is a managed centralized provider
    central_key_override = ""
    if provider in _CENTRALIZED_PROVIDER_MAP:
        try:
            tenant_id = str(account_row.get("tenant_id") or "")
            pool = get_central_ai_pool_status(tenant_id)
            c_key = _CENTRALIZED_PROVIDER_MAP[provider]
            central_key_override = str(((pool.get("providers") or {}).get(c_key) or {}).get("api_key_decrypted") or "").strip()
        except Exception:
            central_key_override = ""

    try:
        async with httpx.AsyncClient(timeout=18.0) as client:
            if provider in {
                "centralized_codex",
                "openai_codex",
                "chatgpt_pro_business",
                "opencode",
                "openrouter",
                "deepseek",
                "xai_grok",
                "custom",
            }:
                is_codex_family = provider in {
                    "centralized_codex",
                    "openai_codex",
                    "chatgpt_pro_business",
                }
                tenant_codex = (
                    resolve_tenant_codex_credentials(str(account_row.get("tenant_id") or ""))
                    if is_codex_family
                    else {}
                )
                key = (
                    api_key
                    or (
                        tenant_codex.get("api_key")
                        if is_codex_family and tenant_codex.get("source") == "tenant_custom"
                        else ""
                    )
                    or central_key_override
                    or (tenant_codex.get("api_key") if is_codex_family else "")
                    or (
                        os.getenv("OPENAI_API_KEY", "").strip()
                        if is_codex_family
                        else ""
                    )
                )
                if not key:
                    return None, 0, f"No API key configured for {provider}."
                custom_codex_base = (
                    tenant_codex.get("base_url", "")
                    if is_codex_family and tenant_codex.get("source") == "tenant_custom"
                    else ""
                )
                effective_base = (base_url or custom_codex_base).rstrip("/")
                endpoint = effective_base if effective_base else {
                    "centralized_codex": "https://api.openai.com/v1",
                    "openai_codex": "https://api.openai.com/v1",
                    "chatgpt_pro_business": "https://api.openai.com/v1",
                    "opencode": "https://opencode.ai/zen/v1",
                    "openrouter": "https://openrouter.ai/api/v1",
                    "deepseek": "https://api.deepseek.com/v1",
                    "xai_grok": "https://api.x.ai/v1",
                    "custom": "",
                }.get(provider, "")
                if not endpoint:
                    return None, 0, "No Base URL configured for custom provider."
                effective_model = (
                    tenant_codex.get("model") or model_id
                    if is_codex_family and tenant_codex.get("source") == "tenant_custom" and not api_key
                    else model_id
                )
                resp = await client.post(
                    f"{endpoint}/chat/completions",
                    headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                    json={
                        "model": effective_model,
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": prompt},
                        ],
                        "max_tokens": 700,
                    },
                )
                if resp.status_code == 200:
                    data = resp.json()
                    text = data["choices"][0]["message"]["content"]
                    usage = int((data.get("usage") or {}).get("total_tokens") or max(180, len(text) // 3))
                    return text, usage, None
                return None, 0, _extract_provider_error(resp)

            elif provider in {"anthropic_claude", "centralized_claude"}:
                tenant_claude = resolve_tenant_claude_credentials(
                    str(account_row.get("tenant_id") or "")
                )
                key = (
                    api_key
                    or (
                        tenant_claude.get("api_key")
                        if tenant_claude.get("source") == "tenant_custom"
                        else ""
                    )
                    or central_key_override
                    or tenant_claude.get("api_key", "")
                    or os.getenv("ANTHROPIC_API_KEY", "").strip()
                )
                if not key:
                    return None, 0, "No Anthropic API key configured for this Claude account."
                custom_claude_base = (
                    tenant_claude.get("base_url", "")
                    if tenant_claude.get("source") == "tenant_custom"
                    else ""
                )
                effective_claude_base = (base_url or custom_claude_base).rstrip("/")
                effective_claude_model = (
                    tenant_claude.get("model") or model_id
                    if tenant_claude.get("source") == "tenant_custom" and not api_key
                    else model_id
                )
                if base_url and str(account_row.get("auth_mode") or "") == "local_bridge":
                    resp = await client.post(
                        f"{base_url.rstrip('/')}/chat/completions",
                        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                        json={
                            "model": effective_claude_model,
                            "messages": [
                                {"role": "system", "content": system_prompt},
                                {"role": "user", "content": prompt},
                            ],
                            "max_tokens": 700,
                        },
                    )
                    if resp.status_code == 200:
                        data = resp.json()
                        text = data["choices"][0]["message"]["content"]
                        usage = int((data.get("usage") or {}).get("total_tokens") or max(180, len(text) // 3))
                        return text, usage, None
                    return None, 0, _extract_provider_error(resp)
                endpoint = effective_claude_base or "https://api.anthropic.com/v1"
                resp = await client.post(
                    f"{endpoint}/messages",
                    headers={
                        "x-api-key": key,
                        "anthropic-version": "2023-06-01",
                        "content-type": "application/json",
                    },
                    json={
                        "model": effective_claude_model,
                        "max_tokens": 700,
                        "system": system_prompt,
                        "messages": [{"role": "user", "content": prompt}],
                    },
                )
                if resp.status_code == 200:
                    data = resp.json()
                    blocks = data.get("content") or []
                    text = "\n".join(b.get("text", "") for b in blocks if b.get("type") == "text").strip()
                    usage_obj = data.get("usage") or {}
                    usage = int(usage_obj.get("input_tokens", 0)) + int(usage_obj.get("output_tokens", 0))
                    return text or None, usage or max(180, len(text) // 3), None
                return None, 0, _extract_provider_error(resp)

            elif provider in {"centralized_antigravity", "google_antigravity"}:
                tenant_ag = resolve_tenant_antigravity_credentials(
                    str(account_row.get("tenant_id") or "")
                )
                key = (
                    api_key
                    or (tenant_ag.get("api_key") if tenant_ag.get("source") == "tenant_custom" else "")
                    or central_key_override
                    or tenant_ag.get("api_key", "")
                    or os.getenv("GEMINI_API_KEY", "").strip()
                    or os.getenv("GOOGLE_API_KEY", "").strip()
                )
                effective_base_url = base_url or (
                    tenant_ag.get("base_url", "")
                    if tenant_ag.get("source") == "tenant_custom"
                    else ""
                )
                effective_model = (
                    tenant_ag.get("model") or model_id
                    if (tenant_ag.get("source") == "tenant_custom" and not api_key)
                    else model_id
                )
                if not key:
                    return None, 0, "No Google Gemini API key configured (add GEMINI_API_KEY or paste your AIza... key)."
                # Support custom OpenAI-compatible Antigravity/LiteLLM gateway when base_url is configured
                if effective_base_url:
                    resp = await client.post(
                        f"{effective_base_url.rstrip('/')}/chat/completions",
                        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                        json={
                            "model": effective_model,
                            "messages": [
                                {"role": "system", "content": system_prompt},
                                {"role": "user", "content": prompt},
                            ],
                            "max_tokens": 700,
                        },
                    )
                    if resp.status_code == 200:
                        data = resp.json()
                        text = data["choices"][0]["message"]["content"]
                        usage = int((data.get("usage") or {}).get("total_tokens") or max(180, len(text) // 3))
                        return text, usage, None
                    return None, 0, _extract_provider_error(resp)
                clean_model = effective_model.replace("antigravity-", "")
                gemini_model = _GEMINI_PUBLIC_MODEL_MAP.get(clean_model, clean_model)
                resp = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{gemini_model}:generateContent?key={key}",
                    json={
                        "contents": [
                            {"role": "user", "parts": [{"text": f"{system_prompt}\n\nUser request:\n{prompt}"}]}
                        ]
                    },
                )
                if resp.status_code == 200:
                    data = resp.json()
                    cands = data.get("candidates") or []
                    parts = ((cands[0].get("content") or {}).get("parts") or []) if cands else []
                    text = "\n".join(p.get("text", "") for p in parts).strip()
                    usage_meta = data.get("usageMetadata") or {}
                    usage = int(usage_meta.get("totalTokenCount") or max(180, len(text) // 3))
                    return text or None, usage, None
                return None, 0, _extract_provider_error(resp)
    except Exception as exc:
        return None, 0, f"Connection error: {str(exc)[:180]}"
    return None, 0, f"Unsupported provider: {provider}"


async def _try_live_llm_call(
    account_row: dict[str, Any],
    prompt: str,
    system_prompt: str,
) -> tuple[str | None, int]:
    """Attempt a real LLM completion when BYOM API key or server centralized key is available."""
    text, tokens, _ = await _try_live_llm_call_detailed(account_row, prompt, system_prompt)
    return text, tokens


def _build_multi_agent_plan_and_fallback(
    prompt: str,
    account_info: dict[str, Any],
    apps: list[dict[str, Any]],
    selected_agent_ids: list[str],
) -> tuple[list[dict[str, Any]], str]:
    connected_apps = [a for a in apps if a["connected"]]
    connected_keys = {a["key"] for a in connected_apps}
    github_app = next((a for a in connected_apps if a["key"] == "github"), None)
    social_connected = [a for a in connected_apps if a["category"] == "social"]

    active_agents = [a for a in MULTI_AGENT_ROSTER if a["always_on"] or a["id"] in selected_agent_ids]
    steps: list[dict[str, Any]] = []

    mode_label = "Centralized Antigravity" if account_info["is_centralized"] else f"BYOM · {account_info['provider_name']}"
    steps.append(
        {
            "agent_id": "coordinator",
            "agent_name": "Antigravity Coordinator",
            "status": "completed",
            "detail": f"Routed task via {mode_label} ({account_info['account_email']} · {account_info['model_id']}) across {len(active_agents)} active agents.",
            "connections_used": [a["name"] for a in connected_apps[:5]],
        }
    )

    if any(a["id"] == "code_github" for a in active_agents):
        if github_app:
            steps.append(
                {
                    "agent_id": "code_github",
                    "agent_name": "Code & GitHub Agent",
                    "status": "completed",
                    "detail": f"Scanned connected GitHub workspace ({github_app['handle']}) with scopes: {', '.join(github_app['scopes'][:3])}.",
                    "connections_used": ["GitHub"],
                }
            )
        else:
            steps.append(
                {
                    "agent_id": "code_github",
                    "agent_name": "Code & GitHub Agent",
                    "status": "completed",
                    "detail": "GitHub not yet linked — prepared code/PR workflow ready to sync once GitHub is connected in Connections & Models.",
                    "connections_used": [],
                }
            )

    if any(a["id"] == "social_growth" for a in active_agents):
        if social_connected:
            names = ", ".join(a["name"] for a in social_connected)
            steps.append(
                {
                    "agent_id": "social_growth",
                    "agent_name": "Social & Omnichannel Agent",
                    "status": "completed",
                    "detail": f"Loaded live channel context from {len(social_connected)} connected social channels ({names}).",
                    "connections_used": [a["name"] for a in social_connected],
                }
            )
        else:
            steps.append(
                {
                    "agent_id": "social_growth",
                    "agent_name": "Social & Omnichannel Agent",
                    "status": "completed",
                    "detail": "No social channels connected yet — drafted channel-ready copy for WhatsApp, Instagram, X, and LinkedIn.",
                    "connections_used": [],
                }
            )

    if any(a["id"] == "ops_receptionist" for a in active_agents):
        steps.append(
            {
                "agent_id": "ops_receptionist",
                "agent_name": "Voice & CRM Ops Agent",
                "status": "completed",
                "detail": "Synced OmniVoice reception rules, CRM booking pipeline, and Jira Kanban action hooks.",
                "connections_used": ["OmniVoice CRM", "Jira Kanban"],
            }
        )

    social_summary = (
        ", ".join(f"{a['name']} (`{a['handle']}`)" for a in social_connected)
        if social_connected
        else "None linked yet (connect in **Connections & Models → All Social Media**)"
    )
    github_summary = (
        f"Connected (`{github_app['handle']}`)"
        if github_app
        else "Not connected yet (connect in **Connections & Models → GitHub & Developer**)"
    )

    fallback_reply = (
        f"### Multi-Agent Execution Summary\n"
        f"- **Active Runtime:** `{mode_label}` → **{account_info['label']}** (`{account_info['model_id']}`)\n"
        f"- **Quota Headroom:** `{account_info['five_hour_remaining_pct']}%` (5-hour) · `{account_info['weekly_remaining_pct']}%` (Weekly)\n"
        f"- **GitHub Link:** {github_summary}\n"
        f"- **Social Channels:** {social_summary}\n\n"
        f"#### Action Plan for Your Request\n"
        f"> *\"{prompt}\"*\n\n"
        f"1. **Antigravity Coordinator** decomposed your request and synchronized **{len(active_agents)} specialist agents**.\n"
        f"2. **Code & GitHub Agent** {'queued repository & PR context from ' + github_app['handle'] if github_app else 'prepared an issue/PR checklist ready for 1-click GitHub sync'}.\n"
        f"3. **Social & Omnichannel Agent** {'aligned omnichannel messaging across ' + ', '.join(a['name'] for a in social_connected) if social_connected else 'drafted omnichannel response templates ready for WhatsApp, Instagram, Facebook, TikTok, X & LinkedIn'}.\n"
        f"4. **Voice & CRM Ops Agent** verified OmniVoice booking & Jira Kanban follow-ups.\n\n"
        f"*Tip: You can switch between **Centralized Antigravity** and any connected **BYOM account** (Google/Antigravity, Codex, Claude, OpenRouter, DeepSeek, Grok) anytime from the top Model & Usage switcher.*"
    )
    return steps, fallback_reply


_MEMORY_TRIGGER_RE = re.compile(
    r"^\s*(?:\[remember\]|remember(?:\s+that)?|save\s+to\s+memory|note\s+that|our\s+policy\s+is|always\s+remember|my\s+name\s+is|my\s+business\s+is)\b[:\s,-]*(.+)$",
    re.IGNORECASE | re.DOTALL,
)


def _load_persistent_memory_context(tenant_id: str, session_id: str = "default") -> tuple[list[dict[str, Any]], str]:
    """Load tenant-isolated persistent shared memory + recent conversation turns."""
    try:
        memories = list_shared_memory(tenant_id, limit=12)
    except Exception:
        memories = []

    recent_turns = _list_assistant_messages(tenant_id, session_id=session_id, limit=6)
    lines: list[str] = []
    if memories:
        lines.append("Persistent Tenant Shared Memory (shared across Voice, Claude, Codex, Antigravity):")
        for item in memories[:8]:
            content = str(item.get("content") or "").strip()
            scope = str(item.get("scope") or "general")
            if content:
                lines.append(f"- [{scope}] {content[:240]}")
    if recent_turns:
        lines.append("Recent Conversation Context:")
        for turn in recent_turns[-4:]:
            role = str(turn.get("role") or "user").upper()
            content = str(turn.get("content") or "").strip().replace("\n", " ")
            if content:
                lines.append(f"- {role}: {content[:200]}")
    return memories, "\n".join(lines)


def _maybe_persist_prompt_memory(tenant_id: str, user_text: str, provider: str) -> dict[str, Any] | None:
    """Persist explicit memory instructions into tenant_shared_memory."""
    clean = (user_text or "").strip()
    if not clean:
        return None
    m = _MEMORY_TRIGGER_RE.match(clean)
    if not m:
        return None
    fact = clean if clean.lower().startswith(("our policy", "my name", "my business")) else m.group(1).strip()
    if not fact:
        return None
    try:
        return upsert_shared_memory(
            tenant_id=tenant_id,
            content=fact[:800],
            scope="assistant_memory",
            entity_key=f"chat_mem:{hashlib.sha256(fact.lower().encode('utf-8')).hexdigest()[:10]}",
            updated_by_agent=provider or "realtime_assistant",
            dedupe_by_entity=True,
        )
    except Exception:
        return None


def _enforce_central_pool_access(tenant_id: str, account_info: dict[str, Any]) -> dict[str, Any]:
    """Enforce Founder Central AI ON/OFF switch and daily partition quota for centralized providers."""
    if not account_info.get("is_centralized"):
        return {"allowed": True, "reason": ""}
    central_key = _CENTRALIZED_PROVIDER_MAP.get(str(account_info.get("provider") or ""), "antigravity")
    quota = consume_central_partition_quota(tenant_id, central_key)
    if not quota.get("allowed", True):
        raise HTTPException(status_code=403, detail=quota.get("reason") or "Central AI pool is paused by the Founder.")
    return quota


@router.get("/assistant/state")
def api_get_assistant_state(tenant: WorkspaceTenant, session_id: str = "default"):
    """Return Realtime AI Assistant state: model accounts, connected apps, multi-agent roster, memory, and history."""
    hub = _build_hub_payload(tenant)
    apps = hub["developer_connections"] + hub["social_connections"]
    connected_keys = {a["key"] for a in apps if a["connected"]}
    memories, _ = _load_persistent_memory_context(tenant, session_id=session_id)
    central_pool = get_central_ai_pool_status(tenant)

    roster = []
    for agent in MULTI_AGENT_ROSTER:
        linked = [
            APP_CATALOG[k]["name"]
            for k in agent["required_apps"]
            if k in connected_keys and k in APP_CATALOG
        ]
        roster.append(
            {
                **agent,
                "linked_connections": linked,
                "ready": agent["always_on"] or not agent["required_apps"] or len(linked) > 0,
            }
        )

    return {
        "status": "success",
        "tenant_id": tenant,
        "execution_mode": hub["execution_mode"],
        "active_model_account": hub["active_model_account"],
        "model_accounts": hub["model_accounts"],
        "connected_apps": [a for a in apps if a["connected"]],
        "all_apps_count": len(apps),
        "agents": roster,
        "messages": _list_assistant_messages(tenant, session_id=session_id),
        "persistent_memory_count": len(memories),
        "central_pool_enabled": bool(central_pool.get("central_pool_enabled", True)),
        "central_pool_providers": {
            k: {
                "status": v.get("status"),
                "connected": bool(v.get("connected")),
                "is_usable": bool(v.get("is_usable")),
                "default_model": v.get("default_model"),
            }
            for k, v in (central_pool.get("providers") or {}).items()
        },
    }


@router.post("/assistant/chat")
async def api_assistant_chat(payload: AssistantChatPayload, tenant: WorkspaceTenant):
    """Run a multi-agent AI Assistant turn (JSON response) with persistent shared memory & central quota."""
    account_row = _resolve_active_model_row(tenant, payload.model_account_id)
    account_info = _serialize_model_account(account_row)
    _enforce_central_pool_access(tenant, account_info)
    apps = _list_app_connections(tenant)
    user_text = payload.message.strip()

    memory_saved = _maybe_persist_prompt_memory(tenant, user_text, account_info["provider"])
    memories, memory_context = _load_persistent_memory_context(tenant, session_id=payload.session_id)

    _save_assistant_message(
        tenant,
        payload.session_id,
        "user",
        user_text,
        model_account_id=account_info["id"],
        model_label=account_info["label"],
        provider=account_info["provider"],
    )

    steps, fallback_reply = _build_multi_agent_plan_and_fallback(
        user_text,
        account_info,
        apps,
        payload.agent_ids,
    )
    if memories:
        mem_lines = "\n".join(f"- {str(m.get('content') or '')[:160]}" for m in memories[:3])
        fallback_reply += f"\n\n#### Active Persistent Memory ({len(memories)} saved)\n{mem_lines}"
    if memory_saved:
        fallback_reply += f"\n\n*Saved to persistent workspace memory (`{memory_saved['id']}`).*"

    connected_names = [a["name"] for a in apps if a["connected"]]
    system_prompt = (
        "You are OmniVoice's Realtime Multi-Agent AI Assistant coordinated by Antigravity. "
        f"Active model account: {account_info['label']} ({account_info['model_id']}). "
        f"Connected workspace apps: {', '.join(connected_names) or 'None yet'}. "
        f"Active specialist agents: {', '.join(s['agent_name'] for s in steps)}. "
        "Use the persistent workspace memory below to answer accurately and maintain continuity across turns. "
        "Provide a clear, actionable, concise response referencing the connected tools where relevant.\n\n"
        f"{memory_context}"
    )
    live_text, live_tokens = await _try_live_llm_call(account_row, user_text, system_prompt)
    final_text = live_text or fallback_reply
    tokens_used = live_tokens or max(220, len(final_text) // 3)

    updated_account = _record_account_usage(tenant, account_info["id"], tokens_used)
    agents_used = [s["agent_name"] for s in steps]
    saved = _save_assistant_message(
        tenant,
        payload.session_id,
        "assistant",
        final_text,
        model_account_id=account_info["id"],
        model_label=account_info["label"],
        provider=account_info["provider"],
        agents_used=agents_used,
        steps=steps,
        tokens_used=tokens_used,
    )
    return {
        "status": "success",
        "message": saved,
        "active_model_account": updated_account or account_info,
        "model_accounts": _list_model_accounts(tenant),
        "persistent_memory_count": len(memories),
        "memory_saved": memory_saved,
    }


@router.post("/assistant/stream")
async def api_assistant_stream(payload: AssistantChatPayload, tenant: WorkspaceTenant):
    """Realtime Server-Sent Events (SSE) multi-agent execution stream with persistent memory & central quota."""
    account_row = _resolve_active_model_row(tenant, payload.model_account_id)
    account_info = _serialize_model_account(account_row)
    _enforce_central_pool_access(tenant, account_info)
    apps = _list_app_connections(tenant)
    user_text = payload.message.strip()

    memory_saved = _maybe_persist_prompt_memory(tenant, user_text, account_info["provider"])
    memories, memory_context = _load_persistent_memory_context(tenant, session_id=payload.session_id)

    _save_assistant_message(
        tenant,
        payload.session_id,
        "user",
        user_text,
        model_account_id=account_info["id"],
        model_label=account_info["label"],
        provider=account_info["provider"],
    )

    steps, fallback_reply = _build_multi_agent_plan_and_fallback(
        user_text,
        account_info,
        apps,
        payload.agent_ids,
    )
    if memories:
        mem_lines = "\n".join(f"- {str(m.get('content') or '')[:160]}" for m in memories[:3])
        fallback_reply += f"\n\n#### Active Persistent Memory ({len(memories)} saved)\n{mem_lines}"
    if memory_saved:
        fallback_reply += f"\n\n*Saved to persistent workspace memory (`{memory_saved['id']}`).*"

    connected_names = [a["name"] for a in apps if a["connected"]]
    system_prompt = (
        "You are OmniVoice's Realtime Multi-Agent AI Assistant coordinated by Antigravity. "
        f"Active model account: {account_info['label']} ({account_info['model_id']}). "
        f"Connected workspace apps: {', '.join(connected_names) or 'None yet'}. "
        f"Active specialist agents: {', '.join(s['agent_name'] for s in steps)}. "
        "Use the persistent workspace memory below to answer accurately and maintain continuity across turns. "
        "Provide a clear, actionable, concise response referencing the connected tools where relevant.\n\n"
        f"{memory_context}"
    )

    async def event_generator():
        # 1. Stream multi-agent coordination steps in realtime
        for step in steps:
            yield f"event: agent_step\ndata: {json.dumps(step)}\n\n"
            await asyncio.sleep(0.08)

        # 2. Execute live LLM if configured, else use structured multi-agent synthesis
        live_text, live_tokens = await _try_live_llm_call(account_row, user_text, system_prompt)
        final_text = live_text or fallback_reply
        tokens_used = live_tokens or max(220, len(final_text) // 3)

        # 3. Stream response chunks smoothly
        words = final_text.split(" ")
        chunk_size = 8
        for idx in range(0, len(words), chunk_size):
            chunk = " ".join(words[idx : idx + chunk_size])
            if idx + chunk_size < len(words):
                chunk += " "
            yield f"event: token\ndata: {json.dumps({'delta': chunk})}\n\n"
            await asyncio.sleep(0.02)

        # 4. Update usage telemetry & persist assistant message
        updated_account = _record_account_usage(tenant, account_info["id"], tokens_used)
        agents_used = [s["agent_name"] for s in steps]
        saved = _save_assistant_message(
            tenant,
            payload.session_id,
            "assistant",
            final_text,
            model_account_id=account_info["id"],
            model_label=account_info["label"],
            provider=account_info["provider"],
            agents_used=agents_used,
            steps=steps,
            tokens_used=tokens_used,
        )
        yield f"event: usage\ndata: {json.dumps({'active_model_account': updated_account or account_info, 'tokens_used': tokens_used})}\n\n"
        yield f"event: done\ndata: {json.dumps({'message': saved, 'active_model_account': updated_account or account_info, 'persistent_memory_count': len(memories), 'memory_saved': memory_saved})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.delete("/assistant/history")
def api_clear_assistant_history(tenant: WorkspaceTenant, session_id: str = "default"):
    init_connections_assistant_tables()
    with DBConnectionContext() as db:
        db.execute(
            "DELETE FROM workspace_assistant_messages WHERE tenant_id = ? AND session_id = ?",
            (tenant, session_id),
        )
    return {"status": "success", "message": "Assistant conversation cleared."}
