"""Tests for the 11-Agent Preconfigured Vapi Squad Marketplace & AI Agents section."""

from __future__ import annotations

import json
import time
from pathlib import Path

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from backend.app import app
from core.agent_marketplace import (
    AGENT_MARKETPLACE_CATALOG,
    build_vapi_squad_manifest,
    get_marketplace_catalog,
)

client = TestClient(app)


def _mint_clerk_token(private_pem: bytes, org_id: str = "org_alpha", role: str = "admin") -> str:
    now = int(time.time())
    payload = {
        "v": 2,
        "sts": "active",
        "iss": "https://clerk.omnivoice.test",
        "sub": "user_owner_mp",
        "sid": "sess_owner_mp",
        "azp": "https://omnivoice.chat",
        "iat": now - 10,
        "nbf": now - 10,
        "exp": now + 600,
        "o": {"id": org_id, "rol": role},
    }
    return jwt.encode(payload, private_pem, algorithm="RS256")


@pytest.fixture
def isolated_marketplace_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    db_file = tmp_path / "marketplace_agents.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    monkeypatch.setenv("OFFLINE_AI_ONLY", "1")
    monkeypatch.delenv("VAPI_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)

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
        json.dumps({"org_alpha": "tenant_alpha", "org_beta": "tenant_beta"}),
    )

    return {
        "alpha": {"Authorization": f"Bearer {_mint_clerk_token(private_pem, 'org_alpha', 'admin')}"},
        "beta": {"Authorization": f"Bearer {_mint_clerk_token(private_pem, 'org_beta', 'admin')}"},
    }


def test_catalog_has_11_distinct_fields_and_complete_vapi_squad_configs():
    assert len(AGENT_MARKETPLACE_CATALOG) == 11

    fields = [a["field"] for a in AGENT_MARKETPLACE_CATALOG]
    slugs = [a["slug"] for a in AGENT_MARKETPLACE_CATALOG]
    assert len(set(fields)) == 11
    assert len(set(slugs)) == 11

    for required_field in ("qa", "sales", "voice", "marketing"):
        assert required_field in fields

    for agent in AGENT_MARKETPLACE_CATALOG:
        assert agent["is_listed_for_sale"] is True
        assert agent["price_monthly_usd"] > 0
        assert len(agent["capabilities"]) >= 3
        sq = agent["vapi_squad_config"]
        assert sq["squad_name"]
        assert sq["squad_role"]
        assert sq["llm_model"] == "gpt-4o-mini"
        assert sq["transcriber_provider"] == "deepgram"
        assert sq["transcriber_model"] == "nova-2"
        assert sq["voice_provider"]
        assert sq["voice_id"]
        assert sq["barge_in_enabled"] is True
        assert sq["background_denoising"] is True
        assert len(sq["tools"]) >= 3
        assert len(sq["handoff_destinations"]) >= 1
        member = sq["vapi_member_payload"]
        assert "assistant" in member
        assert "assistantDestinations" in member
        assert len(member["assistantDestinations"]) == len(sq["handoff_destinations"])

    manifest = build_vapi_squad_manifest(business_name="Acme Corp")
    assert manifest["agent_count"] == 11
    assert len(manifest["members"]) == 11
    assert manifest["members"][0]["assistant"]["name"].startswith("Acme Corp — ")
    assert len(get_marketplace_catalog(field="qa")) == 1
    assert len(get_marketplace_catalog(search="marketing")) >= 1


