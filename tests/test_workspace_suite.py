"""Isolated tests for Billing 20% Vapi Commission, Workspace Suite, GHL sync & Lead Scoring."""

from __future__ import annotations

import asyncio
import json
import time
from pathlib import Path

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from backend.app import app
from backend.routers.voice import dispatch_gohighlevel_sync
from core.salon_owner_os import SalonOwnerOS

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
def isolated_workspace_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    db_file = tmp_path / "workspace_suite.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    monkeypatch.setenv("OFFLINE_AI_ONLY", "1")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("GHL_WEBHOOK_URL", raising=False)
    monkeypatch.delenv("GHL_API_KEY", raising=False)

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
    monkeypatch.setenv("OMNI_CLERK_ORG_TENANTS", json.dumps({"org_alpha": "salon_alpha", "org_beta": "salon_beta"}))

    return {
        "alpha": {"Authorization": f"Bearer {_mint_clerk_token(private_pem, 'org_alpha', 'admin')}"},
        "beta": {"Authorization": f"Bearer {_mint_clerk_token(private_pem, 'org_beta', 'admin')}"},
    }


def test_vapi_20_percent_commission_feature_gating_and_setup_metadata(isolated_workspace_env):
    h_a = isolated_workspace_env["alpha"]

    # Default plan is standard: crm & post_scheduling allowed, advanced tools gated
    std_feats = client.get("/api/platform/billing/features", headers=h_a)
    assert std_feats.status_code == 200
    f_map = std_feats.json()["entitlements"]["features"]
    assert f_map["crm"] is True
    assert f_map["post_scheduling"] is True
    assert f_map["jira"] is False
    assert f_map["ai_exec_assistant"] is False

    # 20% commission on $100.00 (10000 cents) -> 2000 commission, 8000 net Vapi credits
    topup = client.post(
        "/api/platform/billing/vapi-topup",
        headers=h_a,
        json={"gross_cents": 10000, "payment_reference": "pi_test_123"},
    )
    assert topup.status_code == 200
    t_data = topup.json()["topup"]
    assert t_data["gross_cents"] == 10000
    assert t_data["commission_cents"] == 2000
    assert t_data["net_vapi_credits_cents"] == 8000
    assert t_data["vapi_prepaid_cents"] == 8000

    # Upgrade to advanced and verify all 7 features unlock
    assert client.post(
        "/api/platform/billing/entitlement",
        headers=h_a,
        json={"plan_tier": "advanced", "prepaid_topup_cents": 0},
    ).status_code == 200
    adv_check = client.get("/api/platform/billing/features?feature=ai_exec_assistant", headers=h_a)
    assert adv_check.status_code == 200
    assert adv_check.json()["access"]["allowed"] is True

    # Setup metadata includes ClickHouse and Stripe payment link split
    meta = client.get("/api/platform/billing/setup-metadata", headers=h_a)
    assert meta.status_code == 200
    m_data = meta.json()["metadata"]
    assert m_data["vapi_commission_rate"] == 0.20
    assert m_data["payment_links"]["commission_split"] == {"platform_percent": 20, "vapi_credits_percent": 80}
    assert "vapi_call_events" in m_data["clickhouse"]["tables"]


def test_bulk_post_scheduler_marketing_ai_and_asset_prep(isolated_workspace_env):
    h_a = isolated_workspace_env["alpha"]
    h_b = isolated_workspace_env["beta"]

    platforms = ["fb", "ig", "linkedin", "x"]
    batch = [
        {
            "platform": platforms[i % 4],
            "content": f"Spring balayage promo #{i + 1}",
            "scheduled_for": f"2026-05-{(i % 28) + 1:02d}T10:00:00Z",
            "hashtags": ["balayage", "salon"],
        }
        for i in range(32)
    ]
    res = client.post("/api/workspace/posts/bulk-schedule", headers=h_a, json={"posts": batch})
    assert res.status_code == 200
    assert res.json()["count"] == 32

    listed = client.get("/api/workspace/posts?platform=instagram", headers=h_a)
    assert listed.status_code == 200
    ig_posts = listed.json()["posts"]
    assert len(ig_posts) == 8
    post_id = ig_posts[0]["id"]

    # Cross-tenant update blocked
    assert client.patch(f"/api/workspace/posts/{post_id}", headers=h_b, json={"status": "cancelled"}).status_code == 403
    assert client.patch(f"/api/workspace/posts/{post_id}", headers=h_a, json={"status": "published"}).status_code == 200
    assert client.delete(f"/api/workspace/posts/{post_id}", headers=h_a).status_code == 200

    # AI SEO, Reels script, and Article generation (offline deterministic fallback)
    for kind in ("seo", "reels_script", "article"):
        gen = client.post(
            "/api/workspace/marketing/generate",
            headers=h_a,
            json={"kind": kind, "topic": "Lived-in Balayage", "keywords": ["balayage", "boston salon"]},
        )
        assert gen.status_code == 200
        assert gen.json()["generated"]["provider"] == "deterministic_offline"
        assert gen.json()["generated"]["output"]

    # Photoshop & Video asset prep
    psd = client.post(
        "/api/workspace/assets/photoshop-prep",
        headers=h_a,
        json={"asset_name": "Spring Promo", "preset": "ig_post", "headline": "20% Off Balayage"},
    )
    assert psd.status_code == 200
    assert psd.json()["asset"]["spec"]["dimensions"]["width"] == 1080

    vid = client.post(
        "/api/workspace/assets/video-prep",
        headers=h_a,
        json={"asset_name": "Reel Cut", "source_duration_seconds": 42.5, "target_format": "reels_9_16"},
    )
    assert vid.status_code == 200
    assert vid.json()["asset"]["spec"]["video"]["height"] == 1920


