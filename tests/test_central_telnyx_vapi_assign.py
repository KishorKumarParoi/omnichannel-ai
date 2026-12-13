from __future__ import annotations

from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backend.app import app
from backend.database import DBConnectionContext, init_db


def test_assign_central_telnyx_number_by_customer_email_and_bind_vapi(monkeypatch):
    init_db()
    tenant_id = "org_email_assign_test"
    customer_email = "owner.luxe@example.com"
    with DBConnectionContext() as db:
        db.execute("SELECT id FROM tenants WHERE id = ? LIMIT 1", (tenant_id,))
        if not db.fetchone():
            db.execute(
                """
                INSERT INTO tenants (id, name, phone_number, address, currency, created_at)
                VALUES (?, 'Luxe Email Salon', '', '123 Main St', 'USD', '2026-12-13T00:00:00Z')
                """,
                (tenant_id,),
            )
        db.execute("SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1", (customer_email,))
        if db.fetchone():
            db.execute(
                "UPDATE users SET tenant_id = ? WHERE LOWER(email) = ?",
                (tenant_id, customer_email),
            )
        else:
            db.execute(
                """
                INSERT INTO users (id, email, password_hash, company_name, tenant_id, plan, role, created_at)
                VALUES ('usr_email_assign', ?, 'hash', 'Luxe Email Salon', ?, 'growth', 'owner', '2026-12-13T00:00:00Z')
                """,
                (customer_email, tenant_id),
            )

    monkeypatch.setenv("TELNYX_API_KEY", "KEY_TEST_123")
    monkeypatch.setenv("VAPI_PRIVATE_API_KEY", "vapi_test_123")
    monkeypatch.setenv("OFFLINE_AI_ONLY", "0")

    calls: list[tuple[str, str, dict]] = []

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, url, headers=None, params=None):
            calls.append(("GET", url, params or {}))
            if "api.telnyx.com/v2/phone_numbers" in url:
                return httpx.Response(
                    200,
                    json={
                        "data": [
                            {
                                "id": "tnx_num_617",
                                "phone_number": "+16172718180",
                                "messaging_profile_id": "4001a1ba-b712-4a81-96bf-37f8150fb6ed",
                            }
                        ]
                    },
                )
            if "api.vapi.ai/phone-number" in url:
                return httpx.Response(
                    200,
                    json=[
                        {
                            "id": "vapi_pn_9e98",
                            "number": "+16172718180",
                            "provider": "telnyx",
                            "credentialId": "cred_tnx_1",
                        }
                    ],
                )
            return httpx.Response(200, json={})

        async def patch(self, url, headers=None, json=None):
            calls.append(("PATCH", url, json or {}))
            if "api.vapi.ai/phone-number/vapi_pn_9e98" in url:
                return httpx.Response(
                    200,
                    json={
                        "id": "vapi_pn_9e98",
                        "number": "+16172718180",
                        "assistantId": (json or {}).get("assistantId", ""),
                        "squadId": (json or {}).get("squadId", ""),
                    },
                )
            return httpx.Response(200, json={})

        async def post(self, url, headers=None, json=None):
            calls.append(("POST", url, json or {}))
            return httpx.Response(200, json={})

    client = TestClient(app)
    with patch("backend.routers.provisioning.httpx.AsyncClient", FakeAsyncClient):
        resp = client.post(
            "/api/provisioning/numbers/assign-central",
            headers={"X-Workspace-ID": "org_admin_caller"},
            json={
                "customer_email": customer_email,
                "phone_number": "+16172718180",
                "vapi_assistant_id": "asst_luxe_001",
                "label": "Luxe Desk",
            },
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["tenant_id"] == tenant_id
    assert body["customer_email"] == customer_email
    assert body["phone_number"] == "+16172718180"
    assert body["vapi_phone_number_id"] == "vapi_pn_9e98"
    assert body["vapi_assistant_id"] == "asst_luxe_001"
    assert body["messaging_profile_id"] == "4001a1ba-b712-4a81-96bf-37f8150fb6ed"
    assert body["number"]["owner_email"] == customer_email

    patch_calls = [c for c in calls if c[0] == "PATCH" and "vapi_pn_9e98" in c[1]]
    assert len(patch_calls) == 1
    assert patch_calls[0][2]["assistantId"] == "asst_luxe_001"
    assert customer_email in patch_calls[0][2]["name"]


def test_assign_central_requires_valid_email_and_rejects_unowned_without_purchase(monkeypatch):
    monkeypatch.setenv("TELNYX_API_KEY", "KEY_TEST_123")
    monkeypatch.setenv("OFFLINE_AI_ONLY", "0")

    class FakeEmptyClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, url, headers=None, params=None):
            return httpx.Response(200, json={"data": []})

    client = TestClient(app)
    bad_email = client.post(
        "/api/provisioning/numbers/assign-central",
        headers={"X-Workspace-ID": "org_admin_caller"},
        json={"customer_email": "not-an-email", "phone_number": "+16172718180"},
    )
    assert bad_email.status_code == 400

    with patch("backend.routers.provisioning.httpx.AsyncClient", FakeEmptyClient):
        unowned = client.post(
            "/api/provisioning/numbers/assign-central",
            headers={"X-Workspace-ID": "org_admin_caller"},
            json={
                "customer_email": "owner@example.com",
                "phone_number": "+14155550199",
                "purchase_if_unowned": False,
            },
        )
    assert unowned.status_code == 404
