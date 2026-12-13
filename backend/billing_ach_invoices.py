"""US ACH Payment Receiving Configuration & Automatic Invoice Generation.

Multi-tenant isolated by `tenant_id`, persisted in SQLite/PostgreSQL via `DBConnectionContext`
without modifying `backend/database.py`.
"""

from __future__ import annotations

import html
import json
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import HTTPException

from backend.database import DBConnectionContext, init_db

PLAN_PRICE_CENTS: dict[str, int] = {
    "free": 0,
    "standard": 2400,
    "basic": 2400,
    "advanced": 6600,
    "plus": 6600,
    "premium": 16600,
    "enterprise": 16600,
}

PLAN_LABELS: dict[str, str] = {
    "free": "Free Starter Plan",
    "standard": "Standard (Basic) Plan — 200 AI Minutes/mo",
    "basic": "Basic Plan — 200 AI Minutes/mo",
    "advanced": "Advanced (Plus) Plan — 600 AI Minutes/mo",
    "plus": "Plus Plan — 600 AI Minutes/mo",
    "premium": "Premium Plan — 1,500 AI Minutes/mo",
    "enterprise": "Enterprise Plan — 1,500+ AI Minutes/mo",
}

_TABLES_INITIALIZED = False


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _utc_now_iso() -> str:
    return _utc_now().isoformat()


def init_billing_ach_invoice_tables() -> None:
    global _TABLES_INITIALIZED
    if _TABLES_INITIALIZED:
        return
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS billing_ach_receiving_configs (
                tenant_id TEXT PRIMARY KEY,
                account_holder_name TEXT NOT NULL DEFAULT '',
                bank_name TEXT NOT NULL DEFAULT '',
                routing_number TEXT NOT NULL DEFAULT '',
                account_number_last4 TEXT NOT NULL DEFAULT '',
                account_number_masked TEXT NOT NULL DEFAULT '',
                account_type TEXT NOT NULL DEFAULT 'checking',
                swift_bic TEXT NOT NULL DEFAULT '',
                memo_prefix TEXT NOT NULL DEFAULT 'OV-INV',
                billing_email TEXT NOT NULL DEFAULT '',
                company_name TEXT NOT NULL DEFAULT 'OmniVoice AI',
                auto_invoice_enabled INTEGER NOT NULL DEFAULT 1,
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS billing_invoices (
                id TEXT PRIMARY KEY,
                invoice_number TEXT NOT NULL,
                tenant_id TEXT NOT NULL,
                customer_name TEXT NOT NULL DEFAULT '',
                customer_email TEXT NOT NULL DEFAULT '',
                plan_tier TEXT NOT NULL DEFAULT 'standard',
                checkout_type TEXT NOT NULL DEFAULT 'subscription',
                payment_method TEXT NOT NULL DEFAULT 'us_ach',
                subtotal_cents INTEGER NOT NULL DEFAULT 0,
                discount_cents INTEGER NOT NULL DEFAULT 0,
                total_cents INTEGER NOT NULL DEFAULT 0,
                currency TEXT NOT NULL DEFAULT 'USD',
                promo_code TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'pending_ach',
                ach_reference_memo TEXT NOT NULL DEFAULT '',
                payment_ref TEXT NOT NULL DEFAULT '',
                line_items_json TEXT NOT NULL DEFAULT '[]',
                issued_at TEXT NOT NULL,
                paid_at TEXT NOT NULL DEFAULT '',
                due_at TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            "CREATE INDEX IF NOT EXISTS idx_billing_invoices_tenant_issued ON billing_invoices(tenant_id, issued_at DESC)"
        )
    _TABLES_INITIALIZED = True


def _mask_account_number(raw: str) -> tuple[str, str]:
    digits = re.sub(r"\D", "", raw or "")
    if not digits:
        return "", ""
    last4 = digits[-4:]
    masked = f"{'•' * max(4, len(digits) - 4)}{last4}"
    return last4, masked


def _env_ach_defaults() -> dict[str, Any]:
    holder = os.getenv("US_ACH_ACCOUNT_HOLDER", "").strip()
    bank = os.getenv("US_ACH_BANK_NAME", "").strip()
    routing = re.sub(r"\D", "", os.getenv("US_ACH_ROUTING_NUMBER", "").strip())
    acct_raw = os.getenv("US_ACH_ACCOUNT_NUMBER", "").strip()
    last4, masked = _mask_account_number(acct_raw)
    return {
        "account_holder_name": holder,
        "bank_name": bank,
        "routing_number": routing,
        "account_number_last4": last4,
        "account_number_masked": masked,
        "account_type": os.getenv("US_ACH_ACCOUNT_TYPE", "checking").strip().lower() or "checking",
        "swift_bic": os.getenv("US_ACH_SWIFT_BIC", "").strip(),
        "memo_prefix": os.getenv("US_ACH_MEMO_PREFIX", "OV-INV").strip() or "OV-INV",
        "billing_email": os.getenv("US_ACH_BILLING_EMAIL", "billing@omnivoice.chat").strip(),
        "company_name": os.getenv("US_ACH_COMPANY_NAME", "OmniVoice AI").strip(),
        "auto_invoice_enabled": True,
    }


def get_ach_receiving_config(tenant_id: str) -> dict[str, Any]:
    init_billing_ach_invoice_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM billing_ach_receiving_configs WHERE tenant_id = ? LIMIT 1",
            (tenant_id,),
        )
        row = db.fetchone()
    defaults = _env_ach_defaults()
    if row:
        cfg = {
            "tenant_id": tenant_id,
            "account_holder_name": str(row.get("account_holder_name") or defaults["account_holder_name"]),
            "bank_name": str(row.get("bank_name") or defaults["bank_name"]),
            "routing_number": str(row.get("routing_number") or defaults["routing_number"]),
            "account_number_last4": str(row.get("account_number_last4") or defaults["account_number_last4"]),
            "account_number_masked": str(row.get("account_number_masked") or defaults["account_number_masked"]),
            "account_type": str(row.get("account_type") or defaults["account_type"]),
            "swift_bic": str(row.get("swift_bic") or defaults["swift_bic"]),
            "memo_prefix": str(row.get("memo_prefix") or defaults["memo_prefix"]),
            "billing_email": str(row.get("billing_email") or defaults["billing_email"]),
            "company_name": str(row.get("company_name") or defaults["company_name"]),
            "auto_invoice_enabled": bool(row.get("auto_invoice_enabled", 1)),
            "updated_at": str(row.get("updated_at") or ""),
        }
    else:
        cfg = {"tenant_id": tenant_id, **defaults, "updated_at": ""}

    cfg["configured"] = bool(
        cfg["account_holder_name"] and cfg["bank_name"] and len(cfg["routing_number"]) == 9 and cfg["account_number_last4"]
    )
    return cfg


