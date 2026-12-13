"""Tests for Workspace Provisioning APIs: Website, Payment Methods, Namecheap, Telnyx, and Vapi Squads."""

from __future__ import annotations

import sqlite3
import sys
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.app import app  # noqa: E402

client = TestClient(app)


@pytest.fixture
def isolated_provisioning_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    db_file = tmp_path / "test_provisioning.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("NEON_DATABASE_URL", raising=False)
    monkeypatch.delenv("POSTGRES_URL", raising=False)
    monkeypatch.delenv("NAMECHEAP_API_USER", raising=False)
    monkeypatch.delenv("NAMECHEAP_API_KEY", raising=False)
    monkeypatch.delenv("TELNYX_API_KEY", raising=False)
    monkeypatch.delenv("VAPI_API_KEY", raising=False)
    return db_file


def test_website_builder_and_public_site_render(isolated_provisioning_db: Path):
    headers = {"X-Workspace-ID": "ws_alpha"}
    res = client.post(
        "/api/provisioning/website",
        headers=headers,
        json={
            "business_name": "Aurora MedSpa",
            "tagline": "Precision aesthetics & 24/7 AI concierge",
            "hero_headline": "Glow Without Waiting",
            "services": [{"name": "Hydrafacial", "price": "$180"}],
            "primary_color": "#0ea5e9",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["published_url"] == "/sites/aurora-medspa"
    assert body["website"]["business_name"] == "Aurora MedSpa"
    assert body["website"]["services"] == [{"name": "Hydrafacial", "price": "$180"}]

    get_res = client.get("/api/provisioning/website", headers=headers)
    assert get_res.status_code == 200
    assert get_res.json()["website"]["slug"] == "aurora-medspa"

    pub_res = client.get("/sites/aurora-medspa")
    assert pub_res.status_code == 200
    assert "Glow Without Waiting" in pub_res.text
    assert "Hydrafacial" in pub_res.text

    missing_res = client.get("/sites/nonexistent-slug-xyz")
    assert missing_res.status_code == 404


def test_payment_methods_masked_only_and_sandbox_domain_telnyx_squad(isolated_provisioning_db: Path):
    headers = {"X-Workspace-ID": "ws_sandbox"}

    # 1. Payment method (masked only)
    pm_res = client.post(
        "/api/provisioning/payment-methods",
        headers=headers,
        json={
            "brand": "visa",
            "last4": "4242",
            "exp_month": 11,
            "exp_year": 2028,
            "billing_email": "owner@auroramedspa.com",
            "cardholder_name": "Aria Vance",
        },
    )
    assert pm_res.status_code == 200
    pm = pm_res.json()["payment_method"]
    assert pm["last4"] == "4242"
    assert pm["brand"] == "visa"
    assert pm["is_default"] is True

    # Confirm schema never contains raw PAN or CVV columns
    conn = sqlite3.connect(str(isolated_provisioning_db))
    cols = {row[1] for row in conn.execute("PRAGMA table_info(workspace_payment_methods)").fetchall()}
    conn.close()
    assert "card_number" not in cols
    assert "cvv" not in cols
    assert "pan" not in cols

    # 2. Domain search & purchase (sandbox)
    dom_search = client.get("/api/provisioning/domains/search?query=auroramedspa", headers=headers)
    assert dom_search.status_code == 200
    assert dom_search.json()["mode"] == "sandbox"
    assert any(r["domain_name"] == "auroramedspa.com" for r in dom_search.json()["results"])

    bad_purchase = client.post(
        "/api/provisioning/domains/purchase",
        headers=headers,
        json={"domain_name": "auroramedspa.com", "payment_method_id": "pm_missing"},
    )
    assert bad_purchase.status_code == 404

    dom_buy = client.post(
        "/api/provisioning/domains/purchase",
        headers=headers,
        json={
            "domain_name": "auroramedspa.com",
            "payment_method_id": pm["id"],
            "price_usd": 12.98,
        },
    )
    assert dom_buy.status_code == 200
    assert dom_buy.json()["mode"] == "sandbox"
    assert dom_buy.json()["order"]["status"] == "sandbox_ordered"

    # 3. Telnyx search & purchase (sandbox)
    tnx_search = client.get("/api/provisioning/telnyx/search?country=US&area_code=415&limit=3", headers=headers)
    assert tnx_search.status_code == 200
    assert tnx_search.json()["mode"] == "sandbox"
    picked_number = tnx_search.json()["numbers"][0]["phone_number"]

    tnx_buy = client.post(
        "/api/provisioning/telnyx/purchase",
        headers=headers,
        json={"phone_number": picked_number, "country": "US", "area_code": "415"},
    )
    assert tnx_buy.status_code == 200
    assert tnx_buy.json()["mode"] == "sandbox"
    assert tnx_buy.json()["number"]["phone_number"] == picked_number

    # 4. Vapi Squad assemble (sandbox)
    sq_res = client.post(
        "/api/provisioning/squads/assemble",
        headers=headers,
        json={
            "squad_name": "Aurora Front Desk Squad",
            "agent_count": 2,
            "telnyx_number": picked_number,
            "website_url": "/sites/aurora-medspa",
            "agents": [
                {"name": "Luna Reception", "agent_type": "receptionist", "instructions": "Greet callers warmly.", "voice": "alloy"},
                {"name": "Nova Booking", "agent_type": "booking", "instructions": "Schedule appointments.", "voice": "nova"},
            ],
        },
    )
    assert sq_res.status_code == 200
    sq_body = sq_res.json()
    assert sq_body["mode"] == "sandbox"
    assert sq_body["squad"]["agent_count"] == 2
    assert len(sq_body["squad"]["vapi_member_ids"]) == 2
    assert sq_body["squad"]["telnyx_number"] == picked_number

    # 5. Combined state & tenant isolation
    state = client.get("/api/provisioning/state", headers=headers).json()
    assert len(state["payment_methods"]) == 1
    assert len(state["domains"]) == 1
    assert len(state["telnyx_numbers"]) == 1
    assert len(state["voice_squads"]) == 1

    other_state = client.get("/api/provisioning/state", headers={"X-Workspace-ID": "ws_other"}).json()
    assert other_state["website"] is None
    assert other_state["payment_methods"] == []
    assert other_state["domains"] == []
    assert other_state["telnyx_numbers"] == []
    assert other_state["voice_squads"] == []


def test_live_mocked_namecheap_telnyx_and_vapi_squad_assembly(
    isolated_provisioning_db: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("NAMECHEAP_API_USER", "nc_user")
    monkeypatch.setenv("NAMECHEAP_API_KEY", "nc_secret")
    monkeypatch.setenv("TELNYX_API_KEY", "tnx_secret")
    monkeypatch.setenv("VAPI_API_KEY", "vapi_secret")

    recorded_calls: list[tuple[str, str]] = []

    class MockAsyncClient:
        def __init__(self, *args: Any, **kwargs: Any):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def get(self, url: str, params: dict[str, Any] | None = None, headers: dict[str, Any] | None = None):
            recorded_calls.append(("GET", url))
            if "namecheap.com" in url:
                xml = (
                    '<?xml version="1.0" encoding="utf-8"?>'
                    '<ApiResponse Status="OK">'
                    '<CommandResponse Type="namecheap.domains.check">'
                    '<DomainCheckResult Domain="auroralive.com" Available="true" IsPremiumName="false"/>'
                    "</CommandResponse></ApiResponse>"
                )
                return httpx.Response(200, text=xml)
            if "api.telnyx.com" in url:
                return httpx.Response(
                    200,
                    json={
                        "data": [
                            {
                                "phone_number": "+14155550999",
                                "cost_information": {"monthly_cost": "1.00"},
                                "features": [{"name": "voice"}, {"name": "sms"}],
                            }
                        ]
                    },
                )
            raise AssertionError(f"Unexpected GET {url}")

        async def post(
            self,
            url: str,
            data: dict[str, Any] | None = None,
            json: dict[str, Any] | None = None,
            headers: dict[str, Any] | None = None,
        ):
            recorded_calls.append(("POST", url))
            if "namecheap.com" in url:
                return httpx.Response(200, text='<?xml version="1.0"?><ApiResponse Status="OK"/>')
            if "api.telnyx.com/v2/number_orders" in url:
                return httpx.Response(200, json={"data": {"id": "tnx_order_live_1", "status": "active"}})
            if url == "https://api.vapi.ai/assistant":
                idx = sum(1 for m, u in recorded_calls if u == "https://api.vapi.ai/assistant")
                return httpx.Response(201, json={"id": f"vapi_asst_{idx}"})
            if url == "https://api.vapi.ai/squad":
                assert json is not None
                assert len(json["members"]) == 2
                return httpx.Response(201, json={"id": "vapi_squad_live_99"})
            raise AssertionError(f"Unexpected POST {url}")

    monkeypatch.setattr(httpx, "AsyncClient", MockAsyncClient)

    headers = {"X-Workspace-ID": "ws_live"}
    pm_id = client.post(
        "/api/provisioning/payment-methods",
        headers=headers,
        json={"brand": "mastercard", "last4": "8888", "exp_month": 6, "exp_year": 2029},
    ).json()["payment_method"]["id"]

    dom_search = client.get("/api/provisioning/domains/search?query=auroralive.com", headers=headers)
    assert dom_search.status_code == 200
    assert dom_search.json()["mode"] == "live"
    assert dom_search.json()["results"][0]["available"] is True

    dom_buy = client.post(
        "/api/provisioning/domains/purchase",
        headers=headers,
        json={"domain_name": "auroralive.com", "payment_method_id": pm_id},
    )
    assert dom_buy.status_code == 200
    assert dom_buy.json()["mode"] == "live"
    assert dom_buy.json()["order"]["status"] == "registered"

    tnx_search = client.get("/api/provisioning/telnyx/search?country=US&area_code=415", headers=headers)
    assert tnx_search.status_code == 200
    assert tnx_search.json()["mode"] == "live"
    assert tnx_search.json()["numbers"][0]["phone_number"] == "+14155550999"

    tnx_buy = client.post(
        "/api/provisioning/telnyx/purchase",
        headers=headers,
        json={"phone_number": "+14155550999", "country": "US", "area_code": "415"},
    )
    assert tnx_buy.status_code == 200
    assert tnx_buy.json()["mode"] == "live"
    assert tnx_buy.json()["number"]["telnyx_number_id"] == "tnx_order_live_1"

    sq_res = client.post(
        "/api/provisioning/squads/assemble",
        headers=headers,
        json={
            "squad_name": "Live Squad",
            "agent_count": 2,
            "telnyx_number": "+14155550999",
            "website_url": "https://auroralive.com",
            "agents": [
                {"name": "Front Desk", "agent_type": "receptionist", "instructions": "Answer calls."},
                {"name": "Sales Pro", "agent_type": "sales", "instructions": "Close bookings."},
            ],
        },
    )
    assert sq_res.status_code == 200
    sq_data = sq_res.json()
    assert sq_data["mode"] == "live"
    assert sq_data["squad"]["vapi_squad_id"] == "vapi_squad_live_99"
    assert sq_data["squad"]["vapi_member_ids"] == ["vapi_asst_1", "vapi_asst_2"]
    assert ("POST", "https://api.vapi.ai/squad") in recorded_calls


def test_whitelabel_numbers_plan_enforcement_connect_and_refine_instructions(isolated_provisioning_db: Path):
    headers = {"X-Workspace-ID": "ws_numbers"}

    # 1. Search regional numbers across US, UK, AU, EU, CA, Other (3-4 numbers, no Telnyx leaks)
    for region in ("US", "UK", "AU", "EU", "CA", "Other"):
        res = client.get(f"/api/provisioning/numbers/search?region={region}&limit=4", headers=headers)
        assert res.status_code == 200
        body = res.json()
        assert body["region"] == region
        assert 3 <= len(body["numbers"]) <= 4
        assert "telnyx" not in res.text.lower()

    picked = client.get("/api/provisioning/numbers/search?region=UK&limit=3", headers=headers).json()["numbers"][0]

    # 2. Purchase blocked without active plan or credit balance (HTTP 402)
    blocked = client.post(
        "/api/provisioning/numbers/purchase",
        headers=headers,
        json={"phone_number": picked["phone_number"], "region": "UK"},
    )
    assert blocked.status_code == 402

    # 3. Activate plan (or top up credits), then purchase succeeds
    assert client.post(
        "/api/platform/billing/entitlement",
        headers=headers,
        json={"tenant_id": "ws_numbers", "plan_tier": "premium", "prepaid_topup_cents": 2500},
    ).status_code == 200

    bought = client.post(
        "/api/provisioning/numbers/purchase",
        headers=headers,
        json={"phone_number": picked["phone_number"], "region": "UK", "area_code": "20"},
    )
    assert bought.status_code == 200
    assert bought.json()["number"]["phone_number"] == picked["phone_number"]
    assert bought.json()["number"]["connection_type"] == "purchased"
    assert "telnyx" not in bought.text.lower()

    # 4. Connect existing business number
    conn = client.post(
        "/api/provisioning/numbers/connect",
        headers=headers,
        json={"phone_number": "+1 (617) 555-0188", "label": "Main Desk Line", "region": "US"},
    )
    assert conn.status_code == 200
    assert conn.json()["number"]["connection_type"] == "existing_connected"
    assert conn.json()["number"]["status"] == "connected"

    listed = client.get("/api/provisioning/numbers", headers=headers)
    assert listed.status_code == 200
    assert len(listed.json()["numbers"]) == 2

    # 5. AI squad instruction refiner
    ref = client.post(
        "/api/provisioning/squads/refine-instructions",
        headers=headers,
        json={
            "agent_name": "Sophia",
            "agent_type": "receptionist",
            "business_name": "Aurora Studio",
            "instructions": "Book haircuts, check stylist openings, send WhatsApp confirmations.",
        },
    )
    assert ref.status_code == 200
    assert "Aurora Studio" in ref.json()["refined_instructions"]
    assert len(ref.json()["improvements"]) >= 2