def test_marketplace_list_deploy_and_tenant_isolation(isolated_marketplace_env):
    h_alpha = isolated_marketplace_env["alpha"]
    h_beta = isolated_marketplace_env["beta"]

    # 1. List all 11 marketplace agents
    res = client.get("/api/workspace/agents/marketplace", headers=h_alpha)
    assert res.status_code == 200
    body = res.json()
    assert body["total_templates"] == 11
    assert len(body["catalog"]) == 11
    assert body["installed_count"] == 0
    assert body["total_catalog_monthly_usd"] > 1000

    # 2. Filter by field=qa
    qa_res = client.get("/api/workspace/agents/marketplace?field=qa", headers=h_alpha)
    assert qa_res.status_code == 200
    assert len(qa_res.json()["catalog"]) == 1
    assert qa_res.json()["catalog"][0]["slug"] == "sentinel-qa-auditor"

    # 3. Deploy a single preconfigured agent
    dep = client.post(
        "/api/workspace/agents/marketplace/deploy",
        headers=h_alpha,
        json={"slug": "apex-sales-closer", "assigned_number": "+16175550199"},
    )
    assert dep.status_code == 200
    agent = dep.json()["agent"]
    assert agent["name"] == "Apex Sales — Revenue & Pipeline Closer"
    assert agent["vapi_squad_config"]["squad_role"] == "sales_closer"
    assert agent["marketplace_meta"]["is_listed_for_sale"] is True
    assert agent["marketplace_meta"]["price_monthly_usd"] == 149

    # 4. Verify installed_count updated for alpha, still 0 for beta
    alpha_after = client.get("/api/workspace/agents/marketplace", headers=h_alpha).json()
    beta_after = client.get("/api/workspace/agents/marketplace", headers=h_beta).json()
    assert alpha_after["installed_count"] == 1
    assert beta_after["installed_count"] == 0

    # 5. Update Vapi Squad config & selling price via PATCH, enforce tenant isolation
    patch_forbidden = client.patch(
        f"/api/workspace/agents/{agent['id']}",
        headers=h_beta,
        json={"marketplace_meta": {"price_monthly_usd": 999}},
    )
    assert patch_forbidden.status_code == 403

    patch_ok = client.patch(
        f"/api/workspace/agents/{agent['id']}",
        headers=h_alpha,
        json={
            "vapi_squad_config": {
                **agent["vapi_squad_config"],
                "llm_model": "gpt-4o",
            },
            "marketplace_meta": {
                **agent["marketplace_meta"],
                "price_monthly_usd": 199,
                "is_listed_for_sale": False,
            },
        },
    )
    assert patch_ok.status_code == 200
    updated = patch_ok.json()["agent"]
    assert updated["vapi_squad_config"]["llm_model"] == "gpt-4o"
    assert updated["marketplace_meta"]["price_monthly_usd"] == 199
    assert updated["marketplace_meta"]["is_listed_for_sale"] is False


def test_deploy_all_11_agents_bundle_and_vapi_squad_assembly(isolated_marketplace_env):
    h_alpha = isolated_marketplace_env["alpha"]

    # Deploy full 11-agent bundle in one click
    bundle = client.post(
        "/api/workspace/agents/marketplace/deploy-bundle",
        headers=h_alpha,
        json={
            "squad_name": "Alpha Full 11-Agent Squad",
            "assigned_number": "+16175550100",
        },
    )
    assert bundle.status_code == 200
    data = bundle.json()
    assert data["newly_created_count"] == 11
    assert len(data["agents"]) == 11
    assert data["squad"]["agent_count"] == 11
    assert data["vapi_squad_manifest"]["agent_count"] == 11

    # Re-running bundle deploy is idempotent (0 newly created)
    bundle_again = client.post(
        "/api/workspace/agents/marketplace/deploy-bundle",
        headers=h_alpha,
        json={"squad_name": "Alpha Full 11-Agent Squad"},
    )
    assert bundle_again.status_code == 200
    assert bundle_again.json()["newly_created_count"] == 0
    assert len(bundle_again.json()["skipped_existing_slugs"]) == 11

    # Verify /api/provisioning/squads/assemble supports 11 agents in sandbox mode
    assemble_res = client.post(
        "/api/provisioning/squads/assemble",
        headers=h_alpha,
        json={
            "squad_name": "Direct 11-Agent Provisioning Squad",
            "agent_count": 11,
            "agents": [
                {
                    "name": item["name"],
                    "agent_type": item["agent_type"],
                    "instructions": item["instructions"],
                    "voice": item["vapi_squad_config"]["voice_id"],
                }
                for item in AGENT_MARKETPLACE_CATALOG
            ],
        },
    )
    assert assemble_res.status_code == 200
    assert assemble_res.json()["squad"]["agent_count"] == 11
