"""Multi-tenant Composio v3.1 Tool Router service.

Every OmniVoice tenant maps to an isolated Composio user (`omnivoice_<tenant_id>`)
with a persisted Tool Router session and lazy SQLite/PostgreSQL metadata table.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx

from backend.database import DBConnectionContext, init_db
from core.shared_memory import normalize_tenant_id

COMPOSIO_BASE_URL = "https://backend.composio.dev/api/v3.1"
DEFAULT_TOOLKITS = (
    "gmail",
    "googlecalendar",
    "highlevel_location",
    "zoho",
    "whatsapp",
    "github",
    "slack",
    "notion",
    "hubspot",
    "linear",
    "googlesheets",
    "facebook",
    "reddit",
    "youtube",
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _get_api_key() -> str:
    return (os.getenv("COMPOSIO_API_KEY") or "").strip()


def is_composio_configured() -> bool:
    return bool(_get_api_key())


def composio_user_id_for_tenant(tenant_id: str) -> str:
    return f"omnivoice_{normalize_tenant_id(tenant_id)}"


def _ensure_composio_sessions_table(db: Any) -> None:
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS tenant_composio_sessions (
            tenant_id TEXT PRIMARY KEY,
            composio_user_id TEXT NOT NULL,
            session_id TEXT NOT NULL,
            mcp_url TEXT DEFAULT '',
            updated_at TEXT NOT NULL
        )
        """
    )


def _headers() -> Dict[str, str]:
    api_key = _get_api_key()
    if not api_key:
        raise RuntimeError("COMPOSIO_API_KEY is not configured in environment.")
    return {
        "x-api-key": api_key,
        "Content-Type": "application/json",
    }


