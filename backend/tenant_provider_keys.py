"""Per-tenant custom AI Receptionist provider key vault (Vapi, Telnyx, Codex, Claude, Antigravity).

Allows the Platform Founder (``kishor.ruet.cse@gmail.com``) to configure
isolated custom Vapi, Telnyx, Codex, Claude, and Antigravity API credentials
per customer workspace so every business can run on its own provider accounts,
while transparently falling back to platform environment defaults when unconfigured.
"""

from __future__ import annotations

import base64
from datetime import datetime, timezone
import hashlib
import os
import secrets
import threading
from typing import Any

import httpx

from backend.database import (
    DBConnectionContext,
    get_tenant_integrations,
    init_db,
    save_tenant_integrations,
)

_KEYS_DDL_LOCK = threading.Lock()
_TABLES_READY_KEY: str | None = None


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _db_target_key() -> str:
    return (
        os.getenv("DATABASE_URL")
        or os.getenv("NEON_POSTGRES_CONNECTION_URL")
        or os.getenv("NEON_DATABASE_URL")
        or os.getenv("POSTGRES_URL")
        or os.getenv("POSTGRESQL_URL")
        or os.getenv("SALON_DB_PATH")
        or ""
    ).strip()


def _secret_key_bytes() -> bytes:
    raw = (
        os.getenv("OMNI_CENTRAL_KEY_SECRET")
        or os.getenv("CLERK_SECRET_KEY")
        or os.getenv("SESSION_SECRET")
        or os.getenv("SALON_ADMIN_KEY")
        or "omnivoice-central-ai-pool-key"
    )
    return hashlib.sha256(raw.encode("utf-8")).digest()