def test_kanban_board_excalidraw_meeting_notes_cold_email_and_zapier(isolated_workspace_env):
    h_a = isolated_workspace_env["alpha"]
    h_b = isolated_workspace_env["beta"]

    # Invite staff member for Kanban assignment
    inv = client.post("/api/platform/team/invite", headers=h_a, json={"email": "lead@salon.test", "role": "manager"})
    assert inv.status_code == 200
    member_id = inv.json()["membership"]["id"]

    col1 = client.post("/api/workspace/kanban/columns", headers=h_a, json={"name": "To Do", "position": 0}).json()["column"]
    col2 = client.post("/api/workspace/kanban/columns", headers=h_a, json={"name": "Done", "position": 1}).json()["column"]

    task = client.post(
        "/api/workspace/kanban/tasks",
        headers=h_a,
        json={"column_id": col1["id"], "title": "Launch IG Reels", "priority": "high", "assignee_member_id": member_id},
    )
    assert task.status_code == 200
    task_id = task.json()["task"]["id"]

    moved = client.patch(f"/api/workspace/kanban/tasks/{task_id}", headers=h_a, json={"column_id": col2["id"]})
    assert moved.status_code == 200 and moved.json()["task"]["column_id"] == col2["id"]
    assert len(client.get("/api/workspace/kanban/board", headers=h_a).json()["board"]["tasks"]) == 1

    # Excalidraw scene persistence & tenant isolation
    scene = client.put(
        "/api/workspace/excalidraw/funnel-v1",
        headers=h_a,
        json={"title": "Salon Funnel", "elements": [{"id": "rect1", "type": "rectangle"}], "app_state": {"zoom": 1}},
    )
    assert scene.status_code == 200
    assert client.get("/api/workspace/excalidraw/funnel-v1", headers=h_a).json()["scene"]["elements"][0]["id"] == "rect1"
    assert client.get("/api/workspace/excalidraw/funnel-v1", headers=h_b).status_code == 404

    # Meeting notes CRUD
    note = client.post(
        "/api/workspace/meeting-notes",
        headers=h_a,
        json={"title": "Weekly Sync", "meeting_date": "2026-05-01", "attendees": ["Owner", "Stylist"], "summary": "Reviewed bookings", "action_items": ["Order toner"]},
    )
    assert note.status_code == 200
    note_id = note.json()["note"]["id"]
    assert client.patch(f"/api/workspace/meeting-notes/{note_id}", headers=h_a, json={"summary": "Updated summary"}).status_code == 200
    assert client.delete(f"/api/workspace/meeting-notes/{note_id}", headers=h_a).status_code == 200

    # Batch Cold-Email Campaign (dry-run)
    camp = client.post(
        "/api/workspace/campaigns/cold-email",
        headers=h_a,
        json={
            "campaign_name": "VIP Reactivation",
            "subject_template": "Hi {name}, special offer at {salon_name}",
            "body_template": "Come back to {salon_name} this week!",
            "recipients": [{"email": "vip1@example.com", "name": "Mia", "salon_name": "Luxe Studio"}],
            "dry_run": True,
        },
    )
    assert camp.status_code == 200
    assert camp.json()["campaign"]["dispatched_count"] == 1

    # Zapier trigger registration & offline dispatch
    trig = client.post(
        "/api/workspace/zapier/triggers",
        headers=h_a,
        json={"event_type": "booking.created", "webhook_url": "https://hooks.zapier.com/hooks/catch/123/abc"},
    )
    assert trig.status_code == 200
    disp = client.post(
        "/api/workspace/zapier/dispatch",
        headers=h_a,
        json={"event_type": "booking.created", "payload": {"booking_id": "bk_1"}, "live_dispatch": False},
    )
    assert disp.status_code == 200
    assert disp.json()["dispatch"]["matched_triggers"] == 1


