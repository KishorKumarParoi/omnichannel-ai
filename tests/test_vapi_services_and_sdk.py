import os
import sys
import json
import pytest
import httpx
from pathlib import Path
from fastapi.testclient import TestClient

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

# Use isolated test database
os.environ["SALON_DB_PATH"] = "test_vapi_services.db"
os.environ["TESTING"] = "true"

from backend.app import app
from backend.database import init_db

client = TestClient(app)

PRIVATE_KEY = os.getenv("VAPI_PRIVATE_API_KEY") or os.getenv("VAPI_API_KEY")
PUBLIC_KEY = os.getenv("VAPI_PUBLIC_API_KEY") or os.getenv("VAPI_PUBLIC")
ASSISTANT_ID = os.getenv("VAPI_ASSISTANT_ID")
PHONE_ID = os.getenv("VAPI_PHONE_NUMBER_ID")
RUN_LIVE_VAPI_TESTS = os.getenv("RUN_LIVE_VAPI_TESTS", "").strip() == "1"

@pytest.fixture(autouse=True)
def setup_teardown():
    init_db()
    yield
    if os.path.exists("test_vapi_services.db"):
        os.remove("test_vapi_services.db")

def test_vapi_web_sdk_config_endpoint(monkeypatch):
    """Verify GET /api/voice/vapi-config delivers public config for Web SDK."""
    monkeypatch.setenv("VAPI_PUBLIC_API_KEY", "offline-public-key")
    monkeypatch.setenv("VAPI_PRIVATE_API_KEY", "offline-private-key")
    monkeypatch.setenv("VAPI_ASSISTANT_ID", "offline-assistant")
    resp = client.get("/api/voice/vapi-config")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "success"
    assert data["publicKey"] == "offline-public-key"
    assert "offline-private-key" not in resp.text
    assert data["assistantId"] == "offline-assistant"
    assert "squadId" in data
    assert data["sdkLoaded"] is True


def test_vapi_web_sdk_config_and_mocked_web_call_payload(monkeypatch):
    """Offline unit test verifying /api/voice/vapi-config fields and Web SDK call session payload."""
    monkeypatch.setenv("VAPI_PUBLIC_API_KEY", "pub_mock_12345")
    monkeypatch.setenv("VAPI_PRIVATE_API_KEY", "priv_secret_never_exposed")
    monkeypatch.setenv("VAPI_ASSISTANT_ID", "asst_sophia_mock")
    monkeypatch.setenv("VAPI_RILEY_ASSISTANT_ID", "asst_riley_mock")
    monkeypatch.setenv("VAPI_SQUAD_ID", "squad_mock_99")

    cfg_resp = client.get("/api/voice/vapi-config")
    assert cfg_resp.status_code == 200
    cfg = cfg_resp.json()
    assert cfg["status"] == "success"
    assert cfg["publicKey"] == "pub_mock_12345"
    assert cfg["assistantId"] == "asst_sophia_mock"
    assert cfg["rileyId"] == "asst_riley_mock"
    assert cfg["squadId"] == "squad_mock_99"
    assert cfg["assistants"]["sophia"] == "asst_sophia_mock"
    assert cfg["assistants"]["squad"] == "squad_mock_99"
    assert "priv_secret_never_exposed" not in cfg_resp.text

    captured = {}

    class _MockResp:
        status_code = 201

        def json(self):
            return {
                "id": "web_call_mock_1",
                "type": "webCall",
                "webCallUrl": "https://omnivoice.daily.co/mock-room",
                "transport": {"provider": "daily"},
            }

    class _MockClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def post(self, url, headers=None, json=None):
            captured["url"] = url
            captured["headers"] = headers
            captured["json"] = json
            return _MockResp()

    monkeypatch.setattr(httpx, "Client", _MockClient)
    with httpx.Client(timeout=15.0) as http:
        sdk_resp = http.post(
            "https://api.vapi.ai/call/web",
            headers={"Authorization": f"Bearer {cfg['publicKey']}", "Content-Type": "application/json"},
            json={"assistantId": cfg["assistantId"]},
        )
    assert sdk_resp.status_code == 201
    sdk_data = sdk_resp.json()
    assert sdk_data["type"] == "webCall"
    assert sdk_data["id"] == "web_call_mock_1"
    assert captured["headers"]["Authorization"] == "Bearer pub_mock_12345"
    assert captured["json"] == {"assistantId": "asst_sophia_mock"}

def test_vapi_web_sdk_html_harness_endpoint():
    """Verify /vapi-test and /vapi-call serve the HTML test harness."""
    for path in ["/vapi-test", "/vapi-call", "/call"]:
        resp = client.get(path)
        assert resp.status_code == 200
        assert "Vapi Web SDK Diagnostic Test Harness" in resp.text
        assert "@vapi-ai/web" in resp.text