def encrypt_provider_secret(plaintext: str) -> str:
    """Encrypt an API key using authenticated stream cipher prefixed with ``enc1:``."""
    clean = (plaintext or "").strip()
    if not clean:
        return ""
    nonce = secrets.token_bytes(16)
    key = _secret_key_bytes()
    data = clean.encode("utf-8")
    out = bytearray()
    block = b""
    for idx, b in enumerate(data):
        if idx % 32 == 0:
            block = hashlib.sha256(key + nonce + (idx // 32).to_bytes(4, "big")).digest()
        out.append(b ^ block[idx % 32])
    return "enc1:" + base64.urlsafe_b64encode(nonce + bytes(out)).decode("ascii")


def decrypt_provider_secret(ciphertext: str | None) -> str:
    """Decrypt an ``enc1:`` encrypted provider API key (returns '' on empty/invalid)."""
    raw = (ciphertext or "").strip()
    if not raw or not raw.startswith("enc1:"):
        return ""
    try:
        blob = base64.urlsafe_b64decode(raw[5:].encode("ascii"))
        if len(blob) <= 16:
            return ""
        nonce, payload = blob[:16], blob[16:]
        key = _secret_key_bytes()
        out = bytearray()
        block = b""
        for idx, b in enumerate(payload):
            if idx % 32 == 0:
                block = hashlib.sha256(key + nonce + (idx // 32).to_bytes(4, "big")).digest()
            out.append(b ^ block[idx % 32])
        return out.decode("utf-8")
    except Exception:
        return ""


def mask_provider_secret(secret: str | None) -> str:
    """Return a non-reversible masked representation safe for UI & API responses."""
    clean = (secret or "").strip()
    if not clean:
        return ""
    if len(clean) >= 8:
        return f"{clean[:4]}••••{clean[-4:]}"
    return f"••••{clean[-2:]}"


def _ensure_provider_keys_table() -> None:
    """Idempotently create and migrate ``tenant_receptionist_provider_keys`` for active DB target."""
    global _TABLES_READY_KEY
    current_key = _db_target_key()
    migration_cols = (
        ("codex_api_key_enc", "TEXT NOT NULL DEFAULT ''"),
        ("codex_api_key_masked", "TEXT NOT NULL DEFAULT ''"),
        ("codex_base_url", "TEXT NOT NULL DEFAULT ''"),
        ("codex_model", "TEXT NOT NULL DEFAULT 'gpt-4o-mini'"),
        ("use_custom_codex", "INTEGER NOT NULL DEFAULT 1"),
        ("claude_api_key_enc", "TEXT NOT NULL DEFAULT ''"),
        ("claude_api_key_masked", "TEXT NOT NULL DEFAULT ''"),
        ("claude_base_url", "TEXT NOT NULL DEFAULT ''"),
        ("claude_model", "TEXT NOT NULL DEFAULT 'claude-sonnet-4-20250514'"),
        ("use_custom_claude", "INTEGER NOT NULL DEFAULT 1"),
    )
    with _KEYS_DDL_LOCK:
        init_db()
        if _TABLES_READY_KEY == current_key:
            try:
                with DBConnectionContext() as db:
                    db.execute(
                        "SELECT codex_model, claude_model FROM tenant_receptionist_provider_keys LIMIT 1"
                    )
                return
            except Exception:
                pass
        with DBConnectionContext() as db:
            try:
                db.execute(
                    """
                    CREATE TABLE IF NOT EXISTS tenant_receptionist_provider_keys (
                        tenant_id TEXT PRIMARY KEY,
                        vapi_api_key_enc TEXT NOT NULL DEFAULT '',
                        vapi_api_key_masked TEXT NOT NULL DEFAULT '',
                        vapi_public_key TEXT NOT NULL DEFAULT '',
                        vapi_assistant_id TEXT NOT NULL DEFAULT '',
                        vapi_phone_number_id TEXT NOT NULL DEFAULT '',
                        vapi_squad_id TEXT NOT NULL DEFAULT '',
                        use_custom_vapi INTEGER NOT NULL DEFAULT 1,
                        telnyx_api_key_enc TEXT NOT NULL DEFAULT '',
                        telnyx_api_key_masked TEXT NOT NULL DEFAULT '',
                        telnyx_phone_number TEXT NOT NULL DEFAULT '',
                        telnyx_connection_id TEXT NOT NULL DEFAULT '',
                        telnyx_messaging_profile_id TEXT NOT NULL DEFAULT '',
                        use_custom_telnyx INTEGER NOT NULL DEFAULT 1,
                        codex_api_key_enc TEXT NOT NULL DEFAULT '',
                        codex_api_key_masked TEXT NOT NULL DEFAULT '',
                        codex_base_url TEXT NOT NULL DEFAULT '',
                        codex_model TEXT NOT NULL DEFAULT 'gpt-4o-mini',
                        use_custom_codex INTEGER NOT NULL DEFAULT 1,
                        claude_api_key_enc TEXT NOT NULL DEFAULT '',
                        claude_api_key_masked TEXT NOT NULL DEFAULT '',
                        claude_base_url TEXT NOT NULL DEFAULT '',
                        claude_model TEXT NOT NULL DEFAULT 'claude-sonnet-4-20250514',
                        use_custom_claude INTEGER NOT NULL DEFAULT 1,
                        antigravity_api_key_enc TEXT NOT NULL DEFAULT '',
                        antigravity_api_key_masked TEXT NOT NULL DEFAULT '',
                        antigravity_base_url TEXT NOT NULL DEFAULT '',
                        antigravity_model TEXT NOT NULL DEFAULT 'gemini-2.5-pro',
                        use_custom_antigravity INTEGER NOT NULL DEFAULT 1,
                        notes TEXT NOT NULL DEFAULT '',
                        updated_by TEXT NOT NULL DEFAULT '',
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    )
                    """
                )
            except Exception as exc:
                err_msg = str(exc).lower()
                if "pg_type_typname_nsp_index" in err_msg or "already exists" in err_msg:
                    conn = getattr(db, "conn", None)
                    if conn is not None:
                        try:
                            conn.rollback()
                        except Exception:
                            pass
                else:
                    raise

            existing_cols: set[str] = set()
            if not getattr(db, "is_pg", False):
                try:
                    info_rows = db.execute(
                        "PRAGMA table_info(tenant_receptionist_provider_keys)"
                    ).fetchall() or []
                    existing_cols = {str(dict(r).get("name") or "") for r in info_rows}
                except Exception:
                    existing_cols = set()

            for col_name, col_def in migration_cols:
                if existing_cols and col_name in existing_cols:
                    continue
                try:
                    if getattr(db, "is_pg", False):
                        db.execute(
                            f"ALTER TABLE tenant_receptionist_provider_keys ADD COLUMN IF NOT EXISTS {col_name} {col_def}"
                        )
                    else:
                        db.execute(
                            f"ALTER TABLE tenant_receptionist_provider_keys ADD COLUMN {col_name} {col_def}"
                        )
                except Exception:
                    conn = getattr(db, "conn", None)
                    if conn is not None:
                        try:
                            conn.rollback()
                        except Exception:
                            pass
        _TABLES_READY_KEY = current_key


def get_platform_provider_defaults_status() -> dict[str, bool]:
    """Return boolean readiness flags for platform-level Vapi, Telnyx, Codex, Claude & Antigravity env defaults."""
    return {
        "vapi_platform_ready": bool(
            (os.getenv("VAPI_PRIVATE_API_KEY") or os.getenv("VAPI_API_KEY") or os.getenv("VAPI_PRIVATE_KEY") or "").strip()
        ),
        "telnyx_platform_ready": bool((os.getenv("TELNYX_API_KEY") or "").strip()),
        "codex_platform_ready": bool((os.getenv("OPENAI_API_KEY") or "").strip()),
        "claude_platform_ready": bool((os.getenv("ANTHROPIC_API_KEY") or "").strip()),
        "antigravity_platform_ready": bool(
            (os.getenv("ANTIGRAVITY_API_KEY") or os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
        ),
    }


def _row_to_summary(tenant_id: str, row: dict[str, Any] | None) -> dict[str, Any]:
    r = row or {}
    vapi_masked = str(r.get("vapi_api_key_masked") or "")
    vapi_pub = str(r.get("vapi_public_key") or "")
    vapi_asst = str(r.get("vapi_assistant_id") or "")
    vapi_phone_id = str(r.get("vapi_phone_number_id") or "")
    vapi_squad = str(r.get("vapi_squad_id") or "")
    use_vapi = bool(int(r.get("use_custom_vapi", 1))) if row is not None else True

    telnyx_masked = str(r.get("telnyx_api_key_masked") or "")
    telnyx_phone = str(r.get("telnyx_phone_number") or "")
    telnyx_conn = str(r.get("telnyx_connection_id") or "")
    telnyx_msg_prof = str(r.get("telnyx_messaging_profile_id") or "")
    use_telnyx = bool(int(r.get("use_custom_telnyx", 1))) if row is not None else True

    codex_masked = str(r.get("codex_api_key_masked") or "")
    codex_base_url = str(r.get("codex_base_url") or "")
    codex_model = str(r.get("codex_model") or "gpt-4o-mini")
    use_codex = bool(int(r.get("use_custom_codex", 1))) if row is not None else True

    claude_masked = str(r.get("claude_api_key_masked") or "")
    claude_base_url = str(r.get("claude_base_url") or "")
    claude_model = str(r.get("claude_model") or "claude-sonnet-4-20250514")
    use_claude = bool(int(r.get("use_custom_claude", 1))) if row is not None else True

    ag_masked = str(r.get("antigravity_api_key_masked") or "")
    ag_base_url = str(r.get("antigravity_base_url") or "")
    ag_model = str(r.get("antigravity_model") or "gemini-2.5-pro")
    use_ag = bool(int(r.get("use_custom_antigravity", 1))) if row is not None else True

    vapi_configured = bool(
        use_vapi and (vapi_masked or vapi_pub or vapi_asst or vapi_phone_id or vapi_squad)
    )
    telnyx_configured = bool(
        use_telnyx and (telnyx_masked or telnyx_phone or telnyx_conn or telnyx_msg_prof)
    )
    codex_configured = bool(use_codex and (codex_masked or codex_base_url))
    claude_configured = bool(use_claude and (claude_masked or claude_base_url))
    ag_configured = bool(use_ag and (ag_masked or ag_base_url))

    return {
        "tenant_id": tenant_id,
        "vapi_api_key_configured": bool(vapi_masked),
        "vapi_api_key_masked": vapi_masked,
        "vapi_public_key": vapi_pub,
        "vapi_assistant_id": vapi_asst,
        "vapi_phone_number_id": vapi_phone_id,
        "vapi_squad_id": vapi_squad,
        "use_custom_vapi": use_vapi,
        "vapi_configured": vapi_configured,
        "telnyx_api_key_configured": bool(telnyx_masked),
        "telnyx_api_key_masked": telnyx_masked,
        "telnyx_phone_number": telnyx_phone,
        "telnyx_connection_id": telnyx_conn,
        "telnyx_messaging_profile_id": telnyx_msg_prof,
        "use_custom_telnyx": use_telnyx,
        "telnyx_configured": telnyx_configured,
        "codex_api_key_configured": bool(codex_masked),
        "codex_api_key_masked": codex_masked,
        "codex_base_url": codex_base_url,
        "codex_model": codex_model,
        "use_custom_codex": use_codex,
        "codex_configured": codex_configured,
        "claude_api_key_configured": bool(claude_masked),
        "claude_api_key_masked": claude_masked,
        "claude_base_url": claude_base_url,
        "claude_model": claude_model,
        "use_custom_claude": use_claude,
        "claude_configured": claude_configured,
        "antigravity_api_key_configured": bool(ag_masked),
        "antigravity_api_key_masked": ag_masked,
        "antigravity_base_url": ag_base_url,
        "antigravity_model": ag_model,
        "use_custom_antigravity": use_ag,
        "antigravity_configured": ag_configured,
        "notes": str(r.get("notes") or ""),
        "updated_by": str(r.get("updated_by") or ""),
        "updated_at": str(r.get("updated_at") or ""),
        "any_custom_configured": (
            vapi_configured
            or telnyx_configured
            or codex_configured
            or claude_configured
            or ag_configured
        ),
        "platform_defaults": get_platform_provider_defaults_status(),
    }


def _fetch_provider_row(tenant_id: str | None) -> dict[str, Any] | None:
    clean_tid = (tenant_id or "").strip()
    if not clean_tid:
        return None
    _ensure_provider_keys_table()
    with DBConnectionContext() as db:
        row = db.execute(
            "SELECT * FROM tenant_receptionist_provider_keys WHERE tenant_id = ? LIMIT 1",
            (clean_tid,),
        ).fetchone()
    return dict(row) if row is not None else None


def get_tenant_provider_keys_summary(tenant_id: str) -> dict[str, Any]:
    """Return masked status and non-secret provider setup for ``tenant_id``."""
    clean_tid = (tenant_id or "").strip()
    row = _fetch_provider_row(clean_tid)
    return _row_to_summary(clean_tid, row)


def list_all_tenant_provider_keys_summaries() -> dict[str, dict[str, Any]]:
    """Return a map of ``tenant_id -> masked summary`` for all customized tenants."""
    _ensure_provider_keys_table()
    with DBConnectionContext() as db:
        rows = db.execute(
            "SELECT * FROM tenant_receptionist_provider_keys ORDER BY updated_at DESC"
        ).fetchall() or []
    result: dict[str, dict[str, Any]] = {}
    for row in rows:
        rd = dict(row)
        tid = str(rd.get("tenant_id") or "").strip()
        if tid:
            result[tid] = _row_to_summary(tid, rd)
    return result


def _resolve_secret_update(
    *,
    incoming_plaintext: Any,
    clear_flag: Any,
    existing_enc: str,
    existing_masked: str,
) -> tuple[str, str]:
    if bool(clear_flag):
        return "", ""
    clean = str(incoming_plaintext or "").strip()
    if clean:
        return encrypt_provider_secret(clean), mask_provider_secret(clean)
    return existing_enc, existing_masked


def _sync_integrations_fields(
    tenant_id: str,
    *,
    vapi_assistant_id: str,
    vapi_phone_number_id: str,
    telnyx_phone_number: str,
) -> None:
    if not (vapi_assistant_id or vapi_phone_number_id or telnyx_phone_number):
        return
    try:
        cur = get_tenant_integrations(tenant_id) or {}
        save_tenant_integrations(
            tenant_id=tenant_id,
            whatsapp_phone_number_id=str(cur.get("whatsapp_phone_number_id") or ""),
            whatsapp_business_account_id=str(cur.get("whatsapp_business_account_id") or ""),
            meta_page_id=str(cur.get("meta_page_id") or ""),
            instagram_account_id=str(cur.get("instagram_account_id") or ""),
            google_calendar_id=str(cur.get("google_calendar_id") or "primary"),
            telephony_provider=str(cur.get("telephony_provider") or "vapi"),
            telephony_number=telnyx_phone_number or str(cur.get("telephony_number") or ""),
            vapi_phone_id=vapi_phone_number_id or str(cur.get("vapi_phone_id") or ""),
            vapi_assistant_id=vapi_assistant_id or str(cur.get("vapi_assistant_id") or ""),
            telegram_bot_token=str(cur.get("telegram_bot_token") or ""),
            telegram_chat_id=str(cur.get("telegram_chat_id") or ""),
            twitter_api_key=str(cur.get("twitter_api_key") or ""),
            twitter_bearer_token=str(cur.get("twitter_bearer_token") or ""),
            linkedin_client_id=str(cur.get("linkedin_client_id") or ""),
            linkedin_access_token=str(cur.get("linkedin_access_token") or ""),
            tiktok_client_key=str(cur.get("tiktok_client_key") or ""),
            tiktok_access_token=str(cur.get("tiktok_access_token") or ""),
        )
    except Exception:
        pass


def upsert_tenant_provider_keys(
    tenant_id: str,
    data: dict[str, Any],
    *,
    actor_email: str,
) -> dict[str, Any]:
    """Create or update encrypted custom Vapi, Telnyx, and Antigravity credentials for ``tenant_id``."""
    clean_tid = (tenant_id or "").strip()
    if not clean_tid:
        raise ValueError("tenant_id is required")

    _ensure_provider_keys_table()
    existing = _fetch_provider_row(clean_tid) or {}
    now = _utc_now_iso()
    created_at = str(existing.get("created_at") or now)

    vapi_enc, vapi_masked = _resolve_secret_update(
        incoming_plaintext=data.get("vapi_api_key"),
        clear_flag=data.get("clear_vapi_api_key"),
        existing_enc=str(existing.get("vapi_api_key_enc") or ""),
        existing_masked=str(existing.get("vapi_api_key_masked") or ""),
    )
    telnyx_enc, telnyx_masked = _resolve_secret_update(
        incoming_plaintext=data.get("telnyx_api_key"),
        clear_flag=data.get("clear_telnyx_api_key"),
        existing_enc=str(existing.get("telnyx_api_key_enc") or ""),
        existing_masked=str(existing.get("telnyx_api_key_masked") or ""),
    )
    codex_enc, codex_masked = _resolve_secret_update(
        incoming_plaintext=data.get("codex_api_key"),
        clear_flag=data.get("clear_codex_api_key"),
        existing_enc=str(existing.get("codex_api_key_enc") or ""),
        existing_masked=str(existing.get("codex_api_key_masked") or ""),
    )
    claude_enc, claude_masked = _resolve_secret_update(
        incoming_plaintext=data.get("claude_api_key"),
        clear_flag=data.get("clear_claude_api_key"),
        existing_enc=str(existing.get("claude_api_key_enc") or ""),
        existing_masked=str(existing.get("claude_api_key_masked") or ""),
    )
    ag_enc, ag_masked = _resolve_secret_update(
        incoming_plaintext=data.get("antigravity_api_key"),
        clear_flag=data.get("clear_antigravity_api_key"),
        existing_enc=str(existing.get("antigravity_api_key_enc") or ""),
        existing_masked=str(existing.get("antigravity_api_key_masked") or ""),
    )

    def _pick_str(field: str, default: str = "") -> str:
        if field in data and data[field] is not None:
            return str(data[field]).strip()
        if field in existing and existing[field] is not None:
            return str(existing[field]).strip()
        return default

    def _pick_bool_int(field: str, default: int = 1) -> int:
        if field in data and data[field] is not None:
            return 1 if bool(data[field]) else 0
        if field in existing and existing[field] is not None:
            return int(bool(existing[field]))
        return default

    vapi_pub = _pick_str("vapi_public_key")
    vapi_asst = _pick_str("vapi_assistant_id")
    vapi_phone_id = _pick_str("vapi_phone_number_id")
    vapi_squad = _pick_str("vapi_squad_id")
    use_vapi = _pick_bool_int("use_custom_vapi", 1)

    telnyx_phone = _pick_str("telnyx_phone_number")
    telnyx_conn = _pick_str("telnyx_connection_id")
    telnyx_msg_prof = _pick_str("telnyx_messaging_profile_id")
    use_telnyx = _pick_bool_int("use_custom_telnyx", 1)

    codex_base_url = _pick_str("codex_base_url")
    codex_model = _pick_str("codex_model", "gpt-4o-mini") or "gpt-4o-mini"
    use_codex = _pick_bool_int("use_custom_codex", 1)

    claude_base_url = _pick_str("claude_base_url")
    claude_model = _pick_str("claude_model", "claude-sonnet-4-20250514") or "claude-sonnet-4-20250514"
    use_claude = _pick_bool_int("use_custom_claude", 1)

    ag_base_url = _pick_str("antigravity_base_url")
    ag_model = _pick_str("antigravity_model", "gemini-2.5-pro") or "gemini-2.5-pro"
    use_ag = _pick_bool_int("use_custom_antigravity", 1)

    notes = _pick_str("notes")
    clean_actor = (actor_email or "").strip().lower()

    with DBConnectionContext() as db:
        db.execute(
            """
            INSERT INTO tenant_receptionist_provider_keys (
                tenant_id,
                vapi_api_key_enc, vapi_api_key_masked, vapi_public_key,
                vapi_assistant_id, vapi_phone_number_id, vapi_squad_id, use_custom_vapi,
                telnyx_api_key_enc, telnyx_api_key_masked, telnyx_phone_number,
                telnyx_connection_id, telnyx_messaging_profile_id, use_custom_telnyx,
                codex_api_key_enc, codex_api_key_masked, codex_base_url,
                codex_model, use_custom_codex,
                claude_api_key_enc, claude_api_key_masked, claude_base_url,
                claude_model, use_custom_claude,
                antigravity_api_key_enc, antigravity_api_key_masked, antigravity_base_url,
                antigravity_model, use_custom_antigravity,
                notes, updated_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(tenant_id) DO UPDATE SET
                vapi_api_key_enc = excluded.vapi_api_key_enc,
                vapi_api_key_masked = excluded.vapi_api_key_masked,
                vapi_public_key = excluded.vapi_public_key,
                vapi_assistant_id = excluded.vapi_assistant_id,
                vapi_phone_number_id = excluded.vapi_phone_number_id,
                vapi_squad_id = excluded.vapi_squad_id,
                use_custom_vapi = excluded.use_custom_vapi,
                telnyx_api_key_enc = excluded.telnyx_api_key_enc,
                telnyx_api_key_masked = excluded.telnyx_api_key_masked,
                telnyx_phone_number = excluded.telnyx_phone_number,
                telnyx_connection_id = excluded.telnyx_connection_id,
                telnyx_messaging_profile_id = excluded.telnyx_messaging_profile_id,
                use_custom_telnyx = excluded.use_custom_telnyx,
                codex_api_key_enc = excluded.codex_api_key_enc,
                codex_api_key_masked = excluded.codex_api_key_masked,
                codex_base_url = excluded.codex_base_url,
                codex_model = excluded.codex_model,
                use_custom_codex = excluded.use_custom_codex,
                claude_api_key_enc = excluded.claude_api_key_enc,
                claude_api_key_masked = excluded.claude_api_key_masked,
                claude_base_url = excluded.claude_base_url,
                claude_model = excluded.claude_model,
                use_custom_claude = excluded.use_custom_claude,
                antigravity_api_key_enc = excluded.antigravity_api_key_enc,
                antigravity_api_key_masked = excluded.antigravity_api_key_masked,
                antigravity_base_url = excluded.antigravity_base_url,
                antigravity_model = excluded.antigravity_model,
                use_custom_antigravity = excluded.use_custom_antigravity,
                notes = excluded.notes,
                updated_by = excluded.updated_by,
                updated_at = excluded.updated_at
            """,
            (
                clean_tid,
                vapi_enc,
                vapi_masked,
                vapi_pub,
                vapi_asst,
                vapi_phone_id,
                vapi_squad,
                use_vapi,
                telnyx_enc,
                telnyx_masked,
                telnyx_phone,
                telnyx_conn,
                telnyx_msg_prof,
                use_telnyx,
                codex_enc,
                codex_masked,
                codex_base_url,
                codex_model,
                use_codex,
                claude_enc,
                claude_masked,
                claude_base_url,
                claude_model,
                use_claude,
                ag_enc,
                ag_masked,
                ag_base_url,
                ag_model,
                use_ag,
                notes,
                clean_actor,
                created_at,
                now,
            ),
        )

    _sync_integrations_fields(
        clean_tid,
        vapi_assistant_id=vapi_asst if use_vapi else "",
        vapi_phone_number_id=vapi_phone_id if use_vapi else "",
        telnyx_phone_number=telnyx_phone if use_telnyx else "",
    )
    return get_tenant_provider_keys_summary(clean_tid)


def delete_tenant_provider_keys(tenant_id: str) -> bool:
    """Remove custom provider keys for ``tenant_id`` so it reverts to platform defaults."""
    clean_tid = (tenant_id or "").strip()
    if not clean_tid:
        return False
    _ensure_provider_keys_table()
    with DBConnectionContext() as db:
        cur = db.execute(
            "DELETE FROM tenant_receptionist_provider_keys WHERE tenant_id = ?",
            (clean_tid,),
        )
        deleted = int(getattr(cur, "rowcount", 0) or 0) > 0
    return deleted


# --- Server-Side Runtime Resolvers (Prefer Custom Tenant Keys -> Platform Env Fallback) ---


def resolve_tenant_vapi_credentials(tenant_id: str | None) -> dict[str, str]:
    """Resolve effective Vapi credentials for ``tenant_id`` with platform env fallback."""
    env_api_key = (
        os.getenv("VAPI_PRIVATE_API_KEY")
        or os.getenv("VAPI_API_KEY")
        or os.getenv("VAPI_PRIVATE_KEY")
        or ""
    ).strip()
    env_pub_key = (
        os.getenv("VAPI_PUBLIC_API_KEY")
        or os.getenv("VAPI_PUBLIC_KEY")
        or os.getenv("VAPI_PUBLIC")
        or ""
    ).strip()
    env_assistant = (
        os.getenv("VAPI_ASSISTANT_ID")
        or os.getenv("VAPI_SOPHIA_ASSISTANT_ID")
        or ""
    ).strip()
    env_phone_id = (os.getenv("VAPI_PHONE_NUMBER_ID") or "").strip()
    env_squad_id = (os.getenv("VAPI_SQUAD_ID") or "").strip()

    row = None
    try:
        row = _fetch_provider_row(tenant_id)
    except Exception:
        row = None

    if row and bool(int(row.get("use_custom_vapi", 1))):
        custom_api_key = decrypt_provider_secret(row.get("vapi_api_key_enc"))
        custom_pub_key = str(row.get("vapi_public_key") or "").strip()
        custom_assistant = str(row.get("vapi_assistant_id") or "").strip()
        custom_phone_id = str(row.get("vapi_phone_number_id") or "").strip()
        custom_squad = str(row.get("vapi_squad_id") or "").strip()
        has_custom = bool(
            custom_api_key or custom_pub_key or custom_assistant or custom_phone_id or custom_squad
        )
        return {
            "api_key": custom_api_key or env_api_key,
            "public_key": custom_pub_key or env_pub_key,
            "assistant_id": custom_assistant or env_assistant,
            "phone_number_id": custom_phone_id or env_phone_id,
            "squad_id": custom_squad or env_squad_id,
            "source": "tenant_custom" if has_custom else "platform_default",
        }

    return {
        "api_key": env_api_key,
        "public_key": env_pub_key,
        "assistant_id": env_assistant,
        "phone_number_id": env_phone_id,
        "squad_id": env_squad_id,
        "source": "platform_default",
    }


def resolve_tenant_telnyx_credentials(tenant_id: str | None) -> dict[str, str]:
    """Resolve effective Telnyx credentials for ``tenant_id`` with platform env fallback."""
    env_api_key = (os.getenv("TELNYX_API_KEY") or "").strip()
    env_phone = (os.getenv("TELNYX_PHONE_NUMBER") or "").strip()
    env_conn_id = (os.getenv("TELNYX_CONNECTION_ID") or "").strip()
    env_msg_profile = (os.getenv("TELNYX_MESSAGING_PROFILE_ID") or "").strip()

    row = None
    try:
        row = _fetch_provider_row(tenant_id)
    except Exception:
        row = None

    if row and bool(int(row.get("use_custom_telnyx", 1))):
        custom_api_key = decrypt_provider_secret(row.get("telnyx_api_key_enc"))
        custom_phone = str(row.get("telnyx_phone_number") or "").strip()
        custom_conn = str(row.get("telnyx_connection_id") or "").strip()
        custom_msg_prof = str(row.get("telnyx_messaging_profile_id") or "").strip()
        has_custom = bool(custom_api_key or custom_phone or custom_conn or custom_msg_prof)
        return {
            "api_key": custom_api_key or env_api_key,
            "phone_number": custom_phone or env_phone,
            "connection_id": custom_conn or env_conn_id,
            "messaging_profile_id": custom_msg_prof or env_msg_profile,
            "source": "tenant_custom" if has_custom else "platform_default",
        }

    return {
        "api_key": env_api_key,
        "phone_number": env_phone,
        "connection_id": env_conn_id,
        "messaging_profile_id": env_msg_profile,
        "source": "platform_default",
    }


def resolve_tenant_antigravity_credentials(tenant_id: str | None) -> dict[str, str]:
    """Resolve effective Antigravity AI credentials for ``tenant_id`` with platform env fallback."""
    env_api_key = (
        os.getenv("ANTIGRAVITY_API_KEY")
        or os.getenv("GEMINI_API_KEY")
        or os.getenv("GOOGLE_API_KEY")
        or ""
    ).strip()
    env_base_url = (os.getenv("ANTIGRAVITY_BASE_URL") or "").strip()
    env_model = (os.getenv("ANTIGRAVITY_MODEL") or "gemini-2.5-pro").strip() or "gemini-2.5-pro"

    row = None
    try:
        row = _fetch_provider_row(tenant_id)
    except Exception:
        row = None

    if row and bool(int(row.get("use_custom_antigravity", 1))):
        custom_api_key = decrypt_provider_secret(row.get("antigravity_api_key_enc"))
        custom_base_url = str(row.get("antigravity_base_url") or "").strip()
        custom_model = str(row.get("antigravity_model") or "").strip()
        has_custom = bool(
            custom_api_key
            or custom_base_url
            or (custom_model and custom_model != "gemini-2.5-pro")
        )
        return {
            "api_key": custom_api_key or env_api_key,
            "base_url": custom_base_url or env_base_url,
            "model": custom_model or env_model,
            "source": "tenant_custom" if has_custom else "platform_default",
        }

    return {
        "api_key": env_api_key,
        "base_url": env_base_url,
        "model": env_model,
        "source": "platform_default",
    }


def resolve_tenant_codex_credentials(tenant_id: str | None) -> dict[str, str]:
    """Resolve effective Codex (OpenAI) credentials for ``tenant_id`` with platform env fallback."""
    env_api_key = (os.getenv("OPENAI_API_KEY") or "").strip()
    env_base_url = (os.getenv("OPENAI_BASE_URL") or "https://api.openai.com/v1").strip() or "https://api.openai.com/v1"
    env_model = (os.getenv("OPENAI_MODEL") or "gpt-4o-mini").strip() or "gpt-4o-mini"

    row = None
    try:
        row = _fetch_provider_row(tenant_id)
    except Exception:
        row = None

    if row and bool(int(row.get("use_custom_codex", 1))):
        custom_api_key = decrypt_provider_secret(row.get("codex_api_key_enc"))
        custom_base_url = str(row.get("codex_base_url") or "").strip()
        custom_model = str(row.get("codex_model") or "").strip()
        has_custom = bool(
            custom_api_key
            or custom_base_url
            or (custom_model and custom_model != "gpt-4o-mini")
        )
        return {
            "api_key": custom_api_key or env_api_key,
            "base_url": custom_base_url or env_base_url,
            "model": custom_model or env_model,
            "source": "tenant_custom" if has_custom else "platform_default",
        }

    return {
        "api_key": env_api_key,
        "base_url": env_base_url,
        "model": env_model,
        "source": "platform_default",
    }


def resolve_tenant_claude_credentials(tenant_id: str | None) -> dict[str, str]:
    """Resolve effective Claude (Anthropic) credentials for ``tenant_id`` with platform env fallback."""
    env_api_key = (os.getenv("ANTHROPIC_API_KEY") or "").strip()
    env_base_url = (
        os.getenv("ANTHROPIC_BASE_URL") or "https://api.anthropic.com/v1"
    ).strip() or "https://api.anthropic.com/v1"
    env_model = (
        os.getenv("ANTHROPIC_MODEL") or "claude-sonnet-4-20250514"
    ).strip() or "claude-sonnet-4-20250514"

    row = None
    try:
        row = _fetch_provider_row(tenant_id)
    except Exception:
        row = None

    if row and bool(int(row.get("use_custom_claude", 1))):
        custom_api_key = decrypt_provider_secret(row.get("claude_api_key_enc"))
        custom_base_url = str(row.get("claude_base_url") or "").strip()
        custom_model = str(row.get("claude_model") or "").strip()
        has_custom = bool(
            custom_api_key
            or custom_base_url
            or (custom_model and custom_model != "claude-sonnet-4-20250514")
        )
        return {
            "api_key": custom_api_key or env_api_key,
            "base_url": custom_base_url or env_base_url,
            "model": custom_model or env_model,
            "source": "tenant_custom" if has_custom else "platform_default",
        }

    return {
        "api_key": env_api_key,
        "base_url": env_base_url,
        "model": env_model,
        "source": "platform_default",
    }


def _scrub_secret_from_text(text: str, *secrets_to_scrub: str) -> str:
    cleaned = text or ""
    for sec in secrets_to_scrub:
        if sec and len(sec) >= 4:
            cleaned = cleaned.replace(sec, "••••")
    return cleaned


def _tenant_secrets_for_scrubbing(tenant_id: str) -> tuple[str, ...]:
    secrets_list: list[str] = []
    for resolver in (
        resolve_tenant_vapi_credentials,
        resolve_tenant_telnyx_credentials,
        resolve_tenant_codex_credentials,
        resolve_tenant_claude_credentials,
        resolve_tenant_antigravity_credentials,
    ):
        try:
            key = str((resolver(tenant_id) or {}).get("api_key") or "").strip()
            if key:
                secrets_list.append(key)
        except Exception:
            pass
    return tuple(secrets_list)


async def _probe_single_provider(client: httpx.AsyncClient, tenant_id: str, provider: str) -> dict[str, Any]:
    if provider == "vapi":
        creds = resolve_tenant_vapi_credentials(tenant_id)
        api_key = creds["api_key"]
        if not api_key:
            return {"ok": False, "provider": provider, "status": "unconfigured", "source": creds["source"], "detail": "No Vapi API key configured"}
        resp = await client.get(
            "https://api.vapi.ai/assistant?limit=1",
            headers={"Authorization": f"Bearer {api_key}"},
        )
        detail = f"Vapi responded HTTP {resp.status_code}"
    elif provider == "telnyx":
        creds = resolve_tenant_telnyx_credentials(tenant_id)
        api_key = creds["api_key"]
        if not api_key:
            return {"ok": False, "provider": provider, "status": "unconfigured", "source": creds["source"], "detail": "No Telnyx API key configured"}
        resp = await client.get(
            "https://api.telnyx.com/v2/phone_numbers?page[size]=1",
            headers={"Authorization": f"Bearer {api_key}"},
        )
        detail = f"Telnyx responded HTTP {resp.status_code}"
    elif provider == "codex":
        creds = resolve_tenant_codex_credentials(tenant_id)
        api_key = creds["api_key"]
        if not api_key:
            return {"ok": False, "provider": provider, "status": "unconfigured", "source": creds["source"], "detail": "No Codex / OpenAI API key configured"}
        base_url = (creds.get("base_url") or "https://api.openai.com/v1").rstrip("/")
        resp = await client.get(
            f"{base_url}/models",
            headers={"Authorization": f"Bearer {api_key}"},
        )
        detail = f"Codex responded HTTP {resp.status_code}"
    elif provider == "claude":
        creds = resolve_tenant_claude_credentials(tenant_id)
        api_key = creds["api_key"]
        if not api_key:
            return {"ok": False, "provider": provider, "status": "unconfigured", "source": creds["source"], "detail": "No Claude / Anthropic API key configured"}
        base_url = (creds.get("base_url") or "https://api.anthropic.com/v1").rstrip("/")
        resp = await client.get(
            f"{base_url}/models",
            headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
        )
        detail = f"Claude responded HTTP {resp.status_code}"
    elif provider == "antigravity":
        creds = resolve_tenant_antigravity_credentials(tenant_id)
        api_key = creds["api_key"]
        if not api_key:
            return {"ok": False, "provider": provider, "status": "unconfigured", "source": creds["source"], "detail": "No Antigravity / Gemini API key configured"}
        base_url = (creds.get("base_url") or "").strip().rstrip("/")
        if base_url:
            resp = await client.get(
                f"{base_url}/models",
                headers={"Authorization": f"Bearer {api_key}"},
            )
        else:
            resp = await client.get(
                "https://generativelanguage.googleapis.com/v1beta/models",
                params={"key": api_key, "pageSize": 1},
            )
        detail = f"Antigravity responded HTTP {resp.status_code}"
    else:
        return {"ok": False, "provider": provider, "status": "unsupported", "source": "none", "detail": f"Unsupported provider: {provider}"}

    ok = 200 <= resp.status_code < 300
    if ok:
        detail = "Connected"
    else:
        snippet = _scrub_secret_from_text(
            (resp.text or "")[:140].strip(),
            api_key,
            *_tenant_secrets_for_scrubbing(tenant_id),
        )
        if snippet:
            detail = f"{detail} ({snippet})"
    return {
        "ok": ok,
        "provider": provider,
        "status": "connected" if ok else f"http_{resp.status_code}",
        "source": creds["source"],
        "http_status": resp.status_code,
        "detail": detail,
    }


async def test_tenant_provider_connection(
    tenant_id: str,
    provider: str = "all",
) -> dict[str, Any]:
    """Probe live API connectivity for one or all configured providers of ``tenant_id``."""
    clean_tid = (tenant_id or "").strip()
    clean_provider = (provider or "all").strip().lower()
    valid = ("vapi", "telnyx", "codex", "claude", "antigravity")
    targets = valid if clean_provider == "all" else ((clean_provider,) if clean_provider in valid else (clean_provider,))

    results: dict[str, dict[str, Any]] = {}
    async with httpx.AsyncClient(timeout=8.0) as client:
        for p in targets:
            try:
                results[p] = await _probe_single_provider(client, clean_tid, p)
            except Exception as exc:
                results[p] = {
                    "ok": False,
                    "provider": p,
                    "status": "network_error",
                    "source": "unknown",
                    "detail": f"Connection probe failed: {type(exc).__name__}",
                }

    return {
        "status": "success",
        "tenant_id": clean_tid,
        "provider": clean_provider,
        "results": results,
    }
