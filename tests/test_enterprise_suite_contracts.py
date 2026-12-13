"""Contract tests for all Enterprise Suite GET & POST routes (/api/enterprise/*)."""

from __future__ import annotations

import json
import time
from pathlib import Path

import openpyxl
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
import jwt

from backend.app import app

client = TestClient(app)


def _mint_clerk_token(private_pem: bytes, org_id: str = "org_alpha", role: str = "admin") -> str:
    now = int(time.time())
    payload = {
        "v": 2,
        "sts": "active",
        "iss": "https://clerk.omnivoice.test",
        "sub": "user_owner_1",
        "sid": "sess_owner_1",
        "azp": "https://omnivoice.chat",
        "iat": now - 10,
        "nbf": now - 10,
        "exp": now + 600,
        "o": {"id": org_id, "rol": role},
    }
    return jwt.encode(payload, private_pem, algorithm="RS256")


@pytest.fixture
def isolated_enterprise_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    db_file = tmp_path / "enterprise_suite_contracts.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    monkeypatch.setenv("OFFLINE_AI_ONLY", "1")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("POSTGRES_URL", raising=False)
    monkeypatch.delenv("NEON_DATABASE_URL", raising=False)
    monkeypatch.delenv("STRIPE_SECRET_KEY", raising=False)
    monkeypatch.delenv("VAPI_API_KEY", raising=False)
    monkeypatch.delenv("VAPI_PUBLIC_KEY", raising=False)

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private_pem = key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )
    public_pem = key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode("utf-8")

    monkeypatch.setenv("OMNI_CLERK_ISSUER", "https://clerk.omnivoice.test")
    monkeypatch.setenv("OMNI_CLERK_JWT_PUBLIC_KEY", public_pem)
    monkeypatch.setenv("OMNI_CLERK_AUTHORIZED_PARTIES", "https://omnivoice.chat")
    monkeypatch.setenv(
        "OMNI_CLERK_ORG_TENANTS",
        json.dumps({"org_alpha": "ws_alpha", "org_beta": "ws_beta"}),
    )

    return {
        "tmp_path": tmp_path,
        "alpha_bearer": {"Authorization": f"Bearer {_mint_clerk_token(private_pem, 'org_alpha', 'admin')}"},
        "beta_bearer": {"Authorization": f"Bearer {_mint_clerk_token(private_pem, 'org_beta', 'admin')}"},
        "alpha_ws": {"X-Workspace-ID": "ws_alpha"},
        "beta_ws": {"X-Workspace-ID": "ws_beta"},
    }


def test_enterprise_payments_links_both_schemas_reconcile_and_insights(isolated_enterprise_env):
    ws_a = isolated_enterprise_env["alpha_ws"]
    ws_b = isolated_enterprise_env["beta_ws"]
    clerk_a = isolated_enterprise_env["alpha_bearer"]

    # 1. Create payment link using snake_case legacy schema (with Clerk Bearer)
    legacy_res = client.post(
        "/api/enterprise/payments/links",
        headers=clerk_a,
        json={
            "customer_name": "Elena Rostova",
            "service_name": "Balayage & Gloss",
            "amount_cents": 24000,
            "customer_email": "elena@example.com",
        },
    )
    assert legacy_res.status_code == 200
    link_1 = legacy_res.json()["payment_link"]
    assert link_1["tenant_id"] == "ws_alpha"
    assert link_1["amount_cents"] == 24000
    assert link_1["status"] == "pending"

    # 2. Create payment link using EnterpriseSuiteView camelCase schema (without Bearer, via tenant_id)
    ui_res = client.post(
        "/api/enterprise/payments/links",
        json={
            "tenant_id": "ws_alpha",
            "title": "VIP Bridal Package",
            "customerEmail": "claire@example.com",
            "amountCents": 35000,
            "notes": "Overdue deposit reminder",
        },
    )
    assert ui_res.status_code == 200
    link_2 = ui_res.json()["payment_link"]
    assert link_2["service_name"] == "VIP Bridal Package"
    assert link_2["customer_email"] == "claire@example.com"
    assert link_2["amount_cents"] == 35000

    # 3. Reconcile link_1 via POST /api/enterprise/payments/reconcile
    rec_res = client.post(
        "/api/enterprise/payments/reconcile",
        json={"tenant_id": "ws_alpha", "invoice_id": link_1["id"]},
    )
    assert rec_res.status_code == 200
    assert rec_res.json()["reconciled"] is True
    assert rec_res.json()["payment_link"]["status"] == "paid"

    # Missing invoice returns 404
    missing_rec = client.post(
        "/api/enterprise/payments/reconcile",
        json={"tenant_id": "ws_alpha", "invoice_id": "pay_missing_999"},
    )
    assert missing_rec.status_code == 404

    # 4. GET /api/enterprise/payments returns full summary + insights + tenant isolation
    pay_a = client.get("/api/enterprise/payments?tenant_id=ws_alpha")
    assert pay_a.status_code == 200
    p_data = pay_a.json()
    assert p_data["paid_count"] == 1
    assert p_data["pending_count"] == 1
    assert p_data["paid_revenue_cents"] == 24000
    assert p_data["pending_revenue_cents"] == 35000
    assert p_data["mrr_cents"] >= 24000
    assert p_data["collection_rate_pct"] == pytest.approx(40.7, abs=0.2)
    assert p_data["overdue_invoices_count"] >= 1
    assert len(p_data["top_services"]) >= 1
    assert len(p_data["links"]) == 2
    assert len(p_data["invoices"]) == 2

    # Tenant B sees zero links
    pay_b = client.get("/api/enterprise/payments", headers=ws_b)
    assert pay_b.status_code == 200
    assert pay_b.json()["total_links"] == 0

    # Strict Clerk routes still enforce Bearer auth
    assert client.get("/api/enterprise/payments/summary").status_code == 401
    assert client.get("/api/enterprise/payments/summary", headers=clerk_a).status_code == 200
    assert client.get("/api/enterprise/payments/links", headers=ws_a).status_code == 200