def test_exec_assistant_ghl_sync_and_lead_scoring(isolated_workspace_env):
    h_a = isolated_workspace_env["alpha"]

    assert client.post(
        "/api/platform/billing/ledger",
        headers=h_a,
        json={"category": "salon_gmv", "cost_basis": "measured", "amount_cents": 50000, "bookings_count": 5},
    ).status_code == 200
    assert client.post(
        "/api/platform/billing/ledger",
        headers=h_a,
        json={"category": "vapi_prepaid_usage", "cost_basis": "measured", "amount_cents": 1200, "calls_count": 6},
    ).status_code == 200

    for q, expected_intent in [
        ("Give me the monthly audit report", "monthly_audit_report"),
        ("What is my profit and cost?", "profit_and_cost"),
        ("Show me recent call logs", "call_logs"),
    ]:
        res = client.post("/api/workspace/exec-assistant/query", headers=h_a, json={"query": q})
        assert res.status_code == 200
        body = res.json()["response"]
        assert body["intent"] == expected_intent
        assert body["metrics"]["salon_gmv_cents"] == 50000
        assert body["whatsapp_reply"]

    # GoHighLevel sync offline fallback
    ghl = asyncio.run(dispatch_gohighlevel_sync("Alice", "+16175550101", "Appointment Booked", "Balayage"))
    assert ghl["mode"] == "offline_fallback"
    assert "GoHighLevel CRM" in ghl["message"]

    # LLM Lead Scoring deterministic fallback
    os_engine = SalonOwnerOS()
    scored = os_engine.score_lead_with_llm(
        {"service_name": "Full Balayage", "call_outcome": "inquiry", "duration_seconds": 120, "transcript": "Interested in pricing"}
    )
    assert scored["lead_score"] == "HIGH"
    assert scored["provider"] == "deterministic_fallback"


def test_workspace_agents_crud_and_task_assignment(isolated_workspace_env):
    h_a = isolated_workspace_env["alpha"]
    h_b = isolated_workspace_env["beta"]

    created = client.post(
        "/api/workspace/agents",
        headers=h_a,
        json={
            "name": "Aria Sales Closer",
            "roleTitle": "Outbound Sales Specialist",
            "agentType": "sales",
            "channels": ["Voice", "WhatsApp"],
            "greetingScript": "Hi! Let's lock in your VIP consultation.",
        },
    )
    assert created.status_code == 200
    agent = created.json()["agent"]
    assert agent["name"] == "Aria Sales Closer"
    assert agent["agent_type"] == "sales"

    assert len(client.get("/api/workspace/agents", headers=h_a).json()["agents"]) == 1
    assert len(client.get("/api/workspace/agents", headers=h_b).json()["agents"]) == 0

    # Cross-tenant update blocked
    assert client.patch(f"/api/workspace/agents/{agent['id']}", headers=h_b, json={"status": "Paused"}).status_code == 403
    patched = client.patch(f"/api/workspace/agents/{agent['id']}", headers=h_a, json={"status": "Paused"})
    assert patched.status_code == 200
    assert patched.json()["agent"]["status"] == "Paused"

    task_res = client.post(
        f"/api/workspace/agents/{agent['id']}/tasks",
        headers=h_a,
        json={"title": "Follow up warm bridal leads", "priority": "high"},
    )
    assert task_res.status_code == 200
    assert task_res.json()["task"]["title"] == "Follow up warm bridal leads"

    listed = client.get("/api/workspace/agents", headers=h_a).json()["agents"]
    assert len(listed[0]["tasks"]) == 1
    assert client.delete(f"/api/workspace/agents/{agent['id']}", headers=h_a).status_code == 200
    assert client.get("/api/workspace/agents", headers=h_a).json()["agents"] == []


