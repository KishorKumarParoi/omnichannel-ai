"""Isolated tests for Org Member Invites, Work Assignments, CRM, Collaboration, and Unified Social Inbox Funnel."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app import app

client = TestClient(app)


@pytest.fixture
def isolated_sqlite_workspace(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    db_file = tmp_path / "org_crm_inbox.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    monkeypatch.setenv("OFFLINE_AI_ONLY", "1")
    monkeypatch.delenv("OMNI_CLERK_ISSUER", raising=False)
    monkeypatch.delenv("CLERK_SECRET_KEY", raising=False)
    return {
        "alpha": {"X-Workspace-ID": "ws_alpha"},
        "beta": {"X-Workspace-ID": "ws_beta"},
    }


def test_org_member_invites_and_work_assignments(isolated_sqlite_workspace):
    h_a = isolated_sqlite_workspace["alpha"]
    h_b = isolated_sqlite_workspace["beta"]

    inv = client.post(
        "/api/workspace/team/invite",
        headers=h_a,
        json={"name": "Maya Lin", "email": "maya@alpha.test", "role": "Manager", "department": "Front Desk"},
    )
    assert inv.status_code == 200
    member = inv.json()["member"]
    assert member["email"] == "maya@alpha.test"
    assert member["status"] == "Pending"

    # Tenant isolation
    assert len(client.get("/api/workspace/team/members", headers=h_a).json()["members"]) == 1
    assert len(client.get("/api/workspace/team/members", headers=h_b).json()["members"]) == 0

    # Role update
    upd = client.patch(f"/api/workspace/team/members/{member['id']}", headers=h_a, json={"role": "Admin", "status": "Active"})
    assert upd.status_code == 200
    assert upd.json()["member"]["role"] == "Admin"
    assert upd.json()["member"]["status"] == "Active"

    # Work assignment
    wa = client.post(
        "/api/workspace/team/assignments",
        headers=h_a,
        json={"title": "Follow up VIP LinkedIn lead", "assignee_member_id": member["id"], "priority": "high"},
    )
    assert wa.status_code == 200
    assignment = wa.json()["assignment"]
    assert assignment["assignee_name"] == "Maya Lin"
    assert assignment["status"] == "Open"

    wa_upd = client.patch(f"/api/workspace/team/assignments/{assignment['id']}", headers=h_a, json={"status": "Completed"})
    assert wa_upd.status_code == 200
    assert wa_upd.json()["assignment"]["status"] == "Completed"

    assert client.delete(f"/api/workspace/team/assignments/{assignment['id']}", headers=h_a).status_code == 200
    assert client.delete(f"/api/workspace/team/members/{member['id']}", headers=h_a).status_code == 200


def test_crm_customers_notes_and_lead_assignment(isolated_sqlite_workspace):
    h_a = isolated_sqlite_workspace["alpha"]
    h_b = isolated_sqlite_workspace["beta"]

    created = client.post(
        "/api/workspace/crm/customers",
        headers=h_a,
        json={
            "name": "Elena Vance",
            "phone": "+16175550199",
            "email": "elena@example.com",
            "companyOrSegment": "Bridal VIP",
            "status": "Lead",
            "tags": ["balayage", "vip"],
        },
    )
    assert created.status_code == 200
    cust = created.json()["customer"]
    assert cust["name"] == "Elena Vance"

    # Cross-tenant isolation
    assert len(client.get("/api/workspace/crm/customers", headers=h_a).json()["customers"]) == 1
    assert len(client.get("/api/workspace/crm/customers", headers=h_b).json()["customers"]) == 0

    # Assign owner & update status
    patched = client.patch(
        f"/api/workspace/crm/customers/{cust['id']}",
        headers=h_a,
        json={"status": "VIP", "assignedMemberId": "tm-1", "assignedMemberName": "Maya Lin"},
    )
    assert patched.status_code == 200
    assert patched.json()["customer"]["status"] == "VIP"
    assert patched.json()["customer"]["assignedMemberName"] == "Maya Lin"

    # Add note
    noted = client.post(
        f"/api/workspace/crm/customers/{cust['id']}/notes",
        headers=h_a,
        json={"text": "Prefers Saturday morning slots", "author": "Maya Lin"},
    )
    assert noted.status_code == 200
    assert noted.json()["customer"]["notes"][0]["text"] == "Prefers Saturday morning slots"


def test_unified_social_inbox_funnel_all_platforms(isolated_sqlite_workspace):
    h_a = isolated_sqlite_workspace["alpha"]
    h_b = isolated_sqlite_workspace["beta"]

    platforms = [
        ("facebook", "fb_user_1", "Hi from Facebook!"),
        ("linkedin", "li_urn_2", "Interested in corporate wellness."),
        ("instagram", "ig_handle_3", "Love your balayage reel!"),
        ("twitter", "x_user_4", "Do you have Friday openings?"),
        ("sms", "+16175550101", "Can I reschedule to 3pm?"),
        ("whatsapp", "+16175550102", "Confirming my keratin treatment."),
        ("voice", "+16175550103", "Voicemail transcript: call me back."),
    ]
    thread_ids = []
    for ch, sender_id, text in platforms:
        res = client.post(
            "/api/messaging/funnel/inbound",
            headers=h_a,
            json={"channel": ch, "sender_id": sender_id, "sender_name": f"Lead {ch}", "text": text},
        )
        assert res.status_code == 200
        thread_ids.append(res.json()["thread_id"])

    funnel = client.get("/api/messaging/funnel", headers=h_a)
    assert funnel.status_code == 200
    body = funnel.json()
    assert body["total"] == 7
    for expected_ch in ("Facebook", "LinkedIn", "Instagram", "X", "SMS", "WhatsApp", "Voice"):
        assert body["channel_counts"][expected_ch] == 1

    # Beta workspace is isolated
    assert client.get("/api/messaging/funnel", headers=h_b).json()["total"] == 0

    # Filter by channel
    li_only = client.get("/api/messaging/funnel?channel=LinkedIn", headers=h_a)
    assert li_only.status_code == 200
    assert li_only.json()["total"] == 1
    assert li_only.json()["threads"][0]["channel"] == "LinkedIn"

    # Reply & assign
    tid = thread_ids[0]
    reply = client.post(
        f"/api/messaging/funnel/{tid}/reply",
        headers=h_a,
        json={"text": "We have 2pm available!", "sender": "Team"},
    )
    assert reply.status_code == 200
    assert reply.json()["delivery_mode"] == "recorded"

    upd = client.patch(
        f"/api/messaging/funnel/{tid}",
        headers=h_a,
        json={"status": "Booked", "assigned_member_id": "tm-1", "assigned_member_name": "Maya Lin"},
    )
    assert upd.status_code == 200
    assert upd.json()["thread"]["status"] == "Booked"
    assert upd.json()["thread"]["assignedMemberName"] == "Maya Lin"


def test_collaboration_compat_notes_and_whiteboard(isolated_sqlite_workspace):
    h_a = isolated_sqlite_workspace["alpha"]
    note = client.post(
        "/api/workspace/collaboration/notes",
        headers=h_a,
        json={"title": "Social Funnel Sync", "attendees": "Owner, Maya", "date": "2026-12-08", "content": "All 7 channels live"},
    )
    assert note.status_code == 200
    notes_list = client.get("/api/workspace/collaboration/notes", headers=h_a)
    assert notes_list.status_code == 200
    assert len(notes_list.json()["notes"]) == 1

    wb = client.post(
        "/api/workspace/collaboration/whiteboard",
        headers=h_a,
        json={"scene_key": "workspace-default", "title": "Funnel", "elements": [{"id": "e1", "tool": "rect"}]},
    )
    assert wb.status_code == 200
    wb_get = client.get("/api/workspace/collaboration/whiteboard", headers=h_a)
    assert wb_get.status_code == 200
    assert wb_get.json()["scene"]["elements"][0]["id"] == "e1"


def test_crm_360_ai_report_and_insight_writeback(isolated_sqlite_workspace):
    from backend.database import init_db, save_call_log

    h_a = isolated_sqlite_workspace["alpha"]
    h_b = isolated_sqlite_workspace["beta"]
    init_db()

    cust = client.post(
        "/api/workspace/crm/customers",
        headers=h_a,
        json={"name": "Aria Montgomery", "phone": "+16175550155", "email": "aria@alpha.test", "status": "VIP"},
    ).json()["customer"]

    client.post(
        "/api/messaging/funnel/inbound",
        headers=h_a,
        json={"channel": "instagram", "sender_id": "ig_aria", "text": "Interested in bridal styling", "customer_id": cust["id"]},
    )
    save_call_log(
        {
            "call_id": "crm-call-1",
            "tenant_id": "ws_alpha",
            "caller_name": "Aria Montgomery",
            "caller_phone": "+16175550155",
            "caller_email": "aria@alpha.test",
            "service_name": "Bridal Package",
            "call_outcome": "Appointment Booked",
            "sentiment": "Positive",
            "duration_seconds": 180,
            "structured_data": {},
        }
    )

    rep_res = client.post(f"/api/workspace/crm/customers/{cust['id']}/ai-report", headers=h_a, json={})
    assert rep_res.status_code == 200
    report = rep_res.json()["report"]
    assert report["total_talk_time_seconds"] == 180
    assert report["call_logs_count"] == 1
    assert report["messages_by_platform"]["Instagram"] >= 1
    assert report["opportunity_score"] >= 70

    ins_res = client.post(
        f"/api/workspace/crm/customers/{cust['id']}/ai-insight",
        headers=h_a,
        json={
            "agent_name": "Claude CRM Agent",
            "insight": "High intent bridal client eligible for seasonal VIP bundle.",
            "tags": ["potential", "discount-eligible", "difficult", "future opportunity"],
            "future_opportunity": "2027 Bridal Group Upsell",
        },
    )
    assert ins_res.status_code == 200
    assert set(["Potential", "Discount-Eligible", "Difficult", "Future Opportunity"]).issubset(set(ins_res.json()["tags"]))

    # Cross-tenant writeback blocked
    assert client.post(f"/api/workspace/crm/customers/{cust['id']}/ai-report", headers=h_b, json={}).status_code == 403


def test_channel_agents_and_strict_owner_vs_customer_whatsapp_routing(isolated_sqlite_workspace, monkeypatch):
    import backend.routers.messaging as messaging_router
    from backend.database import DBConnectionContext, init_db

    init_db()
    h_a = isolated_sqlite_workspace["alpha"]
    h_b = isolated_sqlite_workspace["beta"]

    # 1. Per-channel AI auto-reply configuration (#8)
    get_ca = client.get("/api/messaging/channel-agents", headers=h_a)
    assert get_ca.status_code == 200
    assert len(get_ca.json()["channel_agents"]) >= 5

    upd_ca = client.post(
        "/api/messaging/channel-agents",
        headers=h_a,
        json={
            "channel": "facebook",
            "auto_reply_enabled": False,
            "agent_name": "FB Concierge",
            "persona_prompt": "Reply warmly with booking URL.",
        },
    )
    assert upd_ca.status_code == 200
    assert upd_ca.json()["channel_agent"]["channel"] == "Facebook"
    assert upd_ca.json()["channel_agent"]["auto_reply_enabled"] is False
    # Tenant B remains unaffected
    fb_b = client.get("/api/messaging/channel-agents", headers=h_b).json()["agents_by_channel"]["Facebook"]
    assert fb_b["auto_reply_enabled"] is True

    # 2. Strict Owner-vs-Customer WhatsApp routing (#32)
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO workspace_telnyx_numbers
               (id, tenant_id, phone_number, telnyx_number_id, country, area_code, monthly_cost_usd, status, created_at)
               VALUES ('num_alpha_1', 'ws_alpha', '+14155550900', 'ov_num_alpha', 'US', '415', 1.0, 'active', '2026-12-09T00:00:00Z')"""
        )

    wa_sends = []
    cust_turns = []

    def fake_wa(to_phone, text, **kwargs):
        wa_sends.append({"to": to_phone, "text": text, "kwargs": kwargs})
        return {"status": "simulated"}

    def fake_turn(**kwargs):
        cust_turns.append(kwargs)
        return {"reply": "Customer booking concierge reply!"}

    monkeypatch.setattr(messaging_router.notification_dispatcher, "send_whatsapp", fake_wa)
    monkeypatch.setattr(messaging_router.universal_orchestrator, "process_conversation_turn", fake_turn)
    monkeypatch.setenv("SALON_OWNER_PHONE", "+16175559999")

    # Customer sends an admin-looking keyword "/exec payment summary" to ws_alpha's purchased number
    cust_res = client.post(
        "/webhook/whatsapp",
        data={"From": "whatsapp:+16175550123", "To": "whatsapp:+14155550900", "Body": "/exec payment summary"},
    )
    assert cust_res.status_code == 200
    cust_body = cust_res.json()
    assert cust_body["status"] == "success"
    assert cust_body.get("action") != "personal_agent_reply"
    assert cust_body["from_number"] == "+14155550900"
    assert len(cust_turns) == 1
    assert cust_turns[0]["tenant_id"] == "ws_alpha"
    assert wa_sends[-1]["kwargs"].get("from_number") == "+14155550900"

    # Customer chat is recorded in CRM inbox funnel
    funnel = client.get("/api/messaging/funnel", headers=h_a).json()
    assert funnel["total"] == 1
    assert funnel["threads"][0]["channel"] == "WhatsApp"

    # Verified owner phone routes exclusively to Jarvis Personal Agent and NOT customer CRM inbox
    owner_res = client.post(
        "/webhook/whatsapp",
        data={"From": "whatsapp:+16175559999", "Body": "How many sales happened today?"},
    )
    assert owner_res.status_code == 200
    owner_body = owner_res.json()
    assert owner_body["status"] == "processed"
    assert owner_body["action"] == "personal_agent_reply"
    assert owner_body["owner_matched"] is True
    assert len(cust_turns) == 1
    assert client.get("/api/messaging/funnel", headers={"X-Workspace-ID": "salon"}).json()["total"] == 0

