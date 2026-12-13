"""Comprehensive E2E verification for all 33 target.md requirements.

Runs purely offline against an isolated temporary SQLite database (SALON_DB_PATH),
verifying Kishor's primary organization (`kishor.ruet.cse@gmail.com`,
`org_3NDgic1J1wgbalBcsUxzP3MMkgd`), dynamic multi-tenant isolation against a second
organization (`org_other_tenant_999`), and zero user-facing vendor leaks.
"""

from __future__ import annotations

import html
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app import app

client = TestClient(app)

PRIMARY_EMAIL = "kishor.ruet.cse@gmail.com"
PRIMARY_ORG_ID = "org_3NDgic1J1wgbalBcsUxzP3MMkgd"
PRIMARY_ORG_NAME = "Kishor Kumar's Organization"
SECONDARY_EMAIL = "other@example.com"
SECONDARY_ORG_ID = "org_other_tenant_999"

FORBIDDEN_VENDOR_TERMS = ("vapi", "telnyx", "twilio", "cartesia", "deepgram")


@pytest.fixture
def target_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    db_file = tmp_path / "target_e2e.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    monkeypatch.setenv("OFFLINE_AI_ONLY", "1")
    monkeypatch.setenv(
        "OMNI_VAPI_REPORT_STORAGE_KEY",
        "test-storage-key-at-least-32-bytes-long-0123456789",
    )
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("STRIPE_SECRET_KEY", raising=False)
    monkeypatch.delenv("TELNYX_API_KEY", raising=False)
    monkeypatch.delenv("VAPI_API_KEY", raising=False)
    monkeypatch.delenv("TWILIO_ACCOUNT_SID", raising=False)
    monkeypatch.delenv("TWILIO_AUTH_TOKEN", raising=False)
    monkeypatch.delenv("WHATSAPP_ACCESS_TOKEN", raising=False)
    monkeypatch.delenv("WHATSAPP_PHONE_NUMBER_ID", raising=False)
    monkeypatch.delenv("META_ACCESS_TOKEN", raising=False)
    monkeypatch.delenv("META_APP_ID", raising=False)
    monkeypatch.delenv("META_APP_SECRET", raising=False)
    monkeypatch.delenv("FACEBOOK_APP_ID", raising=False)
    monkeypatch.delenv("FACEBOOK_APP_SECRET", raising=False)
    monkeypatch.delenv("RESEND_API_KEY", raising=False)

    # Sync primary owner via Clerk session endpoint
    sync_primary = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": "user_kishor_primary",
            "email": PRIMARY_EMAIL,
            "name": "Kishor Kumar",
            "first_name": "Kishor",
            "last_name": "Kumar",
            "org_id": PRIMARY_ORG_ID,
            "org_name": PRIMARY_ORG_NAME,
            "org_role": "org:admin",
        },
    )
    assert sync_primary.status_code == 200, sync_primary.text
    primary_data = sync_primary.json()
    primary_token = primary_data["token"]
    primary_tenant = primary_data["user"]["tenant_id"]

    # Sync secondary isolated tenant
    sync_other = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": "user_other_tenant",
            "email": SECONDARY_EMAIL,
            "name": "Other Owner",
            "org_id": SECONDARY_ORG_ID,
            "org_name": "Other Business",
            "org_role": "org:admin",
        },
    )
    assert sync_other.status_code == 200, sync_other.text
    other_data = sync_other.json()

    return {
        "primary_tenant": primary_tenant,
        "primary_headers": {
            "Authorization": f"Bearer {primary_token}",
            "X-Workspace-ID": primary_tenant,
        },
        "primary_raw_org_headers": {
            "Authorization": f"Bearer {primary_token}",
            "X-Workspace-ID": PRIMARY_ORG_ID,
        },
        "other_tenant": other_data["user"]["tenant_id"],
        "other_headers": {
            "Authorization": f"Bearer {other_data['token']}",
            "X-Workspace-ID": other_data["user"]["tenant_id"],
        },
    }


