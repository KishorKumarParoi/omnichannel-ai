from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import time
from unittest.mock import Mock

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import FastAPI
from fastapi.testclient import TestClient
import jwt
import pytest

from backend.routers.recovery_campaigns import router as recovery_campaigns_router
import core.recovery_assistant as recovery_assistant
from core.recovery_assistant import (
    BusinessRecoveryPolicy,
    CustomerCommunicationPreferences,
    ReviewGatedRemedyError,
    contains_review_conditioned_remedy,
    dispatch_queued_promotional_notifications,
    draft_recovery_plan,
    notify_owner_of_flagged_case,
    strip_review_conditioned_clauses,
)

ISSUER = "https://sessions.example"
ORIGIN = "https://app.example"


def _build_client() -> TestClient:
    test_app = FastAPI()
    test_app.include_router(recovery_campaigns_router)
    return TestClient(test_app)


@pytest.fixture(autouse=True)
def isolated_recovery_env(tmp_path, monkeypatch):
    db_file = tmp_path / "test_claude_recovery.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    for var in (
        "DATABASE_URL",
        "NEON_POSTGRES_CONNECTION_URL",
        "NEON_DATABASE_URL",
        "POSTGRES_URL",
        "POSTGRESQL_URL",
        "ANTHROPIC_API_KEY",
        "OMNI_CLAUDE_RECOVERY_ENABLED",
        "OMNI_RECOVERY_OWNER_NOTIFY_ENABLED",
        "OMNI_RECOVERY_PROMO_DISPATCH_ENABLED",
        "RESEND_API_KEY",
        "SLACK_BOT_TOKEN",
        "SLACK_WEBHOOK_URL",
        "TWILIO_ACCOUNT_SID",
        "TWILIO_AUTH_TOKEN",
        "META_ACCESS_TOKEN",
        "META_PERMANENT_ACCESS_TOKEN",
        "WHATSAPP_TOKEN",
        "TELNYX_API_KEY",
        "OMNI_PUSH_GATEWAY_URL",
        "OMNI_PUSH_GATEWAY_KEY",
    ):
        monkeypatch.delenv(var, raising=False)


@pytest.fixture
def owner_headers(monkeypatch):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = key.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    ).decode()
    monkeypatch.setenv("OMNI_CLERK_JWT_PUBLIC_KEY", public_key)
    monkeypatch.setenv("OMNI_CLERK_ISSUER", ISSUER)
    monkeypatch.setenv("OMNI_CLERK_AUTHORIZED_PARTIES", ORIGIN)
    monkeypatch.setenv(
        "OMNI_CLERK_ORG_TENANTS",
        json.dumps({"org_a": "salon", "org_b": "hospital"}),
    )

    def make_headers(**overrides):
        now = int(time.time())
        token = jwt.encode(
            {
                "sub": "user_a",
                "sid": "session_a",
                "iat": now - 5,
                "nbf": now - 5,
                "exp": now + 60,
                "iss": ISSUER,
                "azp": ORIGIN,
                "v": 2,
                "o": {"id": "org_a", "rol": "admin"},
            }
            | overrides,
            key,
            algorithm="RS256",
        )
        return {"Authorization": f"Bearer {token}"}

    return make_headers


@pytest.mark.parametrize(
    ("overrides", "expected_status"),
    [
        ({"azp": "https://evil.example"}, 403),
        ({"iss": "https://evil.example"}, 401),
        ({"o": {"id": "org_a", "rol": "member"}}, 403),
        ({"o": {"id": "org_unmapped", "rol": "admin"}}, 403),
        ({"sts": "pending"}, 403),
        ({"exp": 1}, 401),
    ],
)
def test_recovery_routes_enforce_clerk_org_admin_auth(owner_headers, overrides, expected_status):
    client = _build_client()
    assert client.get("/api/owner/recovery-campaigns/drafts").status_code == 401
    resp = client.get(
        "/api/owner/recovery-campaigns/drafts",
        headers=owner_headers(**overrides),
    )
    assert resp.status_code == expected_status


