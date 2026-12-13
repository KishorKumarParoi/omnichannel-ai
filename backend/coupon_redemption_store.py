"""Atomic, idempotent multi-tenant coupon redemption store for SQLite and PostgreSQL."""

from __future__ import annotations

import hashlib
import json
import os
import secrets
import sqlite3
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException

from backend.database import (
    DBConnectionContext,
    PSYCOPG2_AVAILABLE,
    get_database_url,
    get_sqlite_path,
    init_db,
    is_postgres,
)

if PSYCOPG2_AVAILABLE:
    import psycopg2
    from psycopg2.extras import RealDictCursor


_INITIALIZED_TARGETS: set[str] = set()


@dataclass(frozen=True)
class RedemptionSpec:
    tenant_id: str
    coupon_code: str
    service_id: str
    customer_id: str
    customer_key: str
    idempotency_key: str
    booking_id: str | None
    applied_coupon_codes: tuple[str, ...]
    currency: str
    subtotal_cents: int
    discount_cents: int
    total_cents: int
    max_uses: int | None
    max_uses_per_customer: int
    stackable: bool
    tenant_allows_stacking: bool


def normalize_customer_key(customer_id: str) -> str:
    cleaned = customer_id.strip()
    if "@" in cleaned:
        return cleaned.casefold()
    digits = "".join(ch for ch in cleaned if ch.isdigit())
    if len(digits) >= 10 and all(ch.isdigit() or ch in "+-() ." for ch in cleaned):
        return f"phone:{digits[-10:]}"
    return cleaned.casefold()


def _request_fingerprint(spec: RedemptionSpec) -> str:
    canonical = json.dumps(
        {
            "tenant_id": spec.tenant_id,
            "coupon_code": spec.coupon_code,
            "service_id": spec.service_id,
            "customer_key": spec.customer_key,
            "booking_id": spec.booking_id or "",
            "applied_coupon_codes": sorted(spec.applied_coupon_codes),
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _target_cache_key() -> str:
    if is_postgres():
        return f"pg:{get_database_url()}"
    return f"sqlite:{os.path.abspath(get_sqlite_path())}"


def ensure_coupon_redemption_schema() -> None:
    target_key = _target_cache_key()
    if not is_postgres():
        sqlite_path = get_sqlite_path()
        if sqlite_path != ":memory:" and not os.path.exists(sqlite_path):
            _INITIALIZED_TARGETS.discard(target_key)
    if target_key in _INITIALIZED_TARGETS:
        return

    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS coupon_usage_counters (
                tenant_id TEXT NOT NULL,
                coupon_code TEXT NOT NULL,
                used_count INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (tenant_id, coupon_code)
            )
            """
        )
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS coupon_customer_usage (
                tenant_id TEXT NOT NULL,
                coupon_code TEXT NOT NULL,
                customer_key TEXT NOT NULL,
                used_count INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (tenant_id, coupon_code, customer_key)
            )
            """
        )
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS coupon_booking_locks (
                tenant_id TEXT NOT NULL,
                booking_id TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (tenant_id, booking_id)
            )
            """
        )
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS coupon_redemptions (
                redemption_id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                idempotency_key TEXT NOT NULL,
                request_hash TEXT NOT NULL,
                coupon_code TEXT NOT NULL,
                service_id TEXT NOT NULL,
                customer_id TEXT NOT NULL,
                customer_key TEXT NOT NULL,
                booking_id TEXT,
                currency TEXT NOT NULL,
                subtotal_cents INTEGER NOT NULL,
                discount_cents INTEGER NOT NULL,
                total_cents INTEGER NOT NULL,
                stackable INTEGER NOT NULL DEFAULT 0,
                redeemed_at TEXT NOT NULL,
                UNIQUE (tenant_id, idempotency_key)
            )
            """
        )
        db.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_booking
            ON coupon_redemptions (tenant_id, booking_id)
            """
        )
    _INITIALIZED_TARGETS.add(target_key)


def customer_exists_for_tenant(tenant_id: str, customer_id: str) -> bool:
    ensure_coupon_redemption_schema()
    cleaned = customer_id.strip()
    lowered = cleaned.casefold()
    digits = "".join(ch for ch in cleaned if ch.isdigit())
    phone_suffix = digits[-10:] if len(digits) >= 10 else ""

    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT id FROM customers
            WHERE tenant_id = ?
              AND (LOWER(id) = ? OR LOWER(COALESCE(email, '')) = ?)
            LIMIT 1
            """,
            (tenant_id, lowered, lowered),
        )
        if db.fetchone():
            return True
        if phone_suffix:
            db.execute(
                "SELECT id FROM customers WHERE tenant_id = ? AND phone LIKE ? LIMIT 1",
                (tenant_id, f"%{phone_suffix}%"),
            )
            if db.fetchone():
                return True
    return False


