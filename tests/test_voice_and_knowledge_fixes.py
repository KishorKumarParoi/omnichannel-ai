"""
Isolated unit tests for voice.py and knowledge.py bug fixes:
1. /webhook/vapi-tools handles non-numeric severity_scale_1_to_10 without 500/ValueError.
2. /webhook/vapi-tools prefers extracted_phone when args.caller_phone is omitted.
3. /api/knowledge/upload-pdf preserves HTTP 400 instead of converting it to HTTP 500.
"""

import io
import os
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

os.environ.setdefault("SALON_DB_PATH", "test_voice_knowledge_init.db")
os.environ.setdefault("TESTING", "true")

from backend.app import app
from backend.database import init_db
import backend.routers.voice as voice_router
import backend.routers.knowledge as knowledge_router

client = TestClient(app)


@pytest.fixture(autouse=True)
def isolated_test_env(tmp_path, monkeypatch):
    """Isolate SQLite DB and Excel paths and disable live external calls."""
    db_file = tmp_path / "test_voice_knowledge.db"
    excel_file = tmp_path / "test_voice_knowledge.xlsx"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    monkeypatch.setenv("SALON_EXCEL_PATH", str(excel_file))
    monkeypatch.setenv("TESTING", "true")
    init_db()
    yield
    if os.path.exists("test_voice_knowledge_init.db"):
        try:
            os.remove("test_voice_knowledge_init.db")
        except OSError:
            pass


def _vapi_tool_payload(fn_name: str, arguments: dict, customer_number: str = "") -> dict:
    payload = {
        "message": {
            "toolCalls": [
                {
                    "id": f"call_{fn_name}_1",
                    "function": {
                        "name": fn_name,
                        "arguments": arguments,
                    },
                }
            ]
        }
    }
    if customer_number:
        payload["message"]["call"] = {"customer": {"number": customer_number}}
    return payload


@pytest.mark.parametrize(
    "raw_severity",
    ["high", "severe", "N/A", "unknown", "ten", ""],
)
def test_vapi_triage_non_numeric_severity_does_not_raise_500(raw_severity, monkeypatch):
    """Non-numeric severity_scale_1_to_10 should safely default to 5 instead of raising ValueError/500."""
    monkeypatch.setattr(
        voice_router,
        "get_tenant_by_inbound_phone",
        lambda _phone: {"id": "hospital", "name": "Aura Health"},
    )

    payload = _vapi_tool_payload(
        "triage_symptom_urgency",
        {
            "symptoms": "mild headache",
            "severity_scale_1_to_10": raw_severity,
        },
    )
    resp = client.post("/webhook/vapi-tools", json=payload)
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["results"]) == 1
    result_text = data["results"][0]["result"]
    assert "Dr. Elena Rostova" in result_text
    assert "CRITICAL MEDICAL ALERT" not in result_text


def test_vapi_reschedule_prefers_extracted_phone_when_caller_phone_omitted(monkeypatch):
    """reschedule_appointment should use extracted_phone when args.caller_phone is omitted."""
    monkeypatch.setattr(
        voice_router,
        "get_tenant_by_inbound_phone",
        lambda _phone: {"id": "salon", "name": "Luxe Salon & Spa"},
    )

    reschedule_mock = MagicMock(
        return_value={
            "booking_id": "LUXE-101",
            "start_time": "2026-12-10T15:00:00",
            "stylist_name": "Elena",
        }
    )
    sms_mock = MagicMock()
    monkeypatch.setattr(voice_router, "reschedule_existing_appointment", reschedule_mock)
    monkeypatch.setattr(voice_router.notification_dispatcher, "send_sms", sms_mock)

    payload = _vapi_tool_payload(
        "reschedule_appointment",
        {
            "booking_id": "LUXE-101",
            "new_datetime": "2026-12-10T15:00:00",
        },
        customer_number="+16175551234",
    )
    resp = client.post("/webhook/vapi-tools", json=payload)
    assert resp.status_code == 200
    assert "LUXE-101" in resp.json()["results"][0]["result"]

    reschedule_mock.assert_called_once()
    assert reschedule_mock.call_args.kwargs["caller_phone"] == "+16175551234"
    sms_mock.assert_called_once()
    assert sms_mock.call_args.kwargs["to_phone"] == "+16175551234"


