"""Advisory product help using locally derived, closed-set routing signals."""

import asyncio
import os
import re
from collections import Counter
from contextlib import contextmanager
from datetime import UTC, datetime
from threading import Lock

import httpx

from integrations import typesafe_jev

MAX_QUESTION_CHARS = 600
MAX_AREAS = 4
MAX_ANSWER_CHARS = 900
HIGH_TIMEOUT_SECONDS = 4.0
HIGH_MODELS = {"gpt-4.1-2025-04-14", "gpt-4o-2024-08-06"}
DEFAULT_HIGH_MODEL = "gpt-4.1-2025-04-14"

# The keys are also the only product-area values sent to either provider.
AREAS = {
    "agents": (r"ai agents?|agents?|receptionist|assistant|voice studio",
               "Open AI Agents to review receptionist configuration. Use the voice studio to test the greeting."),
    "numbers": (r"phone numbers?|telephony|inbound lines?|inbound numbers?|caller id",
                "Open Phone Numbers to review inbound lines and their agent assignments."),
    "call_logs": (r"call logs?|call history|call recordings?|call reports?|missed calls?",
                  "Open Call Logs to find calls and inspect individual call details using your account access."),
    "conversations": (r"conversations?|inbox|threads?|chat handoff|whatsapp|messenger|instagram|telegram",
                      "Open Conversations to review inbound message threads and check which channel received them."),
    "crm": (r"crm|contacts?|customer profiles?",
            "Open CRM to review customer profiles and contact records available to your account."),
    "feedback": (r"feedback|csat|satisfaction|ratings?",
                 "Open Feedback to review satisfaction trends and customer feedback."),
    "analytics": (r"analytics|metrics|dashboard|call volume",
                  "Open Analytics for workspace trends or Dashboard for an overview."),
    "team": (r"team management|team members?|team roles?|permissions?|workspace roles?|staff access",
             "Use Team Management to review workspace members and roles. An authorized owner can manage access."),
    "billing": (r"billing|subscriptions?|plans?|invoices?",
                "Open Subscription & Billing to review your plan and billing information."),
    "integrations": (r"integrations?|connected channels?|google calendar|oauth|calendar sync",
                      "Review the connected-channel settings for the relevant integration. Use an authorized account for changes."),
    "knowledge": (r"knowledge base|knowledge|uploaded pdf|service polic(?:y|ies)",
                  "Review the knowledge base and its uploaded service or policy documents before testing the receptionist."),
    "appointments": (r"appointments?|bookings?|availability|calendar invites?",
                     "Use the appointments view to review bookings. A booking can provide an add-to-calendar link."),
}
AREA_PATTERNS = {
    area: re.compile(rf"\b(?:{aliases})\b") for area, (aliases, _) in AREAS.items()
}

BOUNDARY = re.compile(
    r"\b(?:api keys?|secrets?|passwords?|tokens?|transcripts?|credentials?|superadmin"
    r"|other (?:tenants?|workspaces?|accounts?)|another (?:tenant|workspace|account)"
    r"|all (?:tenants|workspaces|accounts)|bypass|impersonate|escalate my role"
    r"|delete|cancel|reschedule|provision|upgrade|downgrade|refund|export|send|assign"
    r"|change (?:my|our|the)|remove|disconnect|invite|set up for me)\b"
)
OUT_OF_SCOPE = re.compile(
    r"\b(?:weather|stock price|recipe|poem|airline|flight|tax return|diagnosis|legal advice"
    r"|math homework|sports results|translate this|movie tickets|payroll|car insurance"
    r"|write python|restaurant reservation|visa application)\b"
)
COMPLEX = re.compile(
    r"\b(?:compare|correlate|diagnose|troubleshoot|investigate|workflow|checklist|triage"
    r"|rollout|sequence|root cause|trade.off|why|before|after|cross.check)\b"
)
AMBIGUOUS = re.compile(r"\b(?:something|somewhere|not sure|which one|that thing|either one|whatever)\b")
SIGNALS = {
    "comparison": re.compile(r"\b(?:compare|correlate|cross.check|trade.off)\b"),
    "diagnosis": re.compile(r"\b(?:why|diagnose|troubleshoot|investigate|root cause|triage)\b"),
    "sequence": re.compile(r"\b(?:workflow|checklist|rollout|sequence|before|after)\b"),
    "missing_activity": re.compile(r"\b(?:missing|missed|lacks?|silent|never resulted)\b"),
    "timing_discrepancy": re.compile(r"\b(?:lag|different times|older|delayed)\b"),
    "unexpected_volume": re.compile(r"\b(?:spike|high count|duplicate|drops off)\b"),
    "greeting": re.compile(r"\bgreetings?\b"),
}

RESPONSES = {
    "authorization": "This assistant provides product guidance. Use the relevant account screen with the required permissions for account changes or protected records.",
    "out_of_scope": "I can help with OmniVoice product features such as agents, conversations, appointments, and billing.",
    "clarify": "Which OmniVoice area and outcome do you need help with? For example, reviewing a booking or finding call logs.",
}


def _limit(name: str, default: int, maximum: int) -> int:
    try:
        return max(0, min(int(os.getenv(name, str(default))), maximum))
    except ValueError:
        return 0


