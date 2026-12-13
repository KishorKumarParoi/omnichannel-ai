"""
Comprehensive tests for Owner Website Subdomain Host Routing & Public Customer-Site APIs (#26, #27, #30, #31):
- `<slug>.omnivoice.chat` Host / X-Forwarded-Host resolution serving published owner sites
- Reserved subdomains (`www`, `api`, `app`, `pay`) bypass tenant subdomain routing cleanly
- Path-based `/sites/{slug}` remains backward-compatible
- `GET/POST /api/public/sites/{slug}/visitor-context` personalized returning customer & Clerk recall
- `POST /api/public/sites/{slug}/track` website interaction & "Call Me" callback tracking into CRM + shared memory
- `POST /api/public/sites/{slug}/checkout` advance-booking deposit checkout linked to owner payout ledger
"""

import json
import re
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

from backend.app import app
from backend.database import (
    DBConnectionContext,
    book_new_appointment,
    create_tenant,
    init_db,
    save_customer_profile,
)
from core.mcp_tools import manage_website_config, search_crm_customers
from core.shared_memory import clear_shared_memory_cache, query_shared_memory

client = TestClient(app)

FORBIDDEN_VENDORS_RE = re.compile(r"\b(telnyx|vapi|twilio|cartesia|deepgram)\b", re.IGNORECASE)


@pytest.fixture(autouse=True)
def isolated_subdomain_db(tmp_path, monkeypatch):
    db_path = tmp_path / "test_subdomain_sites.db"
    excel_path = tmp_path / "test_subdomain_sites.xlsx"
    monkeypatch.setenv("SALON_DB_PATH", str(db_path))
    monkeypatch.setenv("SALON_EXCEL_PATH", str(excel_path))
    monkeypatch.setenv("TESTING", "true")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("NEON_DATABASE_URL", raising=False)
    monkeypatch.delenv("POSTGRES_URL", raising=False)
    monkeypatch.delenv("OMNI_CLERK_ISSUER", raising=False)
    clear_shared_memory_cache()
    init_db()
    yield
    clear_shared_memory_cache()


def test_host_header_subdomain_routing_and_reserved_subdomains():
    create_tenant(
        tenant_id="tenant_emerald",
        name="Emerald Smile Dental",
        phone="+16175556001",
        address="400 Boylston St",
        services=[("Invisalign Scan", 45, 150)],
        stylists=["Dr. Patel"],
    )
    create_tenant(
        tenant_id="tenant_velvet",
        name="Velvet Barber Club",
        phone="+16175556002",
        address="120 Newbury St",
        services=[("Executive Fade", 45, 65)],
        stylists=["Marco"],
    )

    manage_website_config(
        tenant_id="tenant_emerald",
        action="publish",
        business_name="Emerald Smile Dental",
        hero_headline="Precision Cosmetic Dentistry in Boston",
        slug="emerald-smile",
        services=[{"name": "Invisalign Scan", "price": "$150"}],
    )
    manage_website_config(
        tenant_id="tenant_velvet",
        action="publish",
        business_name="Velvet Barber Club",
        hero_headline="Classic Tailored Grooming",
        slug="velvet-barber",
        services=[{"name": "Executive Fade", "price": "$65"}],
    )

    # 1. Host header <slug>.omnivoice.chat serves owner's published site at /
    r_emerald = client.get("/", headers={"Host": "emerald-smile.omnivoice.chat"})
    assert r_emerald.status_code == 200
    assert "Precision Cosmetic Dentistry in Boston" in r_emerald.text
    assert r_emerald.headers.get("x-omnivoice-site-slug") == "emerald-smile"
    assert r_emerald.headers.get("x-omnivoice-tenant") == "tenant_emerald"
    assert FORBIDDEN_VENDORS_RE.search(r_emerald.text) is None

    # 2. X-Forwarded-Host with port serves second tenant's site cleanly with zero bleed
    r_velvet = client.get("/", headers={"X-Forwarded-Host": "velvet-barber.omnivoice.chat:443"})
    assert r_velvet.status_code == 200
    assert "Classic Tailored Grooming" in r_velvet.text
    assert "Precision Cosmetic Dentistry" not in r_velvet.text
    assert r_velvet.headers.get("x-omnivoice-tenant") == "tenant_velvet"

    # 3. Unknown subdomain returns 404
    r_missing = client.get("/", headers={"Host": "unknown-ghost-biz.omnivoice.chat"})
    assert r_missing.status_code == 404

    # 4. Reserved platform subdomains (www, api, app, pay) do NOT hijack / into a 404
    for reserved in ("www.omnivoice.chat", "api.omnivoice.chat", "app.omnivoice.chat", "pay.omnivoice.chat"):
        r_res = client.get("/", headers={"Host": reserved})
        assert r_res.status_code == 200
        assert r_res.headers.get("x-omnivoice-site-slug") is None

    # 5. Path-based /sites/{slug} remains intact
    r_path = client.get("/sites/emerald-smile")
    assert r_path.status_code == 200
    assert "Precision Cosmetic Dentistry in Boston" in r_path.text


