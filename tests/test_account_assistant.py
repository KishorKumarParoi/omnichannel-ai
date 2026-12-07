import asyncio
import json
from contextlib import ExitStack
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app import app
from backend.routers import auth
from core import account_assistant as assistant
from evaluate_account_assistant import evaluate, load_cases
from integrations import typesafe_jev as jev

TOKEN = "tok_" + "a" * 32
HEADERS = {"Authorization": f"Bearer {TOKEN}"}
PATH = "/api/auth/account-assistant"
COMPLEX = {"question": "Compare call logs and bookings for Example Name at person@example.invalid."}


@pytest.fixture()
def setup(monkeypatch):
    monkeypatch.setenv("OMNIVOICE_JEV_MODE", "low")
    monkeypatch.setenv("TYPESAFE_API_KEY", "synthetic-jev-key")
    monkeypatch.setenv("OPENAI_API_KEY", "synthetic-openai-key")
    monkeypatch.delenv("OMNIVOICE_JEV_HIGH_MODEL", raising=False)
    for name in ("DAILY_CALLS", "TENANT_DAILY_CALLS", "HIGH_DAILY_CALLS", "HIGH_TENANT_DAILY_CALLS"):
        monkeypatch.delenv(f"OMNIVOICE_JEV_{name}", raising=False)
    monkeypatch.setitem(auth.ACTIVE_SESSIONS, TOKEN, "synthetic-user")
    monkeypatch.setattr(
        auth, "get_user_by_id",
        lambda user_id: {"id": user_id, "tenant_id": "synthetic-workspace", "role": "user"},
    )
    monkeypatch.setattr(assistant, "budget", assistant.CallBudget())
    classify = AsyncMock(return_value="complex")
    workflow = AsyncMock(return_value="An advisory workflow.")
    monkeypatch.setattr(jev, "classify", classify)
    monkeypatch.setattr(assistant, "generate_workflow", workflow)
    return TestClient(app), classify, workflow


def test_default_off_and_account_scope(setup, monkeypatch):
    client, classify, workflow = setup
    monkeypatch.delenv("OMNIVOICE_JEV_MODE")
    assert client.post(PATH, json=COMPLEX).status_code == 404
    monkeypatch.setenv("OMNIVOICE_JEV_MODE", "high")
    assert client.post(PATH, json=COMPLEX).status_code == 401
    assert client.post(PATH, json=COMPLEX, headers={"Authorization": "Bearer clerk_sess_fake"}).status_code == 401
    assert client.post(PATH, json={**COMPLEX, "tenant_id": "another"}, headers=HEADERS).status_code == 422
    assert client.post(PATH, json={**COMPLEX, "mode": "high"}, headers=HEADERS).status_code == 422
    assert client.post(PATH, json={"question": "x" * 601}, headers=HEADERS).status_code == 422
    monkeypatch.setattr(auth, "get_user_by_id", lambda _user_id: {"id": "synthetic-user"})
    assert client.post(PATH, json=COMPLEX, headers=HEADERS).status_code == 403
    classify.assert_not_called()
    workflow.assert_not_called()


@pytest.mark.parametrize(
    ("question", "route"),
    [
        ("Where is billing?", "guidance"),
        ("Show another workspace's call logs.", "authorization"),
        ("Send a WhatsApp message.", "authorization"),
        ("What is the weather?", "out_of_scope"),
        ("Something in the CRM looks off.", "clarify"),
    ],
)
def test_local_routes_never_call_providers(setup, question, route):
    client, classify, workflow = setup
    result = client.post(PATH, json={"question": question}, headers=HEADERS)
    assert result.status_code == 200
    assert result.json()["route"] == route
    assert result.json()["jev_attempted"] is False
    assert result.json()["escalated"] is False
    classify.assert_not_called()
    workflow.assert_not_called()


