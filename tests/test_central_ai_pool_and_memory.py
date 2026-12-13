"""E2E tests for Central Claude/Codex/Antigravity Pool, Founder Kill-Switch, BYOM, and Persistent Memory."""

from __future__ import annotations

import uuid

import pytest
from fastapi.testclient import TestClient

from backend.app import app
from backend.database import DBConnectionContext, init_db
from backend.routers.mcp_server import _decrypt_central_secret, _encrypt_central_secret

client = TestClient(app)

ADMIN_ORG = "org_3NDgic1J1wgbalBcsUxzP3MMkgd"
ADMIN_EMAIL = "kishor.ruet.cse@gmail.com"


def _admin_headers() -> dict[str, str]:
    return {
        "X-Workspace-ID": ADMIN_ORG,
        "X-Workspace-Owner-Email": ADMIN_EMAIL,
    }


def _tenant_headers(tenant_id: str) -> dict[str, str]:
    return {"X-Workspace-ID": tenant_id}


@pytest.fixture(autouse=True)
def _clean_central_pool_after_test():
    """Ensure global platform_central_ai_accounts changes don't leak into other tests."""
    yield
    init_db()
    with DBConnectionContext() as db:
        try:
            db.execute("DELETE FROM platform_central_ai_accounts")
        except Exception:
            pass


def test_central_secret_encryption_roundtrip():
    raw = "sk-ant-test-secret-1234567890"
    enc = _encrypt_central_secret(raw)
    assert enc.startswith("enc1:")
    assert raw not in enc
    assert _decrypt_central_secret(enc) == raw
    assert _decrypt_central_secret("") == ""


