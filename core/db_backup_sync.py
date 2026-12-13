"""Neon / PostgreSQL primary-to-backup replica synchronization utilities.

Supports two atomic sync modes:
1. ``pg_dump`` + ``psql`` (single-transaction schema + data mirror when matching
   client binaries are installed locally or in CI).
2. Pure-Python ``psycopg2`` atomic mirror fallback (for serverless environments
   such as Vercel where ``pg_dump`` is unavailable).
"""

from __future__ import annotations

import re
import shutil
import subprocess
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse, urlunparse

try:
    import psycopg2
    from psycopg2 import sql
    from psycopg2.extras import Json, execute_values
    PSYCOPG2_AVAILABLE = True
except ImportError:  # pragma: no cover - optional in stripped environments
    psycopg2 = None  # type: ignore[assignment]
    sql = None  # type: ignore[assignment]
    Json = None  # type: ignore[assignment]
    execute_values = None  # type: ignore[assignment]
    PSYCOPG2_AVAILABLE = False


def normalize_postgres_url(raw_url: Optional[str]) -> str:
    """Normalize PostgreSQL URL scheme and strip Neon pooler-incompatible channel_binding."""
    url = (raw_url or "").strip()
    if not url:
        return ""
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    url = (
        url.replace("&channel_binding=require", "")
        .replace("?channel_binding=require&", "?")
        .replace("?channel_binding=require", "")
    )
    return url


def redact_url(raw_url: Optional[str]) -> str:
    """Return a URL with credentials masked so secrets never leak to logs or API output."""
    url = normalize_postgres_url(raw_url)
    if not url:
        return ""
    try:
        parsed = urlparse(url)
        port_val = parsed.port
    except ValueError:
        return "<invalid-url>"
    if not parsed.scheme or not parsed.netloc:
        return "<invalid-url>"
    host = parsed.hostname or ""
    port = f":{port_val}" if port_val else ""
    if parsed.username or parsed.password:
        user_part = f"{parsed.username}:***" if parsed.username else "***"
        netloc = f"{user_part}@{host}{port}"
    else:
        netloc = f"{host}{port}"
    return urlunparse((parsed.scheme, netloc, parsed.path or "", "", "", ""))


def _url_identity(raw_url: str) -> Tuple[str, int, str]:
    """Extract canonical (host, port, database) tuple to prevent self-overwrite."""
    try:
        parsed = urlparse(normalize_postgres_url(raw_url))
        port_val = parsed.port
    except ValueError as exc:
        raise ValueError("Invalid PostgreSQL connection URL") from exc
    if parsed.scheme not in ("postgresql", "postgres") or not parsed.hostname:
        raise ValueError("Invalid PostgreSQL connection URL")
    # Treat Neon "-pooler" and direct endpoints for the same branch as the same DB
    canonical_host = re.sub(r"-pooler(?=\.)", "", parsed.hostname.lower())
    db_name = (parsed.path or "/").lstrip("/") or "postgres"
    return (canonical_host, int(port_val or 5432), db_name)


def validate_sync_urls(primary_url: Optional[str], backup_url: Optional[str]) -> Tuple[str, str]:
    """Validate that primary and backup URLs are well-formed and distinct targets."""
    primary = normalize_postgres_url(primary_url)
    backup = normalize_postgres_url(backup_url)
    if not primary:
        raise ValueError("Primary database URL is required")
    if not backup:
        raise ValueError("Backup database URL is required")

    primary_id = _url_identity(primary)
    backup_id = _url_identity(backup)
    if primary_id == backup_id:
        raise ValueError(
            f"Refusing to sync database onto itself ({backup_id[0]}:{backup_id[1]}/{backup_id[2]})"
        )
    return primary, backup


def _redact_text(text: str, *urls: str) -> str:
    """Scrub raw URLs or passwords from error text before logging or raising."""
    cleaned = text or ""
    for raw in urls:
        for candidate in (raw, normalize_postgres_url(raw)):
            if not candidate:
                continue
            cleaned = cleaned.replace(candidate, redact_url(candidate))
            try:
                parsed = urlparse(candidate)
            except ValueError:
                continue
            if parsed.password:
                cleaned = cleaned.replace(parsed.password, "***")
    return cleaned