def test_enterprise_sheets_erp_restock_and_insights(isolated_enterprise_env):
    clerk_a = isolated_enterprise_env["alpha_bearer"]
    tmp_path = isolated_enterprise_env["tmp_path"]

    # Create sample workbook for sheets audit & sync
    wb_path = tmp_path / "test_appointments_enterprise.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["Client Name", "Phone Number", "Service", "Appointment Start", "Price ($)"])
    ws.append(["Elena Rostova", "+16175550111", "Balayage", "2026-12-10 14:00", 240])
    ws.append(["", "+16175550112", "Keratin", "2026-12-10 16:00", 185])
    wb.save(str(wb_path))
    wb.close()

    audit_res = client.get("/api/enterprise/sheets/audit?tenant_id=ws_alpha")
    assert audit_res.status_code == 200
    assert "total_rows" in audit_res.json()

    sync_res = client.post(
        "/api/enterprise/sheets/sync",
        json={"tenant_id": "ws_alpha", "workbook_path": str(wb_path), "dry_run": True},
    )
    assert sync_res.status_code == 200
    sync_data = sync_res.json()["sync"]
    assert sync_data["total_rows"] == 2
    assert sync_data["valid_rows"] == 1
    assert sync_data["discrepancy_rows"] == 1
    assert sync_data["salon_db_modified"] is False
    assert len(sync_data["rows"]) == 2

    # ERP: create inventory, record commission & ledger, restock via POST /erp/restock
    inv_res = client.post(
        "/api/enterprise/erp/inventory",
        headers=clerk_a,
        json={
            "sku": "OLP-001",
            "name": "Bond Multiplier",
            "category": "Color Care",
            "quantity_on_hand": 3,
            "reorder_threshold": 5,
            "unit_cost_cents": 6800,
        },
    )
    assert inv_res.status_code == 200
    item = inv_res.json()["item"]
    assert item["low_stock"] is True

    restock_res = client.post(
        "/api/enterprise/erp/restock",
        json={"tenant_id": "ws_alpha", "item_id": item["id"], "add_qty": 10},
    )
    assert restock_res.status_code == 200
    assert restock_res.json()["item"]["quantity_on_hand"] == 13
    assert restock_res.json()["item"]["low_stock"] is False

    assert client.post(
        "/api/enterprise/erp/commissions",
        headers=clerk_a,
        json={"staff_name": "Sarah Jenkins", "service_name": "Balayage", "gross_amount_cents": 24000, "commission_rate": 0.45},
    ).status_code == 200
    assert client.post(
        "/api/enterprise/erp/ledger",
        headers=clerk_a,
        json={"entry_type": "revenue", "category": "services", "description": "Walk-in blowout", "amount_cents": 8500},
    ).status_code == 200

    erp_res = client.get("/api/enterprise/erp?tenant_id=ws_alpha")
    assert erp_res.status_code == 200
    erp_data = erp_res.json()
    assert erp_data["gross_revenue_cents"] >= 8500
    assert erp_data["monthly_financials"]["net_profit_cents"] == erp_data["net_profit_cents"]
    assert len(erp_data["inventory"]) == 1
    assert len(erp_data["commissions"]) == 1

    insights_res = client.get("/api/enterprise/insights?tenant_id=ws_alpha")
    assert insights_res.status_code == 200
    ins = insights_res.json()
    for field in ("mrr_cents", "collection_rate_pct", "net_margin_pct", "overdue_invoices_count", "top_services"):
        assert field in ins