def test_public_owner_site_visitor_context_tracking_and_advance_checkout():
    create_tenant(
        tenant_id="tenant_lotus",
        name="Lotus MedSpa",
        phone="+16175558200",
        address="300 Dartmouth St",
        services=[("Collagen Renewal", 60, 240)],
        stylists=["Aria"],
    )
    manage_website_config(
        tenant_id="tenant_lotus",
        action="publish",
        business_name="Lotus MedSpa",
        tagline="Luxury Regenerative Aesthetics",
        slug="lotus-medspa",
        services=[{"name": "Collagen Renewal", "price": "$240"}],
    )

    save_customer_profile(
        email="hannah@client.example",
        phone="+16175553434",
        full_name="Hannah Abbott",
        tenant_id="tenant_lotus",
    )
    book_new_appointment(
        caller_name="Hannah Abbott",
        caller_phone="+16175553434",
        service_name="Collagen Renewal",
        appointment_datetime="2026-12-08T15:00:00",
        stylist_name="Aria",
        tenant_id="tenant_lotus",
        caller_email="hannah@client.example",
    )

    # 1. GET /api/public/sites/{slug}/visitor-context recalls returning customer & booking history
    ctx_res = client.get(
        "/api/public/sites/lotus-medspa/visitor-context",
        params={"email": "hannah@client.example"},
    )
    assert ctx_res.status_code == 200
    ctx_body = ctx_res.json()
    assert ctx_body["tenant_id"] == "tenant_lotus"
    assert ctx_body["visitor"]["known_customer"] is True
    assert ctx_body["visitor"]["verified_name"] == "Hannah Abbott"
    assert ctx_body["visitor"]["past_bookings"][0]["service_name"] == "Collagen Renewal"
    assert "Hannah Abbott" in ctx_body["personalized_greeting"]
    assert "Collagen Renewal" in ctx_body["personalized_greeting"]
    assert ctx_body["latency_ms"] < 500.0
    assert FORBIDDEN_VENDORS_RE.search(json.dumps(ctx_body)) is None

    # Unknown site returns 404
    assert client.get("/api/public/sites/no-such-site/visitor-context").status_code == 404

    # 2. POST /api/public/sites/{slug}/track logs "Call Me" request into shared memory & CRM
    track_res = client.post(
        "/api/public/sites/lotus-medspa/track",
        json={
            "event_type": "call_me_requested",
            "visitor_name": "Marcus Sterling",
            "visitor_phone": "+16175554949",
            "visitor_email": "marcus@client.example",
            "page_url": "https://lotus-medspa.omnivoice.chat/#services",
            "request_callback": True,
        },
    )
    assert track_res.status_code == 200
    track_data = track_res.json()
    assert track_data["status"] == "tracked"
    assert track_data["callback_queued"] is True

    crm = search_crm_customers("tenant_lotus", query="Marcus Sterling")
    assert crm["count"] == 1
    assert "Potential" in crm["customers"][0]["tags"]

    mem = query_shared_memory("tenant_lotus", query="call_me_requested")
    assert len(mem["entries"]) >= 1

    # 3. POST /api/public/sites/{slug}/checkout creates advance-booking deposit checkout in owner payout ledger
    chk_res = client.post(
        "/api/public/sites/lotus-medspa/checkout",
        json={
            "service_name": "Collagen Renewal Deposit",
            "amount_cents": 6000,
            "customer_name": "Hannah Abbott",
            "customer_email": "hannah@client.example",
            "customer_phone": "+16175553434",
            "appointment_datetime": "2026-12-20T13:00:00",
        },
    )
    assert chk_res.status_code == 200
    chk = chk_res.json()
    assert chk["status"] == "success"
    assert chk["tenant_id"] == "tenant_lotus"
    assert chk["amount_cents"] == 6000
    assert chk["owner_payout_cents"] == 6000 - chk["platform_fee_cents"] - chk["processing_fee_cents"]
    assert chk["checkout_url"].startswith("https://pay.omnivoice.chat/checkout/")
    assert FORBIDDEN_VENDORS_RE.search(json.dumps(chk)) is None

    with DBConnectionContext() as db:
        db.execute(
            "SELECT tenant_id, customer_name, service_name, amount_cents, status FROM enterprise_payment_links WHERE id = ?",
            (chk["checkout_id"],),
        )
        ledger_row = db.fetchone()
    assert ledger_row is not None
    assert ledger_row["tenant_id"] == "tenant_lotus"
    assert ledger_row["amount_cents"] == 6000

    # Reject deposit under $1.00
    bad_chk = client.post(
        "/api/public/sites/lotus-medspa/checkout",
        json={"service_name": "Tiny Deposit", "amount_cents": 25},
    )
    assert bad_chk.status_code == 400
