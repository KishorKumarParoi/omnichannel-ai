"""Isolated security & concurrency tests for Issues #39, #40, and #44."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import time
from typing import Optional
from unittest.mock import Mock

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import FastAPI
from fastapi.testclient import TestClient
import jwt
import pytest
from pydantic import BaseModel

from backend.app import app as main_app
from backend.call_report_store import save_verified_call_report
from backend.coupon_redemption_store import list_coupon_redemptions
from backend.database import init_db, save_customer_profile
from backend import outbound_auth
from backend.outbound_auth import OutboundCallAuth, verify_outbound_tenant_auth
from backend.recovery_video_store import (
    purge_expired_recovery_videos,
    set_recovery_email_adapter_for_testing,
    set_s3_client_factory_for_testing,
)
from backend.routers import coupon_quotes
from backend.routers.customer_care import router as customer_care_router
from backend.routers.recovery_cases import router as recovery_cases_router

ISSUER = "https://clerk.omnivoice.test"
ORIGIN = "https://workspace.omnivoice.test"

# Valid ISO BMFF MP4 and Matroska/WebM container headers for realistic binary upload tests
VALID_MP4_BYTES = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom" + b"\x00" * 128
VALID_WEBM_BYTES = b"\x1a\x45\xdf\xa3\x9f\x42\x86\x81\x01\x42\xf7\x81\x01" + b"\x00" * 128


class _OutboundProbePayload(BaseModel):
    phone_number: str
    tenant_id: Optional[str] = "salon"


def _build_client() -> TestClient:
    test_app = FastAPI()
    existing_paths = {getattr(route, "path", None) for route in main_app.routes}
    if "/api/recovery/cases" in existing_paths:
        test_app.include_router(main_app.router)
    else:
        test_app.include_router(customer_care_router)
        test_app.include_router(coupon_quotes.router)
        test_app.include_router(recovery_cases_router)

    @test_app.post("/test/outbound-call")
    def _probe_outbound(payload: _OutboundProbePayload, auth_headers: OutboundCallAuth):
        identity = verify_outbound_tenant_auth(payload.tenant_id, headers=auth_headers)
        return {
            "status": "ok",
            "tenant_id": identity.tenant_id,
            "scheme": identity.scheme,
            "enforced": identity.enforced,
        }

    return TestClient(test_app)


@pytest.fixture(autouse=True)
def isolated_test_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Isolate SQLite DB, private video storage, and adapters from live files/networks."""
    db_file = tmp_path / "test_recovery_security.db"
    excel_file = tmp_path / "test_appointments.xlsx"
    private_dir = tmp_path / "private_recovery_videos"

    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    monkeypatch.setenv("SALON_EXCEL_PATH", str(excel_file))
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("NEON_DATABASE_URL", raising=False)
    monkeypatch.delenv("POSTGRES_URL", raising=False)

    monkeypatch.setenv("OMNI_VAPI_REPORT_STORAGE_KEY", "test-only-vapi-report-storage-key-32b!")
    monkeypatch.setenv("OMNI_RECOVERY_VIDEO_SIGNING_KEY", "test-only-recovery-video-hmac-key-32b!")
    monkeypatch.setenv("OMNI_RECOVERY_VIDEO_PRIVATE_DIR", str(private_dir))
    monkeypatch.setenv("OMNI_RECOVERY_VIDEO_STORAGE_BACKEND", "local")
    monkeypatch.delenv("OMNI_RECOVERY_EMAIL_ENABLED", raising=False)
    monkeypatch.delenv("OMNI_OUTBOUND_AUTH_REQUIRED", raising=False)
    monkeypatch.delenv("OMNI_OUTBOUND_TENANT_KEYS", raising=False)
    monkeypatch.delenv("OMNI_REQUIRE_INGRESS", raising=False)
    monkeypatch.delenv("OMNI_CLERK_ISSUER", raising=False)
    monkeypatch.delenv("OMNI_CLERK_JWT_PUBLIC_KEY", raising=False)
    monkeypatch.delenv("OMNI_CLERK_AUTHORIZED_PARTIES", raising=False)
    monkeypatch.delenv("OMNI_CLERK_ORG_TENANTS", raising=False)
    monkeypatch.setattr(outbound_auth, "ACTIVE_SESSIONS", {})

    set_recovery_email_adapter_for_testing(None)
    set_s3_client_factory_for_testing(None)
    init_db(force=True)
    yield
    set_recovery_email_adapter_for_testing(None)
    set_s3_client_factory_for_testing(None)