def save_ach_receiving_config(
    tenant_id: str,
    *,
    account_holder_name: str,
    bank_name: str,
    routing_number: str,
    account_number: str = "",
    account_type: str = "checking",
    swift_bic: str = "",
    memo_prefix: str = "OV-INV",
    billing_email: str = "",
    company_name: str = "OmniVoice AI",
    auto_invoice_enabled: bool = True,
) -> dict[str, Any]:
    init_billing_ach_invoice_tables()
    clean_routing = re.sub(r"\D", "", routing_number or "")
    if len(clean_routing) != 9:
        raise HTTPException(422, "US ABA Routing Number must be exactly 9 digits.")
    clean_type = (account_type or "checking").strip().lower()
    if clean_type not in {"checking", "savings"}:
        clean_type = "checking"

    existing = get_ach_receiving_config(tenant_id)
    if account_number.strip():
        digits = re.sub(r"\D", "", account_number)
        if len(digits) < 4 or len(digits) > 17:
            raise HTTPException(422, "US Bank Account Number must be between 4 and 17 digits.")
        last4, masked = _mask_account_number(digits)
    else:
        last4 = existing.get("account_number_last4", "")
        masked = existing.get("account_number_masked", "")
        if not last4:
            raise HTTPException(422, "US Bank Account Number is required.")

    now = _utc_now_iso()
    clean_prefix = re.sub(r"[^A-Za-z0-9_-]", "", (memo_prefix or "OV-INV").strip())[:16] or "OV-INV"
    with DBConnectionContext() as db:
        db.execute(
            "SELECT tenant_id FROM billing_ach_receiving_configs WHERE tenant_id = ? LIMIT 1",
            (tenant_id,),
        )
        found = db.fetchone()
        if found:
            db.execute(
                """UPDATE billing_ach_receiving_configs
                   SET account_holder_name = ?, bank_name = ?, routing_number = ?,
                       account_number_last4 = ?, account_number_masked = ?, account_type = ?,
                       swift_bic = ?, memo_prefix = ?, billing_email = ?, company_name = ?,
                       auto_invoice_enabled = ?, updated_at = ?
                   WHERE tenant_id = ?""",
                (
                    account_holder_name.strip(),
                    bank_name.strip(),
                    clean_routing,
                    last4,
                    masked,
                    clean_type,
                    swift_bic.strip().upper(),
                    clean_prefix,
                    billing_email.strip() or "billing@omnivoice.chat",
                    company_name.strip() or "OmniVoice AI",
                    1 if auto_invoice_enabled else 0,
                    now,
                    tenant_id,
                ),
            )
        else:
            db.execute(
                """INSERT INTO billing_ach_receiving_configs (
                    tenant_id, account_holder_name, bank_name, routing_number,
                    account_number_last4, account_number_masked, account_type,
                    swift_bic, memo_prefix, billing_email, company_name,
                    auto_invoice_enabled, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    tenant_id,
                    account_holder_name.strip(),
                    bank_name.strip(),
                    clean_routing,
                    last4,
                    masked,
                    clean_type,
                    swift_bic.strip().upper(),
                    clean_prefix,
                    billing_email.strip() or "billing@omnivoice.chat",
                    company_name.strip() or "OmniVoice AI",
                    1 if auto_invoice_enabled else 0,
                    now,
                ),
            )
    return get_ach_receiving_config(tenant_id)


def _format_invoice_row(row: dict[str, Any]) -> dict[str, Any]:
    try:
        items = json.loads(row.get("line_items_json") or "[]")
    except Exception:
        items = []
    inv_id = str(row.get("id") or "")
    return {
        "id": inv_id,
        "invoice_number": str(row.get("invoice_number") or ""),
        "tenant_id": str(row.get("tenant_id") or ""),
        "customer_name": str(row.get("customer_name") or ""),
        "customer_email": str(row.get("customer_email") or ""),
        "plan_tier": str(row.get("plan_tier") or "standard"),
        "checkout_type": str(row.get("checkout_type") or "subscription"),
        "payment_method": str(row.get("payment_method") or "us_ach"),
        "subtotal_cents": int(row.get("subtotal_cents") or 0),
        "discount_cents": int(row.get("discount_cents") or 0),
        "total_cents": int(row.get("total_cents") or 0),
        "currency": str(row.get("currency") or "USD").upper(),
        "promo_code": str(row.get("promo_code") or ""),
        "status": str(row.get("status") or "pending_ach"),
        "ach_reference_memo": str(row.get("ach_reference_memo") or ""),
        "payment_ref": str(row.get("payment_ref") or ""),
        "line_items": items if isinstance(items, list) else [],
        "issued_at": str(row.get("issued_at") or ""),
        "paid_at": str(row.get("paid_at") or ""),
        "due_at": str(row.get("due_at") or ""),
        "updated_at": str(row.get("updated_at") or ""),
        "html_url": f"/api/platform/billing/invoices/{inv_id}/html",
    }


def create_invoice_record(
    tenant_id: str,
    *,
    plan_tier: str = "standard",
    checkout_type: str = "subscription",
    payment_method: str = "us_ach",
    subtotal_cents: int | None = None,
    discount_cents: int = 0,
    currency: str = "USD",
    promo_code: str = "",
    customer_name: str = "",
    customer_email: str = "",
    status: str = "paid",
    payment_ref: str = "",
    description: str = "",
) -> dict[str, Any]:
    init_billing_ach_invoice_tables()
    now_dt = _utc_now()
    now_iso = now_dt.isoformat()
    due_iso = (now_dt + timedelta(days=7)).isoformat()
    clean_tier = (plan_tier or "standard").strip().lower()
    sub = int(subtotal_cents) if subtotal_cents is not None else PLAN_PRICE_CENTS.get(clean_tier, 2400)
    disc = max(0, min(sub, int(discount_cents or 0)))
    total = max(0, sub - disc)

    inv_id = f"inv_{uuid.uuid4().hex[:12]}"
    short_code = uuid.uuid4().hex[:6].upper()
    invoice_number = f"OV-INV-{now_dt.strftime('%Y%m%d')}-{short_code}"
    ach_cfg = get_ach_receiving_config(tenant_id)
    memo_prefix = ach_cfg.get("memo_prefix") or "OV-INV"
    ach_memo = f"{memo_prefix}-{short_code}"

    item_desc = (description or "").strip() or (
        f"Voice AI Minutes Top-Up" if checkout_type == "topup" else PLAN_LABELS.get(clean_tier, f"OmniVoice {clean_tier.title()} Plan")
    )
    line_items = [
        {
            "description": item_desc,
            "quantity": 1,
            "unit_amount_cents": sub,
            "amount_cents": sub,
        }
    ]
    if disc > 0:
        line_items.append(
            {
                "description": f"Discount Coupon ({promo_code.upper()})" if promo_code else "Promotional Discount",
                "quantity": 1,
                "unit_amount_cents": -disc,
                "amount_cents": -disc,
            }
        )

    paid_at = now_iso if status == "paid" else ""
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO billing_invoices (
                id, invoice_number, tenant_id, customer_name, customer_email,
                plan_tier, checkout_type, payment_method, subtotal_cents,
                discount_cents, total_cents, currency, promo_code, status,
                ach_reference_memo, payment_ref, line_items_json,
                issued_at, paid_at, due_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                inv_id,
                invoice_number,
                tenant_id,
                customer_name.strip() or "Workspace Owner",
                customer_email.strip(),
                clean_tier,
                checkout_type,
                payment_method,
                sub,
                disc,
                total,
                (currency or "USD").upper(),
                (promo_code or "").strip().upper(),
                status,
                ach_memo,
                payment_ref.strip(),
                json.dumps(line_items),
                now_iso,
                paid_at,
                due_iso,
                now_iso,
            ),
        )
        db.execute("SELECT * FROM billing_invoices WHERE id = ? LIMIT 1", (inv_id,))
        row = db.fetchone() or {}
    return _format_invoice_row(row)


def list_tenant_invoices(tenant_id: str, limit: int = 50) -> list[dict[str, Any]]:
    init_billing_ach_invoice_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM billing_invoices WHERE tenant_id = ? ORDER BY issued_at DESC LIMIT ?",
            (tenant_id, max(1, min(limit, 200))),
        )
        rows = db.fetchall() or []
    return [_format_invoice_row(r) for r in rows]


def mark_invoice_paid(tenant_id: str, invoice_id: str, payment_ref: str = "") -> dict[str, Any]:
    init_billing_ach_invoice_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM billing_invoices WHERE id = ? AND tenant_id = ? LIMIT 1",
            (invoice_id, tenant_id),
        )
        row = db.fetchone()
        if not row:
            raise HTTPException(404, f"Invoice not found: {invoice_id}")
        now = _utc_now_iso()
        ref = payment_ref.strip() or str(row.get("payment_ref") or f"ACH-{uuid.uuid4().hex[:8].upper()}")
        db.execute(
            """UPDATE billing_invoices
               SET status = 'paid', paid_at = ?, payment_ref = ?, updated_at = ?
               WHERE id = ? AND tenant_id = ?""",
            (now, ref, now, invoice_id, tenant_id),
        )
        db.execute("SELECT * FROM billing_invoices WHERE id = ? LIMIT 1", (invoice_id,))
        updated = db.fetchone() or {}
    return _format_invoice_row(updated)


def render_invoice_html(invoice_id: str) -> str:
    init_billing_ach_invoice_tables()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM billing_invoices WHERE id = ? LIMIT 1", (invoice_id,))
        row = db.fetchone()
    if not row:
        raise HTTPException(404, f"Invoice not found: {invoice_id}")

    inv = _format_invoice_row(row)
    ach = get_ach_receiving_config(inv["tenant_id"])
    status_upper = inv["status"].replace("_", " ").upper()
    badge_bg = "#10b981" if inv["status"] == "paid" else "#f59e0b"

    def fmt_money(cents: int) -> str:
        sign = "-" if cents < 0 else ""
        return f"{sign}${abs(cents) / 100:,.2f} {html.escape(inv['currency'])}"

    rows_html = ""
    for item in inv["line_items"]:
        desc = html.escape(str(item.get("description") or "Service"))
        qty = int(item.get("quantity") or 1)
        amt = int(item.get("amount_cents") or 0)
        rows_html += (
            f"<tr><td style='padding:12px 8px;border-bottom:1px solid #e2e8f0'>{desc}</td>"
            f"<td style='padding:12px 8px;border-bottom:1px solid #e2e8f0;text-align:center'>{qty}</td>"
            f"<td style='padding:12px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-variant-numeric:tabular-nums'>{fmt_money(amt)}</td></tr>"
        )

    ach_block = ""
    if ach.get("configured"):
        ach_block = f"""
        <div style="margin-top:24px;padding:16px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0">
          <div style="font-size:12px;font-weight:700;text-transform:uppercase;color:#475569;margin-bottom:8px">US ACH Bank Transfer Instructions</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:13px;color:#0f172a">
            <div><strong>Account Holder:</strong> {html.escape(ach['account_holder_name'])}</div>
            <div><strong>Bank Name:</strong> {html.escape(ach['bank_name'])}</div>
            <div><strong>ABA Routing #:</strong> {html.escape(ach['routing_number'])}</div>
            <div><strong>Account #:</strong> {html.escape(ach['account_number_masked'])} ({html.escape(ach['account_type'].title())})</div>
            <div><strong>Required Memo / Ref:</strong> <code style="background:#e2e8f0;padding:2px 6px;border-radius:4px">{html.escape(inv['ach_reference_memo'])}</code></div>
            {f"<div><strong>SWIFT / BIC:</strong> {html.escape(ach['swift_bic'])}</div>" if ach.get('swift_bic') else ""}
          </div>
        </div>
        """

    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Invoice {html.escape(inv['invoice_number'])} — {html.escape(ach['company_name'])}</title>
  <style>
    @media print {{ .no-print {{ display: none !important; }} body {{ background: #fff !important; }} }}
    body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f1f5f9; color: #0f172a; margin: 0; padding: 32px 16px; }}
    .sheet {{ max-width: 760px; margin: 0 auto; background: #fff; border-radius: 14px; padding: 36px; box-shadow: 0 10px 30px rgba(15,23,42,0.08); }}
  </style>
</head>
<body>
  <div class="sheet">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px">
      <div>
        <div style="font-size:22px;font-weight:800;letter-spacing:-0.02em">{html.escape(ach['company_name'])}</div>
        <div style="font-size:13px;color:#64748b;margin-top:4px">{html.escape(ach['billing_email'])}</div>
      </div>
      <div style="text-align:right">
        <div style="display:inline-block;padding:4px 10px;border-radius:999px;background:{badge_bg};color:#fff;font-size:11px;font-weight:700;letter-spacing:0.04em">{html.escape(status_upper)}</div>
        <div style="font-size:18px;font-weight:700;margin-top:8px">{html.escape(inv['invoice_number'])}</div>
        <div style="font-size:12px;color:#64748b">Issued: {html.escape(inv['issued_at'][:10])} · Due: {html.escape(inv['due_at'][:10])}</div>
      </div>
    </div>

    <div style="margin-top:28px;display:flex;justify-content:space-between;font-size:13px">
      <div>
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Billed To</div>
        <div style="font-weight:600;margin-top:4px">{html.escape(inv['customer_name'])}</div>
        {f"<div style='color:#475569'>{html.escape(inv['customer_email'])}</div>" if inv['customer_email'] else ""}
        <div style="color:#64748b">Workspace: {html.escape(inv['tenant_id'])}</div>
      </div>
      <div style="text-align:right">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Payment Method</div>
        <div style="font-weight:600;margin-top:4px">{html.escape(inv['payment_method'].replace('_', ' ').upper())}</div>
        {f"<div style='color:#64748b'>Ref: {html.escape(inv['payment_ref'])}</div>" if inv['payment_ref'] else ""}
      </div>
    </div>

    <table style="width:100%;border-collapse:collapse;margin-top:28px;font-size:14px">
      <thead>
        <tr style="background:#f8fafc;color:#475569;font-size:12px;text-transform:uppercase">
          <th style="padding:10px 8px;text-align:left">Description</th>
          <th style="padding:10px 8px;text-align:center">Qty</th>
          <th style="padding:10px 8px;text-align:right">Amount</th>
        </tr>
      </thead>
      <tbody>{rows_html}</tbody>
    </table>

    <div style="margin-top:18px;display:flex;justify-content:flex-end">
      <div style="width:260px;font-size:14px">
        <div style="display:flex;justify-content:space-between;padding:4px 0;color:#475569"><span>Subtotal</span><span>{fmt_money(inv['subtotal_cents'])}</span></div>
        {f"<div style='display:flex;justify-content:space-between;padding:4px 0;color:#059669'><span>Discount</span><span>-{fmt_money(inv['discount_cents'])}</span></div>" if inv['discount_cents'] > 0 else ""}
        <div style="display:flex;justify-content:space-between;padding:10px 0;margin-top:6px;border-top:2px solid #0f172a;font-weight:800;font-size:16px"><span>Total</span><span>{fmt_money(inv['total_cents'])}</span></div>
      </div>
    </div>

    {ach_block}

    <div class="no-print" style="margin-top:28px;display:flex;justify-content:flex-end;gap:10px">
      <button onclick="window.print()" style="background:#0f172a;color:#fff;border:none;padding:10px 18px;border-radius:8px;font-weight:600;cursor:pointer">Print / Save PDF</button>
    </div>
  </div>
</body>
</html>"""