def customer_has_prior_activity(tenant_id: str, customer_id: str) -> bool:
    ensure_coupon_redemption_schema()
    customer_key = normalize_customer_key(customer_id)
    cleaned = customer_id.strip().casefold()
    digits = "".join(ch for ch in customer_id if ch.isdigit())
    phone_suffix = digits[-10:] if len(digits) >= 10 else ""

    with DBConnectionContext() as db:
        db.execute(
            "SELECT 1 FROM coupon_redemptions WHERE tenant_id = ? AND customer_key = ? LIMIT 1",
            (tenant_id, customer_key),
        )
        if db.fetchone():
            return True
        db.execute(
            """
            SELECT 1 FROM appointments
            WHERE tenant_id = ?
              AND LOWER(status) IN ('confirmed', 'completed')
              AND LOWER(COALESCE(caller_email, '')) = ?
            LIMIT 1
            """,
            (tenant_id, cleaned),
        )
        if db.fetchone():
            return True
        if phone_suffix:
            db.execute(
                """
                SELECT 1 FROM appointments
                WHERE tenant_id = ?
                  AND LOWER(status) IN ('confirmed', 'completed')
                  AND caller_phone LIKE ?
                LIMIT 1
                """,
                (tenant_id, f"%{phone_suffix}%"),
            )
            if db.fetchone():
                return True
    return False


def _serialize_redemption_row(row: dict[str, Any], *, idempotent_replay: bool) -> dict[str, Any]:
    return {
        "kind": "redemption",
        "redemption_id": row["redemption_id"],
        "tenant_id": row["tenant_id"],
        "service_id": row["service_id"],
        "coupon_code": row["coupon_code"],
        "customer_id": row["customer_id"],
        "booking_id": row["booking_id"],
        "currency": row["currency"],
        "subtotal_cents": int(row["subtotal_cents"]),
        "discount_cents": int(row["discount_cents"]),
        "total_cents": int(row["total_cents"]),
        "idempotency_key": row["idempotency_key"],
        "idempotent_replay": idempotent_replay,
        "redeemed_at": row["redeemed_at"],
    }


def _check_existing_idempotent_row(
    existing: dict[str, Any] | None, request_hash: str
) -> dict[str, Any] | None:
    if existing is None:
        return None
    if existing["request_hash"] != request_hash:
        raise HTTPException(
            status_code=409,
            detail="Idempotency key was already used with different redemption parameters",
        )
    return _serialize_redemption_row(existing, idempotent_replay=True)


def _validate_booking_stacking(rows: list[dict[str, Any]], spec: RedemptionSpec) -> None:
    if not rows:
        return
    for row in rows:
        if row["coupon_code"] == spec.coupon_code:
            raise HTTPException(status_code=409, detail="Coupon was already redeemed for this booking")
        existing_stackable = bool(row["stackable"])
        if not spec.tenant_allows_stacking or not spec.stackable or not existing_stackable:
            raise HTTPException(
                status_code=409,
                detail="Coupon cannot be stacked with an existing discount on this booking",
            )