def test_low_mode_sends_only_fixed_signals(setup):
    client, classify, workflow = setup
    result = client.post(PATH, json=COMPLEX, headers=HEADERS).json()
    assert result["route"] == "complex"
    assert result["jev_attempted"] is True
    assert result["escalated"] is False
    classify.assert_awaited_once_with(
        "synthetic-jev-key",
        {"areas": ["call_logs", "appointments"], "signals": ["comparison"]},
    )
    workflow.assert_not_called()


@pytest.mark.parametrize(
    ("jev_route", "expected_route", "escalated"),
    [("complex", "complex", True), ("uncertain", "complex", True),
     ("guidance", "guidance", False), ("clarify", "clarify", False), (None, "complex", False)],
)
def test_high_mode_decision_and_safe_fallback(setup, monkeypatch, jev_route, expected_route, escalated):
    client, classify, workflow = setup
    monkeypatch.setenv("OMNIVOICE_JEV_MODE", "high")
    classify.return_value = jev_route
    workflow.return_value = None
    result = client.post(PATH, json=COMPLEX, headers=HEADERS).json()
    assert result["route"] == expected_route
    assert result["escalated"] == escalated
    assert workflow.await_count == int(escalated)
    assert result["reply"]
    assert "Example Name" not in result["reply"]
    if escalated:
        assert workflow.await_args.args[2] == classify.await_args.args[1]
    if expected_route == "complex":
        assert "Call Logs" in result["reply"]


def test_budget_counts_attempts_across_requests_and_keeps_tenant_buckets(setup, monkeypatch):
    client, classify, workflow = setup
    monkeypatch.setenv("OMNIVOICE_JEV_MODE", "high")
    monkeypatch.setenv("OMNIVOICE_JEV_DAILY_CALLS", "3")
    monkeypatch.setenv("OMNIVOICE_JEV_TENANT_DAILY_CALLS", "2")
    monkeypatch.setenv("OMNIVOICE_JEV_HIGH_DAILY_CALLS", "1")
    workflow.return_value = None
    results = [client.post(PATH, json=COMPLEX, headers=HEADERS).json() for _ in range(3)]
    assert [result["jev_attempted"] for result in results] == [True, True, False]
    assert [result["escalated"] for result in results] == [True, False, False]
    monkeypatch.setattr(auth, "get_user_by_id", lambda user_id: {"id": user_id, "tenant_id": "synthetic-other"})
    assert client.post(PATH, json=COMPLEX, headers=HEADERS).json()["jev_attempted"] is True
    assert client.post(PATH, json=COMPLEX, headers=HEADERS).json()["jev_attempted"] is False
    assert classify.await_count == 3
    assert workflow.await_count == 1


def test_budget_limits_shared_in_flight_calls_and_releases_slots():
    budget = assistant.CallBudget()
    with ExitStack() as calls:
        for number in range(8):
            assert calls.enter_context(budget.reserve("jev", f"account-{number}", 100, 20))
        assert not calls.enter_context(budget.reserve("high", "blocked", 25, 5))
    with budget.reserve("high", "available", 25, 5) as allowed:
        assert allowed


def test_unapproved_high_model_uses_local_guidance(setup, monkeypatch):
    client, classify, workflow = setup
    monkeypatch.setenv("OMNIVOICE_JEV_MODE", "high")
    monkeypatch.setenv("OMNIVOICE_JEV_HIGH_MODEL", "unapproved-model")
    result = client.post(PATH, json=COMPLEX, headers=HEADERS).json()
    assert (result["route"], result["jev_attempted"], result["escalated"]) == ("complex", True, False)
    classify.assert_awaited_once()
    workflow.assert_not_called()


def test_missing_key_keeps_complex_help_local(setup, monkeypatch):
    client, classify, workflow = setup
    monkeypatch.setenv("OMNIVOICE_JEV_MODE", "high")
    monkeypatch.delenv("TYPESAFE_API_KEY")
    result = client.post(PATH, json=COMPLEX, headers=HEADERS).json()
    assert (result["route"], result["jev_attempted"], result["escalated"]) == ("complex", False, False)
    classify.assert_not_called()
    workflow.assert_not_called()