@pytest.fixture
def clerk_tokens(monkeypatch: pytest.MonkeyPatch):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_pem = (
        key.public_key()
        .public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
        .decode("utf-8")
    )
    monkeypatch.setenv("OMNI_CLERK_ISSUER", ISSUER)
    monkeypatch.setenv("OMNI_CLERK_JWT_PUBLIC_KEY", public_pem)
    monkeypatch.setenv("OMNI_CLERK_AUTHORIZED_PARTIES", ORIGIN)
    monkeypatch.setenv(
        "OMNI_CLERK_ORG_TENANTS",
        json.dumps({"org_salon": "salon", "org_hospital": "hospital"}),
    )

    def _make(org_id: str = "org_salon", role: str = "admin", **overrides) -> dict[str, str]:
        now = int(time.time())
        claims = {
            "sub": f"user_{org_id}",
            "sid": f"sess_{org_id}",
            "iat": now - 5,
            "nbf": now - 5,
            "exp": now + 300,
            "iss": ISSUER,
            "azp": ORIGIN,
            "v": 2,
            "o": {"id": org_id, "rol": role},
        } | overrides
        encoded = jwt.encode(claims, key, algorithm="RS256")
        return {"Authorization": f"Bearer {encoded}"}

    return _make


# ---------------------------------------------------------------------------
# Issue #40: Atomic Coupon Redemption, Idempotency, Concurrency & Validation
# ---------------------------------------------------------------------------


def test_coupon_redeem_concurrency_race_and_idempotent_retry(monkeypatch: pytest.MonkeyPatch):
    client = _build_client()
    expires = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
    monkeypatch.setenv(
        "OMNI_COUPON_QUOTE_RULES",
        json.dumps(
            {
                "salon": {
                    "currency": "USD",
                    "codes": {
                        "LIMITED3": {
                            "discount_bps": 2000,
                            "expires_at": expires,
                            "service_ids": ["hydrafacial"],
                            "max_uses": 3,
                            "max_uses_per_customer": 1,
                            "max_discount_cents": 2500,
                        }
                    },
                }
            }
        ),
    )
    monkeypatch.setattr(
        coupon_quotes,
        "get_tenant_services",
        Mock(return_value=[{"id": "hydrafacial", "price": 150}]),
    )

    # 12 distinct customers race simultaneously for a max_uses=3 coupon
    def _attempt(idx: int) -> int:
        local_client = _build_client()
        res = local_client.post(
            "/api/discounts/redeem",
            json={
                "tenant_id": "salon",
                "service_id": "hydrafacial",
                "coupon_code": "limited3",
                "customer_id": f"guest_{idx}@example.com",
                "idempotency_key": f"idem_race_{idx}",
                "price": 1,  # Untrusted client field must be ignored
            },
        )
        return res.status_code

    with ThreadPoolExecutor(max_workers=12) as pool:
        statuses = list(pool.map(_attempt, range(12)))

    assert statuses.count(200) == 3
    assert statuses.count(409) == 9

    stored = list_coupon_redemptions("salon", "LIMITED3")
    assert len(stored) == 3
    # 20% of $150.00 is $30.00 (3000c), capped at max_discount_cents=2500 -> total 12500c
    for row in stored:
        assert row["subtotal_cents"] == 15000
        assert row["discount_cents"] == 2500
        assert row["total_cents"] == 12500

    # Retrying one of the winning idempotency keys replays the exact redemption without error
    winner_row = stored[0]
    winner_idx = winner_row["idempotency_key"].split("_")[-1]
    replay_res = client.post(
        "/api/discounts/redeem",
        json={
            "tenant_id": "salon",
            "service_id": "hydrafacial",
            "coupon_code": "LIMITED3",
            "customer_id": f"guest_{winner_idx}@example.com",
            "idempotency_key": winner_row["idempotency_key"],
        },
    )
    assert replay_res.status_code == 200
    replay_data = replay_res.json()
    assert replay_data["idempotent_replay"] is True
    assert replay_data["redemption_id"] == winner_row["redemption_id"]
    assert len(list_coupon_redemptions("salon", "LIMITED3")) == 3

    # Reusing the same idempotency key with mutated parameters must fail with 409
    mismatch_res = client.post(
        "/api/discounts/redeem",
        json={
            "tenant_id": "salon",
            "service_id": "hydrafacial",
            "coupon_code": "LIMITED3",
            "customer_id": "different_person@example.com",
            "idempotency_key": winner_row["idempotency_key"],
        },
    )
    assert mismatch_res.status_code == 409