def _request_json(
    method: str,
    path: str,
    *,
    json_body: Optional[Dict[str, Any]] = None,
    params: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    url = f"{COMPOSIO_BASE_URL}/{path.lstrip('/')}"
    with httpx.Client(timeout=20.0) as client:
        resp = client.request(
            method=method.upper(),
            url=url,
            headers=_headers(),
            json=json_body,
            params=params,
        )
    if resp.status_code >= 400:
        detail = ""
        try:
            err_json = resp.json()
            detail = str(err_json.get("message") or err_json.get("error") or err_json)
        except Exception:
            detail = resp.text[:300]
        raise httpx.HTTPStatusError(
            f"Composio API HTTP {resp.status_code}: {detail}",
            request=resp.request,
            response=resp,
        )
    data = resp.json()
    return data if isinstance(data, dict) else {"items": data}


def get_or_create_session(tenant_id: str, force_new: bool = False) -> Dict[str, Any]:
    """Return cached Composio Tool Router session for tenant, or create one."""
    clean_tenant = normalize_tenant_id(tenant_id)
    composio_uid = composio_user_id_for_tenant(clean_tenant)

    init_db()
    if not force_new:
        with DBConnectionContext() as db:
            _ensure_composio_sessions_table(db)
            db.execute(
                "SELECT * FROM tenant_composio_sessions WHERE tenant_id = ? LIMIT 1",
                (clean_tenant,),
            )
            row = db.fetchone()
            if row and row.get("session_id"):
                return {
                    "tenant_id": clean_tenant,
                    "composio_user_id": row["composio_user_id"],
                    "session_id": row["session_id"],
                    "mcp_url": row.get("mcp_url") or "",
                    "updated_at": row.get("updated_at") or "",
                    "cached": True,
                }

    created = _request_json(
        "POST",
        "/tool_router/session",
        json_body={
            "user_id": composio_uid,
            "manage_connections": {"enable": True},
        },
    )
    session_id = str(created.get("session_id") or created.get("id") or "").strip()
    if not session_id:
        raise RuntimeError(f"Composio session response missing session_id: {created}")
    mcp_obj = created.get("mcp") or {}
    mcp_url = str(mcp_obj.get("url") or "") if isinstance(mcp_obj, dict) else ""
    now = _now_iso()

    with DBConnectionContext() as db:
        _ensure_composio_sessions_table(db)
        db.execute(
            "SELECT tenant_id FROM tenant_composio_sessions WHERE tenant_id = ? LIMIT 1",
            (clean_tenant,),
        )
        exists = db.fetchone()
        if exists:
            db.execute(
                """
                UPDATE tenant_composio_sessions
                SET composio_user_id = ?, session_id = ?, mcp_url = ?, updated_at = ?
                WHERE tenant_id = ?
                """,
                (composio_uid, session_id, mcp_url, now, clean_tenant),
            )
        else:
            db.execute(
                """
                INSERT INTO tenant_composio_sessions (
                    tenant_id, composio_user_id, session_id, mcp_url, updated_at
                ) VALUES (?, ?, ?, ?, ?)
                """,
                (clean_tenant, composio_uid, session_id, mcp_url, now),
            )

    return {
        "tenant_id": clean_tenant,
        "composio_user_id": composio_uid,
        "session_id": session_id,
        "mcp_url": mcp_url,
        "updated_at": now,
        "cached": False,
    }


def _call_with_session_retry(
    tenant_id: str,
    method: str,
    subpath_template: str,
    *,
    json_body: Optional[Dict[str, Any]] = None,
    params: Optional[Dict[str, Any]] = None,
) -> tuple[Dict[str, Any], Dict[str, Any]]:
    sess = get_or_create_session(tenant_id, force_new=False)
    try:
        res = _request_json(
            method,
            subpath_template.format(session_id=sess["session_id"]),
            json_body=json_body,
            params=params,
        )
        return sess, res
    except httpx.HTTPStatusError as exc:
        if exc.response is not None and exc.response.status_code == 404:
            sess = get_or_create_session(tenant_id, force_new=True)
            res = _request_json(
                method,
                subpath_template.format(session_id=sess["session_id"]),
                json_body=json_body,
                params=params,
            )
            return sess, res
        raise


def _list_active_connected_accounts(composio_user_id: str) -> Dict[str, str]:
    """Return {toolkit_slug: connected_account_id} for ACTIVE accounts owned by composio_user_id."""
    try:
        data = _request_json("GET", "/connected_accounts", params={"user_ids": composio_user_id})
    except Exception:
        return {}
    mapping: Dict[str, str] = {}
    for item in data.get("items") or []:
        if not isinstance(item, dict):
            continue
        if str(item.get("status") or "").upper() != "ACTIVE":
            continue
        slug = str(((item.get("toolkit") or {}).get("slug")) or item.get("toolkit_slug") or "").strip().lower()
        cid = str(item.get("id") or "").strip()
        if slug and cid and slug not in mapping:
            mapping[slug] = cid
    return mapping


def list_session_toolkits(
    tenant_id: str,
    toolkits: Optional[List[str]] = None,
) -> Dict[str, Any]:
    target_slugs = [t.strip().lower() for t in (toolkits or list(DEFAULT_TOOLKITS)) if t.strip()]
    params = {"toolkits": ",".join(target_slugs)} if target_slugs else None
    sess, data = _call_with_session_retry(
        tenant_id,
        "GET",
        "/tool_router/session/{session_id}/toolkits",
        params=params,
    )
    active_by_slug = _list_active_connected_accounts(sess["composio_user_id"])
    items = data.get("items") or data.get("toolkits") or []
    normalized: List[Dict[str, Any]] = []
    seen_slugs: set[str] = set()
    for item in items:
        if not isinstance(item, dict):
            continue
        slug = str(item.get("slug") or item.get("toolkit") or "").lower()
        seen_slugs.add(slug)
        conn = item.get("connection") or {}
        active_conn = conn.get("active_connection") or {}
        cid = (
            str(active_conn.get("id") or "")
            if isinstance(active_conn, dict)
            else ""
        ) or active_by_slug.get(slug, "")
        is_connected = bool(
            item.get("is_connected")
            or conn.get("is_active")
            or (isinstance(active_conn, dict) and str(active_conn.get("status") or "").upper() == "ACTIVE")
            or slug in active_by_slug
        )
        normalized.append(
            {
                "slug": slug,
                "name": str(item.get("name") or item.get("slug") or ""),
                "is_connected": is_connected,
                "connected_account_id": cid,
                "status": str(
                    (active_conn.get("status") if isinstance(active_conn, dict) else "")
                    or ("ACTIVE" if is_connected else "NOT_CONNECTED")
                ),
            }
        )
    for slug in target_slugs:
        if slug not in seen_slugs:
            cid = active_by_slug.get(slug, "")
            normalized.append(
                {
                    "slug": slug,
                    "name": slug.title(),
                    "is_connected": bool(cid),
                    "connected_account_id": cid,
                    "status": "ACTIVE" if cid else "NOT_CONNECTED",
                }
            )
    return {
        "session_id": sess["session_id"],
        "composio_user_id": sess["composio_user_id"],
        "toolkits": normalized,
    }


def create_connect_link(
    tenant_id: str,
    toolkit: str,
    callback_url: str = "",
    alias: str = "",
) -> Dict[str, Any]:
    clean_toolkit = (toolkit or "").strip().lower()
    if not clean_toolkit:
        raise ValueError("Toolkit slug is required (e.g. gmail, github, googlecalendar).")

    body: Dict[str, Any] = {"toolkit": clean_toolkit}
    if callback_url.strip():
        body["callback_url"] = callback_url.strip()
    if alias.strip():
        body["alias"] = alias.strip()[:64]

    sess, data = _call_with_session_retry(
        tenant_id,
        "POST",
        "/tool_router/session/{session_id}/link",
        json_body=body,
    )
    return {
        "tenant_id": sess["tenant_id"],
        "session_id": sess["session_id"],
        "composio_user_id": sess["composio_user_id"],
        "toolkit": clean_toolkit,
        "redirect_url": str(data.get("redirect_url") or ""),
        "connected_account_id": str(data.get("connected_account_id") or data.get("id") or ""),
    }


def search_available_toolkits(query: str = "", limit: int = 24) -> List[Dict[str, Any]]:
    """Search Composio's 1,000+ app catalog so customers can connect any platform."""
    params: Dict[str, Any] = {"limit": max(1, min(int(limit), 50))}
    if query.strip():
        params["search"] = query.strip()
    data = _request_json("GET", "/toolkits", params=params)
    results: List[Dict[str, Any]] = []
    for item in data.get("items") or []:
        if not isinstance(item, dict):
            continue
        slug = str(item.get("slug") or "").strip().lower()
        if not slug:
            continue
        meta = item.get("meta") if isinstance(item.get("meta"), dict) else {}
        results.append(
            {
                "slug": slug,
                "name": str(item.get("name") or slug),
                "description": str(meta.get("description") or item.get("description") or "")[:160],
            }
        )
    return results


def search_session_tools(tenant_id: str, use_case: str) -> Dict[str, Any]:
    clean_case = (use_case or "").strip()
    if not clean_case:
        raise ValueError("use_case query is required.")
    sess, data = _call_with_session_retry(
        tenant_id,
        "POST",
        "/tool_router/session/{session_id}/search",
        json_body={"queries": [{"use_case": clean_case[:1024]}]},
    )
    return {
        "session_id": sess["session_id"],
        "results": data.get("results") or [],
        "tool_schemas": data.get("tool_schemas") or {},
        "toolkit_connection_statuses": data.get("toolkit_connection_statuses") or [],
    }


def disconnect_connected_account(tenant_id: str, connected_account_id: str) -> Dict[str, Any]:
    """Delete ONLY one specific connected_account_id owned by this tenant (never flushes other links)."""
    clean_id = (connected_account_id or "").strip()
    if not clean_id:
        raise ValueError("connected_account_id is required.")
    expected_uid = composio_user_id_for_tenant(tenant_id)
    acct = _request_json("GET", f"/connected_accounts/{clean_id}")
    if str(acct.get("user_id") or "") != expected_uid:
        raise PermissionError("Connected account does not belong to this workspace.")
    _request_json("DELETE", f"/connected_accounts/{clean_id}")
    return {"status": "disconnected", "connected_account_id": clean_id, "user_id": expected_uid}


def execute_session_tool(
    tenant_id: str,
    tool_slug: str,
    arguments: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    clean_slug = (tool_slug or "").strip().upper()
    if not clean_slug:
        raise ValueError("tool_slug is required (e.g. GITHUB_GET_THE_AUTHENTICATED_USER).")
    args = arguments if isinstance(arguments, dict) else {}
    if not isinstance(args, dict):
        args = json.loads(str(args))

    try:
        sess, data = _call_with_session_retry(
            tenant_id,
            "POST",
            "/tool_router/session/{session_id}/execute",
            json_body={
                "tool_slug": clean_slug,
                "arguments": args,
            },
        )
    except httpx.HTTPStatusError as exc:
        if exc.response is not None and exc.response.status_code == 400 and "No active connection" in str(exc):
            toolkit_guess = clean_slug.split("_", 1)[0].lower()
            expected_uid = composio_user_id_for_tenant(tenant_id)
            active_by_slug = _list_active_connected_accounts(expected_uid)
            cid = active_by_slug.get(toolkit_guess)
            if not cid:
                raise
            data = _request_json(
                "POST",
                f"/tools/execute/{clean_slug}",
                json_body={
                    "user_id": expected_uid,
                    "connected_account_id": cid,
                    "arguments": args,
                },
            )
            sess = {"tenant_id": normalize_tenant_id(tenant_id), "session_id": f"direct:{cid}"}
        else:
            raise
    return {
        "tenant_id": sess["tenant_id"],
        "session_id": sess["session_id"],
        "tool_slug": clean_slug,
        "result_type": data.get("resultType") or data.get("result_type") or ("failed" if data.get("error") else "completed"),
        "data": data.get("data"),
        "error": data.get("error"),
        "log_id": data.get("logId") or data.get("log_id") or "",
    }