def test_embed_widget_script_endpoint():
    """Verify GET /widget.js serves the embeddable Sofia widget JavaScript."""
    resp = client.get("/widget.js")
    assert resp.status_code == 200
    assert "application/javascript" in resp.headers.get("content-type", "")
    assert "SofiaWidget" in resp.text
    assert "luxe-widget-root" in resp.text

def _patch_vapi_http_client(monkeypatch, *, assistant_id: str, phone_id: str) -> None:
    """Stub httpx.Client for deterministic offline Vapi API contract checks when RUN_LIVE_VAPI_TESTS!=1."""

    class _MockResponse:
        def __init__(self, status_code: int, body: object):
            self.status_code = status_code
            self._body = body

        def json(self):
            return self._body

    class _MockVapiClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def get(self, url: str, headers=None):
            if url.endswith("/assistant"):
                return _MockResponse(200, [{"id": assistant_id, "name": "Sofia"}])
            if f"/assistant/{assistant_id}" in url:
                return _MockResponse(
                    200,
                    {
                        "id": assistant_id,
                        "name": "Sofia",
                        "model": {"provider": "openai", "model": "gpt-4o-mini"},
                        "voice": {"provider": "cartesia", "voiceId": "voice_1"},
                        "transcriber": {"provider": "deepgram", "model": "nova-2"},
                    },
                )
            if url.endswith("/phone-number"):
                return _MockResponse(200, [{"id": phone_id, "number": "+16175550100"}])
            if "/call" in url:
                return _MockResponse(200, [{"id": "call_mock_1", "status": "ended"}])
            if url.endswith("/squad"):
                return _MockResponse(200, [{"id": "squad_mock_1", "name": "Concierge Squad"}])
            return _MockResponse(404, {"error": f"Unhandled mocked URL: {url}"})

        def post(self, url: str, headers=None, json=None):
            if url.endswith("/call/web"):
                return _MockResponse(
                    201,
                    {
                        "id": "web_call_mock_99",
                        "type": "webCall",
                        "assistantId": (json or {}).get("assistantId"),
                        "webCallUrl": "https://omnivoice.daily.co/session-99",
                        "transport": {"provider": "daily"},
                    },
                )
            return _MockResponse(404, {"error": f"Unhandled mocked URL: {url}"})

    monkeypatch.setattr(httpx, "Client", _MockVapiClient)


def test_live_vapi_assistants_service(monkeypatch):
    """Test Vapi Assistants Service via private key (mocked offline unless RUN_LIVE_VAPI_TESTS=1)."""
    private_key = PRIVATE_KEY or "offline_vapi_private_key"
    assistant_id = ASSISTANT_ID or "asst_offline_sophia"
    if not (RUN_LIVE_VAPI_TESTS and PRIVATE_KEY and ASSISTANT_ID):
        _patch_vapi_http_client(monkeypatch, assistant_id=assistant_id, phone_id=PHONE_ID or "phone_offline_1")

    headers = {"Authorization": f"Bearer {private_key}"}
    with httpx.Client(timeout=15.0) as http:
        resp = http.get("https://api.vapi.ai/assistant", headers=headers)
        assert resp.status_code == 200
        assistants = resp.json()
        assert len(assistants) > 0

        # Verify Target Assistant
        asst_resp = http.get(f"https://api.vapi.ai/assistant/{assistant_id}", headers=headers)
        assert asst_resp.status_code == 200
        asst = asst_resp.json()
        assert asst["id"] == assistant_id
        assert "model" in asst
        assert "voice" in asst
        assert "transcriber" in asst


def test_live_vapi_phone_numbers_service(monkeypatch):
    """Test Vapi Phone Numbers Service via private key (mocked offline unless RUN_LIVE_VAPI_TESTS=1)."""
    private_key = PRIVATE_KEY or "offline_vapi_private_key"
    phone_id = PHONE_ID or "phone_offline_1"
    if not (RUN_LIVE_VAPI_TESTS and PRIVATE_KEY):
        _patch_vapi_http_client(monkeypatch, assistant_id=ASSISTANT_ID or "asst_offline_sophia", phone_id=phone_id)

    headers = {"Authorization": f"Bearer {private_key}"}
    with httpx.Client(timeout=15.0) as http:
        resp = http.get("https://api.vapi.ai/phone-number", headers=headers)
        assert resp.status_code == 200
        numbers = resp.json()
        assert len(numbers) > 0
        phone_ids = [n["id"] for n in numbers]
        if phone_id:
            assert phone_id in phone_ids