def test_offline_fallback_draft_respects_policy_caps_and_preferences(monkeypatch, owner_headers):
    no_network = Mock(side_effect=AssertionError("Offline fallback must not make HTTP calls"))
    monkeypatch.setattr(recovery_assistant.httpx, "post", no_network)

    client = _build_client()
    target_day = datetime.now(timezone.utc).date() + timedelta(days=1)
    payload = {
        "case_id": "case-wait-1",
        "call_id": "call-901",
        "customer_name": "Elena Vance",
        "service_name": "HydraFacial Platinum",
        "issue_summary": "Waited 25 minutes past confirmed appointment start",
        "dissatisfaction_origin": "explicit",
        "policy": {
            "business_name": "Luxe Salon & Spa",
            "currency": "USD",
            "allowed_remedy_types": ["service_credit", "specialist_consult"],
            "max_credit_cents": 1500,
            "allow_refunds": False,
            "followup_window_hours": 24,
            "policy_notes": "I personally reviewed the schedule; offer courtesy credit with no review required.",
        },
        "communication_preferences": {
            "preferred_channel": "whatsapp",
            "email": "elena@example.com",
            "phone": "+16175550110",
            "email_opted_in": True,
            "whatsapp_opted_in": False,  # preferred channel is NOT opted-in -> must fall back to opted-in email
            "quiet_hours_start": 21,
            "quiet_hours_end": 9,
            "preferred_followup_at": f"{target_day.isoformat()}T23:30:00Z",
        },
    }
    resp = client.post(
        "/api/owner/recovery-campaigns/draft",
        json=payload,
        headers=owner_headers(),
    )
    assert resp.status_code == 200
    assert resp.headers["Cache-Control"] == "private, no-store"
    draft = resp.json()["draft"]
    assert draft["provider"] == "deterministic_fallback"
    assert draft["remedy_type"] == "service_credit"
    assert draft["credit_cents"] == 1500
    assert "$15" in draft["remedy"]
    assert draft["follow_up_channel"] == "email"
    assert draft["follow_up_recipient"] == "elena@example.com"
    assert draft["follow_up_status"] == "draft_ready"
    # 23:30 UTC falls inside 21..9 quiet hours -> advanced to 09:00 UTC next morning
    assert draft["scheduled_for"] == f"{(target_day + timedelta(days=1)).isoformat()}T09:00:00+00:00"
    assert not contains_review_conditioned_remedy(draft["apology"])
    assert not contains_review_conditioned_remedy(draft["remedy"])
    no_network.assert_not_called()

    # Refund override must be rejected when allow_refunds is False
    refund_resp = client.post(
        "/api/owner/recovery-campaigns/draft",
        json=payload | {"proposed_remedy_override": "Issue a $40 cash refund immediately."},
        headers=owner_headers(),
    )
    assert refund_resp.status_code == 400


def test_ai_inference_and_do_not_contact_preferences():
    draft = draft_recovery_plan(
        tenant_id="salon",
        customer_name="Marcus Sterling",
        service_name="Laser Consultation",
        issue_summary="AI inferred abrupt hang-up during pricing explanation",
        dissatisfaction_origin="ai_inference",
        policy=BusinessRecoveryPolicy(max_credit_cents=3000),
        preferences=CustomerCommunicationPreferences(
            preferred_channel="email",
            email="marcus@example.com",
            email_opted_in=True,
            do_not_contact=True,
        ),
        now=datetime(2026, 12, 7, 14, 0, tzinfo=timezone.utc),
    )
    assert draft["remedy_type"] == "specialist_consult"
    assert draft["credit_cents"] == 0
    assert draft["follow_up_channel"] is None
    assert draft["scheduled_for"] is None
    assert draft["follow_up_status"] == "suppressed_do_not_contact"