def test_e2e_central_pool_founder_killswitch_byom_and_persistent_memory():
    tenant_a = f"tenant_a_{uuid.uuid4().hex[:8]}"
    tenant_b = f"tenant_b_{uuid.uuid4().hex[:8]}"

    # 1. Founder configures Central Antigravity, Codex, and Claude
    for prov, model in [
        ("antigravity", "gemini-2.5-pro"),
        ("codex", "codex-mini-latest"),
        ("claude", "claude-sonnet-4-20250514"),
    ]:
        r = client.post(
            f"/api/mcp/central-accounts?tenant_id={ADMIN_ORG}",
            headers=_admin_headers(),
            json={
                "provider": prov,
                "account_email": ADMIN_EMAIL,
                "auth_mode": "api_key",
                "default_model": model,
                "api_key": f"sk-master-{prov}-9876",
                "default_user_daily_limit": 50,
                "status": "active",
            },
        )
        assert r.status_code == 200, r.text
        saved = r.json()["central_account"]
        assert saved["connected"] is True
        assert saved["secret_masked"] == "••••9876"
        assert "sk-master-" not in str(saved)

    # 2. Tenant A & Tenant B load assistant state -> both get all 3 centralized providers
    r_state_a = client.get("/api/workspace/assistant/state", headers=_tenant_headers(tenant_a))
    assert r_state_a.status_code == 200, r_state_a.text
    state_a = r_state_a.json()
    providers_a = {a["provider"] for a in state_a["model_accounts"]}
    assert {"centralized_antigravity", "centralized_codex", "centralized_claude"}.issubset(providers_a)
    assert state_a["central_pool_enabled"] is True

    # Provision-all backfills isolated partitions for every discovered tenant
    r_backfill = client.post(
        f"/api/mcp/central-accounts/provision-all?tenant_id={ADMIN_ORG}",
        headers=_admin_headers(),
    )
    assert r_backfill.status_code == 200, r_backfill.text
    assert r_backfill.json()["provisioned_tenants"] >= 2

    # 3. Tenant A switches to Centralized Claude and saves a persistent memory via chat
    central_claude_a = next(
        a for a in state_a["model_accounts"] if a["provider"] == "centralized_claude"
    )
    r_mem = client.post(
        "/api/workspace/assistant/chat",
        headers=_tenant_headers(tenant_a),
        json={
            "message": "Remember that our VIP haircut discount is 25% on Fridays.",
            "model_account_id": central_claude_a["id"],
            "agent_ids": ["antigravity_coordinator"],
        },
    )
    assert r_mem.status_code == 200, r_mem.text
    mem_data = r_mem.json()
    assert mem_data["memory_saved"] is not None
    assert "25%" in mem_data["memory_saved"]["content"]
    assert mem_data["persistent_memory_count"] >= 1

    # Follow-up prompt in Tenant A recalls the persistent memory
    r_recall_a = client.post(
        "/api/workspace/assistant/chat",
        headers=_tenant_headers(tenant_a),
        json={
            "message": "What is our VIP discount?",
            "model_account_id": central_claude_a["id"],
            "agent_ids": ["antigravity_coordinator"],
        },
    )
    assert r_recall_a.status_code == 200, r_recall_a.text
    assert "25%" in r_recall_a.json()["message"]["content"]

    # Tenant B must NOT see Tenant A's persistent memory (strict tenant isolation)
    r_recall_b = client.post(
        "/api/workspace/assistant/chat",
        headers=_tenant_headers(tenant_b),
        json={
            "message": "What is our VIP discount?",
            "agent_ids": ["antigravity_coordinator"],
        },
    )
    assert r_recall_b.status_code == 200, r_recall_b.text
    assert "25%" not in r_recall_b.json()["message"]["content"]

    # 4. Founder turns OFF Central AI Pool for all users from Founder section
    r_off = client.post(
        f"/api/mcp/central-accounts/toggle-all?tenant_id={ADMIN_ORG}",
        headers=_admin_headers(),
        json={"enabled": False},
    )
    assert r_off.status_code == 200, r_off.text
    assert r_off.json()["enabled"] is False
    assert all(not a["connected"] for a in r_off.json()["central_accounts"])

    # Centralized chat is now blocked (403) for Tenant A
    r_blocked = client.post(
        "/api/workspace/assistant/chat",
        headers=_tenant_headers(tenant_a),
        json={
            "message": "Try central claude while paused",
            "model_account_id": central_claude_a["id"],
            "agent_ids": ["antigravity_coordinator"],
        },
    )
    assert r_blocked.status_code == 403
    assert "turned off by the platform Founder" in r_blocked.json()["detail"]

    # 5. Customer connects their OWN Claude (BYOM) in realtime -> works even while Central Pool is OFF!
    r_byom = client.post(
        "/api/workspace/connections/models",
        headers=_tenant_headers(tenant_a),
        json={
            "provider": "anthropic_claude",
            "account_email": "customer-a@salon.com",
            "label": "Customer A Own Claude",
            "model_id": "claude-sonnet-4.6",
            "auth_mode": "api_key",
            "api_key": "sk-ant-customer-own-key-1111",
            "set_active": True,
        },
    )
    assert r_byom.status_code == 200, r_byom.text
    byom_acc = r_byom.json()["hub"]["active_model_account"]
    assert byom_acc["id"] == r_byom.json()["account_id"]
    assert byom_acc["is_centralized"] is False

    r_byom_chat = client.post(
        "/api/workspace/assistant/chat",
        headers=_tenant_headers(tenant_a),
        json={
            "message": "Summarize my VIP policy using my own Claude account",
            "model_account_id": byom_acc["id"],
            "agent_ids": ["antigravity_coordinator"],
        },
    )
    assert r_byom_chat.status_code == 200, r_byom_chat.text
    # Still recalls Tenant A's persistent memory across models!
    assert "25%" in r_byom_chat.json()["message"]["content"]

    # 6. Founder turns Central AI Pool back ON -> Centralized chat immediately resumes
    r_on = client.post(
        f"/api/mcp/central-accounts/toggle-all?tenant_id={ADMIN_ORG}",
        headers=_admin_headers(),
        json={"enabled": True},
    )
    assert r_on.status_code == 200, r_on.text
    assert all(a["connected"] for a in r_on.json()["central_accounts"])

    r_resumed = client.post(
        "/api/workspace/assistant/chat",
        headers=_tenant_headers(tenant_a),
        json={
            "message": "Confirm central Claude is back online",
            "model_account_id": central_claude_a["id"],
            "agent_ids": ["antigravity_coordinator"],
        },
    )
    assert r_resumed.status_code == 200, r_resumed.text