def test_coupon_redeem_eligibility_expiration_double_use_and_stacking(
    monkeypatch: pytest.MonkeyPatch, clerk_tokens
):
    client = _build_client()
    future = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
    past = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()

    save_customer_profile(
        email="vip@example.com",
        phone="+12025550191",
        full_name="VIP Client",
        tenant_id="salon",
    )

    monkeypatch.setenv(
        "OMNI_COUPON_QUOTE_RULES",
        json.dumps(
            {
                "salon": {
                    "currency": "USD",
                    "max_discount_bps": 5000,
                    "allow_stacking": False,
                    "codes": {
                        "VIPONLY": {
                            "discount_bps": 1500,
                            "expires_at": future,
                            "service_ids": ["cut"],
                            "eligible_customer_ids": ["vip@example.com"],
                            "require_existing_customer": True,
                            "stackable": False,
                        },
                        "SECOND10": {
                            "discount_bps": 1000,
                            "expires_at": future,
                            "service_ids": ["cut"],
                            "stackable": False,
                        },
                        "EXPIRED": {
                            "discount_bps": 1000,
                            "expires_at": past,
                            "service_ids": ["cut"],
                        },
                        "OVERPOLICY": {
                            "discount_bps": 6000,
                            "expires_at": future,
                            "service_ids": ["cut"],
                        },
                    },
                }
            }
        ),
    )
    monkeypatch.setattr(
        coupon_quotes,
        "get_tenant_services",
        Mock(return_value=[{"id": "cut", "price": 80}]),
    )

    # Expired coupon -> 404
    assert (
        client.post(
            "/api/discounts/redeem",
            json={
                "tenant_id": "salon",
                "service_id": "cut",
                "coupon_code": "EXPIRED",
                "customer_id": "vip@example.com",
                "idempotency_key": "k_exp",
            },
        ).status_code
        == 404
    )

    # Exceeds tenant max_discount_bps policy -> 422
    assert (
        client.post(
            "/api/discounts/redeem",
            json={
                "tenant_id": "salon",
                "service_id": "cut",
                "coupon_code": "OVERPOLICY",
                "customer_id": "vip@example.com",
                "idempotency_key": "k_pol",
            },
        ).status_code
        == 422
    )

    # Ineligible customer -> 403
    assert (
        client.post(
            "/api/discounts/redeem",
            json={
                "tenant_id": "salon",
                "service_id": "cut",
                "coupon_code": "VIPONLY",
                "customer_id": "stranger@example.com",
                "idempotency_key": "k_inelig",
            },
        ).status_code
        == 403
    )

    # Cross-tenant Clerk token attempting to redeem for another tenant -> 403
    assert (
        client.post(
            "/api/discounts/redeem",
            headers=clerk_tokens("org_hospital"),
            json={
                "tenant_id": "salon",
                "service_id": "cut",
                "coupon_code": "VIPONLY",
                "customer_id": "vip@example.com",
                "idempotency_key": "k_xtenant",
            },
        ).status_code
        == 403
    )

    # In-request stacking rejected -> 409
    assert (
        client.post(
            "/api/discounts/redeem",
            json={
                "tenant_id": "salon",
                "service_id": "cut",
                "coupon_code": "VIPONLY",
                "customer_id": "vip@example.com",
                "idempotency_key": "k_stack_req",
                "applied_coupon_codes": ["SECOND10"],
            },
        ).status_code
        == 409
    )

    # Valid first redemption on booking_id="bk_100" succeeds
    ok_res = client.post(
        "/api/discounts/redeem",
        headers=clerk_tokens("org_salon"),
        json={
            "tenant_id": "salon",
            "service_id": "cut",
            "coupon_code": "VIPONLY",
            "customer_id": "VIP@example.com",
            "booking_id": "bk_100",
            "idempotency_key": "k_valid_1",
        },
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["discount_cents"] == 1200
    assert ok_res.json()["total_cents"] == 6800

    # Double use by same customer with a new idempotency key -> 409
    assert (
        client.post(
            "/api/discounts/redeem",
            json={
                "tenant_id": "salon",
                "service_id": "cut",
                "coupon_code": "VIPONLY",
                "customer_id": "vip@example.com",
                "idempotency_key": "k_double_use",
            },
        ).status_code
        == 409
    )

    # Persistent booking-level stacking check: another coupon on same booking_id="bk_100" -> 409
    assert (
        client.post(
            "/api/discounts/redeem",
            json={
                "tenant_id": "salon",
                "service_id": "cut",
                "coupon_code": "SECOND10",
                "customer_id": "vip@example.com",
                "booking_id": "bk_100",
                "idempotency_key": "k_booking_stack",
            },
        ).status_code
        == 409
    )


# ---------------------------------------------------------------------------
# Issue #39: Recovery Cases, Classification Override, Takeover & Video Security
# ---------------------------------------------------------------------------


def test_recovery_classification_override_takeover_and_cross_tenant_isolation(clerk_tokens):
    client = _build_client()

    # Seed explicit dissatisfaction report (salon), AI-inferred report (salon),
    # positive report (salon), and hospital tenant report
    save_verified_call_report(
        {
            "call_id": "call-explicit-1",
            "tenant_id": "salon",
            "caller_name": "Elena Vance",
            "caller_phone": "+12025550111",
            "caller_email": "elena@example.com",
            "service_name": "HydraFacial",
            "call_outcome": "complaint",
            "sentiment": "negative",
            "summary": "Waited 30 minutes past appointment start.",
            "structured_data": {
                "explicit_complaint": True,
                "customer_complaint": "Caller explicitly complained about 30-minute wait.",
            },
        }
    )
    save_verified_call_report(
        {
            "call_id": "call-ai-1",
            "tenant_id": "salon",
            "caller_name": "Marcus Sterling",
            "caller_phone": "+12025550112",
            "caller_email": "marcus@example.com",
            "service_name": "Laser Consult",
            "call_outcome": "escalated",
            "sentiment": "frustrated",
            "summary": "AI inferred frustration during pricing discussion.",
            "structured_data": {},
        }
    )
    save_verified_call_report(
        {
            "call_id": "call-happy-1",
            "tenant_id": "salon",
            "caller_name": "Happy Guest",
            "caller_email": "happy@example.com",
            "service_name": "Blowout",
            "call_outcome": "booked",
            "sentiment": "positive",
            "structured_data": {},
        }
    )
    save_verified_call_report(
        {
            "call_id": "call-hosp-1",
            "tenant_id": "hospital",
            "caller_name": "Patient Zero",
            "caller_email": "patient@example.com",
            "service_name": "Triage",
            "call_outcome": "complaint",
            "sentiment": "angry",
            "structured_data": {"explicit_complaint": True},
        }
    )

    salon_headers = clerk_tokens("org_salon")
    hospital_headers = clerk_tokens("org_hospital")

    # Enriched reports distinguish explicit vs ai_inference and exclude hospital tenant
    reports_res = client.get("/api/recovery/call-reports", headers=salon_headers)
    assert reports_res.status_code == 200
    by_id = {r["call_id"]: r for r in reports_res.json()["reports"]}
    assert "call-hosp-1" not in by_id
    assert by_id["call-explicit-1"]["dissatisfaction_origin"] == "explicit"
    assert by_id["call-explicit-1"]["sentiment_source"] == "customer_explicit"
    assert by_id["call-explicit-1"]["staff_classification"] == "dissatisfied"

    assert by_id["call-ai-1"]["dissatisfaction_origin"] == "ai_inference"
    assert by_id["call-ai-1"]["sentiment_source"] == "ai_inference"
    assert by_id["call-ai-1"]["staff_classification"] == "needs_review"

    # Opening a case on a non-dissatisfied report is rejected (422)
    assert (
        client.post("/api/recovery/cases", headers=salon_headers, json={"call_id": "call-happy-1"}).status_code
        == 422
    )

    # Salon cannot open a case for hospital's call report (404)
    assert (
        client.post("/api/recovery/cases", headers=salon_headers, json={"call_id": "call-hosp-1"}).status_code
        == 404
    )

    # Open case for AI-inferred report & explicit report
    ai_case_res = client.post("/api/recovery/cases", headers=salon_headers, json={"call_id": "call-ai-1"})
    assert ai_case_res.status_code == 200
    ai_case_id = ai_case_res.json()["case"]["case_id"]
    assert ai_case_res.json()["case"]["delivery_state"] == "draft"
    assert ai_case_res.json()["case"]["dissatisfaction_origin"] == "ai_inference"

    # Staff takeover activates human ownership and pauses automated outreach
    takeover_res = client.post(
        f"/api/recovery/cases/{ai_case_id}/takeover",
        headers=salon_headers,
        json={"active": True, "owner_name": "Manager Chloe", "notes": "Calling guest directly"},
    )
    assert takeover_res.status_code == 200
    assert takeover_res.json()["case"]["takeover_active"] is True
    assert takeover_res.json()["case"]["takeover_owner"] == "Manager Chloe"
    assert takeover_res.json()["case"]["automated_outreach_paused"] is True

    # Staff overrides AI inference as false_positive
    override_res = client.post(
        f"/api/recovery/cases/{ai_case_id}/classification",
        headers=salon_headers,
        json={
            "classification": "false_positive",
            "reason": "Caller was rushing to catch a train, not upset",
            "actor": "Manager Chloe",
        },
    )
    assert override_res.status_code == 200
    assert override_res.json()["case"]["classification"] == "false_positive"
    assert override_res.json()["case"]["classification_source"] == "staff_override"

    # Uploading a recovery video to a false_positive case is blocked (409)
    blocked_upload = client.post(
        f"/api/recovery/cases/{ai_case_id}/video",
        headers=salon_headers,
        files={"file": ("apology.mp4", VALID_MP4_BYTES, "video/mp4")},
    )
    assert blocked_upload.status_code == 409

    # Cross-tenant isolation: hospital admin cannot read, classify, or take over salon's case
    assert client.get(f"/api/recovery/cases/{ai_case_id}", headers=hospital_headers).status_code == 404
    assert (
        client.post(
            f"/api/recovery/cases/{ai_case_id}/takeover",
            headers=hospital_headers,
            json={"active": True, "owner_name": "Intruder"},
        ).status_code
        == 404
    )


def test_private_video_validation_signed_links_revocation_retention_and_delivery_states(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, clerk_tokens
):
    client = _build_client()
    salon_headers = clerk_tokens("org_salon")
    hospital_headers = clerk_tokens("org_hospital")

    save_verified_call_report(
        {
            "call_id": "call-video-1",
            "tenant_id": "salon",
            "caller_name": "Elena Vance",
            "caller_phone": "+12025550188",
            "caller_email": "elena.vance@example.com",
            "service_name": "Keratin Smoothing",
            "call_outcome": "complaint",
            "sentiment": "negative",
            "structured_data": {"explicit_complaint": True},
        }
    )
    case_res = client.post("/api/recovery/cases", headers=salon_headers, json={"call_id": "call-video-1"})
    assert case_res.status_code == 200
    case_id = case_res.json()["case"]["case_id"]
    assert case_res.json()["case"]["delivery_state"] == "draft"

    # 1. Reject HTML/SVG/executable MIME & extensions and MIME-spoofed payloads
    assert (
        client.post(
            f"/api/recovery/cases/{case_id}/video",
            headers=salon_headers,
            files={"file": ("xss.html", b"<script>alert(1)</script>", "text/html")},
        ).status_code
        == 415
    )
    assert (
        client.post(
            f"/api/recovery/cases/{case_id}/video",
            headers=salon_headers,
            files={"file": ("spoof.mp4", b"<html>not really an mp4</html>", "video/mp4")},
        ).status_code
        == 415
    )
    assert (
        client.post(
            f"/api/recovery/cases/{case_id}/video",
            headers=salon_headers,
            files={"file": ("mismatch.webm", VALID_MP4_BYTES, "video/mp4")},
        ).status_code
        == 415
    )

    # 2. Enforce max file size limit (413)
    monkeypatch.setenv("OMNI_RECOVERY_VIDEO_MAX_BYTES", "100")
    assert (
        client.post(
            f"/api/recovery/cases/{case_id}/video",
            headers=salon_headers,
            files={"file": ("too_big.mp4", VALID_MP4_BYTES, "video/mp4")},
        ).status_code
        == 413
    )
    monkeypatch.setenv("OMNI_RECOVERY_VIDEO_MAX_BYTES", "5242880")

    # 3. Refuse misconfigured storage inside public/static root (503)
    public_root = Path(__file__).resolve().parent.parent / "public" / "unsafe_videos"
    monkeypatch.setenv("OMNI_RECOVERY_VIDEO_PRIVATE_DIR", str(public_root))
    assert (
        client.post(
            f"/api/recovery/cases/{case_id}/video",
            headers=salon_headers,
            files={"file": ("owner-note.mp4", VALID_MP4_BYTES, "video/mp4")},
        ).status_code
        == 503
    )
    private_dir = tmp_path / "private_recovery_videos"
    monkeypatch.setenv("OMNI_RECOVERY_VIDEO_PRIVATE_DIR", str(private_dir))

    # 4. Valid WebM upload with codec parameter succeeds and stays in 'draft' state
    up_res = client.post(
        f"/api/recovery/cases/{case_id}/video",
        headers=salon_headers,
        files={"file": ("owner-note.webm", VALID_WEBM_BYTES, "video/webm;codecs=vp9,opus")},
    )
    assert up_res.status_code == 200
    assert up_res.json()["case"]["delivery_state"] == "draft"
    assert up_res.json()["case"]["video_mime"] == "video/webm"
    stored_files = list(private_dir.rglob("*.webm"))
    assert len(stored_files) == 1

    # Cross-tenant preview/revoke/send blocked (404)
    assert client.get(f"/api/recovery/cases/{case_id}/video/preview", headers=hospital_headers).status_code == 404
    assert client.post(f"/api/recovery/cases/{case_id}/video/revoke", headers=hospital_headers).status_code == 404

    # 5. Recipient identity check blocks sending to wrong email address (403)
    wrong_recipient = client.post(
        f"/api/recovery/cases/{case_id}/send",
        headers=salon_headers,
        json={"recipient_email": "wrong.person@example.com", "mode": "send"},
    )
    assert wrong_recipient.status_code == 403

    # 6. Distinct 'queued' -> 'failed' -> 'delivered' states
    queued_res = client.post(
        f"/api/recovery/cases/{case_id}/send",
        headers=salon_headers,
        json={"mode": "queue"},
    )
    assert queued_res.status_code == 200
    assert queued_res.json()["case"]["delivery_state"] == "queued"

    # Attempt send while email adapter is disabled -> 502 and state recorded as 'failed'
    failed_res = client.post(
        f"/api/recovery/cases/{case_id}/send",
        headers=salon_headers,
        json={"mode": "send"},
    )
    assert failed_res.status_code == 502
    after_fail = client.get(f"/api/recovery/cases/{case_id}", headers=salon_headers).json()["case"]
    assert after_fail["delivery_state"] == "failed"
    assert after_fail["delivery_error"]

    # Inject mock email adapter -> transitions cleanly to 'delivered'
    sent_outbox: list[dict] = []

    def _mock_email_sender(payload: dict) -> dict:
        sent_outbox.append(payload)
        return {"ok": True, "provider_message_id": "msg_test_123"}

    set_recovery_email_adapter_for_testing(_mock_email_sender)
    delivered_res = client.post(
        f"/api/recovery/cases/{case_id}/send",
        headers=salon_headers,
        json={"recipient_email": "ELENA.VANCE@example.com", "mode": "send"},
    )
    assert delivered_res.status_code == 200
    assert delivered_res.json()["case"]["delivery_state"] == "delivered"
    assert delivered_res.json()["case"]["provider_message_id"] == "msg_test_123"
    assert len(sent_outbox) == 1

    # 7. Customer streams video via HMAC-signed link; tampering fails (403)
    signed_path = delivered_res.json()["signed_link"]["path"]
    stream_ok = client.get(signed_path)
    assert stream_ok.status_code == 200
    assert stream_ok.content == VALID_WEBM_BYTES
    assert stream_ok.headers["X-Content-Type-Options"] == "nosniff"
    assert "no-store" in stream_ok.headers["Cache-Control"]

    tampered_path = signed_path[:-4] + ("0000" if not signed_path.endswith("0000") else "ffff")
    assert client.get(tampered_path).status_code == 403

    # 8. Expired link is rejected (410)
    from backend.recovery_video_store import _recipient_digest, _sign_video_access_params
    video_id = delivered_res.json()["signed_link"]["video_id"]
    past_unix = int(time.time()) - 10
    rh = _recipient_digest("elena.vance@example.com")
    expired_sig = _sign_video_access_params(
        tenant_id="salon",
        case_id=case_id,
        video_id=video_id,
        recipient_hash=rh,
        token_version=1,
        expires_unix=past_unix,
    )
    expired_url = (
        f"/api/recovery/videos/{video_id}/access"
        f"?tenant_id=salon&case_id={case_id}&rh={rh}&v=1&expires={past_unix}&sig={expired_sig}"
    )
    assert client.get(expired_url).status_code == 410

    # 9. Explicit revocation immediately invalidates previously working link & deletes file (410)
    revoke_res = client.post(f"/api/recovery/cases/{case_id}/video/revoke", headers=salon_headers)
    assert revoke_res.status_code == 200
    assert revoke_res.json()["case"]["video_revoked"] is True
    assert client.get(signed_path).status_code == 410
    assert list(private_dir.rglob("*.webm")) == []


def test_private_video_retention_ttl_and_env_gated_r2_storage(
    monkeypatch: pytest.MonkeyPatch, clerk_tokens
):
    client = _build_client()
    salon_headers = clerk_tokens("org_salon")

    # Configure mock R2 private object store
    objects: dict[tuple[str, str], bytes] = {}

    class _FakeS3:
        def put_object(self, *, Bucket: str, Key: str, Body: bytes, ContentType: str):
            objects[(Bucket, Key)] = Body

        def get_object(self, *, Bucket: str, Key: str):
            if (Bucket, Key) not in objects:
                raise KeyError("missing")
            import io
            return {"Body": io.BytesIO(objects[(Bucket, Key)])}

        def delete_object(self, *, Bucket: str, Key: str):
            objects.pop((Bucket, Key), None)

    set_s3_client_factory_for_testing(_FakeS3)
    monkeypatch.setenv("OMNI_RECOVERY_VIDEO_STORAGE_BACKEND", "r2")
    monkeypatch.setenv("OMNI_RECOVERY_S3_BUCKET", "omni-private-r2-test")
    monkeypatch.setenv("OMNI_RECOVERY_VIDEO_RETENTION_SECONDS", "60")

    save_verified_call_report(
        {
            "call_id": "call-r2-ttl",
            "tenant_id": "salon",
            "caller_name": "Priya Nair",
            "caller_email": "priya@example.com",
            "service_name": "Blowout",
            "call_outcome": "complaint",
            "sentiment": "negative",
            "structured_data": {"explicit_complaint": True},
        }
    )
    case_id = client.post("/api/recovery/cases", headers=salon_headers, json={"call_id": "call-r2-ttl"}).json()[
        "case"
    ]["case_id"]

    up_res = client.post(
        f"/api/recovery/cases/{case_id}/video",
        headers=salon_headers,
        files={"file": ("apology.mp4", VALID_MP4_BYTES, "video/mp4")},
    )
    assert up_res.status_code == 200
    assert len(objects) == 1

    preview = client.get(f"/api/recovery/cases/{case_id}/video/preview", headers=salon_headers)
    assert preview.status_code == 200
    preview_path = preview.json()["preview_link"]["path"]
    assert client.get(preview_path).status_code == 200

    # Advance past retention TTL and purge -> private R2 object deleted & access rejected
    purged = purge_expired_recovery_videos(now=datetime.now(timezone.utc) + timedelta(seconds=120))
    assert purged == 1
    assert objects == {}
    assert client.get(preview_path).status_code == 410


# ---------------------------------------------------------------------------
# Issue #44: Outbound Call Tenant Auth Guard
# ---------------------------------------------------------------------------


def test_outbound_call_tenant_auth_unconfigured_clerk_and_api_keys(
    monkeypatch: pytest.MonkeyPatch, clerk_tokens
):
    client = _build_client()

    # 1. Unconfigured local environment (before clerk_tokens sets OMNI_CLERK_*? Note clerk_tokens fixture ran!
    # Clear Clerk env vars temporarily to verify unconfigured local passthrough first)
    saved_clerk = {
        k: __import__("os").environ.get(k, "")
        for k in (
            "OMNI_CLERK_ISSUER",
            "OMNI_CLERK_JWT_PUBLIC_KEY",
            "OMNI_CLERK_AUTHORIZED_PARTIES",
            "OMNI_CLERK_ORG_TENANTS",
        )
    }
    for k in saved_clerk:
        monkeypatch.delenv(k, raising=False)

    local_ok = client.post("/test/outbound-call", json={"phone_number": "+12025550100", "tenant_id": "automotive"})
    assert local_ok.status_code == 200
    assert local_ok.json()["enforced"] is False

    # Even in unconfigured mode, supplying a bogus Authorization header is rejected (never silently ignored)
    assert (
        client.post(
            "/test/outbound-call",
            headers={"Authorization": "Bearer forged-token"},
            json={"phone_number": "+12025550100", "tenant_id": "salon"},
        ).status_code
        == 401
    )

    # Strict mode with zero configured providers -> 503
    monkeypatch.setenv("OMNI_OUTBOUND_AUTH_REQUIRED", "1")
    assert (
        client.post("/test/outbound-call", json={"phone_number": "+12025550100", "tenant_id": "salon"}).status_code
        == 503
    )

    # 2. Restore Clerk org auth -> missing credentials rejected (401), cross-tenant rejected (403), matching allowed
    for k, val in saved_clerk.items():
        monkeypatch.setenv(k, val)

    assert (
        client.post("/test/outbound-call", json={"phone_number": "+12025550100", "tenant_id": "salon"}).status_code
        == 401
    )
    assert (
        client.post(
            "/test/outbound-call",
            headers=clerk_tokens("org_salon"),
            json={"phone_number": "+12025550100", "tenant_id": "hospital"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/test/outbound-call",
            headers=clerk_tokens("org_salon"),
            json={"phone_number": "+12025550100", "tenant_id": "automotive"},
        ).status_code
        == 403
    )
    clerk_ok = client.post(
        "/test/outbound-call",
        headers=clerk_tokens("org_salon"),
        json={"phone_number": "+12025550100", "tenant_id": "salon_luxe"},
    )
    assert clerk_ok.status_code == 200
    assert clerk_ok.json()["enforced"] is True
    assert clerk_ok.json()["scheme"] == "clerk_org_jwt"

    # 3. Tenant API keys (`OMNI_OUTBOUND_TENANT_KEYS`) enforce strict tenant scoping
    monkeypatch.setenv(
        "OMNI_OUTBOUND_TENANT_KEYS",
        json.dumps(
            {
                "salon": "omni_key_salon_secret_0123456789",
                "dental": "omni_key_dental_secret_0123456789",
            }
        ),
    )
    assert (
        client.post(
            "/test/outbound-call",
            headers={"X-Omnivoice-Api-Key": "wrong_key_0123456789"},
            json={"phone_number": "+12025550100", "tenant_id": "salon"},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/test/outbound-call",
            headers={"X-Omnivoice-Api-Key": "omni_key_salon_secret_0123456789"},
            json={"phone_number": "+12025550100", "tenant_id": "dental"},
        ).status_code
        == 403
    )
    apikey_ok = client.post(
        "/test/outbound-call",
        headers={"X-Omnivoice-Api-Key": "omni_key_dental_secret_0123456789"},
        json={"phone_number": "+12025550100", "tenant_id": "dental"},
    )
    assert apikey_ok.status_code == 200
    assert apikey_ok.json()["tenant_id"] == "dental"
    assert apikey_ok.json()["scheme"] == "tenant_api_key"

    # 4. Verify live voice.py outbound endpoints enforce tenant auth before dispatching calls
    from core.notifications import notification_dispatcher

    dial_mock = Mock(return_value={"status": "simulated", "sid": "mock_sid"})
    adaptive_mock = Mock(return_value={"status": "success", "tier_selected": "whatsapp_call", "caller_id": "+16172718180"})
    monkeypatch.setattr(notification_dispatcher, "trigger_outbound_call", dial_mock)
    monkeypatch.setattr(notification_dispatcher, "dispatch_adaptive_voice_call", adaptive_mock)

    app_client = TestClient(main_app)
    assert (
        app_client.post(
            "/api/voice/call-user",
            headers=clerk_tokens("org_salon"),
            json={"phone_number": "+12025550100", "tenant_id": "hospital"},
        ).status_code
        == 403
    )
    assert (
        app_client.post(
            "/api/voice/call-whatsapp-with-telnyx-fallback",
            headers=clerk_tokens("org_salon"),
            json={"phone_number": "+12025550100", "tenant_id": "hospital"},
        ).status_code
        == 403
    )
    dial_mock.assert_not_called()
    adaptive_mock.assert_not_called()

    allowed_voice = app_client.post(
        "/api/voice/call-user",
        headers=clerk_tokens("org_salon"),
        json={"phone_number": "+12025550100", "tenant_id": "salon"},
    )
    assert allowed_voice.status_code == 200
    dial_mock.assert_called_once()