def test_vapi_cancel_prefers_extracted_phone_when_caller_phone_omitted(monkeypatch):
    """cancel_appointment should use extracted_phone when args.caller_phone is omitted."""
    monkeypatch.setattr(
        voice_router,
        "get_tenant_by_inbound_phone",
        lambda _phone: {"id": "salon", "name": "Luxe Salon & Spa"},
    )

    cancel_mock = MagicMock(return_value=True)
    sms_mock = MagicMock()
    monkeypatch.setattr(voice_router, "cancel_existing_appointment", cancel_mock)
    monkeypatch.setattr(voice_router.notification_dispatcher, "send_sms", sms_mock)

    payload = _vapi_tool_payload(
        "cancel_appointment",
        {"booking_id": "LUXE-202"},
        customer_number="+16175559876",
    )
    resp = client.post("/webhook/vapi-tools", json=payload)
    assert resp.status_code == 200
    assert "successfully canceled" in resp.json()["results"][0]["result"]

    cancel_mock.assert_called_once_with("+16175559876", "LUXE-202", tenant_id="salon")
    sms_mock.assert_called_once()
    assert sms_mock.call_args.kwargs["to_phone"] == "+16175559876"


def test_knowledge_upload_pdf_rejects_non_pdf_with_400():
    """Uploading a non-PDF file should return HTTP 400."""
    resp = client.post(
        "/api/knowledge/upload-pdf",
        files={"file": ("menu.txt", io.BytesIO(b"hello"), "text/plain")},
        data={"tenant_id": "salon"},
    )
    assert resp.status_code == 400


def test_knowledge_upload_pdf_rejects_empty_file_with_400():
    """Uploading an empty PDF file should return HTTP 400."""
    resp = client.post(
        "/api/knowledge/upload-pdf",
        files={"file": ("empty.pdf", io.BytesIO(b""), "application/pdf")},
        data={"tenant_id": "salon"},
    )
    assert resp.status_code == 400


def test_knowledge_upload_pdf_preserves_400_when_no_extractable_text(monkeypatch):
    """HTTPException(400) raised inside the PDF try block must not be swallowed into 500."""
    fake_reader = SimpleNamespace(pages=[SimpleNamespace(extract_text=lambda: "   ")])
    monkeypatch.setattr(knowledge_router, "PdfReader", lambda _stream: fake_reader)

    resp = client.post(
        "/api/knowledge/upload-pdf",
        files={"file": ("blank.pdf", io.BytesIO(b"%PDF-1.4\n%%EOF"), "application/pdf")},
        data={"tenant_id": "salon"},
    )
    assert resp.status_code == 400
    assert "No extractable text" in resp.json()["detail"]


def test_knowledge_upload_pdf_preserves_400_on_oversized_or_http_400_error(monkeypatch):
    """An HTTPException(400) raised during ingestion/validation inside try must stay 400."""
    fake_reader = SimpleNamespace(pages=[SimpleNamespace(extract_text=lambda: "Service Menu")])
    monkeypatch.setattr(knowledge_router, "PdfReader", lambda _stream: fake_reader)

    def _raise_400(**_kwargs):
        raise HTTPException(status_code=400, detail="Uploaded PDF exceeds maximum allowed size")

    monkeypatch.setattr(knowledge_router.qdrant_engine, "ingest_document", _raise_400)

    resp = client.post(
        "/api/knowledge/upload-pdf",
        files={"file": ("oversized.pdf", io.BytesIO(b"%PDF-1.4\n" + b"0" * 1024), "application/pdf")},
        data={"tenant_id": "salon"},
    )
    assert resp.status_code == 400
    assert "maximum allowed size" in resp.json()["detail"]


def test_vapi_tools_midcall_fast_shared_memory_recall_and_faq():
    """Mid-call /webhook/vapi-tools recalls shared memory & customer context in sub-500ms."""
    import time
    from core.shared_memory import clear_shared_memory_cache, upsert_shared_memory

    clear_shared_memory_cache()
    upsert_shared_memory(
        tenant_id="salon",
        scope="skill",
        entity_key="valet_policy",
        content="Complimentary valet parking is available every Friday and Saturday evening.",
        updated_by_agent="owner_brain",
    )

    t0 = time.perf_counter()
    faq_payload = _vapi_tool_payload(
        "query_knowledge_base",
        {"query": "Do you offer valet parking on Friday?"},
        customer_number="+16175553322",
    )
    faq_resp = client.post("/webhook/vapi-tools?tenant_id=salon", json=faq_payload)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    assert faq_resp.status_code == 200
    assert elapsed_ms < 500.0
    assert "valet parking" in faq_resp.json()["results"][0]["result"].lower()

    recall_payload = _vapi_tool_payload(
        "recall_customer_context",
        {},
        customer_number="+16175553322",
    )
    recall_resp = client.post("/webhook/vapi-tools?tenant_id=salon", json=recall_payload)
    assert recall_resp.status_code == 200
    assert "valet parking" in recall_resp.json()["results"][0]["result"].lower()