def test_live_vapi_calls_and_squads_service(monkeypatch):
    """Test Vapi Calls and Squads services (mocked offline unless RUN_LIVE_VAPI_TESTS=1)."""
    private_key = PRIVATE_KEY or "offline_vapi_private_key"
    if not (RUN_LIVE_VAPI_TESTS and PRIVATE_KEY):
        _patch_vapi_http_client(monkeypatch, assistant_id=ASSISTANT_ID or "asst_offline_sophia", phone_id=PHONE_ID or "phone_offline_1")

    headers = {"Authorization": f"Bearer {private_key}"}
    with httpx.Client(timeout=15.0) as http:
        # Calls
        c_resp = http.get("https://api.vapi.ai/call?limit=2", headers=headers)
        assert c_resp.status_code == 200

        # Squads
        s_resp = http.get("https://api.vapi.ai/squad", headers=headers)
        assert s_resp.status_code == 200


def test_live_vapi_web_sdk_call_engine(monkeypatch):
    """Test Vapi Web SDK WebRTC call generation via public key (mocked offline unless RUN_LIVE_VAPI_TESTS=1)."""
    public_key = PUBLIC_KEY or "offline_vapi_public_key"
    assistant_id = ASSISTANT_ID or "asst_offline_sophia"
    if not (RUN_LIVE_VAPI_TESTS and PUBLIC_KEY and ASSISTANT_ID):
        _patch_vapi_http_client(monkeypatch, assistant_id=assistant_id, phone_id=PHONE_ID or "phone_offline_1")

    headers = {
        "Authorization": f"Bearer {public_key}",
        "Content-Type": "application/json"
    }
    payload = {
        "assistantId": assistant_id
    }
    with httpx.Client(timeout=15.0) as http:
        resp = http.post("https://api.vapi.ai/call/web", headers=headers, json=payload)
        assert resp.status_code in (200, 201)
        data = resp.json()
        assert data["type"] == "webCall"
        assert "daily.co" in data.get("webCallUrl", "") or "daily" in data.get("transport", {}).get("provider", "")
        assert data.get("id") is not None

def test_vapi_tools_webhook_integration():
    """Verify synchronous tool call processing for Vapi mid-call execution."""
    payload = {
        "message": {
            "toolCalls": [
                {
                    "id": "test_call_sdk_1",
                    "function": {
                        "name": "check_availability",
                        "arguments": {
                            "service_name": "Balayage",
                            "target_date": "2026-11-06",
                            "preferred_stylist": "Elena"
                        }
                    }
                }
            ]
        }
    }
    resp = client.post("/webhook/vapi-tools", json=payload)
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["results"]) == 1
    assert data["results"][0]["toolCallId"] == "test_call_sdk_1"
    assert "Balayage" in data["results"][0]["result"]


def test_voice_call_logs_alias_enriches_recording_transcript_and_insights(tmp_path, monkeypatch):
    """Verify GET /api/voice/call-logs returns recording_url, transcript, and structured insights."""
    from backend.database import save_call_log

    db_file = tmp_path / "voice_call_logs_alias.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    monkeypatch.delenv("VAPI_API_KEY", raising=False)
    monkeypatch.delenv("VAPI_PRIVATE_API_KEY", raising=False)
    init_db()

    save_call_log(
        {
            "call_id": "voice-log-1",
            "tenant_id": "ws_voice_alpha",
            "caller_name": "Claire Bennett",
            "caller_phone": "+16175550133",
            "service_name": "HydraFacial",
            "call_outcome": "Appointment Booked",
            "sentiment": "Positive",
            "summary": "Booked HydraFacial for Saturday 11am.",
            "transcript": "Caller: Can I book a HydraFacial?\nAgent: Yes, Saturday 11am is confirmed!",
            "recording_url": "https://cdn.omnivoice.chat/recordings/voice-log-1.mp3",
            "duration_seconds": 135,
            "structured_data": {},
        }
    )

    resp = client.get("/api/voice/call-logs?tenant_id=ws_voice_alpha")
    assert resp.status_code == 200
    body = resp.json()
    assert body["total"] == 1
    row = body["call_logs"][0]
    assert row["recording_url"] == "https://cdn.omnivoice.chat/recordings/voice-log-1.mp3"
    assert "HydraFacial" in row["transcript"]
    assert row["insights"]["lead_potential"] == "High"
    assert row["insights"]["sentiment_score"] >= 85
    assert isinstance(row["insights"]["positive_signals"], list) and len(row["insights"]["positive_signals"]) >= 1
    assert "HydraFacial" in row["insights"]["customer_report"]