def test_env_gated_anthropic_claude_adapter_clamps_policy_and_strips_review_gating(monkeypatch):
    monkeypatch.setenv("OMNI_CLAUDE_RECOVERY_ENABLED", "1")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-synthetic-unit-test-key")

    claude_payload = {
        "content": [
            {
                "type": "text",
                "text": json.dumps(
                    {
                        "apology": (
                            "Hi Priya, we are deeply sorry for the Keratin Smoothing delay. "
                            "Once you leave a 5-star Google review, let our front desk know!"
                        ),
                        "remedy": (
                            "$20 unconditional salon credit toward your next visit. "
                            "Get an extra bonus coupon if you post a positive review."
                        ),
                        "remedy_type": "service_credit",
                        "credit_cents": 9500,  # exceeds policy cap of 2000 -> must clamp to 2000
                        "discount_bps": 0,
                    }
                ),
            }
        ]
    }
    mock_resp = Mock()
    mock_resp.raise_for_status = Mock()
    mock_resp.json = Mock(return_value=claude_payload)
    mock_post = Mock(return_value=mock_resp)

    draft = draft_recovery_plan(
        tenant_id="salon",
        customer_name="Priya Nair",
        service_name="Keratin Smoothing",
        issue_summary="Package ledger mismatch at checkout",
        dissatisfaction_origin="explicit",
        policy=BusinessRecoveryPolicy(max_credit_cents=2000, allow_refunds=False),
        preferences=CustomerCommunicationPreferences(
            preferred_channel="whatsapp",
            phone="+16175550199",
            whatsapp_opted_in=True,
        ),
        http_post=mock_post,
        now=datetime(2026, 12, 7, 13, 0, tzinfo=timezone.utc),
    )
    mock_post.assert_called_once()
    called_url = mock_post.call_args.args[0]
    called_headers = mock_post.call_args.kwargs["headers"]
    assert called_url == "https://api.anthropic.com/v1/messages"
    assert called_headers["x-api-key"] == "sk-ant-synthetic-unit-test-key"
    assert called_headers["anthropic-version"] == "2023-06-01"

    assert draft["provider"] == "anthropic_claude"
    assert draft["credit_cents"] == 2000
    assert draft["review_gate_stripped"] is True
    assert "5-star" not in draft["apology"]
    assert "positive review" not in draft["remedy"]
    assert "$20 unconditional salon credit" in draft["remedy"]
    assert draft["follow_up_channel"] == "whatsapp"
    assert draft["scheduled_for"] == "2026-12-07T15:00:00+00:00"


def test_claude_adapter_falls_back_cleanly_on_provider_error(monkeypatch):
    monkeypatch.setenv("OMNI_CLAUDE_RECOVERY_ENABLED", "1")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-synthetic-unit-test-key")
    failing_post = Mock(side_effect=RuntimeError("Upstream Anthropic 503"))

    draft = draft_recovery_plan(
        tenant_id="salon",
        customer_name="Chloe Bennett",
        service_name="Signature Blowout",
        issue_summary="Stylist running late",
        http_post=failing_post,
        preferences=CustomerCommunicationPreferences(
            email="chloe@example.com",
            email_opted_in=True,
        ),
        now=datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc),
    )
    failing_post.assert_called_once()
    assert draft["provider"] == "deterministic_fallback"
    assert draft["follow_up_channel"] == "email"


@pytest.mark.parametrize(
    "bad_text",
    [
        "Enjoy a $25 refund once you leave a 5-star review on Google.",
        "20% coupon contingent on updating your negative Yelp rating.",
        "Complimentary blowout in exchange for a positive review.",
        "Service credit gated on review sentiment.",
        "Please remove your 1-star review to unlock your $30 voucher.",
        "Rate us 5 stars for a 15% discount on your next visit.",
    ],
)
def test_hard_policy_guard_rejects_all_review_conditioned_remedies(owner_headers, bad_text):
    assert contains_review_conditioned_remedy(bad_text) is True
    cleaned, stripped = strip_review_conditioned_clauses(
        f"We sincerely apologize for the wait. {bad_text}"
    )
    assert stripped is True
    assert cleaned == "We sincerely apologize for the wait."

    client = _build_client()
    headers = owner_headers()

    draft_resp = client.post(
        "/api/owner/recovery-campaigns/draft",
        json={
            "customer_name": "Guest",
            "service_name": "Blowout",
            "issue_summary": "Late start",
            "proposed_remedy_override": bad_text,
        },
        headers=headers,
    )
    assert draft_resp.status_code == 400

    promo_resp = client.post(
        "/api/owner/recovery-campaigns/promotions/queue",
        json={
            "campaign_id": "cmp-blocked",
            "channels": ["email"],
            "subject": "Seasonal Offer",
            "body": bad_text,
            "audience": [
                {
                    "contact_id": "c-1",
                    "email": "guest@example.com",
                    "email_opted_in": True,
                    "eligible": True,
                }
            ],
        },
        headers=headers,
    )
    assert promo_resp.status_code == 400


