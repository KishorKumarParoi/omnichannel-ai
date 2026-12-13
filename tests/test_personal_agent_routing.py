"""
Comprehensive tests for Jarvis Personal Agent & Strict Owner-vs-Customer Routing (#32):
- Multi-tenant owner personal phone registration (/api/mcp/owner-phones)
- Strict separation between verified owner personal phones (-> Jarvis) and customer phones (-> CRM/customer inbox)
- SALON_OWNER_PHONE fallback for default workspace
- Live sales/revenue queries ("How many sales happened today?") isolated per tenant
- Outbound customer WhatsApp updates dispatched from the owner's purchased workspace number
"""

import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

from backend.app import app
from backend.database import DBConnectionContext, book_new_appointment, create_tenant, init_db
from core.personal_agent import (
    classify_whatsapp_sender,
    handle_owner_jarvis_message,
    is_owner_phone_for_tenant,
    resolve_owner_phone_tenant,
    route_inbound_whatsapp_message,
)
from core.shared_memory import clear_shared_memory_cache, query_shared_memory

client = TestClient(app)

FORBIDDEN_VENDORS_RE = re.compile(r"\b(telnyx|vapi|twilio|cartesia|deepgram)\b", re.IGNORECASE)


@pytest.fixture(autouse=True)
def isolated_jarvis_db(tmp_path, monkeypatch):
    db_path = tmp_path / "test_personal_agent.db"
    excel_path = tmp_path / "test_personal_agent.xlsx"
    monkeypatch.setenv("SALON_DB_PATH", str(db_path))
    monkeypatch.setenv("SALON_EXCEL_PATH", str(excel_path))
    monkeypatch.setenv("TESTING", "true")
    monkeypatch.setenv("SALON_OWNER_PHONE", "+16175550199")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("NEON_DATABASE_URL", raising=False)
    monkeypatch.delenv("POSTGRES_URL", raising=False)
    monkeypatch.delenv("OMNI_CLERK_ISSUER", raising=False)
    clear_shared_memory_cache()
    init_db()
    yield
    clear_shared_memory_cache()


def test_owner_phone_registration_and_strict_customer_separation():
    create_tenant(
        tenant_id="tenant_spa",
        name="Serenity MedSpa",
        phone="+16178001111",
        address="10 Newbury St",
        services=[("Hydrafacial", 60, 200)],
        stylists=["Chloe"],
    )
    create_tenant(
        tenant_id="tenant_law",
        name="Beacon Legal Group",
        phone="+16178002222",
        address="20 State St",
        services=[("Case Consultation", 60, 350)],
        stylists=["Partner Dana"],
    )

    # Register owner personal WhatsApp numbers for each tenant
    r_spa = client.post(
        "/api/mcp/owner-phones",
        headers={"X-Workspace-ID": "tenant_spa"},
        json={
            "owner_phone_e164": "+1 (617) 555-7001",
            "owner_name": "Elena Owner",
            "personal_agent_provider": "claude",
        },
    )
    assert r_spa.status_code == 201
    spa_phone_id = r_spa.json()["owner_phone"]["id"]

    r_law = client.post(
        "/api/mcp/owner-phones",
        headers={"X-Workspace-ID": "tenant_law"},
        json={
            "owner_phone_e164": "+16175557002",
            "owner_name": "Dana Managing Partner",
            "personal_agent_provider": "codex",
        },
    )
    assert r_law.status_code == 201

    listed = client.get("/api/mcp/owner-phones", headers={"X-Workspace-ID": "tenant_spa"})
    assert listed.status_code == 200
    assert listed.json()["count"] == 1
    assert listed.json()["owner_phones"][0]["owner_phone_e164"] == "+16175557001"

    # 1. Exact tenant routing for registered owner phones (including whatsapp: prefix)
    assert resolve_owner_phone_tenant("+16175557001") == "tenant_spa"
    assert resolve_owner_phone_tenant("whatsapp:+16175557001") == "tenant_spa"
    assert resolve_owner_phone_tenant("+16175557002") == "tenant_law"

    # 2. Cross-tenant owner isolation
    assert is_owner_phone_for_tenant("+16175557001", "tenant_spa") is True
    assert is_owner_phone_for_tenant("+16175557001", "tenant_law") is False

    # 3. SALON_OWNER_PHONE fallback for default tenant
    assert resolve_owner_phone_tenant("+16175550199") == "default"
    assert is_owner_phone_for_tenant("+16175550199", "salon") is True
    assert is_owner_phone_for_tenant("+16175550199", "tenant_law") is False

    # 4. Customer phone number NEVER resolves as owner and NEVER triggers Jarvis ops
    customer_phone = "+16175559876"
    assert resolve_owner_phone_tenant(customer_phone) is None
    assert is_owner_phone_for_tenant(customer_phone) is False
    assert is_owner_phone_for_tenant(customer_phone, "tenant_spa") is False

    classification = classify_whatsapp_sender(customer_phone, tenant_id="tenant_spa")
    assert classification["is_owner"] is False
    assert classification["sender_role"] == "customer"
    assert classification["route_to"] == "customer_agent_and_crm"
    assert route_inbound_whatsapp_message(customer_phone, "How many sales happened today?") is None

    # Delete owner phone -> immediately stops resolving as owner
    del_res = client.delete(
        f"/api/mcp/owner-phones/{spa_phone_id}",
        headers={"X-Workspace-ID": "tenant_spa"},
    )
    assert del_res.status_code == 200
    assert resolve_owner_phone_tenant("+16175557001") is None


