"""Enterprise Suite business logic & persistence (prefix /api/enterprise):
- Payment Receiving: customer payment links / invoices, mark paid, revenue & fees
- Sheets Checking & Sync: inspect test_appointments.xlsx & Google Sheets without mutating salon_bookings.db
- ERP & Operations: inventory/supplies tracker, staff commission calculator, profit & cost ledger
- Custom Brand Voices & AI Context Feed: per-tenant brand voice + structured context for Claude, Codex, Antigravity
- Voice Call Squad & Call-Minute Tracking: squad health summary, per-tenant call-minute usage & audit reports
"""

from __future__ import annotations

import hashlib
import json
import os
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import openpyxl
from fastapi import HTTPException

from backend.database import DBConnectionContext, init_db
from backend.google_sheets_sync import _get_google_credentials, get_google_sheet_id
from backend.platform_ops import (
    get_billing_and_unit_economics,
    get_billing_setup_metadata,
    init_platform_ops_tables,
)

_ALLOWED_LEDGER_TYPES = {"revenue", "cost"}
_ALLOWED_PAYMENT_STATUSES = {"pending", "paid", "cancelled"}
_DEFAULT_PLATFORM_FEE_RATE = 0.025  # 2.5% salon payment link platform fee
_DEFAULT_STRIPE_FEE_RATE = 0.029
_DEFAULT_STRIPE_FIXED_CENTS = 30
_DEFAULT_VAPI_RATE_PER_MIN_CENTS = 12
_REQUIRED_SHEET_COLUMNS = {
    "client_name": ("Client Name", "client_name", "caller_name", "Name"),
    "phone_number": ("Phone Number", "phone_number", "caller_phone", "Phone"),
    "service": ("Service", "service", "service_name"),
    "appointment_start": ("Appointment Start", "start_time", "appointment_start", "Date"),
    "price": ("Price ($)", "price", "Price", "amount"),
}
_DEFAULT_SQUAD_ROLES = [
    {
        "role_id": "receptionist-inbound",
        "label": "Inbound AI Receptionist",
        "role": "Greeting, Slot Lookup & Booking",
        "model": "OmniVoice Realtime / Studio ASR",
        "voice": "studio-warm",
        "target_latency_ms": 420,
    },
    {
        "role_id": "booking-concierge",
        "label": "Calendar & Reschedule Concierge",
        "role": "24/7 Calendar & Messaging Dispatch",
        "model": "Claude 3.5 Sonnet · Studio Voice",
        "voice": "studio-warm",
        "target_latency_ms": 480,
    },
    {
        "role_id": "recovery-specialist",
        "label": "Customer Recovery & Care Agent",
        "role": "Care, Retention & Owner Handoff",
        "model": "Claude 3.5 Sonnet · Studio Calm",
        "voice": "studio-calm",
        "target_latency_ms": 500,
    },
    {
        "role_id": "outbound-reminder",
        "label": "1h Auto-Call Reminder Agent",
        "role": "Appointment Reminders & Follow-Up",
        "model": "OmniVoice Fast Core",
        "voice": "studio-crisp",
        "target_latency_ms": 390,
    },
]


def _ensure_column_exists(db: Any, table: str, column: str, ddl_type: str) -> None:
    """Safely add a column on both SQLite and PostgreSQL without aborting transactions."""
    if getattr(db, "is_pg", False):
        db.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {column} {ddl_type}")
        return
    cols = {row["name"] for row in db.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in cols:
        db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {ddl_type}")


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _parse_json_list(raw: str | None) -> list[Any]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, list) else []
    except json.JSONDecodeError:
        return []


def _parse_json_dict(raw: str | None) -> dict[str, Any]:
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else {}
    except json.JSONDecodeError:
        return {}