def _parse_major_version(version_output: str) -> Optional[int]:
    match = re.search(r"(\d+)(?:\.\d+)?", version_output or "")
    return int(match.group(1)) if match else None


def _can_use_pg_dump(primary_url: str) -> bool:
    """Check whether pg_dump and psql binaries exist and match the server major version."""
    pg_dump_bin = shutil.which("pg_dump")
    psql_bin = shutil.which("psql")
    if not pg_dump_bin or not psql_bin:
        return False

    try:
        proc = subprocess.run(
            [pg_dump_bin, "--version"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        client_major = _parse_major_version(proc.stdout)
        if not client_major:
            return False
    except Exception:
        return False

    if PSYCOPG2_AVAILABLE:
        try:
            with psycopg2.connect(primary_url, connect_timeout=10) as conn:
                with conn.cursor() as cur:
                    cur.execute("SHOW server_version_num")
                    server_num = int(cur.fetchone()[0])
                    server_major = server_num // 10000
                    if client_major < server_major:
                        return False
        except Exception:
            return False
    return True


def _collect_public_table_counts_with_cursor(cur: Any, tables: Optional[List[str]] = None) -> Dict[str, int]:
    """Return {table_name: exact_row_count} using an open cursor."""
    if tables is None:
        cur.execute(
            """
            SELECT table_name
            FROM information_schema.tables
            WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
            ORDER BY table_name
            """
        )
        tables = [row[0] for row in cur.fetchall()]

    counts: Dict[str, int] = {}
    for table_name in tables:
        cur.execute(
            sql.SQL('SELECT COUNT(*) FROM "public".{}').format(
                sql.Identifier(table_name)
            )
        )
        counts[table_name] = int(cur.fetchone()[0])
    return counts


def _collect_public_table_counts(url: str) -> Dict[str, int]:
    """Return {table_name: exact_row_count} for all BASE TABLEs in public schema."""
    if not PSYCOPG2_AVAILABLE:
        return {}
    with psycopg2.connect(url, connect_timeout=15) as conn:
        with conn.cursor() as cur:
            return _collect_public_table_counts_with_cursor(cur)


def _sync_via_pg_dump(primary_url: str, backup_url: str) -> Dict[str, Any]:
    """Mirror public schema + data from primary to backup atomically using pg_dump | psql."""
    pg_dump_bin = shutil.which("pg_dump")
    psql_bin = shutil.which("psql")
    if not pg_dump_bin or not psql_bin:
        raise RuntimeError("pg_dump or psql binary is not installed")

    dump_proc = subprocess.Popen(
        [
            pg_dump_bin,
            "--schema=public",
            "--clean",
            "--if-exists",
            "--no-owner",
            "--no-privileges",
            "--no-comments",
            "--format=plain",
            primary_url,
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    restore_proc = subprocess.Popen(
        [
            psql_bin,
            "--single-transaction",
            "-v",
            "ON_ERROR_STOP=1",
            backup_url,
        ],
        stdin=dump_proc.stdout,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    if dump_proc.stdout is not None:
        dump_proc.stdout.close()

    _restore_out, restore_err = restore_proc.communicate(timeout=240)
    dump_err = dump_proc.stderr.read() if dump_proc.stderr else b""
    dump_rc = dump_proc.wait(timeout=30)

    if dump_rc != 0:
        err_msg = _redact_text(dump_err.decode("utf-8", errors="replace"), primary_url, backup_url)
        raise RuntimeError(f"pg_dump failed (exit {dump_rc}): {err_msg.strip()}")
    if restore_proc.returncode != 0:
        err_msg = _redact_text(restore_err.decode("utf-8", errors="replace"), primary_url, backup_url)
        raise RuntimeError(f"psql restore failed (exit {restore_proc.returncode}): {err_msg.strip()}")

    primary_counts = _collect_public_table_counts(primary_url)
    backup_counts = _collect_public_table_counts(backup_url)
    return {
        "method": "pg_dump",
        "primary_counts": primary_counts,
        "backup_counts": backup_counts,
    }


def _topological_table_order(cur: Any, tables: List[str]) -> List[str]:
    """Order tables so foreign-key parents are populated before children."""
    cur.execute(
        """
        SELECT
            tc.table_name AS child_table,
            ccu.table_name AS parent_table
        FROM information_schema.table_constraints AS tc
        JOIN information_schema.constraint_column_usage AS ccu
          ON ccu.constraint_name = tc.constraint_name
         AND ccu.constraint_schema = tc.constraint_schema
        WHERE tc.constraint_type = 'FOREIGN KEY'
          AND tc.table_schema = 'public'
          AND ccu.table_schema = 'public'
        """
    )
    deps: Dict[str, set[str]] = {t: set() for t in tables}
    for child, parent in cur.fetchall():
        if child in deps and parent in deps and child != parent:
            deps[child].add(parent)

    ordered: List[str] = []
    remaining = set(tables)
    while remaining:
        ready = sorted(t for t in remaining if not (deps[t] & remaining))
        if not ready:
            ready = [sorted(remaining)[0]]
        ordered.extend(ready)
        remaining.difference_update(ready)
    return ordered


def _get_table_columns_metadata(cur: Any, table_name: str) -> List[Tuple[str, str, bool, Optional[str]]]:
    """Query ordered (name, formatted_type, not_null, default_expr) for a public table."""
    cur.execute(
        """
        SELECT
            a.attname,
            pg_catalog.format_type(a.atttypid, a.atttypmod) AS formatted_type,
            a.attnotnull,
            pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS default_expr
        FROM pg_catalog.pg_attribute a
        JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE n.nspname = 'public'
          AND c.relname = %s
          AND a.attnum > 0
          AND NOT a.attisdropped
        ORDER BY a.attnum
        """,
        (table_name,),
    )
    return list(cur.fetchall())


def _ensure_backup_schema(src_cur: Any, dst_cur: Any) -> List[str]:
    """Create missing sequences, tables, columns, constraints, and indexes on backup."""
    # 1. Public sequences
    src_cur.execute(
        """
        SELECT sequencename, data_type, start_value, min_value, max_value, increment_by, cycle
        FROM pg_sequences
        WHERE schemaname = 'public'
        ORDER BY sequencename
        """
    )
    for seq_name, _dtype, start_val, min_val, max_val, inc_by, cycle in src_cur.fetchall():
        cycle_sql = "CYCLE" if cycle else "NO CYCLE"
        dst_cur.execute(
            sql.SQL(
                'CREATE SEQUENCE IF NOT EXISTS "public".{} INCREMENT BY {} MINVALUE {} MAXVALUE {} START {} {}'
            ).format(
                sql.Identifier(seq_name),
                sql.Literal(inc_by),
                sql.Literal(min_val),
                sql.Literal(max_val),
                sql.Literal(start_val),
                sql.SQL(cycle_sql),
            )
        )

    # 2. Public tables + schema drift column reconciliation
    src_cur.execute(
        """
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        ORDER BY table_name
        """
    )
    tables = [row[0] for row in src_cur.fetchall()]

    for table_name in tables:
        src_cols = _get_table_columns_metadata(src_cur, table_name)
        col_defs: List[Any] = []
        for col_name, col_type, not_null, default_expr in src_cols:
            parts = [sql.Identifier(col_name), sql.SQL(col_type)]
            if default_expr:
                parts.append(sql.SQL("DEFAULT ") + sql.SQL(default_expr))
            if not_null:
                parts.append(sql.SQL("NOT NULL"))
            col_defs.append(sql.SQL(" ").join(parts))

        src_cur.execute(
            """
            SELECT a.attname
            FROM pg_catalog.pg_constraint con
            JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord) ON TRUE
            JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
            WHERE n.nspname = 'public'
              AND c.relname = %s
              AND con.contype = 'p'
            ORDER BY k.ord
            """,
            (table_name,),
        )
        pk_cols = [row[0] for row in src_cur.fetchall()]
        if pk_cols:
            pk_clause = sql.SQL("PRIMARY KEY ({})").format(
                sql.SQL(", ").join(sql.Identifier(c) for c in pk_cols)
            )
            col_defs.append(pk_clause)

        create_stmt = sql.SQL('CREATE TABLE IF NOT EXISTS "public".{} ({})').format(
            sql.Identifier(table_name),
            sql.SQL(", ").join(col_defs),
        )
        dst_cur.execute(create_stmt)

        # Reconcile any newly added columns on pre-existing backup tables
        dst_cur.execute(
            """
            SELECT column_name
            FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = %s
            """,
            (table_name,),
        )
        existing_dst_cols = {row[0] for row in dst_cur.fetchall()}
        for col_name, col_type, not_null, default_expr in src_cols:
            if col_name in existing_dst_cols:
                continue
            alter_parts = [
                sql.SQL('ALTER TABLE "public".{} ADD COLUMN IF NOT EXISTS {}').format(
                    sql.Identifier(table_name),
                    sql.Identifier(col_name),
                ),
                sql.SQL(col_type),
            ]
            if default_expr:
                alter_parts.append(sql.SQL("DEFAULT ") + sql.SQL(default_expr))
            if not_null and default_expr:
                alter_parts.append(sql.SQL("NOT NULL"))
            dst_cur.execute(sql.SQL(" ").join(alter_parts))

    # 3. UNIQUE, CHECK, and FOREIGN KEY constraints (preserve ON CONFLICT / integrity parity)
    dst_cur.execute(
        """
        SELECT c.relname, con.conname
        FROM pg_catalog.pg_constraint con
        JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND con.contype IN ('u', 'c', 'f')
        """
    )
    existing_constraints = {(row[0], row[1]) for row in dst_cur.fetchall()}

    src_cur.execute(
        """
        SELECT c.relname, con.conname, con.contype, pg_catalog.pg_get_constraintdef(con.oid, true)
        FROM pg_catalog.pg_constraint con
        JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND con.contype IN ('u', 'c', 'f')
        ORDER BY CASE con.contype WHEN 'u' THEN 1 WHEN 'c' THEN 2 ELSE 3 END, c.relname, con.conname
        """
    )
    for relname, conname, _contype, condef in src_cur.fetchall():
        if (relname, conname) in existing_constraints:
            continue
        dst_cur.execute(
            sql.SQL('ALTER TABLE "public".{} ADD CONSTRAINT {} {}').format(
                sql.Identifier(relname),
                sql.Identifier(conname),
                sql.SQL(condef),
            )
        )

    # 4. Secondary indexes (including UNIQUE indexes not backed by pg_constraint)
    src_cur.execute(
        """
        SELECT indexdef
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND indexname NOT IN (
              SELECT conname
              FROM pg_constraint con
              JOIN pg_namespace n ON n.oid = con.connamespace
              WHERE n.nspname = 'public'
          )
        ORDER BY tablename, indexname
        """
    )
    for (indexdef,) in src_cur.fetchall():
        safe_def = re.sub(
            r"^CREATE\s+(UNIQUE\s+)?INDEX\s+",
            lambda m: f"CREATE {m.group(1) or ''}INDEX IF NOT EXISTS ",
            indexdef,
            count=1,
            flags=re.IGNORECASE,
        )
        dst_cur.execute(safe_def)

    return tables


def _adapt_pg_value(val: Any, data_type: str) -> Any:
    """Adapt Python dict/list values for psycopg2 JSON/JSONB columns."""
    if val is None or Json is None:
        return val
    if data_type in ("json", "jsonb") and isinstance(val, (dict, list)):
        return Json(val)
    return val


def _sync_via_psycopg2(primary_url: str, backup_url: str) -> Dict[str, Any]:
    """Atomic pure-Python schema + data sync over psycopg2 using REPEATABLE READ."""
    if not PSYCOPG2_AVAILABLE:
        raise RuntimeError("psycopg2 is required to sync PostgreSQL databases")

    src_conn = psycopg2.connect(primary_url, connect_timeout=15)
    dst_conn = psycopg2.connect(backup_url, connect_timeout=15)
    try:
        src_conn.set_session(isolation_level="REPEATABLE READ", readonly=True)
        snapshot_counts: Dict[str, int] = {}
        backup_counts: Dict[str, int] = {}

        with src_conn.cursor() as src_cur, dst_conn.cursor() as dst_cur:
            tables = _ensure_backup_schema(src_cur, dst_cur)
            if tables:
                ordered_tables = _topological_table_order(src_cur, tables)
                truncate_targets = sql.SQL(", ").join(
                    sql.SQL('"public".{}').format(sql.Identifier(t)) for t in ordered_tables
                )
                dst_cur.execute(
                    sql.SQL("TRUNCATE TABLE {} RESTART IDENTITY CASCADE").format(truncate_targets)
                )

                for table_name in ordered_tables:
                    src_cur.execute(
                        """
                        SELECT column_name, udt_name
                        FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = %s
                        ORDER BY ordinal_position
                        """,
                        (table_name,),
                    )
                    cols_meta: List[Tuple[str, str]] = list(src_cur.fetchall())
                    if not cols_meta:
                        snapshot_counts[table_name] = 0
                        continue
                    col_names = [c[0] for c in cols_meta]
                    col_types = [c[1] for c in cols_meta]

                    select_cols = sql.SQL(", ").join(sql.Identifier(c) for c in col_names)
                    src_cur.execute(
                        sql.SQL('SELECT {} FROM "public".{}').format(
                            select_cols,
                            sql.Identifier(table_name),
                        )
                    )
                    rows = src_cur.fetchall()
                    snapshot_counts[table_name] = len(rows)
                    if not rows:
                        continue

                    adapted_rows: List[Tuple[Any, ...]] = [
                        tuple(_adapt_pg_value(v, col_types[idx]) for idx, v in enumerate(row))
                        for row in rows
                    ]
                    insert_stmt = sql.SQL('INSERT INTO "public".{} ({}) VALUES %s').format(
                        sql.Identifier(table_name),
                        select_cols,
                    )
                    execute_values(dst_cur, insert_stmt.as_string(dst_conn), adapted_rows, page_size=500)

                backup_counts = _collect_public_table_counts_with_cursor(dst_cur, tables)

            # Sync sequence positions with properly quoted regclass identifier
            src_cur.execute(
                """
                SELECT sequencename, last_value
                FROM pg_sequences
                WHERE schemaname = 'public' AND last_value IS NOT NULL
                """
            )
            for seq_name, last_val in src_cur.fetchall():
                dst_cur.execute(
                    "SELECT setval(format('%%I.%%I', 'public', %s)::regclass, %s, true)",
                    (seq_name, int(last_val)),
                )

        dst_conn.commit()
        return {
            "method": "psycopg2",
            "primary_counts": snapshot_counts,
            "backup_counts": backup_counts,
        }
    except Exception:
        dst_conn.rollback()
        raise
    finally:
        src_conn.close()
        dst_conn.close()


def sync_primary_to_backup(
    primary_url: Optional[str],
    backup_url: Optional[str],
    prefer_pg_dump: bool = True,
) -> Dict[str, Any]:
    """Synchronize the full public schema and rows from primary Neon DB to backup replica.

    Returns a summary dict with redacted URLs, method used, table/row counts, and timing.
    """
    primary, backup = validate_sync_urls(primary_url, backup_url)
    started = time.perf_counter()

    try:
        if prefer_pg_dump and _can_use_pg_dump(primary):
            result = _sync_via_pg_dump(primary, backup)
        else:
            result = _sync_via_psycopg2(primary, backup)
    except Exception as exc:
        raise RuntimeError(_redact_text(str(exc), primary, backup)) from exc

    primary_counts = result["primary_counts"]
    backup_counts = result["backup_counts"]
    duration_ms = round((time.perf_counter() - started) * 1000, 1)

    mismatched = [
        t
        for t, count in primary_counts.items()
        if backup_counts.get(t) != count
    ]
    if mismatched:
        raise RuntimeError(
            f"Backup verification mismatch on tables: {', '.join(mismatched[:10])}"
        )

    return {
        "status": "success",
        "method": result["method"],
        "primary": redact_url(primary),
        "backup": redact_url(backup),
        "tables_synced": len(primary_counts),
        "total_rows_synced": sum(primary_counts.values()),
        "primary_tables": primary_counts,
        "backup_tables": backup_counts,
        "duration_ms": duration_ms,
        "synced_at": datetime.now(timezone.utc).isoformat(),
    }