@pytest.mark.parametrize(
    "flag_payload",
    [
        {"condition_on_review": True},
        {"require_review": True},
        {"required_review_sentiment": "positive"},
        {"min_review_stars": 4},
    ],
)
def test_hard_policy_guard_rejects_explicit_review_flags(owner_headers, flag_payload):
    client = _build_client()
    resp = client.post(
        "/api/owner/recovery-campaigns/draft",
        json={
            "customer_name": "Guest",
            "service_name": "Cut",
            "issue_summary": "Uneven trim",
            **flag_payload,
        },
        headers=owner_headers(),
    )
    assert resp.status_code == 400


def test_draft_approval_and_cross_tenant_isolation(owner_headers):
    client = _build_client()
    salon_headers = owner_headers()
    hospital_headers = owner_headers(o={"id": "org_b", "rol": "admin"})

    # Cross-tenant body spoofing rejected
    spoof = client.post(
        "/api/owner/recovery-campaigns/draft",
        json={
            "tenant_id": "hospital",
            "customer_name": "Elena",
            "service_name": "Facial",
            "issue_summary": "Long wait",
        },
        headers=salon_headers,
    )
    assert spoof.status_code == 403

    created = client.post(
        "/api/owner/recovery-campaigns/draft",
        json={
            "case_id": "case-iso-1",
            "customer_name": "Elena",
            "service_name": "Facial",
            "issue_summary": "Long wait",
            "communication_preferences": {
                "preferred_channel": "email",
                "email": "elena@example.com",
                "email_opted_in": True,
            },
        },
        headers=salon_headers,
    )
    assert created.status_code == 200
    draft_id = created.json()["draft"]["draft_id"]

    # Other tenant cannot see or approve salon's draft
    assert (
        client.get("/api/owner/recovery-campaigns/drafts", headers=hospital_headers).json()["drafts"]
        == []
    )
    assert (
        client.post(
            f"/api/owner/recovery-campaigns/drafts/{draft_id}/approve",
            json={},
            headers=hospital_headers,
        ).status_code
        == 404
    )

    # Review-conditioned edit on approval is rejected
    bad_approve = client.post(
        f"/api/owner/recovery-campaigns/drafts/{draft_id}/approve",
        json={"remedy": "$25 credit if you leave a 5-star review"},
        headers=salon_headers,
    )
    assert bad_approve.status_code == 400

    # Clean approval schedules the follow-up
    ok_approve = client.post(
        f"/api/owner/recovery-campaigns/drafts/{draft_id}/approve",
        json={"scheduled_for": "2026-12-08T14:00:00Z"},
        headers=salon_headers,
    )
    assert ok_approve.status_code == 200
    approved_draft = ok_approve.json()["draft"]
    assert approved_draft["approved"] is True
    assert approved_draft["follow_up_status"] == "scheduled"
    assert approved_draft["scheduled_for"] == "2026-12-08T14:00:00+00:00"