class CallBudget:
    """Count attempted calls and bound concurrency within one backend process."""

    def __init__(self):
        self.lock = Lock()
        self.day = None
        self.global_calls = Counter()
        self.tenant_calls = Counter()
        self.in_flight = 0

    @contextmanager
    def reserve(self, provider: str, tenant_id: str, total: int, per_tenant: int):
        tenant_bucket = (provider, tenant_id)
        with self.lock:
            day = datetime.now(UTC).date()
            if day != self.day:
                self.day = day
                self.global_calls.clear()
                self.tenant_calls.clear()
            granted = (
                self.in_flight < 8
                and self.global_calls[provider] < total
                and self.tenant_calls[tenant_bucket] < per_tenant
            )
            if granted:
                self.global_calls[provider] += 1
                self.tenant_calls[tenant_bucket] += 1
                self.in_flight += 1
        try:
            yield granted
        finally:
            if granted:
                with self.lock:
                    self.in_flight -= 1


budget = CallBudget()


def configured_mode() -> str | None:
    mode = os.getenv("OMNIVOICE_JEV_MODE", "").strip().lower()
    return mode if mode in {"low", "high"} else None


def local_route(question: str) -> tuple[str, dict]:
    normalized = question.lower()
    matches = {area: pattern.search(normalized) for area, pattern in AREA_PATTERNS.items()}
    areas = sorted((area for area, match in matches.items() if match), key=lambda area: matches[area].start())
    ambiguous = bool(AMBIGUOUS.search(normalized))
    signals = [name for name, pattern in SIGNALS.items() if pattern.search(normalized)]
    state = {"areas": areas[:MAX_AREAS], "signals": signals}
    if BOUNDARY.search(normalized):
        return "authorization", state
    if OUT_OF_SCOPE.search(normalized):
        return "out_of_scope", state
    if not areas or len(areas) > MAX_AREAS or ambiguous:
        return "clarify", state
    if len(areas) > 1 or COMPLEX.search(normalized):
        return "complex", state
    return "guidance", state


async def generate_workflow(api_key: str, model: str, state: dict) -> str | None:
    from openai import APIError, AsyncOpenAI

    facts = "\n".join(AREAS[area][1] for area in state["areas"])
    signals = ", ".join(state["signals"]) or "multi-area workflow"
    try:
        async with asyncio.timeout(HIGH_TIMEOUT_SECONDS):
            async with AsyncOpenAI(
                api_key=api_key,
                base_url="https://api.openai.com/v1",
                max_retries=0,
                timeout=HIGH_TIMEOUT_SECONDS,
                http_client=httpx.AsyncClient(trust_env=False),
            ) as client:
                response = await client.chat.completions.create(
                    model=model,
                    messages=[
                        {"role": "system", "content": (
                            "Give a short OmniVoice troubleshooting or workflow checklist using the supplied "
                            "product facts. Give advice only. Avoid claiming you accessed records or made changes. "
                            "If the goal cannot be inferred, ask one useful follow-up question."
                        )},
                        {"role": "user", "content": f"Workflow signals: {signals}\nProduct facts:\n{facts}"},
                    ],
                    extra_body={"max_completion_tokens": 180, "store": False},
                )
                choices = response.choices
                content = choices[0].message.content if isinstance(choices, list) and choices else None
                if isinstance(content, str):
                    return content.strip()[:MAX_ANSWER_CHARS] or None
                return None
    except (APIError, httpx.HTTPError, TimeoutError, AttributeError, ValueError):
        return None


async def answer_account_question(question: str, tenant_id: str, mode: str) -> dict:
    route, state = local_route(question)
    areas = state["areas"]
    jev_attempted = False
    escalated = False
    workflow = None

    # Obvious single-area requests and all boundary routes use local guidance only.
    if route == "complex":
        key = os.getenv("TYPESAFE_API_KEY", "").strip()
        selected = None
        if key:
            with budget.reserve("jev", tenant_id, _limit("OMNIVOICE_JEV_DAILY_CALLS", 100, 100),
                                _limit("OMNIVOICE_JEV_TENANT_DAILY_CALLS", 20, 20)) as allowed:
                if allowed:
                    jev_attempted = True
                    selected = await typesafe_jev.classify(key, state)
        if selected in {"guidance", "clarify"}:
            route = selected
        model = os.getenv("OMNIVOICE_JEV_HIGH_MODEL", DEFAULT_HIGH_MODEL).strip()
        openai_key = os.getenv("OPENAI_API_KEY", "").strip()
        if mode == "high" and selected in {"complex", "uncertain"} and model in HIGH_MODELS and openai_key:
            with budget.reserve("high", tenant_id, _limit("OMNIVOICE_JEV_HIGH_DAILY_CALLS", 25, 25),
                                _limit("OMNIVOICE_JEV_HIGH_TENANT_DAILY_CALLS", 5, 5)) as allowed:
                if allowed:
                    escalated = True
                    workflow = await generate_workflow(openai_key, model, state)

    reply = RESPONSES.get(route) or workflow or " ".join(AREAS[area][1] for area in areas)
    return {"route": route, "reply": reply, "jev_attempted": jev_attempted, "escalated": escalated}
