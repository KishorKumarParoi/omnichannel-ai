"""Default Platform Founder membership & super-admin helpers.

Ensures ``kishor.ruet.cse@gmail.com`` is automatically attached as an active
``Founder`` member on every business user's workspace with full Super Admin
Master access, while ensuring the default Founder is never counted in workspace
member, seat, team, or organization counts.
"""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import threading
from typing import Any

from backend.database import DBConnectionContext, init_db

PLATFORM_FOUNDER_EMAIL = "kishor.ruet.cse@gmail.com"
PLATFORM_FOUNDER_NAME = "Kishor Kumar Paroi"
PLATFORM_FOUNDER_ROLE = "FOUNDER"
PLATFORM_FOUNDER_ORG_ID = "org_3NDgic1J1wgbalBcsUxzP3MMkgd"
PLATFORM_FOUNDER_FALLBACK_UID = "platform_founder_kishor"

_FOUNDER_DDL_LOCK = threading.Lock()


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def is_platform_founder_email(email: str | None) -> bool:
    """Return True strictly for the Platform Founder email."""
    return (email or "").strip().lower() == PLATFORM_FOUNDER_EMAIL


def is_default_founder_member(
    *,
    email: str | None = None,
    role: str | None = None,
) -> bool:
    """Return True if a member record represents the default non-counted Founder."""
    return (
        is_platform_founder_email(email)
        or (role or "").strip().lower() == "founder"
    )