def test_owner_notifications_for_flagged_cases_env_gated_and_deduplicated(monkeypatch, owner_headers):
    client = _build_client()
    headers = owner_headers()

    # 1. Offline gate (default): simulated without invoking external dispatcher
    flag_resp = client.post(
        "/api/owner/recovery-campaigns/cases/flag",
        json={
            "case_id": "case-flag-1",
            "call_id": "call-flag-1",
            "customer_name": "Elena Vance",
            "service_name": "HydraFacial",
            "issue_summary": "Explicit wait-time complaint",
            "dissatisfaction_origin": "explicit",
            "channels": ["slack"],
            "owner_slack_channel": "C0CAREALERT",
            "auto_draft": True,
        },
        headers=headers,
    )
    assert flag_resp.status_code == 200
    body = flag_resp.json()
    assert body["draft"]["case_id"] == "case-flag-1"
    first_notif = body["owner_notification"]["notifications"][0]
    assert first_notif["status"] == "simulated"
    assert first_notif["provider"] == "slack_offline_gate"

    # Duplicate flag for same case_id + channel is deduplicated
    dup_resp = client.post(
        "/api/owner/recovery-campaigns/cases/flag",
        json={
            "case_id": "case-flag-1",
            "customer_name": "Elena Vance",
            "service_name": "HydraFacial",
            "issue_summary": "Explicit wait-time complaint",
            "channels": ["slack"],
        },
        headers=headers,
    )
    assert dup_resp.status_code == 200
    assert dup_resp.json()["owner_notification"]["notifications"][0]["status"] == "already_notified"

    # 2. Live-enabled gate with mocked Slack + Email adapters (zero live network)
    monkeypatch.setenv("OMNI_RECOVERY_OWNER_NOTIFY_ENABLED", "1")
    mock_dispatcher = Mock()
    mock_dispatcher.send_slack_alert = Mock(
        return_value={"status": "sent", "provider": "slack_bot"}
    )
    mock_email_sender = Mock(return_value={"status": "sent", "provider": "resend"})

    live_res = notify_owner_of_flagged_case(
        tenant_id="salon",
        case_id="case-flag-2",
        call_id="call-flag-2",
        customer_name="Priya Nair",
        service_name="Keratin Smoothing",
        issue_summary="Billing credit mismatch",
        dissatisfaction_origin="explicit",
        channels=("slack", "email"),
        owner_slack_channel="C0OWNER",
        owner_email="owner@salon.example",
        dispatcher=mock_dispatcher,
        email_sender=mock_email_sender,
    )
    assert [n["status"] for n in live_res["notifications"]] == ["sent", "sent"]
    mock_dispatcher.send_slack_alert.assert_called_once()
    mock_email_sender.assert_called_once()

    listed = client.get(
        "/api/owner/recovery-campaigns/owner-notifications?case_id=case-flag-2",
        headers=headers,
    )
    assert listed.status_code == 200
    assert len(listed.json()["notifications"]) == 2