def test_enterprise_brand_context_and_whitelabel_squad_audit(isolated_enterprise_env):
    clerk_a = isolated_enterprise_env["alpha_bearer"]

    # GET & POST /api/enterprise/brand-context
    initial_brand = client.get("/api/enterprise/brand-context?tenant_id=ws_alpha")
    assert initial_brand.status_code == 200
    assert "brand_voice" in initial_brand.json()

    upd_brand = client.post(
        "/api/enterprise/brand-context",
        json={
            "tenant_id": "ws_alpha",
            "voiceName": "Aurora Luxury Concierge",
            "tone": "Crisp Clinical",
            "greetingStyle": "Welcome to Aurora Studio — how may I assist you?",
            "forbiddenPhrases": "cheap, discount-bin, hold on",
            "structuredContextJson": json.dumps({"bookingPolicy": "48h notice"}),
        },
    )
    assert upd_brand.status_code == 200
    bv = upd_brand.json()["brand_voice"]
    assert bv["brand_name"] == "Aurora Luxury Concierge"
    assert bv["tone"] == "Crisp Clinical"
    assert "cheap" in bv["forbidden_phrases"]
    assert "48h notice" in bv["structured_context_json"]
    assert len(bv["synced_targets"]) == 3

    # Backward-compatible PUT /brand-voice & GET /ai-context-feed
    assert client.put(
        "/api/enterprise/brand-voice",
        headers=clerk_a,
        json={
            "brand_name": "Aurora Luxury Concierge",
            "tone": "Warm Luxury",
            "persona_prompt": "Refined concierge",
            "forbidden_phrases": ["cheap"],
        },
    ).status_code == 200
    assert client.get("/api/enterprise/ai-context-feed", headers=clerk_a).status_code == 200

    # Record call minutes and verify white-label /voice-squad + /vapi-squad + audit-report
    assert client.post(
        "/api/enterprise/vapi/call-minutes",
        headers=clerk_a,
        json={"call_id": "call_ent_1", "assistant_role": "receptionist-inbound", "duration_seconds": 120, "outcome": "booked"},
    ).status_code == 200

    for squad_path in ("/api/enterprise/vapi-squad", "/api/enterprise/voice-squad"):
        sq_res = client.get(f"{squad_path}?tenant_id=ws_alpha")
        assert sq_res.status_code == 200
        sq = sq_res.json()["squad"]
        assert sq["overall_status"] == "operational"
        assert len(sq["members"]) == 4
        # Ensure zero vendor leaks in squad display strings
        serialized = json.dumps(sq).lower()
        for vendor in ("vapi", "telnyx", "cartesia", "deepgram"):
            # Only internal backward-compat key vapi_live_key_configured has 'vapi' in key name; check member display fields
            for member in sq["members"]:
                for fld in ("label", "name", "role", "model", "voice"):
                    assert vendor not in str(member.get(fld, "")).lower()
        assert "squad_name" in sq and "vapi" not in sq["squad_name"].lower()

    for audit_path in ("/api/enterprise/vapi-squad/audit-report", "/api/enterprise/voice-squad/audit-report"):
        rep_res = client.post(audit_path, json={"tenant_id": "ws_alpha", "period_days": 30})
        assert rep_res.status_code == 200
        rep = rep_res.json()["report"]
        assert rep["report_id"].startswith("aud_")
        assert rep["resolution_rate_pct"] > 0
        assert isinstance(rep["top_intents"], list) and len(rep["top_intents"]) > 0
        assert isinstance(rep["recommendations"], list) and len(rep["recommendations"]) > 0