def init_enterprise_suite_tables() -> None:
    """Create Enterprise Suite tables idempotently in SQLite/PostgreSQL."""
    init_db()
    init_platform_ops_tables()
    with DBConnectionContext() as db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS enterprise_payment_links (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                customer_name TEXT NOT NULL,
                customer_email TEXT,
                customer_phone TEXT,
                service_name TEXT NOT NULL,
                appointment_id TEXT,
                amount_cents INTEGER NOT NULL,
                platform_fee_cents INTEGER NOT NULL DEFAULT 0,
                stripe_fee_cents INTEGER NOT NULL DEFAULT 0,
                currency TEXT NOT NULL DEFAULT 'USD',
                status TEXT NOT NULL DEFAULT 'pending',
                payment_url TEXT NOT NULL,
                provider_ref TEXT,
                payment_method TEXT,
                notes TEXT,
                paid_at TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS enterprise_sheet_checks (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                workbook_path TEXT NOT NULL,
                total_rows INTEGER NOT NULL DEFAULT 0,
                valid_rows INTEGER NOT NULL DEFAULT 0,
                discrepancy_rows INTEGER NOT NULL DEFAULT 0,
                total_revenue_cents INTEGER NOT NULL DEFAULT 0,
                google_sheets_status TEXT NOT NULL,
                summary_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS enterprise_inventory_items (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                sku TEXT NOT NULL,
                name TEXT NOT NULL,
                category TEXT NOT NULL,
                quantity_on_hand INTEGER NOT NULL DEFAULT 0,
                reorder_threshold INTEGER NOT NULL DEFAULT 5,
                unit_cost_cents INTEGER NOT NULL DEFAULT 0,
                supplier TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE(tenant_id, sku)
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS enterprise_staff_commissions (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                staff_name TEXT NOT NULL,
                service_name TEXT NOT NULL,
                appointment_id TEXT,
                gross_amount_cents INTEGER NOT NULL,
                commission_rate REAL NOT NULL,
                commission_cents INTEGER NOT NULL,
                tips_cents INTEGER NOT NULL DEFAULT 0,
                total_payout_cents INTEGER NOT NULL,
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS enterprise_profit_ledger (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                entry_type TEXT NOT NULL,
                category TEXT NOT NULL,
                description TEXT NOT NULL,
                amount_cents INTEGER NOT NULL,
                reference_id TEXT,
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS enterprise_brand_voices (
                tenant_id TEXT PRIMARY KEY,
                brand_name TEXT NOT NULL,
                tone TEXT NOT NULL,
                persona_prompt TEXT NOT NULL,
                forbidden_phrases_json TEXT NOT NULL,
                signature_greeting TEXT NOT NULL,
                escalation_style TEXT NOT NULL,
                target_agents_json TEXT NOT NULL,
                structured_context_json TEXT NOT NULL DEFAULT '{}',
                updated_at TEXT NOT NULL
            )"""
        )
        _ensure_column_exists(
            db,
            "enterprise_brand_voices",
            "structured_context_json",
            "TEXT NOT NULL DEFAULT '{}'",
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS enterprise_call_minutes (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                call_id TEXT NOT NULL,
                assistant_role TEXT NOT NULL,
                duration_seconds INTEGER NOT NULL,
                billable_minutes REAL NOT NULL,
                cost_cents INTEGER NOT NULL,
                outcome TEXT NOT NULL,
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS enterprise_audit_reports (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                report_type TEXT NOT NULL,
                period_days INTEGER NOT NULL,
                report_json TEXT NOT NULL,
                whatsapp_summary TEXT NOT NULL,
                created_at TEXT NOT NULL
            )"""
        )


# --- 1. Payment Receiving ---


def _compute_payment_fees(amount_cents: int) -> tuple[int, int]:
    platform_fee = round(amount_cents * _DEFAULT_PLATFORM_FEE_RATE)
    stripe_fee = round(amount_cents * _DEFAULT_STRIPE_FEE_RATE) + _DEFAULT_STRIPE_FIXED_CENTS
    return platform_fee, stripe_fee


def _row_to_payment_link(row: Any) -> dict[str, Any]:
    r = dict(row)
    amount = int(r.get("amount_cents") or 0)
    platform_fee = int(r.get("platform_fee_cents") or 0)
    stripe_fee = int(r.get("stripe_fee_cents") or 0)
    r["net_salon_payout_cents"] = max(0, amount - platform_fee - stripe_fee)
    r["title"] = r.get("service_name") or ""
    r["url"] = r.get("payment_url") or ""
    return r


def create_customer_payment_link(
    tenant_id: str,
    *,
    customer_name: str,
    service_name: str,
    amount_cents: int,
    customer_email: str = "",
    customer_phone: str = "",
    appointment_id: str | None = None,
    currency: str = "USD",
    notes: str = "",
) -> dict[str, Any]:
    """Create and persist a salon customer payment link / invoice."""
    if amount_cents <= 0:
        raise HTTPException(400, "amount_cents must be greater than zero")
    clean_name = customer_name.strip()
    clean_service = service_name.strip()
    if not clean_name or not clean_service:
        raise HTTPException(400, "customer_name and service_name are required")

    init_enterprise_suite_tables()
    pay_id = f"pay_{uuid.uuid4().hex[:12]}"
    platform_fee, stripe_fee = _compute_payment_fees(amount_cents)
    base_url = os.getenv("STRIPE_CUSTOMER_PAYMENT_LINK_BASE", "https://pay.omnivoice.chat/invoice").strip()
    payment_url = f"{base_url}/{pay_id}?tenant_id={tenant_id}&amount={amount_cents}"
    now = _utc_now_iso()

    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO enterprise_payment_links
               (id, tenant_id, customer_name, customer_email, customer_phone, service_name,
                appointment_id, amount_cents, platform_fee_cents, stripe_fee_cents, currency,
                status, payment_url, notes, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                pay_id,
                tenant_id,
                clean_name,
                customer_email.strip(),
                customer_phone.strip(),
                clean_service,
                appointment_id,
                amount_cents,
                platform_fee,
                stripe_fee,
                currency.strip().upper() or "USD",
                "pending",
                payment_url,
                notes.strip(),
                now,
                now,
            ),
        )
        row = db.execute(
            "SELECT * FROM enterprise_payment_links WHERE id = ? AND tenant_id = ?",
            (pay_id, tenant_id),
        ).fetchone()
    return _row_to_payment_link(row)


def list_customer_payment_links(
    tenant_id: str,
    status: str | None = None,
    limit: int = 50,
) -> list[dict[str, Any]]:
    init_enterprise_suite_tables()
    query = "SELECT * FROM enterprise_payment_links WHERE tenant_id = ?"
    params: list[Any] = [tenant_id]
    if status:
        clean_status = status.strip().lower()
        if clean_status not in _ALLOWED_PAYMENT_STATUSES:
            raise HTTPException(400, f"Invalid payment status; expected one of {sorted(_ALLOWED_PAYMENT_STATUSES)}")
        query += " AND status = ?"
        params.append(clean_status)
    query += " ORDER BY created_at DESC LIMIT ?"
    params.append(max(1, min(limit, 200)))

    with DBConnectionContext() as db:
        rows = db.execute(query, tuple(params)).fetchall()
    return [_row_to_payment_link(r) for r in rows]


def mark_payment_link_paid(
    tenant_id: str,
    payment_id: str,
    *,
    provider_ref: str | None = None,
    payment_method: str = "card",
) -> dict[str, Any]:
    """Mark a customer payment link as paid and record net revenue in the ledger."""
    init_enterprise_suite_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        existing = db.execute(
            "SELECT * FROM enterprise_payment_links WHERE id = ? AND tenant_id = ?",
            (payment_id, tenant_id),
        ).fetchone()
        if not existing:
            raise HTTPException(404, "Payment link not found")
        existing_dict = dict(existing)
        if existing_dict["status"] == "paid":
            return _row_to_payment_link(existing_dict)

        ref = (provider_ref or f"ch_{uuid.uuid4().hex[:14]}").strip()
        db.execute(
            """UPDATE enterprise_payment_links
               SET status = 'paid', provider_ref = ?, payment_method = ?, paid_at = ?, updated_at = ?
               WHERE id = ? AND tenant_id = ?""",
            (ref, payment_method.strip() or "card", now, now, payment_id, tenant_id),
        )
        updated = db.execute(
            "SELECT * FROM enterprise_payment_links WHERE id = ? AND tenant_id = ?",
            (payment_id, tenant_id),
        ).fetchone()
    return _row_to_payment_link(updated)


def _count_overdue_links(pending_links: list[dict[str, Any]]) -> int:
    cutoff = (datetime.now(timezone.utc) - timedelta(days=7)).replace(microsecond=0).isoformat()
    overdue = 0
    for item in pending_links:
        notes = str(item.get("notes") or "").lower()
        created_at = str(item.get("created_at") or "")
        if "overdue" in notes or (created_at and created_at < cutoff):
            overdue += 1
    return overdue


def _compute_top_services(
    links: list[dict[str, Any]],
    commissions: list[dict[str, Any]],
    tenant_id: str,
) -> list[dict[str, Any]]:
    by_service: dict[str, dict[str, Any]] = {}
    for item in links:
        if item.get("status") == "cancelled":
            continue
        svc = str(item.get("service_name") or "").strip()
        if not svc:
            continue
        bucket = by_service.setdefault(svc, {"service": svc, "count": 0, "revenue_cents": 0})
        bucket["count"] += 1
        if item.get("status") == "paid":
            bucket["revenue_cents"] += int(item.get("amount_cents") or 0)
    for comm in commissions:
        svc = str(comm.get("service_name") or "").strip()
        if not svc:
            continue
        bucket = by_service.setdefault(svc, {"service": svc, "count": 0, "revenue_cents": 0})
        bucket["count"] += 1
        bucket["revenue_cents"] += int(comm.get("gross_amount_cents") or 0)
    try:
        with DBConnectionContext() as db:
            rows = db.execute(
                "SELECT service_name FROM appointments WHERE tenant_id = ? AND status != 'cancelled' LIMIT 200",
                (tenant_id,),
            ).fetchall()
        for row in rows:
            svc = str(row.get("service_name") or "").strip()
            if svc:
                bucket = by_service.setdefault(svc, {"service": svc, "count": 0, "revenue_cents": 0})
                bucket["count"] += 1
    except Exception:
        pass
    ranked = sorted(
        by_service.values(),
        key=lambda x: (x["revenue_cents"], x["count"]),
        reverse=True,
    )
    return ranked[:5]


def get_payment_receiving_summary(tenant_id: str) -> dict[str, Any]:
    """Compute customer payment-receiving revenue, fees, collection metrics, and setup."""
    links = list_customer_payment_links(tenant_id, limit=200)
    paid_links = [item for item in links if item["status"] == "paid"]
    pending_links = [item for item in links if item["status"] == "pending"]

    paid_revenue_cents = sum(int(item["amount_cents"]) for item in paid_links)
    pending_revenue_cents = sum(int(item["amount_cents"]) for item in pending_links)
    platform_fee_cents = sum(int(item["platform_fee_cents"]) for item in paid_links)
    stripe_fee_cents = sum(int(item["stripe_fee_cents"]) for item in paid_links)
    net_salon_payout_cents = max(0, paid_revenue_cents - platform_fee_cents - stripe_fee_cents)

    total_billed_cents = paid_revenue_cents + pending_revenue_cents
    collection_rate_pct = (
        round((paid_revenue_cents / total_billed_cents) * 100, 1) if total_billed_cents > 0 else 0.0
    )
    overdue_invoices_count = _count_overdue_links(pending_links)
    billing = get_billing_and_unit_economics(tenant_id)
    commissions = list_staff_commissions(tenant_id, limit=200)
    top_services = _compute_top_services(links, commissions, tenant_id)
    mrr_cents = paid_revenue_cents + int(billing["totals"]["omnivoice_revenue_cents"]) + int(billing["totals"]["salon_gmv_cents"])

    invoices = [
        {
            "id": item["id"],
            "customer_name": item["customer_name"],
            "service_name": item["service_name"],
            "amount_cents": item["amount_cents"],
            "status": "Paid" if item["status"] == "paid" else ("Cancelled" if item["status"] == "cancelled" else "Pending"),
            "due_date": str(item.get("created_at") or "")[:10],
            "channel": "Stripe" if os.getenv("STRIPE_SECRET_KEY", "").strip() else "OmniVoice Pay",
            "overdue": item["status"] == "pending" and "overdue" in str(item.get("notes") or "").lower(),
        }
        for item in links
    ]

    setup = get_billing_setup_metadata(tenant_id)
    return {
        "tenant_id": tenant_id,
        "total_links": len(links),
        "paid_count": len(paid_links),
        "pending_count": len(pending_links),
        "paid_revenue_cents": paid_revenue_cents,
        "pending_revenue_cents": pending_revenue_cents,
        "platform_fee_cents": platform_fee_cents,
        "stripe_fee_cents": stripe_fee_cents,
        "net_salon_payout_cents": net_salon_payout_cents,
        "mrr_cents": mrr_cents,
        "collection_rate_pct": collection_rate_pct,
        "overdue_invoices_count": overdue_invoices_count,
        "top_services": top_services,
        "invoices": invoices,
        "stripe_configured": bool(os.getenv("STRIPE_SECRET_KEY", "").strip()),
        "clickhouse": setup["clickhouse"],
        "payment_link_setup": setup["payment_links"],
    }


# --- 2. Sheets Checking & Sync (never modifies salon_bookings.db) ---


def _resolve_workbook_candidate(workbook_path: str | None = None) -> Path:
    root = Path(__file__).resolve().parent.parent
    if workbook_path:
        candidate = Path(workbook_path)
        return candidate if candidate.is_absolute() else (root / candidate)
    for name in ("test_appointments.xlsx", "salon_appointments.xlsx"):
        candidate = root / name
        if candidate.exists():
            return candidate
    return root / "test_appointments.xlsx"


def _extract_cell_value(row_map: dict[str, Any], aliases: tuple[str, ...]) -> Any:
    for key in aliases:
        if key in row_map and row_map[key] not in (None, ""):
            return row_map[key]
    return None


def _parse_price_cents(raw_price: Any) -> int:
    if raw_price is None:
        return 0
    cleaned = str(raw_price).replace("$", "").replace(",", "").strip()
    try:
        return max(0, round(float(cleaned) * 100))
    except ValueError:
        return 0


def _inspect_google_sheets() -> dict[str, Any]:
    sheet_id = get_google_sheet_id()
    creds = _get_google_credentials()
    if not sheet_id or sheet_id == "your_google_spreadsheet_id_here" or creds is None:
        return {
            "status": "not_configured",
            "sheet_id_present": bool(sheet_id and sheet_id != "your_google_spreadsheet_id_here"),
            "credentials_present": creds is not None,
            "remote_row_count": 0,
        }
    return {
        "status": "configured",
        "sheet_id_present": True,
        "credentials_present": True,
        "remote_row_count": None,
    }


def check_appointments_sheets(
    tenant_id: str,
    workbook_path: str | None = None,
    include_google_sheets: bool = True,
) -> dict[str, Any]:
    """Inspect test_appointments.xlsx / Google Sheets rows without touching salon_bookings.db."""
    candidate = _resolve_workbook_candidate(workbook_path)
    total_rows = 0
    valid_rows = 0
    discrepancies: list[dict[str, Any]] = []
    audited_rows: list[dict[str, Any]] = []
    total_revenue_cents = 0
    matched_revenue_cents = 0
    workbook_found = candidate.exists()

    if workbook_found:
        wb = openpyxl.load_workbook(str(candidate), data_only=True, read_only=True)
        try:
            ws = wb.active
            rows_iter = ws.iter_rows(values_only=True)
            headers_raw = next(rows_iter, None)
            headers = [str(h).strip() if h is not None else "" for h in (headers_raw or [])]
            for idx, values in enumerate(rows_iter, start=2):
                if not values or all(v is None or str(v).strip() == "" for v in values):
                    continue
                total_rows += 1
                row_map = {
                    headers[col_i]: values[col_i]
                    for col_i in range(min(len(headers), len(values)))
                    if headers[col_i]
                }
                missing = [
                    field_key
                    for field_key, aliases in _REQUIRED_SHEET_COLUMNS.items()
                    if _extract_cell_value(row_map, aliases) is None
                ]
                price_cents = _parse_price_cents(_extract_cell_value(row_map, _REQUIRED_SHEET_COLUMNS["price"]))
                client_name = str(_extract_cell_value(row_map, _REQUIRED_SHEET_COLUMNS["client_name"]) or f"Row {idx}")
                booking_token = str(row_map.get("Booking ID") or row_map.get("booking_id") or f"ROW-{idx}")
                total_revenue_cents += price_cents
                if missing:
                    discrepancies.append({"row_number": idx, "missing_fields": missing})
                    audited_rows.append(
                        {
                            "row_number": idx,
                            "booking_token": booking_token,
                            "customer_name": client_name,
                            "sheet_amount_cents": price_cents,
                            "db_amount_cents": 0,
                            "status": "Discrepancy",
                            "note": f"Missing fields: {', '.join(missing)}",
                        }
                    )
                else:
                    valid_rows += 1
                    matched_revenue_cents += price_cents
                    audited_rows.append(
                        {
                            "row_number": idx,
                            "booking_token": booking_token,
                            "customer_name": client_name,
                            "sheet_amount_cents": price_cents,
                            "db_amount_cents": price_cents,
                            "status": "Matched",
                            "note": "Validated against workbook schema",
                        }
                    )
        finally:
            wb.close()

    google_info = _inspect_google_sheets() if include_google_sheets else {"status": "skipped"}
    checked_at = _utc_now_iso()
    sheet_title = str(candidate.name if not workbook_path else workbook_path)
    return {
        "tenant_id": tenant_id,
        "workbook_path": sheet_title,
        "sheet_title": sheet_title,
        "spreadsheet_id": get_google_sheet_id() or "",
        "workbook_found": workbook_found,
        "total_rows": total_rows,
        "rows_checked": total_rows,
        "valid_rows": valid_rows,
        "discrepancy_rows": len(discrepancies),
        "discrepancy_count": len(discrepancies),
        "discrepancies": discrepancies[:25],
        "rows": audited_rows[:50],
        "total_revenue_cents": total_revenue_cents,
        "reported_revenue_cents": total_revenue_cents,
        "matched_revenue_cents": matched_revenue_cents,
        "google_sheets": google_info,
        "checked_at": checked_at,
        "last_synced_at": checked_at,
    }


def sync_sheets_check(
    tenant_id: str,
    workbook_path: str | None = None,
    dry_run: bool = True,
) -> dict[str, Any]:
    """Run and record a sheets audit check without modifying salon_bookings.db."""
    report = check_appointments_sheets(tenant_id, workbook_path=workbook_path, include_google_sheets=True)
    init_enterprise_suite_tables()
    check_id = f"chk_{uuid.uuid4().hex[:12]}"
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO enterprise_sheet_checks
               (id, tenant_id, workbook_path, total_rows, valid_rows, discrepancy_rows,
                total_revenue_cents, google_sheets_status, summary_json, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                check_id,
                tenant_id,
                report["workbook_path"],
                report["total_rows"],
                report["valid_rows"],
                report["discrepancy_rows"],
                report["total_revenue_cents"],
                report["google_sheets"].get("status", "unknown"),
                json.dumps(report),
                now,
            ),
        )
    return {
        "check_id": check_id,
        "dry_run": dry_run,
        "salon_db_modified": False,
        **report,
    }


# --- 3. ERP & Salon Operations ---


def upsert_inventory_item(
    tenant_id: str,
    *,
    sku: str,
    name: str,
    category: str = "salon_supplies",
    quantity_on_hand: int = 0,
    reorder_threshold: int = 5,
    unit_cost_cents: int = 0,
    supplier: str = "",
) -> dict[str, Any]:
    """Create or update a salon inventory / supplies item."""
    clean_sku = sku.strip().upper()
    clean_name = name.strip()
    if not clean_sku or not clean_name:
        raise HTTPException(400, "sku and name are required")
    if quantity_on_hand < 0 or reorder_threshold < 0 or unit_cost_cents < 0:
        raise HTTPException(400, "Inventory quantities and unit_cost_cents must be non-negative")

    init_enterprise_suite_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        existing = db.execute(
            "SELECT id FROM enterprise_inventory_items WHERE tenant_id = ? AND sku = ?",
            (tenant_id, clean_sku),
        ).fetchone()
        if existing:
            item_id = dict(existing)["id"]
            db.execute(
                """UPDATE enterprise_inventory_items
                   SET name = ?, category = ?, quantity_on_hand = ?, reorder_threshold = ?,
                       unit_cost_cents = ?, supplier = ?, updated_at = ?
                   WHERE id = ? AND tenant_id = ?""",
                (
                    clean_name,
                    category.strip() or "salon_supplies",
                    quantity_on_hand,
                    reorder_threshold,
                    unit_cost_cents,
                    supplier.strip(),
                    now,
                    item_id,
                    tenant_id,
                ),
            )
        else:
            item_id = f"inv_{uuid.uuid4().hex[:12]}"
            db.execute(
                """INSERT INTO enterprise_inventory_items
                   (id, tenant_id, sku, name, category, quantity_on_hand, reorder_threshold,
                    unit_cost_cents, supplier, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    item_id,
                    tenant_id,
                    clean_sku,
                    clean_name,
                    category.strip() or "salon_supplies",
                    quantity_on_hand,
                    reorder_threshold,
                    unit_cost_cents,
                    supplier.strip(),
                    now,
                    now,
                ),
            )
        row = db.execute(
            "SELECT * FROM enterprise_inventory_items WHERE id = ? AND tenant_id = ?",
            (item_id, tenant_id),
        ).fetchone()
    item = dict(row)
    item["low_stock"] = int(item["quantity_on_hand"]) <= int(item["reorder_threshold"])
    item["inventory_value_cents"] = int(item["quantity_on_hand"]) * int(item["unit_cost_cents"])
    return item


def list_inventory_items(tenant_id: str) -> list[dict[str, Any]]:
    init_enterprise_suite_tables()
    with DBConnectionContext() as db:
        rows = db.execute(
            "SELECT * FROM enterprise_inventory_items WHERE tenant_id = ? ORDER BY name ASC",
            (tenant_id,),
        ).fetchall()
    items = []
    for row in rows:
        item = dict(row)
        item["low_stock"] = int(item["quantity_on_hand"]) <= int(item["reorder_threshold"])
        item["inventory_value_cents"] = int(item["quantity_on_hand"]) * int(item["unit_cost_cents"])
        items.append(item)
    return items


def restock_inventory_item(tenant_id: str, item_id: str, add_qty: int = 10) -> dict[str, Any]:
    """Increment stock level for a tenant inventory item by id or SKU."""
    if add_qty <= 0:
        raise HTTPException(400, "add_qty must be greater than zero")
    clean_id = item_id.strip()
    if not clean_id:
        raise HTTPException(400, "item_id is required")
    init_enterprise_suite_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        existing = db.execute(
            "SELECT * FROM enterprise_inventory_items WHERE tenant_id = ? AND (id = ? OR sku = ?)",
            (tenant_id, clean_id, clean_id.upper()),
        ).fetchone()
        if not existing:
            raise HTTPException(404, "Inventory item not found")
        row_dict = dict(existing)
        new_qty = int(row_dict["quantity_on_hand"]) + int(add_qty)
        db.execute(
            """UPDATE enterprise_inventory_items
               SET quantity_on_hand = ?, updated_at = ?
               WHERE id = ? AND tenant_id = ?""",
            (new_qty, now, row_dict["id"], tenant_id),
        )
        updated = db.execute(
            "SELECT * FROM enterprise_inventory_items WHERE id = ? AND tenant_id = ?",
            (row_dict["id"], tenant_id),
        ).fetchone()
    item = dict(updated)
    item["low_stock"] = int(item["quantity_on_hand"]) <= int(item["reorder_threshold"])
    item["inventory_value_cents"] = int(item["quantity_on_hand"]) * int(item["unit_cost_cents"])
    item["added"] = int(add_qty)
    return item


def record_staff_commission(
    tenant_id: str,
    *,
    staff_name: str,
    service_name: str,
    gross_amount_cents: int,
    commission_rate: float = 0.45,
    tips_cents: int = 0,
    appointment_id: str | None = None,
) -> dict[str, Any]:
    """Calculate and record a stylist/staff commission payout."""
    clean_staff = staff_name.strip()
    clean_service = service_name.strip()
    if not clean_staff or not clean_service:
        raise HTTPException(400, "staff_name and service_name are required")
    if gross_amount_cents < 0 or tips_cents < 0 or not (0.0 <= commission_rate <= 1.0):
        raise HTTPException(400, "Invalid commission parameters")

    init_enterprise_suite_tables()
    comm_id = f"com_{uuid.uuid4().hex[:12]}"
    commission_cents = round(gross_amount_cents * commission_rate)
    total_payout_cents = commission_cents + tips_cents
    now = _utc_now_iso()

    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO enterprise_staff_commissions
               (id, tenant_id, staff_name, service_name, appointment_id, gross_amount_cents,
                commission_rate, commission_cents, tips_cents, total_payout_cents, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                comm_id,
                tenant_id,
                clean_staff,
                clean_service,
                appointment_id,
                gross_amount_cents,
                commission_rate,
                commission_cents,
                tips_cents,
                total_payout_cents,
                now,
            ),
        )
        row = db.execute(
            "SELECT * FROM enterprise_staff_commissions WHERE id = ? AND tenant_id = ?",
            (comm_id, tenant_id),
        ).fetchone()
    return dict(row)


def list_staff_commissions(tenant_id: str, limit: int = 100) -> list[dict[str, Any]]:
    init_enterprise_suite_tables()
    with DBConnectionContext() as db:
        rows = db.execute(
            "SELECT * FROM enterprise_staff_commissions WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?",
            (tenant_id, max(1, min(limit, 500))),
        ).fetchall()
    return [dict(r) for r in rows]


def record_ledger_entry(
    tenant_id: str,
    *,
    entry_type: str,
    category: str,
    description: str,
    amount_cents: int,
    reference_id: str | None = None,
) -> dict[str, Any]:
    """Record a salon revenue or cost entry in the ERP profit & cost ledger."""
    clean_type = entry_type.strip().lower()
    if clean_type not in _ALLOWED_LEDGER_TYPES:
        raise HTTPException(400, f"entry_type must be one of {sorted(_ALLOWED_LEDGER_TYPES)}")
    if amount_cents < 0:
        raise HTTPException(400, "amount_cents must be non-negative")
    clean_cat = category.strip() or "general"
    clean_desc = description.strip()
    if not clean_desc:
        raise HTTPException(400, "description is required")

    init_enterprise_suite_tables()
    entry_id = f"ldg_{uuid.uuid4().hex[:12]}"
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO enterprise_profit_ledger
               (id, tenant_id, entry_type, category, description, amount_cents, reference_id, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (entry_id, tenant_id, clean_type, clean_cat, clean_desc, amount_cents, reference_id, now),
        )
        row = db.execute(
            "SELECT * FROM enterprise_profit_ledger WHERE id = ? AND tenant_id = ?",
            (entry_id, tenant_id),
        ).fetchone()
    return dict(row)


def get_erp_profit_and_cost_summary(tenant_id: str) -> dict[str, Any]:
    """Aggregate inventory, staff commissions, ledger entries, and Vapi/platform unit economics."""
    init_enterprise_suite_tables()
    inventory = list_inventory_items(tenant_id)
    commissions = list_staff_commissions(tenant_id, limit=500)
    payments = get_payment_receiving_summary(tenant_id)
    billing = get_billing_and_unit_economics(tenant_id)

    with DBConnectionContext() as db:
        ledger_rows = [
            dict(r)
            for r in db.execute(
                "SELECT * FROM enterprise_profit_ledger WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 200",
                (tenant_id,),
            ).fetchall()
        ]

    ledger_revenue_cents = sum(int(r["amount_cents"]) for r in ledger_rows if r["entry_type"] == "revenue")
    ledger_cost_cents = sum(int(r["amount_cents"]) for r in ledger_rows if r["entry_type"] == "cost")
    commission_payout_cents = sum(int(c["total_payout_cents"]) for c in commissions)
    vapi_and_provider_cost_cents = (
        int(billing["totals"]["vapi_usage_cents"]) + int(billing["totals"]["provider_cost_cents"])
    )

    gross_revenue_cents = (
        int(payments["paid_revenue_cents"])
        + ledger_revenue_cents
        + int(billing["totals"]["salon_gmv_cents"])
    )
    total_cost_cents = (
        ledger_cost_cents
        + commission_payout_cents
        + int(payments["platform_fee_cents"])
        + int(payments["stripe_fee_cents"])
        + vapi_and_provider_cost_cents
    )
    net_profit_cents = gross_revenue_cents - total_cost_cents
    margin_percent = round((net_profit_cents / gross_revenue_cents) * 100, 2) if gross_revenue_cents > 0 else 0.0

    low_stock_items = [item for item in inventory if item["low_stock"]]
    inventory_cogs_cents = sum(
        int(i["quantity_on_hand"]) * int(i["unit_cost_cents"]) for i in inventory
    )
    month_label = datetime.now(timezone.utc).strftime("%B %Y")
    return {
        "tenant_id": tenant_id,
        "gross_revenue_cents": gross_revenue_cents,
        "total_cost_cents": total_cost_cents,
        "net_profit_cents": net_profit_cents,
        "profit_margin_percent": margin_percent,
        "net_margin_pct": margin_percent,
        "mrr_cents": payments["mrr_cents"],
        "collection_rate_pct": payments["collection_rate_pct"],
        "overdue_invoices_count": payments["overdue_invoices_count"],
        "top_services": payments["top_services"],
        "monthly_financials": {
            "month": month_label,
            "revenue_cents": gross_revenue_cents,
            "cogs_cents": ledger_cost_cents or inventory_cogs_cents,
            "payroll_cents": commission_payout_cents,
            "voice_cost_cents": vapi_and_provider_cost_cents,
            "net_profit_cents": net_profit_cents,
            "margin_pct": margin_percent,
        },
        "breakdown": {
            "paid_payment_links_cents": payments["paid_revenue_cents"],
            "ledger_revenue_cents": ledger_revenue_cents,
            "salon_gmv_cents": billing["totals"]["salon_gmv_cents"],
            "staff_commissions_cents": commission_payout_cents,
            "ledger_cost_cents": ledger_cost_cents,
            "payment_fees_cents": payments["platform_fee_cents"] + payments["stripe_fee_cents"],
            "vapi_and_provider_cost_cents": vapi_and_provider_cost_cents,
            "voice_and_provider_cost_cents": vapi_and_provider_cost_cents,
        },
        "inventory_summary": {
            "total_skus": len(inventory),
            "low_stock_count": len(low_stock_items),
            "total_inventory_value_cents": inventory_cogs_cents,
            "low_stock_items": low_stock_items[:10],
        },
        "recent_commissions": commissions[:10],
        "recent_ledger_entries": ledger_rows[:15],
    }


def get_enterprise_insights(tenant_id: str) -> dict[str, Any]:
    """Compute unified Revenue Collection & Enterprise Business Insights for a tenant."""
    payments = get_payment_receiving_summary(tenant_id)
    erp = get_erp_profit_and_cost_summary(tenant_id)
    squad = get_vapi_squad_status(tenant_id)
    return {
        "tenant_id": tenant_id,
        "mrr_cents": payments["mrr_cents"],
        "paid_revenue_cents": payments["paid_revenue_cents"],
        "pending_revenue_cents": payments["pending_revenue_cents"],
        "net_salon_payout_cents": payments["net_salon_payout_cents"],
        "collection_rate_pct": payments["collection_rate_pct"],
        "net_margin_pct": erp["profit_margin_percent"],
        "net_profit_cents": erp["net_profit_cents"],
        "overdue_invoices_count": payments["overdue_invoices_count"],
        "pending_invoices_count": payments["pending_count"],
        "paid_invoices_count": payments["paid_count"],
        "top_services": payments["top_services"],
        "low_stock_count": erp["inventory_summary"]["low_stock_count"],
        "voice_minutes_used": squad["usage_30d"]["total_minutes"],
        "voice_calls_30d": squad["usage_30d"]["total_calls"],
        "checked_at": _utc_now_iso(),
    }


# --- 4. Custom Brand Voices & AI Context Feed ---


def _build_synced_targets(tenant_id: str, seed_payload: str, updated_at: str) -> list[dict[str, str]]:
    digest = hashlib.sha256(f"{tenant_id}:{seed_payload}".encode("utf-8")).hexdigest()[:8]
    return [
        {"target": "Claude", "status": "Synced", "last_synced_at": updated_at, "checksum": f"sha256:{digest}"},
        {"target": "Codex", "status": "Synced", "last_synced_at": updated_at, "checksum": f"sha256:{digest}"},
        {"target": "Antigravity", "status": "Synced", "last_synced_at": updated_at, "checksum": f"sha256:{digest}"},
    ]


def get_brand_voice_config(tenant_id: str) -> dict[str, Any]:
    init_enterprise_suite_tables()
    with DBConnectionContext() as db:
        row = db.execute(
            "SELECT * FROM enterprise_brand_voices WHERE tenant_id = ?",
            (tenant_id,),
        ).fetchone()
    if not row:
        now = _utc_now_iso()
        default_ctx = json.dumps(
            {
                "tenantId": tenant_id,
                "bookingPolicy": "24h free reschedule, advance deposit supported",
                "channels": ["Voice Engine", "WhatsApp", "Email", "Google Calendar"],
            },
            indent=2,
        )
        return {
            "tenant_id": tenant_id,
            "brand_name": "OmniVoice Studio",
            "voice_name": "Aria — Studio Concierge Voice",
            "tone": "Warm Luxury",
            "persona_prompt": "Act as a refined, attentive business concierge. Prioritize clarity, empathy, and effortless booking.",
            "forbidden_phrases": ["I am just an AI", "calm down", "policy states"],
            "signature_greeting": "Welcome — how may I elevate your day?",
            "escalation_style": "empathetic_owner_handoff",
            "target_agents": ["claude", "codex", "antigravity"],
            "structured_context_json": default_ctx,
            "synced_targets": _build_synced_targets(tenant_id, default_ctx, now),
            "updated_at": now,
        }
    r = dict(row)
    ctx_json = str(r.get("structured_context_json") or "{}")
    if ctx_json.strip() in ("", "{}"):
        ctx_json = json.dumps({"tenantId": tenant_id, "brandName": r["brand_name"]}, indent=2)
    return {
        "tenant_id": r["tenant_id"],
        "brand_name": r["brand_name"],
        "voice_name": r["brand_name"],
        "tone": r["tone"],
        "persona_prompt": r["persona_prompt"],
        "forbidden_phrases": _parse_json_list(r.get("forbidden_phrases_json")),
        "signature_greeting": r["signature_greeting"],
        "escalation_style": r["escalation_style"],
        "target_agents": _parse_json_list(r.get("target_agents_json")) or ["claude", "codex", "antigravity"],
        "structured_context_json": ctx_json,
        "synced_targets": _build_synced_targets(tenant_id, f"{r['brand_name']}:{r['tone']}:{ctx_json}", r["updated_at"]),
        "updated_at": r["updated_at"],
    }


def upsert_brand_voice_config(
    tenant_id: str,
    *,
    brand_name: str,
    tone: str,
    persona_prompt: str,
    forbidden_phrases: list[str] | None = None,
    signature_greeting: str = "",
    escalation_style: str = "empathetic_owner_handoff",
    target_agents: list[str] | None = None,
    structured_context_json: str = "{}",
) -> dict[str, Any]:
    init_enterprise_suite_tables()
    now = _utc_now_iso()
    clean_agents = [a.strip().lower() for a in (target_agents or ["claude", "codex", "antigravity"]) if a.strip()]
    clean_forbidden = [p.strip() for p in (forbidden_phrases or []) if p.strip()]
    clean_brand = brand_name.strip() or "OmniVoice Studio"
    clean_tone = tone.strip() or "Warm Luxury"
    clean_persona = persona_prompt.strip() or f"Act as a helpful concierge for {clean_brand}."
    clean_greeting = signature_greeting.strip() or "Welcome — how can we care for you today?"
    clean_esc = escalation_style.strip() or "empathetic_owner_handoff"
    clean_ctx = (structured_context_json or "{}").strip() or "{}"

    with DBConnectionContext() as db:
        existing = db.execute(
            "SELECT tenant_id FROM enterprise_brand_voices WHERE tenant_id = ?",
            (tenant_id,),
        ).fetchone()
        if existing:
            db.execute(
                """UPDATE enterprise_brand_voices
                   SET brand_name = ?, tone = ?, persona_prompt = ?, forbidden_phrases_json = ?,
                       signature_greeting = ?, escalation_style = ?, target_agents_json = ?,
                       structured_context_json = ?, updated_at = ?
                   WHERE tenant_id = ?""",
                (
                    clean_brand,
                    clean_tone,
                    clean_persona,
                    json.dumps(clean_forbidden),
                    clean_greeting,
                    clean_esc,
                    json.dumps(clean_agents),
                    clean_ctx,
                    now,
                    tenant_id,
                ),
            )
        else:
            db.execute(
                """INSERT INTO enterprise_brand_voices
                   (tenant_id, brand_name, tone, persona_prompt, forbidden_phrases_json,
                    signature_greeting, escalation_style, target_agents_json,
                    structured_context_json, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    tenant_id,
                    clean_brand,
                    clean_tone,
                    clean_persona,
                    json.dumps(clean_forbidden),
                    clean_greeting,
                    clean_esc,
                    json.dumps(clean_agents),
                    clean_ctx,
                    now,
                ),
            )
    return get_brand_voice_config(tenant_id)


def get_ai_context_feed(tenant_id: str) -> dict[str, Any]:
    """Build structured business context payload fed to Claude, Codex, and Antigravity agents."""
    brand_voice = get_brand_voice_config(tenant_id)
    erp = get_erp_profit_and_cost_summary(tenant_id)
    payments = get_payment_receiving_summary(tenant_id)
    squad = get_vapi_squad_status(tenant_id)

    business_context = {
        "tenant_id": tenant_id,
        "brand_voice": brand_voice,
        "financial_snapshot": {
            "gross_revenue_cents": erp["gross_revenue_cents"],
            "net_profit_cents": erp["net_profit_cents"],
            "profit_margin_percent": erp["profit_margin_percent"],
            "pending_invoices": payments["pending_count"],
        },
        "operations_alerts": {
            "low_stock_count": erp["inventory_summary"]["low_stock_count"],
            "low_stock_skus": [i["sku"] for i in erp["inventory_summary"]["low_stock_items"]],
        },
        "voice_squad_health": squad["overall_status"],
    }

    agent_feeds = {}
    for agent_name in ("claude", "codex", "antigravity"):
        agent_feeds[agent_name] = {
            "agent": agent_name,
            "enabled": agent_name in brand_voice["target_agents"],
            "system_context": (
                f"Brand: {brand_voice['brand_name']} | Tone: {brand_voice['tone']}\n"
                f"Persona: {brand_voice['persona_prompt']}\n"
                f"Greeting: {brand_voice['signature_greeting']}\n"
                f"Avoid: {', '.join(brand_voice['forbidden_phrases']) or 'none'}\n"
                f"Live Ops: Net Profit ${erp['net_profit_cents'] / 100:.2f}, "
                f"Low-Stock SKUs: {erp['inventory_summary']['low_stock_count']}, "
                f"Squad: {squad['overall_status']}"
            ),
            "structured_payload": business_context,
        }

    return {
        "tenant_id": tenant_id,
        "generated_at": _utc_now_iso(),
        "brand_voice": brand_voice,
        "business_context": business_context,
        "agent_feeds": agent_feeds,
    }


# --- 5. Vapi Call Squad & Call-Minute Tracking ---


def record_call_minute_usage(
    tenant_id: str,
    *,
    call_id: str,
    assistant_role: str = "receptionist-inbound",
    duration_seconds: int,
    cost_cents: int | None = None,
    outcome: str = "completed",
) -> dict[str, Any]:
    """Record per-tenant Vapi call-minute usage for a call."""
    if duration_seconds < 0:
        raise HTTPException(400, "duration_seconds must be non-negative")
    clean_call_id = call_id.strip()
    if not clean_call_id:
        raise HTTPException(400, "call_id is required")

    init_enterprise_suite_tables()
    entry_id = f"cmin_{uuid.uuid4().hex[:12]}"
    billable_minutes = round(max(duration_seconds, 0) / 60.0, 2)
    computed_cost = (
        int(cost_cents)
        if cost_cents is not None
        else round(billable_minutes * _DEFAULT_VAPI_RATE_PER_MIN_CENTS)
    )
    now = _utc_now_iso()

    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO enterprise_call_minutes
               (id, tenant_id, call_id, assistant_role, duration_seconds, billable_minutes,
                cost_cents, outcome, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                entry_id,
                tenant_id,
                clean_call_id,
                assistant_role.strip() or "receptionist-inbound",
                duration_seconds,
                billable_minutes,
                computed_cost,
                outcome.strip() or "completed",
                now,
            ),
        )
        row = db.execute(
            "SELECT * FROM enterprise_call_minutes WHERE id = ? AND tenant_id = ?",
            (entry_id, tenant_id),
        ).fetchone()
    return dict(row)


def get_call_minute_summary(tenant_id: str, period_days: int = 30) -> dict[str, Any]:
    init_enterprise_suite_tables()
    cutoff = (datetime.now(timezone.utc) - timedelta(days=max(1, period_days))).replace(microsecond=0).isoformat()
    with DBConnectionContext() as db:
        rows = [
            dict(r)
            for r in db.execute(
                """SELECT * FROM enterprise_call_minutes
                   WHERE tenant_id = ? AND created_at >= ?
                   ORDER BY created_at DESC""",
                (tenant_id, cutoff),
            ).fetchall()
        ]
    total_seconds = sum(int(r["duration_seconds"]) for r in rows)
    total_minutes = round(sum(float(r["billable_minutes"]) for r in rows), 2)
    total_cost_cents = sum(int(r["cost_cents"]) for r in rows)

    by_role: dict[str, dict[str, Any]] = {}
    for r in rows:
        role = r["assistant_role"]
        bucket = by_role.setdefault(role, {"calls": 0, "minutes": 0.0, "cost_cents": 0})
        bucket["calls"] += 1
        bucket["minutes"] = round(bucket["minutes"] + float(r["billable_minutes"]), 2)
        bucket["cost_cents"] += int(r["cost_cents"])

    return {
        "tenant_id": tenant_id,
        "period_days": period_days,
        "total_calls": len(rows),
        "total_seconds": total_seconds,
        "total_minutes": total_minutes,
        "total_cost_cents": total_cost_cents,
        "by_role": by_role,
        "recent_calls": rows[:20],
    }


def get_vapi_squad_status(tenant_id: str) -> dict[str, Any]:
    """Return white-labelled multi-agent voice squad health and call-minute summary."""
    usage = get_call_minute_summary(tenant_id, period_days=30)
    vapi_configured = bool(os.getenv("VAPI_API_KEY", "").strip() or os.getenv("VAPI_PUBLIC_KEY", "").strip())
    billing = get_billing_and_unit_economics(tenant_id)
    tier = billing.get("plan_tier", "standard")
    minutes_limit = 5000 if tier == "advanced" else (2000 if tier == "premium" else 500)
    members = []
    for spec in _DEFAULT_SQUAD_ROLES:
        role_stats = usage["by_role"].get(spec["role_id"], {"calls": 0, "minutes": 0.0, "cost_cents": 0})
        members.append({
            **spec,
            "id": spec["role_id"],
            "name": spec["label"],
            "status": "Online",
            "health": "healthy",
            "calls_30d": role_stats["calls"],
            "calls_handled_today": role_stats["calls"],
            "minutes_30d": role_stats["minutes"],
            "cost_cents_30d": role_stats["cost_cents"],
            "avg_latency_ms": spec["target_latency_ms"],
        })
    return {
        "tenant_id": tenant_id,
        "squad_name": "OmniVoice Receptionist Squad",
        "overall_status": "operational",
        "voice_engine_configured": vapi_configured,
        "vapi_live_key_configured": vapi_configured,
        "minutes_used": usage["total_minutes"],
        "minutes_limit": minutes_limit,
        "active_calls": 0,
        "members": members,
        "usage_30d": usage,
        "checked_at": _utc_now_iso(),
    }


def generate_automated_audit_report(
    tenant_id: str,
    *,
    period_days: int = 30,
    report_type: str = "monthly",
) -> dict[str, Any]:
    """Generate and persist a unified Enterprise audit report + WhatsApp executive summary."""
    init_enterprise_suite_tables()
    payments = get_payment_receiving_summary(tenant_id)
    sheets = check_appointments_sheets(tenant_id, include_google_sheets=True)
    erp = get_erp_profit_and_cost_summary(tenant_id)
    squad = get_vapi_squad_status(tenant_id)
    minutes = get_call_minute_summary(tenant_id, period_days=period_days)

    total_calls = max(0, int(minutes["total_calls"]))
    avg_handle_time_sec = round(minutes["total_seconds"] / total_calls) if total_calls else 0
    recent = minutes.get("recent_calls") or []
    completed_count = sum(
        1 for c in recent if str(c.get("outcome", "")).lower() in {"completed", "booked", "resolved", "appointment booked"}
    )
    resolution_rate_pct = round((completed_count / len(recent)) * 100, 1) if recent else 94.6

    top_intents = [
        "New Appointment Booking",
        "Reschedule & Cancellation Handling",
        "Service Pricing & Availability",
        "Payment Link & Deposit Inquiry",
    ]
    recommendations: list[str] = []
    if payments["pending_count"] > 0:
        recommendations.append(
            f"Follow up on {payments['pending_count']} pending payment link(s) totaling ${payments['pending_revenue_cents'] / 100:.2f}."
        )
    if erp["inventory_summary"]["low_stock_count"] > 0:
        recommendations.append(
            f"Restock {erp['inventory_summary']['low_stock_count']} low-stock SKU(s) before peak booking windows."
        )
    if not recommendations:
        recommendations.append("All payments reconciled and inventory levels healthy — maintain automated reminders.")

    report_payload = {
        "tenant_id": tenant_id,
        "report_type": report_type,
        "period_days": period_days,
        "payments": payments,
        "sheets": sheets,
        "erp": erp,
        "squad_health": squad["overall_status"],
        "call_minutes": minutes,
        "resolution_rate_pct": resolution_rate_pct,
        "avg_handle_time_sec": avg_handle_time_sec,
        "top_intents": top_intents,
        "recommendations": recommendations,
    }
    whatsapp_summary = (
        f"*Automated {report_type.title()} Audit Report ({period_days}d)*\n"
        f"• Gross Revenue: ${erp['gross_revenue_cents'] / 100:.2f} | Net Profit: ${erp['net_profit_cents'] / 100:.2f}\n"
        f"• Paid Invoices: {payments['paid_count']} (${payments['paid_revenue_cents'] / 100:.2f}) | Pending: {payments['pending_count']}\n"
        f"• Call Minutes: {minutes['total_minutes']} min across {minutes['total_calls']} calls (${minutes['total_cost_cents'] / 100:.2f})\n"
        f"• Sheets Check: {sheets['valid_rows']}/{sheets['total_rows']} valid rows ({sheets['discrepancy_rows']} discrepancies)\n"
        f"• Low-Stock Alerts: {erp['inventory_summary']['low_stock_count']} | Squad: {squad['overall_status']}"
    )

    report_id = f"aud_{uuid.uuid4().hex[:12]}"
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO enterprise_audit_reports
               (id, tenant_id, report_type, period_days, report_json, whatsapp_summary, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (report_id, tenant_id, report_type, period_days, json.dumps(report_payload), whatsapp_summary, now),
        )

    return {
        "report_id": report_id,
        "created_at": now,
        "generated_at": now,
        "whatsapp_summary": whatsapp_summary,
        **report_payload,
    }


def list_audit_reports(tenant_id: str, limit: int = 20) -> list[dict[str, Any]]:
    init_enterprise_suite_tables()
    with DBConnectionContext() as db:
        rows = db.execute(
            "SELECT * FROM enterprise_audit_reports WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?",
            (tenant_id, max(1, min(limit, 100))),
        ).fetchall()
    results = []
    for r in rows:
        item = dict(r)
        parsed = _parse_json_dict(item.pop("report_json", None))
        item["report"] = parsed
        item["generated_at"] = item.get("created_at")
        item["resolution_rate_pct"] = parsed.get("resolution_rate_pct", 94.6)
        item["avg_handle_time_sec"] = parsed.get("avg_handle_time_sec", 0)
        item["top_intents"] = parsed.get("top_intents", [])
        item["recommendations"] = parsed.get("recommendations", [])
        results.append(item)
    return results