def _redeem_sqlite(spec: RedemptionSpec, request_hash: str) -> dict[str, Any]:
    db_path = get_sqlite_path()
    last_locked_err: sqlite3.OperationalError | None = None

    for attempt in range(8):
        conn = sqlite3.connect(db_path, timeout=15.0, isolation_level=None)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA busy_timeout = 15000;")
            conn.execute("BEGIN IMMEDIATE")
            try:
                cur = conn.execute(
                    "SELECT * FROM coupon_redemptions WHERE tenant_id = ? AND idempotency_key = ?",
                    (spec.tenant_id, spec.idempotency_key),
                )
                row = cur.fetchone()
                replay = _check_existing_idempotent_row(dict(row) if row else None, request_hash)
                if replay is not None:
                    conn.execute("COMMIT")
                    return replay

                if spec.booking_id:
                    cur = conn.execute(
                        "SELECT coupon_code, stackable FROM coupon_redemptions WHERE tenant_id = ? AND booking_id = ?",
                        (spec.tenant_id, spec.booking_id),
                    )
                    _validate_booking_stacking([dict(r) for r in cur.fetchall()], spec)

                conn.execute(
                    """
                    INSERT INTO coupon_usage_counters (tenant_id, coupon_code, used_count)
                    VALUES (?, ?, 0)
                    ON CONFLICT (tenant_id, coupon_code) DO NOTHING
                    """,
                    (spec.tenant_id, spec.coupon_code),
                )
                if spec.max_uses is not None:
                    cur = conn.execute(
                        """
                        UPDATE coupon_usage_counters
                        SET used_count = used_count + 1
                        WHERE tenant_id = ? AND coupon_code = ? AND used_count < ?
                        """,
                        (spec.tenant_id, spec.coupon_code, spec.max_uses),
                    )
                    if cur.rowcount != 1:
                        raise HTTPException(status_code=409, detail="Coupon redemption limit reached")
                else:
                    conn.execute(
                        """
                        UPDATE coupon_usage_counters
                        SET used_count = used_count + 1
                        WHERE tenant_id = ? AND coupon_code = ?
                        """,
                        (spec.tenant_id, spec.coupon_code),
                    )

                conn.execute(
                    """
                    INSERT INTO coupon_customer_usage (tenant_id, coupon_code, customer_key, used_count)
                    VALUES (?, ?, ?, 0)
                    ON CONFLICT (tenant_id, coupon_code, customer_key) DO NOTHING
                    """,
                    (spec.tenant_id, spec.coupon_code, spec.customer_key),
                )
                cur = conn.execute(
                    """
                    UPDATE coupon_customer_usage
                    SET used_count = used_count + 1
                    WHERE tenant_id = ? AND coupon_code = ? AND customer_key = ? AND used_count < ?
                    """,
                    (
                        spec.tenant_id,
                        spec.coupon_code,
                        spec.customer_key,
                        spec.max_uses_per_customer,
                    ),
                )
                if cur.rowcount != 1:
                    raise HTTPException(status_code=409, detail="Customer has already redeemed this coupon")

                redemption_id = f"rdm_{secrets.token_hex(12)}"
                redeemed_at = datetime.now(timezone.utc).isoformat()
                conn.execute(
                    """
                    INSERT INTO coupon_redemptions (
                        redemption_id, tenant_id, idempotency_key, request_hash,
                        coupon_code, service_id, customer_id, customer_key,
                        booking_id, currency, subtotal_cents, discount_cents,
                        total_cents, stackable, redeemed_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        redemption_id,
                        spec.tenant_id,
                        spec.idempotency_key,
                        request_hash,
                        spec.coupon_code,
                        spec.service_id,
                        spec.customer_id,
                        spec.customer_key,
                        spec.booking_id,
                        spec.currency,
                        spec.subtotal_cents,
                        spec.discount_cents,
                        spec.total_cents,
                        1 if spec.stackable else 0,
                        redeemed_at,
                    ),
                )
                conn.execute("COMMIT")
                return {
                    "kind": "redemption",
                    "redemption_id": redemption_id,
                    "tenant_id": spec.tenant_id,
                    "service_id": spec.service_id,
                    "coupon_code": spec.coupon_code,
                    "customer_id": spec.customer_id,
                    "booking_id": spec.booking_id,
                    "currency": spec.currency,
                    "subtotal_cents": spec.subtotal_cents,
                    "discount_cents": spec.discount_cents,
                    "total_cents": spec.total_cents,
                    "idempotency_key": spec.idempotency_key,
                    "idempotent_replay": False,
                    "redeemed_at": redeemed_at,
                }
            except sqlite3.OperationalError as exc:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                if "locked" in str(exc).lower() and attempt < 7:
                    last_locked_err = exc
                    time.sleep(0.015 * (attempt + 1))
                    continue
                raise
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
        except sqlite3.OperationalError as exc:
            if "locked" in str(exc).lower() and attempt < 7:
                last_locked_err = exc
                time.sleep(0.015 * (attempt + 1))
                continue
            raise
        finally:
            conn.close()

    raise HTTPException(status_code=503, detail="Coupon redemption is temporarily busy") from last_locked_err


def _connect_postgres():
    url = get_database_url() or ""
    if "?" not in url:
        url += "?sslmode=require"
    elif "sslmode=" not in url:
        url += "&sslmode=require"
    return psycopg2.connect(url, cursor_factory=RealDictCursor)


def _redeem_postgres(spec: RedemptionSpec, request_hash: str) -> dict[str, Any]:
    conn = _connect_postgres()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT * FROM coupon_redemptions WHERE tenant_id = %s AND idempotency_key = %s",
                (spec.tenant_id, spec.idempotency_key),
            )
            row = cur.fetchone()
            replay = _check_existing_idempotent_row(dict(row) if row else None, request_hash)
            if replay is not None:
                conn.commit()
                return replay

            now_iso = datetime.now(timezone.utc).isoformat()
            if spec.booking_id:
                cur.execute(
                    """
                    INSERT INTO coupon_booking_locks (tenant_id, booking_id, created_at)
                    VALUES (%s, %s, %s)
                    ON CONFLICT (tenant_id, booking_id) DO NOTHING
                    """,
                    (spec.tenant_id, spec.booking_id, now_iso),
                )
                cur.execute(
                    "SELECT booking_id FROM coupon_booking_locks WHERE tenant_id = %s AND booking_id = %s FOR UPDATE",
                    (spec.tenant_id, spec.booking_id),
                )
                cur.execute(
                    "SELECT coupon_code, stackable FROM coupon_redemptions WHERE tenant_id = %s AND booking_id = %s",
                    (spec.tenant_id, spec.booking_id),
                )
                _validate_booking_stacking([dict(r) for r in cur.fetchall()], spec)

            cur.execute(
                """
                INSERT INTO coupon_usage_counters (tenant_id, coupon_code, used_count)
                VALUES (%s, %s, 0)
                ON CONFLICT (tenant_id, coupon_code) DO NOTHING
                """,
                (spec.tenant_id, spec.coupon_code),
            )
            if spec.max_uses is not None:
                cur.execute(
                    """
                    UPDATE coupon_usage_counters
                    SET used_count = used_count + 1
                    WHERE tenant_id = %s AND coupon_code = %s AND used_count < %s
                    """,
                    (spec.tenant_id, spec.coupon_code, spec.max_uses),
                )
                if cur.rowcount != 1:
                    conn.rollback()
                    raise HTTPException(status_code=409, detail="Coupon redemption limit reached")
            else:
                cur.execute(
                    """
                    UPDATE coupon_usage_counters
                    SET used_count = used_count + 1
                    WHERE tenant_id = %s AND coupon_code = %s
                    """,
                    (spec.tenant_id, spec.coupon_code),
                )

            cur.execute(
                """
                INSERT INTO coupon_customer_usage (tenant_id, coupon_code, customer_key, used_count)
                VALUES (%s, %s, %s, 0)
                ON CONFLICT (tenant_id, coupon_code, customer_key) DO NOTHING
                """,
                (spec.tenant_id, spec.coupon_code, spec.customer_key),
            )
            cur.execute(
                """
                UPDATE coupon_customer_usage
                SET used_count = used_count + 1
                WHERE tenant_id = %s AND coupon_code = %s AND customer_key = %s AND used_count < %s
                """,
                (
                    spec.tenant_id,
                    spec.coupon_code,
                    spec.customer_key,
                    spec.max_uses_per_customer,
                ),
            )
            if cur.rowcount != 1:
                conn.rollback()
                raise HTTPException(status_code=409, detail="Customer has already redeemed this coupon")

            redemption_id = f"rdm_{secrets.token_hex(12)}"
            try:
                cur.execute(
                    """
                    INSERT INTO coupon_redemptions (
                        redemption_id, tenant_id, idempotency_key, request_hash,
                        coupon_code, service_id, customer_id, customer_key,
                        booking_id, currency, subtotal_cents, discount_cents,
                        total_cents, stackable, redeemed_at
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        redemption_id,
                        spec.tenant_id,
                        spec.idempotency_key,
                        request_hash,
                        spec.coupon_code,
                        spec.service_id,
                        spec.customer_id,
                        spec.customer_key,
                        spec.booking_id,
                        spec.currency,
                        spec.subtotal_cents,
                        spec.discount_cents,
                        spec.total_cents,
                        1 if spec.stackable else 0,
                        now_iso,
                    ),
                )
            except psycopg2.IntegrityError:
                conn.rollback()
                with conn.cursor() as retry_cur:
                    retry_cur.execute(
                        "SELECT * FROM coupon_redemptions WHERE tenant_id = %s AND idempotency_key = %s",
                        (spec.tenant_id, spec.idempotency_key),
                    )
                    winner = retry_cur.fetchone()
                replay = _check_existing_idempotent_row(dict(winner) if winner else None, request_hash)
                if replay is not None:
                    return replay
                raise HTTPException(status_code=409, detail="Concurrent redemption conflict") from None

            conn.commit()
            return {
                "kind": "redemption",
                "redemption_id": redemption_id,
                "tenant_id": spec.tenant_id,
                "service_id": spec.service_id,
                "coupon_code": spec.coupon_code,
                "customer_id": spec.customer_id,
                "booking_id": spec.booking_id,
                "currency": spec.currency,
                "subtotal_cents": spec.subtotal_cents,
                "discount_cents": spec.discount_cents,
                "total_cents": spec.total_cents,
                "idempotency_key": spec.idempotency_key,
                "idempotent_replay": False,
                "redeemed_at": now_iso,
            }
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        conn.close()


def redeem_coupon_atomic(spec: RedemptionSpec) -> dict[str, Any]:
    ensure_coupon_redemption_schema()
    request_hash = _request_fingerprint(spec)
    if is_postgres():
        return _redeem_postgres(spec, request_hash)
    return _redeem_sqlite(spec, request_hash)


def list_coupon_redemptions(tenant_id: str, coupon_code: str | None = None) -> list[dict[str, Any]]:
    ensure_coupon_redemption_schema()
    with DBConnectionContext() as db:
        if coupon_code:
            db.execute(
                """
                SELECT * FROM coupon_redemptions
                WHERE tenant_id = ? AND coupon_code = ?
                ORDER BY redeemed_at DESC
                """,
                (tenant_id, coupon_code.strip().upper()),
            )
        else:
            db.execute(
                "SELECT * FROM coupon_redemptions WHERE tenant_id = ? ORDER BY redeemed_at DESC",
                (tenant_id,),
            )
        return db.fetchall()