def test_feedback_summary_executive_analytics_and_jira_aliases(isolated_workspace_env):
    from backend.database import save_call_log

    h_a = isolated_workspace_env["alpha"]
    save_call_log(
        {
            "call_id": "fb-call-1",
            "tenant_id": "salon_alpha",
            "caller_name": "Claire Bennett",
            "caller_phone": "+16175550141",
            "service_name": "Balayage",
            "call_outcome": "Appointment Booked",
            "sentiment": "Positive",
            "summary": "Happy with same-day slot.",
            "recording_url": "https://cdn.omnivoice.chat/rec/1.mp3",
            "duration_seconds": 145,
            "structured_data": {},
        }
    )
    save_call_log(
        {
            "call_id": "fb-call-2",
            "tenant_id": "salon_alpha",
            "caller_name": "Samir Patel",
            "caller_phone": "+16175550142",
            "service_name": "Keratin",
            "call_outcome": "Escalated",
            "sentiment": "Negative",
            "summary": "Requested refund escalation.",
            "duration_seconds": 95,
            "structured_data": {},
        }
    )

    fb = client.get("/api/workspace/feedback/summary", headers=h_a)
    assert fb.status_code == 200
    fb_data = fb.json()
    assert fb_data["activity_breakdown"]["active"] >= 1
    assert fb_data["temperature_breakdown"]["hot"] >= 1
    assert fb_data["needs_attention_count"] >= 1
    assert len(fb_data["call_samples"]) == 2
    assert len(fb_data["feedback_history"]) == 2

    exec_an = client.get("/api/workspace/analytics/executive?period_days=30", headers=h_a)
    assert exec_an.status_code == 200
    ex = exec_an.json()
    assert "financials" in ex
    assert "unit_economics" in ex
    assert "booking_source_attribution" in ex
    assert "top_social_channels" in ex
    assert len(ex["growth_opportunities"]) >= 1

    # Jira tasks aliases forward cleanly to Kanban board
    j_create = client.post(
        "/api/workspace/jira/tasks",
        headers=h_a,
        json={"key": "OMN-301", "title": "Wire voice analytics", "column": "in_progress", "priority": "High", "assignee": "Maya Lin", "points": 5},
    )
    assert j_create.status_code == 200
    j_task = j_create.json()["task"]
    assert j_task["column"] == "in_progress"

    j_list = client.get("/api/workspace/jira/tasks", headers=h_a)
    assert j_list.status_code == 200
    assert len(j_list.json()["tasks"]) == 1
    assert j_list.json()["tasks"][0]["key"] == "OMN-301"

    j_move = client.patch(f"/api/workspace/jira/tasks/{j_task['id']}", headers=h_a, json={"column": "done"})
    assert j_move.status_code == 200
    assert j_move.json()["task"]["column"] == "done"
    assert len(client.get("/api/workspace/kanban/board", headers=h_a).json()["board"]["tasks"]) == 1
    assert client.delete(f"/api/workspace/jira/tasks/{j_task['id']}", headers=h_a).status_code == 200


def test_morning_greeting_crm_webhook_and_support_endpoints(isolated_workspace_env):
    h_a = isolated_workspace_env["alpha"]
    h_b = isolated_workspace_env["beta"]

    assert client.post(
        "/api/workspace/crm/customers",
        headers=h_a,
        json={"name": "Elena Vance", "phone": "+16175550199"},
    ).status_code == 200

    mg_post = client.post(
        "/api/workspace/automations/morning-greeting",
        headers=h_a,
        json={"enabled": True, "send_time": "08:00", "template_message": "Good morning! 20% off today.", "run_now": True, "dry_run": True},
    )
    assert mg_post.status_code == 200
    assert mg_post.json()["rule"]["enabled"] is True
    assert mg_post.json()["latest_run"]["status"] == "simulated_dry_run"
    assert mg_post.json()["latest_run"]["recipients_count"] == 1

    mg_get = client.get("/api/workspace/automations/morning-greeting", headers=h_a)
    assert mg_get.status_code == 200
    assert len(mg_get.json()["runs"]) == 1

    whk = client.post(
        "/api/workspace/integrations/crm-webhook-test",
        headers=h_a,
        json={"provider": "gohighlevel", "location_id": "loc_123", "webhook_url": "https://hooks.example.com/ghl"},
    )
    assert whk.status_code == 200
    assert whk.json()["provider"] == "gohighlevel"
    assert whk.json()["mode"] == "simulated_offline"

    t_res = client.post(
        "/api/workspace/support/tickets",
        headers=h_a,
        json={"subject": "Need phone number port", "description": "Please port +16175550188", "category": "voice"},
    )
    assert t_res.status_code == 200
    assert t_res.json()["ticket"]["assigned_agent"] == "Voice & Telephony Specialist"
    assert len(client.get("/api/workspace/support/tickets", headers=h_a).json()["tickets"]) == 1
    assert len(client.get("/api/workspace/support/tickets", headers=h_b).json()["tickets"]) == 0

    ai_chat = client.post(
        "/api/workspace/support/ai-chat",
        headers=h_a,
        json={"message": "Please connect me to a human engineer", "request_human_handoff": True},
    )
    assert ai_chat.status_code == 200
    assert ai_chat.json()["handoff_triggered"] is True
    assert ai_chat.json()["ticket"]["priority"] == "Urgent"