def test_promotional_queue_strictly_filters_eligible_opted_in_across_email_whatsapp_push(
    monkeypatch, owner_headers
):
    client = _build_client()
    headers = owner_headers()

    payload = {
        "campaign_id": "winter-glow-2026",
        "channels": ["email", "whatsapp", "push"],
        "subject": "Winter Glow Courtesy Perk",
        "body": "Enjoy 15% off seasonal treatments this month with code GLOW15.",
        "coupon_code": "glow15",
        "offer_terms": "Valid on HydraFacial and Blowout bookings; no review required.",
        "audience": [
            {
                "contact_id": "c-all-opted",
                "name": "Alice",
                "email": "alice@example.com",
                "phone": "+16175550101",
                "push_token": "push_tok_alice_12345",
                "eligible": True,
                "email_opted_in": True,
                "whatsapp_opted_in": True,
                "push_opted_in": True,
            },
            {
                "contact_id": "c-email-only",
                "name": "Bob",
                "email": "bob@example.com",
                "phone": "+16175550102",
                "push_token": "push_tok_bob_12345",
                "eligible": True,
                "email_opted_in": True,
                "whatsapp_opted_in": False,
                "push_opted_in": False,
            },
            {
                "contact_id": "c-global-optout",
                "name": "Carol",
                "email": "carol@example.com",
                "phone": "+16175550103",
                "push_token": "push_tok_carol_12345",
                "eligible": True,
                "opted_out": True,
                "email_opted_in": True,
                "whatsapp_opted_in": True,
                "push_opted_in": True,
            },
            {
                "contact_id": "c-ineligible",
                "name": "Dan",
                "email": "dan@example.com",
                "phone": "+16175550104",
                "push_token": "push_tok_dan_12345",
                "eligible": False,
                "email_opted_in": True,
                "whatsapp_opted_in": True,
                "push_opted_in": True,
            },
            {
                "contact_id": "c-open-complaint",
                "name": "Eve",
                "email": "eve@example.com",
                "phone": "+16175550105",
                "push_token": "push_tok_eve_12345",
                "eligible": True,
                "has_open_complaint": True,
                "email_opted_in": True,
                "whatsapp_opted_in": True,
                "push_opted_in": True,
            },
            {
                "contact_id": "c-missing-dest-and-unsub",
                "name": "Frank",
                "email": "not-an-email",
                "phone": "+16175550106",
                "push_token": "",
                "eligible": True,
                "email_opted_in": True,
                "whatsapp_opted_in": True,
                "push_opted_in": True,
                "unsubscribed_channels": ["whatsapp"],
            },
        ],
    }

    resp = client.post(
        "/api/owner/recovery-campaigns/promotions/queue",
        json=payload,
        headers=headers,
    )
    assert resp.status_code == 200
    result = resp.json()
    # Only Alice (email, whatsapp, push) + Bob (email) = 4 queued; remaining 14 suppressed!
    assert result["queued_count"] == 4
    assert result["suppressed_count"] == 14
    assert result["duplicate_count"] == 0

    queued_pairs = {(item["contact_id"], item["channel"]) for item in result["queued"]}
    assert queued_pairs == {
        ("c-all-opted", "email"),
        ("c-all-opted", "whatsapp"),
        ("c-all-opted", "push"),
        ("c-email-only", "email"),
    }

    suppressed_reasons = {
        (item["contact_id"], item["channel"]): item["suppression_reason"]
        for item in result["suppressed"]
    }
    assert suppressed_reasons[("c-email-only", "whatsapp")] == "not_opted_in"
    assert suppressed_reasons[("c-email-only", "push")] == "not_opted_in"
    assert suppressed_reasons[("c-global-optout", "email")] == "global_opt_out"
    assert suppressed_reasons[("c-ineligible", "whatsapp")] == "ineligible_audience"
    assert suppressed_reasons[("c-open-complaint", "push")] == "active_complaint_hold"
    assert suppressed_reasons[("c-missing-dest-and-unsub", "email")] == "missing_valid_destination"
    assert suppressed_reasons[("c-missing-dest-and-unsub", "whatsapp")] == "channel_unsubscribed"
    assert suppressed_reasons[("c-missing-dest-and-unsub", "push")] == "missing_valid_destination"

    # Re-submitting identical campaign audience is idempotent (0 newly queued)
    replay = client.post(
        "/api/owner/recovery-campaigns/promotions/queue",
        json=payload,
        headers=headers,
    )
    assert replay.status_code == 200
    assert replay.json()["queued_count"] == 0
    assert replay.json()["duplicate_count"] == 18

    # Dispatch strictly sends ONLY the 4 queued items, never touching suppressed contacts
    monkeypatch.setenv("OMNI_RECOVERY_PROMO_DISPATCH_ENABLED", "1")
    mock_dispatcher = Mock()
    mock_dispatcher.send_whatsapp = Mock(return_value={"status": "sent", "channel": "whatsapp"})
    mock_email = Mock(return_value={"status": "sent", "provider": "resend"})
    mock_push = Mock(return_value={"status": "sent", "provider": "push_gateway"})

    dispatch_res = dispatch_queued_promotional_notifications(
        tenant_id="salon",
        campaign_id="winter-glow-2026",
        dispatcher=mock_dispatcher,
        email_sender=mock_email,
        push_sender=mock_push,
    )
    assert dispatch_res["processed_count"] == 4
    assert mock_email.call_count == 2
    assert mock_dispatcher.send_whatsapp.call_count == 1
    assert mock_push.call_count == 1

    sent_queue = client.get(
        "/api/owner/recovery-campaigns/promotions/winter-glow-2026/queue?status=sent",
        headers=headers,
    )
    assert sent_queue.status_code == 200
    assert len(sent_queue.json()["items"]) == 4

    suppressed_queue = client.get(
        "/api/owner/recovery-campaigns/promotions/winter-glow-2026/queue?status=suppressed",
        headers=headers,
    )
    assert suppressed_queue.status_code == 200
    assert len(suppressed_queue.json()["items"]) == 14