def test_jarvis_sales_today_shared_memory_and_purchased_number_outbound():
    today_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    create_tenant(
        tenant_id="tenant_boutique",
        name="Velvet Glow Spa",
        phone="+16175550000",
        address="88 Commonwealth Ave",
        services=[("Deluxe Facial", 60, 180), ("Deep Tissue Massage", 60, 150)],
        stylists=["Sofia"],
    )
    create_tenant(
        tenant_id="tenant_rival",
        name="Rival Clinic",
        phone="+16175559990",
        address="99 Boylston St",
        services=[("Consultation", 30, 500)],
        stylists=["Mark"],
    )

    # Assign a dedicated purchased workspace number for tenant_boutique
    with DBConnectionContext() as db:
        db.execute(
            """
            INSERT INTO workspace_telnyx_numbers (
                id, tenant_id, phone_number, telnyx_number_id, country, area_code, monthly_cost_usd, status, created_at
            ) VALUES ('num_velvet_1', 'tenant_boutique', '+16179998877', 'pn_1', 'US', '617', 2.0, 'active', ?)
            """,
            (f"{today_iso}T08:00:00Z",),
        )

    # Seed 2 confirmed bookings today for tenant_boutique ($180 + $150 = $330)
    book_new_appointment(
        caller_name="Maya Lin",
        caller_phone="+16175551212",
        service_name="Deluxe Facial",
        appointment_datetime=f"{today_iso}T10:30:00",
        stylist_name="Sofia",
        tenant_id="tenant_boutique",
    )
    book_new_appointment(
        caller_name="Ethan Shaw",
        caller_phone="+16175551313",
        service_name="Deep Tissue Massage",
        appointment_datetime=f"{today_iso}T14:00:00",
        stylist_name="Sofia",
        tenant_id="tenant_boutique",
    )

    # Seed booking on rival tenant to ensure zero cross-tenant bleed
    book_new_appointment(
        caller_name="Rival VIP",
        caller_phone="+16175551414",
        service_name="Consultation",
        appointment_datetime=f"{today_iso}T15:00:00",
        stylist_name="Mark",
        tenant_id="tenant_rival",
    )

    # 1. Owner asks Jarvis on WhatsApp: "How many sales happened today?"
    sales_reply = handle_owner_jarvis_message(
        tenant_id="tenant_boutique",
        from_phone="+16175557001",
        text="How many sales happened today?",
    )
    assert sales_reply["handled"] is True
    assert sales_reply["intent"] == "sales_and_bookings"
    assert sales_reply["data"]["sales"]["sales_count"] == 2
    assert sales_reply["data"]["sales"]["total_sales_usd"] == 330.0
    assert "2 total sales" in sales_reply["reply"]
    assert "$330.00" in sales_reply["reply"]
    assert FORBIDDEN_VENDORS_RE.search(json.dumps(sales_reply)) is None

    # Also test via HTTP endpoint POST /api/mcp/jarvis/query
    api_jarvis = client.post(
        "/api/mcp/jarvis/query",
        headers={"X-Workspace-ID": "tenant_boutique"},
        json={"query": "How many sales happened today?"},
    )
    assert api_jarvis.status_code == 200
    assert api_jarvis.json()["data"]["sales"]["sales_count"] == 2

    # 2. Owner teaches Jarvis a new workspace policy -> immediately synced to shared memory
    teach_reply = handle_owner_jarvis_message(
        tenant_id="tenant_boutique",
        from_phone="+16175557001",
        text="Remember that Sunday bridal bookings require a 30% deposit.",
    )
    assert teach_reply["intent"] == "write_shared_memory"
    recalled = query_shared_memory("tenant_boutique", query="bridal bookings deposit")
    assert any("30% deposit" in e["content"] for e in recalled["entries"])

    # 3. Owner instructs Jarvis to message a customer -> sent from purchased number (+16179998877)
    msg_reply = handle_owner_jarvis_message(
        tenant_id="tenant_boutique",
        from_phone="+16175557001",
        text="Send message to +16175551212: Hi Maya, Sofia is ready for your Deluxe Facial!",
    )
    assert msg_reply["intent"] == "send_customer_message"
    assert msg_reply["outbound_sent"]["from_number"] == "+16179998877"
    assert msg_reply["outbound_sent"]["to_phone"] == "+16175551212"
    assert "+16179998877" in msg_reply["reply"]
    assert FORBIDDEN_VENDORS_RE.search(json.dumps(msg_reply)) is None