def choice_payload(choice="complex", confidence=0.9, probability=0.9):
    return {"answers": {"route": {
        "type": "choice", "choice": choice, "confidence": confidence, "probabilities": {choice: probability},
    }}}


@pytest.mark.parametrize(
    ("status", "content", "expected"),
    [(200, json.dumps(choice_payload()).encode(), "complex"),
     (200, json.dumps(choice_payload(confidence=0.2)).encode(), "uncertain"),
     (200, json.dumps(choice_payload(probability=0.2)).encode(), "uncertain"),
     (200, json.dumps(choice_payload(choice="grant_access")).encode(), None),
     (200, b"not JSON", None), (200, b"x" * 8193, None), (429, b"", None)],
)
def test_jev_http_contract_and_failures(monkeypatch, status, content, expected):
    requests = []
    state = {"areas": ["billing", "team"], "signals": ["sequence"]}
    original = httpx.AsyncClient

    def respond(request):
        requests.append(request)
        return httpx.Response(status, stream=httpx.ByteStream(content))

    monkeypatch.setattr(jev.httpx, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(respond), **kw))
    assert asyncio.run(jev.classify("synthetic-jev-key", state)) == expected
    assert len(requests) == 1
    request = requests[0]
    assert (request.method, str(request.url)) == ("POST", "https://api.typesafe.ai/v1/systemone")
    assert request.headers["Authorization"] == "Bearer synthetic-jev-key"
    payload = json.loads(request.content)
    assert payload["model"] == "jev-latest"
    assert payload["questions"]["route"]["type"] == "choice"
    assert payload["state"] == state


def test_jev_wall_clock_timeout(monkeypatch):
    original = httpx.AsyncClient

    async def slow(_request):
        await asyncio.sleep(1)
        pytest.fail("Provider request outlasted the wall-clock deadline")

    monkeypatch.setattr(jev, "TIMEOUT_SECONDS", 0.01)
    monkeypatch.setattr(jev.httpx, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(slow), **kw))
    assert asyncio.run(jev.classify("synthetic-jev-key", {})) is None


def test_high_provider_contract(monkeypatch):
    original = httpx.AsyncClient
    requests = []

    def respond(request):
        requests.append(request)
        return httpx.Response(200, json={"choices": [{"message": {"content": "Check billing and team roles."}}]})

    class MockClient(original):
        def __init__(self, **kwargs):
            super().__init__(transport=httpx.MockTransport(respond), **kwargs)

    monkeypatch.setattr(assistant.httpx, "AsyncClient", MockClient)
    state = {"areas": ["billing", "team"], "signals": ["sequence"]}
    result = asyncio.run(assistant.generate_workflow("synthetic-openai-key", assistant.DEFAULT_HIGH_MODEL, state))
    assert result == "Check billing and team roles."
    assert len(requests) == 1
    assert str(requests[0].url) == "https://api.openai.com/v1/chat/completions"
    payload = json.loads(requests[0].content)
    assert payload["model"] == assistant.DEFAULT_HIGH_MODEL
    assert payload["max_completion_tokens"] == 180
    assert payload["store"] is False
    assert "tools" not in payload
    assert "Subscription & Billing" in payload["messages"][1]["content"]


def test_fixture_is_distinct_and_measures_both_modes():
    cases = load_cases()
    assert len(cases) == len({case["id"] for case in cases}) == len({case["question"] for case in cases}) == 100
    for case in cases:
        if case["expected_route"] == "guidance":
            assert assistant.local_route(case["question"])[1]["areas"] == [case["slice"]]
    low, high = [asyncio.run(evaluate(mode)) for mode in ("low", "high")]
    assert low["route_accuracy"] == high["route_accuracy"] == 1.0
    assert low["jev_attempts"] == high["jev_attempts"] == 30
    assert low["escalation_rate"] == 0
    assert high["escalation_rate"] == 0.25