def filter_countable_members(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Return only countable workspace members (always excluding the default Founder)."""
    return [
        r
        for r in rows
        if not is_default_founder_member(
            email=str(r.get("email") or ""),
            role=str(r.get("role") or ""),
        )
    ]


def _rollback_quiet(db: Any) -> None:
    conn = getattr(db, "conn", None)
    if conn is not None:
        try:
            conn.rollback()
        except Exception:
            pass


def _exec_ddl_idempotent(db: Any, ddl: str) -> None:
    try:
        db.execute(ddl)
    except Exception as exc:
        err_msg = str(exc).lower()
        if "pg_type_typname_nsp_index" in err_msg or "already exists" in err_msg:
            _rollback_quiet(db)
        else:
            raise


def _ensure_membership_tables(db: Any) -> None:
    with _FOUNDER_DDL_LOCK:
        _exec_ddl_idempotent(
            db,
            """
            CREATE TABLE IF NOT EXISTS user_workspace_memberships (
                user_id TEXT NOT NULL,
                email TEXT NOT NULL DEFAULT '',
                tenant_id TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'member',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (user_id, tenant_id)
            )
            """,
        )
        _exec_ddl_idempotent(
            db,
            """
            CREATE TABLE IF NOT EXISTS workspace_team_members (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                name TEXT NOT NULL,
                email TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'Member',
                department TEXT NOT NULL DEFAULT 'Operations',
                status TEXT NOT NULL DEFAULT 'Pending',
                clerk_invitation_id TEXT,
                last_active TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """,
        )
        is_pg = bool(getattr(db, "is_pg", False))
        for col_def in (
            "clerk_org_id TEXT",
            "clerk_user_id TEXT",
            "invite_token TEXT",
            "invited_by TEXT NOT NULL DEFAULT ''",
            "invited_by_email TEXT NOT NULL DEFAULT ''",
            "workspace_name TEXT NOT NULL DEFAULT ''",
            "accepted_at TEXT",
            "email_channel TEXT NOT NULL DEFAULT ''",
        ):
            try:
                if is_pg:
                    db.execute(
                        f"ALTER TABLE workspace_team_members ADD COLUMN IF NOT EXISTS {col_def}"
                    )
                else:
                    db.execute(f"ALTER TABLE workspace_team_members ADD COLUMN {col_def}")
            except Exception:
                _rollback_quiet(db)


def _safe_query_rows(sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
    try:
        with DBConnectionContext() as db:
            rows = db.execute(sql, params).fetchall() or []
            return [dict(r) for r in rows]
    except Exception:
        return []


def _resolve_founder_identity() -> tuple[str, str]:
    """Return ``(user_id, clerk_user_id)`` for ``PLATFORM_FOUNDER_EMAIL``."""
    user_id = ""
    clerk_user_id = ""
    for row in _safe_query_rows(
        "SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1",
        (PLATFORM_FOUNDER_EMAIL,),
    ):
        uid = str(row.get("id") or "").strip()
        if uid:
            user_id = uid
            break

    for row in _safe_query_rows(
        'SELECT id, clerk_user_id FROM "User_database" WHERE LOWER(gmail) = ? LIMIT 1',
        (PLATFORM_FOUNDER_EMAIL,),
    ):
        cuid = str(row.get("clerk_user_id") or "").strip()
        if cuid:
            clerk_user_id = cuid
        if not user_id:
            uid = str(row.get("id") or "").strip()
            if uid:
                user_id = uid
        break

    if not user_id:
        user_id = clerk_user_id or PLATFORM_FOUNDER_FALLBACK_UID
    return user_id, clerk_user_id


def ensure_default_founder_membership(
    tenant_id: str,
    *,
    clerk_org_id: str | None = None,
    workspace_name: str = "",
) -> dict[str, Any] | None:
    """Idempotently attach ``kishor.ruet.cse@gmail.com`` as active ``Founder`` on ``tenant_id``."""
    clean_tid = (tenant_id or "").strip()
    if not clean_tid:
        return None

    clean_org_id = (clerk_org_id or "").strip() or (
        clean_tid if clean_tid.startswith("org_") else None
    )
    resolved_ws_name = (workspace_name or "").strip() or clean_tid
    now = _utc_now_iso()
    founder_uid, founder_clerk_uid = _resolve_founder_identity()
    deterministic_id = (
        f"tm-founder-{hashlib.sha256(clean_tid.encode('utf-8')).hexdigest()[:10]}"
    )

    init_db()
    with DBConnectionContext() as db:
        _ensure_membership_tables(db)

        for target_tid in [clean_tid, *(
            [clean_org_id] if clean_org_id and clean_org_id != clean_tid else []
        )]:
            db.execute(
                """
                INSERT INTO user_workspace_memberships
                (user_id, email, tenant_id, role, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id, tenant_id) DO UPDATE SET
                    email = excluded.email,
                    role = CASE
                        WHEN LOWER(COALESCE(user_workspace_memberships.role, '')) IN ('owner', 'org:admin', 'admin')
                        THEN user_workspace_memberships.role
                        ELSE excluded.role
                    END,
                    updated_at = excluded.updated_at
                """,
                (
                    founder_uid,
                    PLATFORM_FOUNDER_EMAIL,
                    target_tid,
                    PLATFORM_FOUNDER_ROLE,
                    now,
                    now,
                ),
            )

        existing = db.execute(
            """
            SELECT * FROM workspace_team_members
            WHERE tenant_id = ? AND LOWER(email) = ?
            ORDER BY created_at ASC LIMIT 1
            """,
            (clean_tid, PLATFORM_FOUNDER_EMAIL),
        ).fetchone()

        if existing is not None:
            existing_dict = dict(existing)
            member_id = str(existing_dict.get("id") or deterministic_id)
            db.execute(
                """
                UPDATE workspace_team_members
                SET role = ?,
                    status = 'Active',
                    name = CASE WHEN COALESCE(name, '') = '' THEN ? ELSE name END,
                    department = CASE WHEN COALESCE(department, '') = '' THEN 'Platform Founder' ELSE department END,
                    clerk_org_id = COALESCE(NULLIF(clerk_org_id, ''), ?),
                    clerk_user_id = COALESCE(NULLIF(clerk_user_id, ''), ?),
                    workspace_name = CASE WHEN COALESCE(workspace_name, '') = '' THEN ? ELSE workspace_name END,
                    email_channel = CASE WHEN COALESCE(email_channel, '') = '' THEN 'system_founder' ELSE email_channel END,
                    last_active = 'Platform Super Admin'
                WHERE id = ? AND tenant_id = ?
                """,
                (
                    PLATFORM_FOUNDER_ROLE,
                    PLATFORM_FOUNDER_NAME,
                    clean_org_id,
                    founder_clerk_uid or None,
                    resolved_ws_name,
                    member_id,
                    clean_tid,
                ),
            )
            row = db.execute(
                "SELECT * FROM workspace_team_members WHERE id = ?",
                (member_id,),
            ).fetchone()
        else:
            db.execute(
                """
                INSERT INTO workspace_team_members
                (id, tenant_id, name, email, role, department, status, clerk_invitation_id,
                 clerk_org_id, clerk_user_id, invite_token, invited_by, invited_by_email,
                 workspace_name, email_channel, accepted_at, last_active, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 'Active', NULL, ?, ?, NULL, 'OmniVoice System', ?, ?, 'system_founder', ?, 'Platform Super Admin', ?)
                ON CONFLICT(id) DO UPDATE SET
                    role = excluded.role,
                    status = 'Active',
                    last_active = 'Platform Super Admin'
                """,
                (
                    deterministic_id,
                    clean_tid,
                    PLATFORM_FOUNDER_NAME,
                    PLATFORM_FOUNDER_EMAIL,
                    PLATFORM_FOUNDER_ROLE,
                    "Platform Founder",
                    clean_org_id,
                    founder_clerk_uid or None,
                    PLATFORM_FOUNDER_EMAIL,
                    resolved_ws_name,
                    now,
                    now,
                ),
            )
            row = db.execute(
                "SELECT * FROM workspace_team_members WHERE id = ?",
                (deterministic_id,),
            ).fetchone()

    r = dict(row) if row is not None else {
        "id": deterministic_id,
        "tenant_id": clean_tid,
        "name": PLATFORM_FOUNDER_NAME,
        "email": PLATFORM_FOUNDER_EMAIL,
        "role": PLATFORM_FOUNDER_ROLE,
        "department": "Platform Founder",
        "status": "Active",
        "clerk_org_id": clean_org_id,
        "clerk_user_id": founder_clerk_uid or None,
        "invited_by": "OmniVoice System",
        "email_channel": "system_founder",
        "accepted_at": now,
        "last_active": "Platform Super Admin",
        "created_at": now,
    }
    return {
        "id": r["id"],
        "tenant_id": r["tenant_id"],
        "name": r["name"],
        "email": r["email"],
        "role": r["role"],
        "department": r["department"],
        "status": r["status"],
        "clerk_invitation_id": r.get("clerk_invitation_id"),
        "clerk_org_id": r.get("clerk_org_id"),
        "clerk_user_id": r.get("clerk_user_id"),
        "clerk_invited": False,
        "invite_url": None,
        "invited_by": r.get("invited_by") or "OmniVoice System",
        "email_channel": r.get("email_channel") or "system_founder",
        "accepted_at": r.get("accepted_at"),
        "lastActive": r.get("last_active") or "Platform Super Admin",
        "created_at": r.get("created_at") or now,
        "is_platform_founder": True,
        "exclude_from_count": True,
    }


def backfill_default_founder_memberships() -> int:
    """Attach default Founder membership across every known workspace/tenant in DB."""
    tenant_ids: set[str] = set()
    queries = (
        ("SELECT id FROM tenants", "id"),
        ("SELECT DISTINCT tenant_id FROM users", "tenant_id"),
        ("SELECT DISTINCT tenant_id FROM user_workspace_memberships", "tenant_id"),
        ("SELECT DISTINCT tenant_id FROM workspace_websites", "tenant_id"),
        ("SELECT DISTINCT tenant_id FROM workspace_team_members", "tenant_id"),
        ("SELECT DISTINCT tenant_id FROM tenant_entitlements", "tenant_id"),
        ('SELECT COALESCE(NULLIF(tenant_id, \'\'), \'\') AS tid FROM "User_database"', "tid"),
    )
    for sql, col in queries:
        for row in _safe_query_rows(sql):
            tid = str(row.get(col) or "").strip()
            if tid:
                tenant_ids.add(tid)

    attached = 0
    for tid in sorted(tenant_ids):
        try:
            if ensure_default_founder_membership(tid) is not None:
                attached += 1
        except Exception:
            continue
    return attached