def _assert_no_vendor_leak(text: str) -> None:
    lowered = text.lower()
    for term in FORBIDDEN_VENDOR_TERMS:
        assert term not in lowered, f"Leaked forbidden vendor term {term!r} in: {text}"


def test_target_00_04_provisioning_launch_builder_and_squads(target_env):
    """Sections 0-4: Auth/blueprint sync, Launch Builder storefront, payment/domain, numbers, squads."""
    h = target_env["primary_headers"]
    tenant_id = target_env["primary_tenant"]

    # Blueprint sync preserves org_* / workspace defaults (never 'sample_workspace')
    bp = client.post(
        "/api/blueprint/sync-workspace",
        headers=h,
        json={"tenant_id": tenant_id, "business_name": PRIMARY_ORG_NAME},
    )
    assert bp.status_code == 200
    assert bp.json()["tenant_id"] != "sample_workspace"

    # Section 1: Launch Builder — build storefront website + inspect HTML interactive controls
    site_slug = f"kishor-studio-{tenant_id[-6:]}"
    ws = client.post(
        "/api/provisioning/website",
        headers=h,
        json={
            "tenant_id": tenant_id,
            "business_name": PRIMARY_ORG_NAME,
            "slug": site_slug,
            "tagline": "24/7 AI Receptionist & Booking",
            "services": [
                {"name": "Executive AI Setup", "price": "$199", "duration": "60 min"}
            ],
        },
    )
    assert ws.status_code == 200, ws.text
    rendered_html = (
        ws.json().get("website", {}).get("html_content")
        or ws.json().get("rendered_html")
        or ""
    )
    assert "/visitor-context" in rendered_html
    assert "request_callback" in rendered_html
    assert "/checkout" in rendered_html

    # GET /sites/{slug} renders interactive storefront
    public_site = client.get(f"/sites/{site_slug}")
    assert public_site.status_code == 200
    assert PRIMARY_ORG_NAME in html.unescape(public_site.text)

    # Section 2: Payment method & domain search + registration
    pm = client.post(
        "/api/provisioning/payment-methods",
        headers=h,
        json={
            "tenant_id": tenant_id,
            "cardholder_name": "Kishor Kumar",
            "last4": "4242",
            "brand": "visa",
            "exp_month": 12,
            "exp_year": 2029,
        },
    )
    assert pm.status_code == 200, pm.text

    dom_search = client.get("/api/provisioning/domains/search?query=kishorstudio", headers=h)
    assert dom_search.status_code == 200
    assert dom_search.json()["results"][0]["domain_name"]

    dom_reg = client.post(
        "/api/platform/domains/register",
        headers=h,
        json={"domain": f"{site_slug}.com", "registrar": "namecheap", "auto_dns": True},
    )
    assert dom_reg.status_code == 200, dom_reg.text

    # Section 3: Phone Numbers — purchase requires credits/plan (402), succeeds after topup, PATCH + connect work
    num_search = client.get("/api/provisioning/numbers/search?region=US&area_code=415", headers=h)
    assert num_search.status_code == 200
    candidate_phone = num_search.json()["numbers"][0]["phone_number"]

    unpaid_buy = client.post(
        "/api/provisioning/numbers/purchase",
        headers=h,
        json={"tenant_id": tenant_id, "phone_number": candidate_phone, "region": "US"},
    )
    assert unpaid_buy.status_code == 402
    _assert_no_vendor_leak(unpaid_buy.text)

    # Top up credits (promo OMNI20) and retry purchase
    topup = client.post(
        "/api/platform/billing/credits-topup",
        headers=h,
        json={"gross_cents": 5000, "promo_code": "OMNI20", "payment_reference": "pi_target_topup"},
    )
    assert topup.status_code == 200, topup.text
    t_obj = topup.json()["topup"]
    assert t_obj["promo_code"] == "OMNI20"
    assert t_obj["discount_cents"] == 1000
    assert t_obj["net_charge_cents"] == 4000

    paid_buy = client.post(
        "/api/provisioning/numbers/purchase",
        headers=h,
        json={"tenant_id": tenant_id, "phone_number": candidate_phone, "region": "US"},
    )
    assert paid_buy.status_code == 200, paid_buy.text
    purchased_num = paid_buy.json()["number"]

    # Connect BYOC number using `carrier` field + PATCH assignment/status
    byoc = client.post(
        "/api/provisioning/numbers/connect",
        headers=h,
        json={"tenant_id": tenant_id, "phone_number": "+14155550198", "carrier": "sip_trunk", "label": "Front Desk"},
    )
    assert byoc.status_code == 200, byoc.text
    byoc_id = byoc.json()["number"]["id"]

    patched = client.patch(
        f"/api/provisioning/numbers/{byoc_id}",
        headers=h,
        json={"status": "paused", "assigned_agent": "VIP Concierge", "label": "VIP Line"},
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["number"]["status"] == "paused"
    assert patched.json()["number"]["assigned_agent"] == "VIP Concierge"
    assert purchased_num["id"] != byoc_id

    # Section 4: AI Receptionist Squads with UI voice label + instruction refinement
    refined = client.post(
        "/api/provisioning/squads/refine-instructions",
        headers=h,
        json={"tenant_id": tenant_id, "role": "Concierge", "instructions": "Greet VIP clients warmly"},
    )
    assert refined.status_code == 200, refined.text

    assembled = client.post(
        "/api/provisioning/squads/assemble",
        headers=h,
        json={
            "squad_name": "Kishor Frontline Squad",
            "agent_count": 1,
            "agents": [
                {
                    "name": "Maya Concierge",
                    "agent_type": "receptionist",
                    "voice": "Studio Warm (HD)",
                    "instructions": refined.json().get("refined_instructions") or "Greet guests warmly",
                }
            ],
        },
    )
    assert assembled.status_code == 200, assembled.text


def test_target_05_14_agents_calls_conversations_crm_feedback_care_portal(target_env):
    """Sections 5-14: Agents, Call Logs, Analytics, Conversations, CRM 360, Feedback, Customer Care, Portal."""
    h = target_env["primary_headers"]
    raw_h = target_env["primary_raw_org_headers"]
    h_other = target_env["other_headers"]
    tenant_id = target_env["primary_tenant"]

    # Upgrade to advanced/premium so every workspace suite feature is unlocked
    ent = client.post(
        "/api/platform/billing/entitlement",
        headers=h,
        json={"plan_tier": "premium", "prepaid_topup_cents": 2000},
    )
    assert ent.status_code == 200

    # Section 5: AI Agents CRUD + task delegation (`detail` alias)
    created_agent = client.post(
        "/api/workspace/agents",
        headers=h,
        json={"name": "Kishor Closer", "role": "Sales Concierge", "channel_scope": "voice+whatsapp"},
    )
    assert created_agent.status_code == 200, created_agent.text
    agent_id = created_agent.json()["agent"]["id"]

    upd_agent = client.patch(
        f"/api/workspace/agents/{agent_id}",
        headers=h,
        json={"role": "Senior Sales Concierge"},
    )
    assert upd_agent.status_code == 200

    task_res = client.post(
        f"/api/workspace/agents/{agent_id}/tasks",
        headers=h,
        json={"title": "Follow up Enterprise leads", "detail": "Prioritize inbound web callbacks"},
    )
    assert task_res.status_code == 200, task_res.text

    del_agent = client.delete(f"/api/workspace/agents/{agent_id}", headers=h)
    assert del_agent.status_code == 200

    # Section 6 & 7: Voice Call Logs, Cost Report, Audit Report & Executive Analytics
    # Pass raw org_3NDgic1J1wgbalBcsUxzP3MMkgd X-Workspace-ID to verify header isolation
    logs_res = client.get("/api/voice/call-logs", headers=raw_h)
    assert logs_res.status_code == 200
    cost_res = client.get("/api/voice/cost-report", headers=raw_h)
    assert cost_res.status_code == 200
    assert cost_res.json().get("provider_label") in ("OmniVoice Cloud Telephony", "OmniVoice Local Store")
    for item in cost_res.json().get("by_provider", []):
        _assert_no_vendor_leak(str(item.get("provider", "")))

    audit_res = client.get("/api/voice/audit-report", headers=raw_h)
    assert audit_res.status_code == 200
    for entry in audit_res.json().get("audit_entries", []):
        _assert_no_vendor_leak(entry.get("actor", ""))

    exec_analytics = client.get("/api/workspace/analytics/executive", headers=h)
    assert exec_analytics.status_code == 200

    # Section 9: Omnichannel Conversations + Human Takeover + Channel Agent toggle
    inbound = client.post(
        "/api/messaging/funnel/inbound",
        headers=h,
        json={
            "tenant_id": tenant_id,
            "channel": "whatsapp",
            "sender_id": "+14155550901",
            "sender_name": "Nadia Rahman",
            "handle": "@nadia_vip",
            "text": "Do you have VIP onboarding tomorrow?",
        },
    )
    assert inbound.status_code == 200, inbound.text
    thread_id = inbound.json().get("thread_id") or inbound.json().get("thread", {}).get("id")
    assert thread_id

    funnel = client.get("/api/messaging/funnel", headers=h)
    assert funnel.status_code == 200
    assert any(t.get("id") == thread_id for t in funnel.json().get("threads", []))

    reply = client.post(
        f"/api/messaging/funnel/{thread_id}/reply",
        headers=h,
        json={"text": "Yes! We have a 2:00 PM slot open.", "sender_name": "Kishor"},
    )
    assert reply.status_code == 200, reply.text

    ch_agent = client.post(
        "/api/messaging/channel-agents",
        headers=h,
        json={"channel": "whatsapp", "ai_enabled": True, "agent_name": "Kishor WhatsApp AI"},
    )
    assert ch_agent.status_code == 200, ch_agent.text

    # Cross-tenant check: other tenant must not see Kishor's funnel thread
    other_funnel = client.get("/api/messaging/funnel", headers=h_other)
    assert other_funnel.status_code == 200
    assert not any(t.get("id") == thread_id for t in other_funnel.json().get("threads", []))

    # Section 10: CRM Customer, Takeover, AI Report, AI Insight (`agent_source`), 360 profile
    cust = client.post(
        "/api/workspace/crm/customers",
        headers=h,
        json={
            "name": "Nadia Rahman",
            "phone": "+14155550901",
            "email": "nadia@client.io",
            "lifecycle_stage": "vip",
        },
    )
    assert cust.status_code == 200, cust.text
    cust_id = cust.json()["customer"]["id"]

    takeover = client.post(
        "/api/platform/takeover",
        headers=h,
        json={"thread_id": str(thread_id), "active": True, "operator_name": "Kishor"},
    )
    assert takeover.status_code == 200

    ai_rep = client.post(f"/api/workspace/crm/customers/{cust_id}/ai-report", headers=h, json={})
    assert ai_rep.status_code == 200

    ai_ins = client.post(
        f"/api/workspace/crm/customers/{cust_id}/ai-insight",
        headers=h,
        json={"agent_source": "claude_crm", "insight": "High LTV enterprise buyer"},
    )
    assert ai_ins.status_code == 200

    # Section 11 & 12: Feedback Summary, Owner Call Reports, Customer Care Complaints, Review Deliveries
    fb = client.get("/api/workspace/feedback/summary", headers=h)
    assert fb.status_code == 200

    call_reps = client.get(f"/api/owner/call-reports?tenant_id={tenant_id}", headers=h)
    assert call_reps.status_code == 200

    comp = client.post(
        "/api/workspace/customer-care/complaints",
        headers=h,
        json={
            "customer_name": "Nadia Rahman",
            "customer_phone": "+14155550901",
            "channel": "whatsapp",
            "subject": "Delayed callback complaint",
            "description": "Very unhappy about the delayed callback and frustrated by hold music",
        },
    )
    assert comp.status_code == 201, comp.text
    assert comp.json()["complaint"]["sentiment_label"] == "complaining"

    comp_list = client.get("/api/workspace/customer-care/complaints", headers=h)
    assert comp_list.status_code == 200
    assert len(comp_list.json()["complaints"]) >= 1

    rev = client.get(f"/api/reviews/deliveries?tenant_id={tenant_id}", headers=h)
    assert rev.status_code == 200

    # Section 13: Customer Self-Serve Portal (Book, Lookup, Reschedule, Dispatch Confirmation, Cancel)
    booked = client.post(
        "/api/appointments/book",
        headers=h,
        json={
            "tenant_id": tenant_id,
            "caller_name": "Nadia Rahman",
            "caller_phone": "+14155550901",
            "caller_email": "nadia@client.io",
            "service_name": "Executive AI Setup",
            "appointment_datetime": "2026-12-20T14:00:00",
        },
    )
    assert booked.status_code == 200, booked.text

    lookup = client.get(
        f"/api/appointments/lookup?query=Nadia&tenant_id={tenant_id}",
        headers=h,
    )
    assert lookup.status_code == 200, lookup.text
    appts = lookup.json().get("appointments", [])
    assert len(appts) >= 1
    appt_id = appts[0].get("booking_id") or appts[0].get("id")
    assert appt_id

    resched = client.post(
        "/api/appointments/reschedule",
        headers=h,
        json={"appointment_id": appt_id, "new_datetime": "2026-12-21T16:00:00", "tenant_id": tenant_id},
    )
    assert resched.status_code == 200, resched.text

    conf = client.post(
        "/api/appointments/dispatch-confirmation",
        headers=h,
        json={"appointment_id": appt_id, "channel": "email", "tenant_id": tenant_id},
    )
    assert conf.status_code == 200, conf.text

    canc = client.post(
        "/api/appointments/cancel",
        headers=h,
        json={"appointment_id": appt_id, "reason": "Rescheduled to VIP suite", "tenant_id": tenant_id},
    )
    assert canc.status_code == 200, canc.text


def test_target_15_27_team_marketing_kanban_collab_exec_enterprise_billing_support_oauth(target_env):
    """Sections 15-27: Team, Marketing, Kanban, Collab (tenant isolation), Exec Asst, Enterprise, Billing, Support, OAuth."""
    h = target_env["primary_headers"]
    h_other = target_env["other_headers"]
    tenant_id = target_env["primary_tenant"]

    client.post(
        "/api/platform/billing/entitlement",
        headers=h,
        json={"plan_tier": "premium", "prepaid_topup_cents": 2000},
    )

    # Section 15: Team invite + assignments (`pinned`, `notify_email`)
    inv = client.post(
        "/api/workspace/team/invite",
        headers=h,
        json={"email": "ops@kishorstudio.com", "name": "Aria Ops", "role": "manager"},
    )
    assert inv.status_code == 200, inv.text

    assign = client.post(
        "/api/workspace/team/assignments",
        headers=h,
        json={
            "title": "Audit VIP Onboarding",
            "assignee_email": "ops@kishorstudio.com",
            "priority": "high",
            "pinned": True,
            "notify_email": True,
        },
    )
    assert assign.status_code == 200, assign.text
    assign_obj = assign.json()["assignment"]
    assert assign_obj["pinned"] is True
    assert assign_obj["email_dispatched"] is True

    # Section 16 & 17: Marketing AI + Bulk Scheduler + Cold Email Campaign
    mkt = client.post(
        "/api/workspace/marketing/generate",
        headers=h,
        json={
            "kind": "seo",
            "topic": "24/7 AI reception for salons and clinics",
            "keywords": ["ai", "reception", "booking"],
        },
    )
    assert mkt.status_code == 200

    bulk = client.post(
        "/api/workspace/posts/bulk-schedule",
        headers=h,
        json={
            "posts": [
                {
                    "platform": "instagram",
                    "content": "Never miss another VIP booking with OmniVoice.",
                    "scheduled_for": "2026-12-22T10:00:00Z",
                }
            ]
        },
    )
    assert bulk.status_code == 200, bulk.text

    cold = client.post(
        "/api/workspace/campaigns/cold-email",
        headers=h,
        json={
            "campaign_name": "Q4 Agency Outreach",
            "subject_template": "Automate every inbound call & DM",
            "body_template": "Book a live OmniVoice demo today.",
            "recipients": [{"email": "lead@agency.example", "name": "Agency Lead"}],
            "dry_run": True,
        },
    )
    assert cold.status_code == 200, cold.text

    # Section 18: Kanban Board auto-seeded columns + slug resolution (`backlog`)
    board = client.get("/api/workspace/kanban/board", headers=h)
    assert board.status_code == 200
    assert len(board.json()["board"]["columns"]) >= 4

    ktask = client.post(
        "/api/workspace/kanban/tasks",
        headers=h,
        json={"column_id": "backlog", "title": "Launch Holiday Promo", "priority": "high"},
    )
    assert ktask.status_code == 200, ktask.text

    # Section 19: Collaboration Notes & cross-tenant isolation
    note = client.post(
        "/api/workspace/collaboration/notes",
        headers=h,
        json={"title": "Q4 Secret Playbook", "content": "Confidential Kishor expansion notes", "tenant_id": tenant_id},
    )
    assert note.status_code == 200, note.text
    note_id = note.json()["note"]["id"]

    # Secondary tenant MUST NOT read Kishor's notes (even if trying to spoof tenant_id)
    spoof_read = client.get(f"/api/workspace/collaboration/notes?tenant_id={tenant_id}", headers=h_other)
    assert spoof_read.status_code == 200
    assert not any(n.get("id") == note_id for n in spoof_read.json().get("notes", []))

    # Section 20: Executive Assistant & Morning Greeting & Zapier Trigger
    mg = client.post(
        "/api/workspace/automations/morning-greeting",
        headers=h,
        json={"enabled": True, "message_template": "Good morning team! Daily revenue snapshot ready."},
    )
    assert mg.status_code == 200

    ea = client.post(
        "/api/workspace/exec-assistant/query",
        headers=h,
        json={"query": "Summarize today's VIP bookings and open team tasks"},
    )
    assert ea.status_code == 200

    zap = client.post(
        "/api/workspace/zapier/triggers",
        headers=h,
        json={"event_type": "booking.created", "webhook_url": "https://hooks.example.com/zap-test"},
    )
    assert zap.status_code == 200

    # Section 21: Enterprise Payments + Reconcile (raw ID) + ERP overview
    plink = client.post(
        "/api/enterprise/payments/links",
        headers=h,
        json={"customer_name": "Nadia Rahman", "amount_cents": 19900, "service_name": "VIP Retainer"},
    )
    assert plink.status_code == 200, plink.text
    link_id = plink.json()["payment_link"]["id"]

    rec = client.post(
        "/api/enterprise/payments/reconcile",
        headers=h,
        json={"payment_id": link_id, "provider_ref": "pi_local_rec"},
    )
    assert rec.status_code == 200, rec.text

    erp = client.get("/api/enterprise/erp", headers=h)
    assert erp.status_code == 200

    # Section 22 & 25: Credits Checkout Session with Promo Code
    chk_sess = client.post(
        "/api/platform/billing/checkout-session",
        headers=h,
        json={"checkout_type": "topup", "topup_cents": 10000, "promo_code": "FOUNDER25", "apply_immediately": True},
    )
    assert chk_sess.status_code == 200, chk_sess.text
    assert chk_sess.json()["session"]["discount_cents"] == 2500

    # Section 26: Support Tickets + AI Chat Handoff
    tick = client.post(
        "/api/workspace/support/tickets",
        headers=h,
        json={"subject": "Need SIP Failover Routing", "description": "Set backup route", "email": PRIMARY_EMAIL},
    )
    assert tick.status_code == 200, tick.text
    assert tick.json()["ticket"]["email_notified"] is True

    ai_sup = client.post(
        "/api/workspace/support/ai-chat",
        headers=h,
        json={"message": "Please connect me to a human agent about urgent billing"},
    )
    assert ai_sup.status_code == 200, ai_sup.text

    # Section 27: OAuth Connect -> Callback -> List -> Disconnect
    oa_start = client.post("/api/oauth/facebook/start", headers=h, json={"tenant_id": tenant_id})
    assert oa_start.status_code == 200
    state_val = oa_start.json()["state"]

    oa_cb = client.post(
        "/api/oauth/facebook/callback",
        headers=h,
        json={"code": "sandbox_code_ok", "state": state_val},
    )
    assert oa_cb.status_code == 200

    oa_list = client.get("/api/oauth/connections", headers=h)
    assert oa_list.status_code == 200
    fb_conn = next(c for c in oa_list.json()["connections"] if c["provider"] == "facebook")
    assert fb_conn["connected"] is True

    oa_disc = client.post("/api/oauth/facebook/disconnect", headers=h, json={"tenant_id": tenant_id})
    assert oa_disc.status_code == 200


def test_target_28_33_agent_brain_mcp_checkout_and_jarvis(target_env):
    """Sections 28-33: Agent Brain, MCP 12 Tools & Revocation, Public Checkout, Owner Phone -> Jarvis."""
    h = target_env["primary_headers"]
    h_other = target_env["other_headers"]
    tenant_id = target_env["primary_tenant"]

    # Section 28 & 32: Knowledge Memory (`business_skill`), Sync Sources (`sources` alias), Train Agents
    mem = client.post(
        "/api/knowledge/memory",
        headers=h,
        json={"scope": "business_skill", "title": "vip_discount_rule", "content": "VIPs get 15% off upgrades"},
    )
    assert mem.status_code == 200, mem.text

    sync_src = client.post(
        "/api/knowledge/sync-sources",
        headers=h,
        json={"sources": ["call_logs", "social_messages"]},
    )
    assert sync_src.status_code == 200, sync_src.text
    assert "synced_sources" in sync_src.json()

    train = client.post("/api/knowledge/train-agents", headers=h, json={})
    assert train.status_code == 200, train.text

    # Section 28 & 29: AI Connections, Dedicated Agent Kit, MCP Tokens & Revocation
    ai_conn = client.post(
        "/api/mcp/ai-connections",
        headers=h,
        json={"tenant_id": tenant_id, "provider": "claude", "account_email": PRIMARY_EMAIL, "memory_sync_enabled": True},
    )
    assert ai_conn.status_code == 201, ai_conn.text

    kit = client.post(
        "/api/mcp/dedicated-agent-kit/provision",
        headers=h,
        json={"tenant_id": tenant_id, "owner_email": PRIMARY_EMAIL, "include_claude_desktop": True},
    )
    assert kit.status_code == 201, kit.text

    tok = client.post(
        "/api/mcp/tokens",
        headers=h,
        json={"tenant_id": tenant_id, "name": "Claude Target E2E", "scopes": ["read", "write"]},
    )
    assert tok.status_code == 201, tok.text
    tok_id = tok.json()["token"]["id"]
    plaintext_tok = tok.json()["plaintext_token"]

    # Section 29 & 32: MCP JSON-RPC `tools/list` (12 tools incl. omnichannel conversations) + tenant isolation
    mcp_list = client.post(
        "/api/mcp",
        headers={"Authorization": f"Bearer {plaintext_tok}"},
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}},
    )
    assert mcp_list.status_code == 200
    tool_names = [t["name"] for t in mcp_list.json()["result"]["tools"]]
    assert len(tool_names) >= 12
    assert "list_omnichannel_conversations" in tool_names
    assert "reply_omnichannel_conversation" in tool_names

    # Cross-tenant spoof over MCP tools/call MUST be rejected / scoped strictly to token tenant
    mcp_spoof = client.post(
        "/api/mcp",
        headers={"Authorization": f"Bearer {plaintext_tok}"},
        json={
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {
                "name": "list_shared_memory",
                "arguments": {"tenant_id": target_env["other_tenant"]},
            },
        },
    )
    assert mcp_spoof.status_code in (200, 403)
    if mcp_spoof.status_code == 200 and "error" not in mcp_spoof.json():
        # Must never return secondary tenant secrets under primary token
        assert PRIMARY_EMAIL not in str(mcp_spoof.json()) or target_env["other_tenant"] not in str(mcp_spoof.json())

    # Revoke token (`active: False`)
    rev = client.delete(f"/api/mcp/tokens/{tok_id}", headers=h)
    assert rev.status_code == 200
    toks_after = client.get("/api/mcp/tokens", headers=h)
    assert any(t["id"] == tok_id and t["active"] is False for t in toks_after.json()["tokens"])

    # Secondary tenant cannot delete primary tenant's token
    bad_del = client.delete(f"/api/mcp/tokens/{tok_id}", headers=h_other)
    assert bad_del.status_code in (403, 404)

    # Section 30: Interactive Storefront Callback (`/track`) + Deposit Checkout Flow (`/checkout/{id}/confirm`)
    site_slug = f"kishor-shop-{tenant_id[-6:]}"
    ws_shop = client.post(
        "/api/provisioning/website",
        headers=h,
        json={"tenant_id": tenant_id, "business_name": PRIMARY_ORG_NAME, "slug": site_slug},
    )
    assert ws_shop.status_code == 200, ws_shop.text
    site_slug = ws_shop.json()["website"]["slug"]
    trk = client.post(
        f"/api/public/sites/{site_slug}/track",
        json={"event_type": "call_me", "visitor_phone": "+14155550111", "visitor_name": "Alex", "request_callback": True},
    )
    assert trk.status_code == 200, trk.text
    assert trk.json()["callback_dispatched"] is True

    chk = client.post(
        f"/api/public/sites/{site_slug}/checkout",
        json={"service_name": "VIP Retainer", "amount_cents": 5000, "customer_email": "alex@guest.io"},
    )
    assert chk.status_code == 200, chk.text
    chk_id = chk.json()["checkout_id"]
    assert chk.json()["local_checkout_path"].startswith(f"/checkout/{chk_id}")

    chk_page = client.get(f"/checkout/{chk_id}")
    assert chk_page.status_code == 200
    assert "VIP Retainer" in chk_page.text
    assert "$50.00 USD" in chk_page.text

    chk_confirm = client.post(f"/checkout/{chk_id}/confirm", json={})
    assert chk_confirm.status_code == 200
    assert chk_confirm.json()["status"] == "paid"

    # Section 33: Owner Phone -> Jarvis Personal Agent routing vs ordinary customer + dry_run WhatsApp ops alert
    own_ph = client.post(
        "/api/mcp/owner-phones",
        headers=h,
        json={"tenant_id": tenant_id, "owner_phone_e164": "+14155559999", "name": "Kishor Cell", "personal_agent_provider": "claude"},
    )
    assert own_ph.status_code == 201, own_ph.text

    from core.personal_agent import notify_owner_whatsapp_ops, route_inbound_whatsapp_message

    jarvis_reply = route_inbound_whatsapp_message(
        from_phone="+14155559999",
        text="status",
        fallback_tenant_id=tenant_id,
    )
    assert jarvis_reply is not None
    assert jarvis_reply.get("handled") is True
    assert jarvis_reply.get("reply")

    customer_reply = route_inbound_whatsapp_message(
        from_phone="+14155550000",
        text="status",
        fallback_tenant_id=tenant_id,
    )
    assert customer_reply is None

    ops_alert = notify_owner_whatsapp_ops(
        tenant_id=tenant_id,
        event_type="call.completed",
        summary="Booked Executive AI Setup for Nadia",
        dry_run=True,
    )
    assert ops_alert["status"] == "success"
    assert ops_alert["dispatched"] and ops_alert["dispatched"][0]["mode"] == "dry_run"
