"""Claude-assisted customer recovery drafting, owner case alerts, and opt-in promotional queueing."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import json
import logging
import os
import re
from typing import Any, Callable, Literal
import unicodedata
import uuid

import httpx

from backend.database import DBConnectionContext
from core.notifications import NotificationDispatcher, notification_dispatcher

logger = logging.getLogger("RecoveryAssistant")

DissatisfactionOrigin = Literal["explicit", "ai_inference"]
FollowUpChannel = Literal["email", "whatsapp", "sms", "phone"]
PromotionalChannel = Literal["email", "whatsapp", "push"]
RemedyType = Literal[
    "service_credit",
    "complimentary_reservice",
    "percentage_coupon",
    "partial_refund",
    "specialist_consult",
]

UNCONDITIONAL_POLICY_NOTE = (
    "Policy Guard: Remedy is unconditional and never gated on leaving a review or sentiment."
)

DEFAULT_CLAUDE_MODEL = "claude-sonnet-4-20250514"
ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages"


class ReviewGatedRemedyError(ValueError):
    """Raised when a policy, remedy, coupon, refund, or campaign is conditioned on reviews."""


# Match negation prefixes immediately before a review-conditioning phrase so explicit
# non-conditioning disclosures (e.g. "no review required", "never gated on a review") pass.
_NEGATION_PREFIX = re.compile(
    r"(?:\b(?:never|not|no|neither|nor|without|regardless\s+of|irrespective\s+of)\b[\s,;:]*){1,2}$"
)

_REVIEW_MODIFICATION_PATTERN = re.compile(
    r"\b(?:updat(?:e|es|ing)|remov(?:e|es|ing)|delet(?:e|es|ing)|tak(?:e|es|ing)\s+down|"
    r"edit(?:s|ing)?|chang(?:e|es|ing)|revis(?:e|es|ing)|retract(?:s|ing)?)\s+"
    r"(?:your\s+|the\s+|a\s+)?(?:(?:\d|one|two|three|four|five)[\s-]*star\s+|"
    r"negative\s+|bad\s+|low\s+|critical\s+|public\s+|online\s+|google\s+|yelp\s+)?"
    r"(?:reviews?|ratings?|feedback)\b"
)

_STAR_OR_SENTIMENT_PATTERN = re.compile(
    r"\b(?:(?:\d|four|five)[\s-]*star\s+(?:google\s+|yelp\s+|online\s+|public\s+)?(?:reviews?|ratings?)|"
    r"(?:review|rating)\s+sentiment|"
    r"(?:positive|favorable|glowing|good)\s+(?:google\s+|yelp\s+|online\s+|public\s+)?reviews?)\b"
)

_LEAVE_REVIEW_ACTION_PATTERN = re.compile(
    r"\b(?:leav(?:e|es|ing)|post(?:s|ing)?|writ(?:e|es|ing)|submit(?:s|ting)?|"
    r"publish(?:es|ing)?|drop(?:s|ping)?|giv(?:e|es|ing)|shar(?:e|es|ing))\s+"
    r"(?:us\s+)?(?:a\s+|an\s+|your\s+)?"
    r"(?:positive\s+|favorable\s+|good\s+|glowing\s+|honest\s+|public\s+|online\s+|"
    r"google\s+|yelp\s+|trustpilot\s+|(?:\d|four|five)[\s-]*star\s+)?"
    r"(?:reviews?|ratings?|testimonials?)\b"
)

_GATED_PREPOSITION_PATTERN = re.compile(
    r"\b(?:condition(?:ed|al)?|contingent|gated|dependent|subject|tied)\s+"
    r"(?:on|to|upon)\s+(?:[\w-]+\s+){0,4}?(?:reviews?|ratings?|sentiment)\b"
)

_EXCHANGE_OR_REQUIRED_PATTERN = re.compile(
    r"\b(?:in\s+(?:exchange|return)\s+for\s+(?:[\w-]+\s+){0,4}?(?:reviews?|ratings?|testimonials?)|"
    r"require(?:s|d)?\s+(?:[\w-]+\s+){0,3}?(?:reviews?|ratings?)|"
    r"(?:reviews?|ratings?)\s+(?:is|are)\s+required|"
    r"rate\s+us\s+(?:\d|four|five)\s*stars?)\b"
)

_CONDITIONAL_CLAUSE_PATTERN = re.compile(
    r"\b(?:if|once|after|when|provided|assuming)\s+"
    r"(?:you|customers?|guests?|clients?|they)\s+"
    r"(?:[\w-]+\s+){0,3}?(?:reviews?|ratings?|rate\s+us)\b"
)

_SENTENCE_SPLIT = re.compile(r"(?<=[.!?])\s+|\n+")


def _normalize_policy_text(text: str) -> str:
    normalized = unicodedata.normalize("NFKC", text or "").casefold()
    return "".join(ch for ch in normalized if unicodedata.category(ch) != "Cf")


def _is_negated(normalized_text: str, match_start: int) -> bool:
    window = normalized_text[max(0, match_start - 48) : match_start]
    return bool(_NEGATION_PREFIX.search(window))


def contains_review_conditioned_remedy(text: str) -> bool:
    """Return True if text attempts to gate or couple a remedy/coupon/refund on a review or sentiment."""
    if not text or not text.strip():
        return False
    if text.strip() == UNCONDITIONAL_POLICY_NOTE:
        return False

    normalized = _normalize_policy_text(text)
    patterns = (
        _REVIEW_MODIFICATION_PATTERN,
        _STAR_OR_SENTIMENT_PATTERN,
        _LEAVE_REVIEW_ACTION_PATTERN,
        _GATED_PREPOSITION_PATTERN,
        _EXCHANGE_OR_REQUIRED_PATTERN,
        _CONDITIONAL_CLAUSE_PATTERN,
    )
    for pattern in patterns:
        for match in pattern.finditer(normalized):
            if not _is_negated(normalized, match.start()):
                return True
    return False


def strip_review_conditioned_clauses(text: str) -> tuple[str, bool]:
    """Strip any sentences/clauses that attempt to condition a remedy on a review or sentiment."""
    if not text or not text.strip():
        return "", False

    parts = [segment.strip() for segment in _SENTENCE_SPLIT.split(text.strip()) if segment.strip()]
    kept: list[str] = []
    stripped = False
    for part in parts:
        if contains_review_conditioned_remedy(part):
            stripped = True
        else:
            kept.append(part)

    cleaned = " ".join(kept).strip()
    if contains_review_conditioned_remedy(cleaned):
        return "", True
    return cleaned, stripped


def enforce_unconditional_remedy_policy(
    *,
    texts: list[str | None] | None = None,
    condition_on_review: bool = False,
    require_review: bool = False,
    required_review_sentiment: str | None = None,
    min_review_stars: int | None = None,
) -> None:
    """Hard policy guard: reject any explicit flag or text conditioning remedies on reviews."""
    if condition_on_review or require_review:
        raise ReviewGatedRemedyError(
            "Coupons, refunds, and remedies must never be conditioned on leaving a review."
        )
    if required_review_sentiment is not None and str(required_review_sentiment).strip():
        raise ReviewGatedRemedyError(
            "Coupons, refunds, and remedies must never be conditioned on review sentiment."
        )
    if min_review_stars is not None:
        raise ReviewGatedRemedyError(
            "Coupons, refunds, and remedies must never require a minimum star rating."
        )
    for item in texts or []:
        if item and contains_review_conditioned_remedy(item):
            raise ReviewGatedRemedyError(
                "Coupons, refunds, and remedies must never be conditioned on a review or review sentiment."
            )


def _env_truthy(name: str) -> bool:
    return os.getenv(name, "").strip().lower() in {"1", "true", "yes", "on"}


def is_claude_live_enabled() -> bool:
    """True only when Claude recovery drafting is explicitly enabled and configured."""
    if not _env_truthy("OMNI_CLAUDE_RECOVERY_ENABLED"):
        return False
    api_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    return bool(api_key and not api_key.startswith(("your_", "placeholder")))


def is_owner_notify_live_enabled() -> bool:
    """True only when live owner alerts for flagged recovery cases are explicitly enabled."""
    return _env_truthy("OMNI_RECOVERY_OWNER_NOTIFY_ENABLED")


def is_promo_dispatch_live_enabled() -> bool:
    """True only when live promotional campaign delivery adapters are explicitly enabled."""
    return _env_truthy("OMNI_RECOVERY_PROMO_DISPATCH_ENABLED")


def init_recovery_assistant_tables() -> None:
    """Create tenant-scoped recovery drafting, owner alert, and promotional queue tables."""
    with DBConnectionContext() as db:
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS recovery_case_drafts (
                draft_id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                case_id TEXT NOT NULL,
                call_id TEXT,
                customer_name TEXT NOT NULL,
                service_name TEXT NOT NULL,
                dissatisfaction_origin TEXT NOT NULL,
                issue_summary TEXT NOT NULL,
                apology TEXT NOT NULL,
                remedy TEXT NOT NULL,
                remedy_type TEXT NOT NULL,
                credit_cents INTEGER NOT NULL DEFAULT 0,
                discount_bps INTEGER NOT NULL DEFAULT 0,
                currency TEXT NOT NULL DEFAULT 'USD',
                follow_up_channel TEXT,
                follow_up_recipient TEXT,
                follow_up_status TEXT NOT NULL,
                scheduled_for TEXT,
                approved INTEGER NOT NULL DEFAULT 0,
                provider TEXT NOT NULL,
                review_gate_stripped INTEGER NOT NULL DEFAULT 0,
                policy_note TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS recovery_owner_notifications (
                notification_id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                case_id TEXT NOT NULL,
                call_id TEXT,
                channel TEXT NOT NULL,
                recipient TEXT NOT NULL,
                dissatisfaction_origin TEXT NOT NULL,
                status TEXT NOT NULL,
                provider TEXT NOT NULL,
                summary TEXT NOT NULL,
                error_detail TEXT,
                created_at TEXT NOT NULL,
                UNIQUE(tenant_id, case_id, channel)
            )
            """
        )
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS recovery_promotional_queue (
                queue_id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                campaign_id TEXT NOT NULL,
                contact_id TEXT NOT NULL,
                channel TEXT NOT NULL,
                recipient TEXT,
                subject TEXT,
                body TEXT NOT NULL,
                coupon_code TEXT,
                status TEXT NOT NULL,
                suppression_reason TEXT,
                provider TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE(tenant_id, campaign_id, contact_id, channel)
            )
            """
        )


@dataclass(frozen=True)
class BusinessRecoveryPolicy:
    business_name: str = "Luxe Salon & Spa"
    currency: str = "USD"
    allowed_remedy_types: tuple[RemedyType, ...] = (
        "service_credit",
        "complimentary_reservice",
        "percentage_coupon",
        "specialist_consult",
    )
    max_credit_cents: int = 5000
    max_discount_bps: int = 2000
    allow_refunds: bool = False
    followup_window_hours: int = 24
    policy_notes: str = ""
    condition_on_review: bool = False
    require_review: bool = False
    required_review_sentiment: str | None = None
    min_review_stars: int | None = None


@dataclass(frozen=True)
class CustomerCommunicationPreferences:
    preferred_channel: FollowUpChannel | None = None
    email: str | None = None
    phone: str | None = None
    email_opted_in: bool = False
    whatsapp_opted_in: bool = False
    sms_opted_in: bool = False
    phone_opted_in: bool = False
    do_not_contact: bool = False
    quiet_hours_start: int = 21
    quiet_hours_end: int = 9
    preferred_followup_at: datetime | None = None


@dataclass(frozen=True)
class AudienceContact:
    contact_id: str
    name: str = "Valued Guest"
    email: str | None = None
    phone: str | None = None
    push_token: str | None = None
    eligible: bool = True
    has_open_complaint: bool = False
    opted_out: bool = False
    do_not_contact: bool = False
    email_opted_in: bool = False
    whatsapp_opted_in: bool = False
    push_opted_in: bool = False
    unsubscribed_channels: tuple[str, ...] = ()


def _valid_email(value: str | None) -> bool:
    if not value:
        return False
    cleaned = value.strip()
    return "@" in cleaned and "." in cleaned.split("@")[-1] and " " not in cleaned


def _valid_phone(value: str | None) -> bool:
    if not value:
        return False
    digits = "".join(ch for ch in value if ch.isdigit())
    return len(digits) >= 7


def _valid_push_token(value: str | None) -> bool:
    return bool(value and len(value.strip()) >= 8 and " " not in value.strip())


def resolve_followup_schedule(
    preferences: CustomerCommunicationPreferences,
    *,
    followup_window_hours: int = 24,
    now: datetime | None = None,
) -> tuple[FollowUpChannel | None, str | None, str, str | None]:
    """Select an opted-in follow-up channel and schedule timestamp respecting quiet hours."""
    reference_now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    if preferences.do_not_contact:
        return None, None, "suppressed_do_not_contact", None

    channel_availability: dict[FollowUpChannel, tuple[bool, str | None]] = {
        "email": (
            preferences.email_opted_in and _valid_email(preferences.email),
            preferences.email.strip() if preferences.email else None,
        ),
        "whatsapp": (
            preferences.whatsapp_opted_in and _valid_phone(preferences.phone),
            preferences.phone.strip() if preferences.phone else None,
        ),
        "sms": (
            preferences.sms_opted_in and _valid_phone(preferences.phone),
            preferences.phone.strip() if preferences.phone else None,
        ),
        "phone": (
            preferences.phone_opted_in and _valid_phone(preferences.phone),
            preferences.phone.strip() if preferences.phone else None,
        ),
    }

    ordered_candidates: list[FollowUpChannel] = []
    if preferences.preferred_channel:
        ordered_candidates.append(preferences.preferred_channel)
    for fallback_channel in ("email", "whatsapp", "sms", "phone"):
        if fallback_channel not in ordered_candidates:
            ordered_candidates.append(fallback_channel)

    chosen_channel: FollowUpChannel | None = None
    chosen_recipient: str | None = None
    for candidate in ordered_candidates:
        ok, recipient = channel_availability[candidate]
        if ok and recipient:
            chosen_channel = candidate
            chosen_recipient = recipient
            break

    if chosen_channel is None or chosen_recipient is None:
        return None, None, "suppressed_no_opted_in_channel", None

    max_deadline = reference_now + timedelta(hours=max(1, followup_window_hours))
    if preferences.preferred_followup_at is not None:
        proposed = preferences.preferred_followup_at.astimezone(timezone.utc)
        if proposed < reference_now:
            proposed = reference_now + timedelta(hours=1)
        proposed = _adjust_for_quiet_hours(
            proposed,
            quiet_start=preferences.quiet_hours_start,
            quiet_end=preferences.quiet_hours_end,
        )
    else:
        proposed = _adjust_for_quiet_hours(
            reference_now + timedelta(hours=2),
            quiet_start=preferences.quiet_hours_start,
            quiet_end=preferences.quiet_hours_end,
        )
        if proposed > max_deadline:
            clamped = _adjust_for_quiet_hours(
                reference_now + timedelta(minutes=30),
                quiet_start=preferences.quiet_hours_start,
                quiet_end=preferences.quiet_hours_end,
            )
            if clamped <= max_deadline:
                proposed = clamped

    scheduled_iso = proposed.replace(microsecond=0).isoformat()
    return chosen_channel, chosen_recipient, "draft_ready", scheduled_iso


def _adjust_for_quiet_hours(dt_utc: datetime, *, quiet_start: int, quiet_end: int) -> datetime:
    start_h = quiet_start % 24
    end_h = quiet_end % 24
    if start_h == end_h:
        return dt_utc

    hour = dt_utc.hour
    in_quiet = (
        (hour >= start_h or hour < end_h)
        if start_h > end_h
        else (start_h <= hour < end_h)
    )
    if not in_quiet:
        return dt_utc

    adjusted = dt_utc.replace(hour=end_h, minute=0, second=0, microsecond=0)
    if adjusted <= dt_utc:
        adjusted += timedelta(days=1)
    return adjusted


def _format_currency_cents(cents: int, currency: str) -> str:
    symbols = {"USD": "$", "CAD": "CA$", "GBP": "£", "EUR": "€", "AUD": "A$"}
    symbol = symbols.get(currency.upper(), f"{currency.upper()} ")
    if cents % 100 == 0:
        return f"{symbol}{cents // 100}"
    return f"{symbol}{cents / 100:.2f}"


def _build_deterministic_remedy(
    *,
    customer_name: str,
    service_name: str,
    issue_summary: str,
    dissatisfaction_origin: DissatisfactionOrigin,
    policy: BusinessRecoveryPolicy,
) -> dict[str, Any]:
    allowed = list(policy.allowed_remedy_types)
    if not policy.allow_refunds:
        allowed = [r for r in allowed if r != "partial_refund"]
    if not allowed:
        allowed = ["specialist_consult"]

    if dissatisfaction_origin == "ai_inference" and "specialist_consult" in allowed:
        remedy_type: RemedyType = "specialist_consult"
        credit_cents = 0
        discount_bps = 0
        remedy_text = (
            f"Complimentary 15-minute specialist consultation and priority scheduling review "
            f"for {service_name} (unconditional, no review required)."
        )
        apology_text = (
            f"Hi {customer_name}, thank you for contacting {policy.business_name} regarding "
            f"{service_name}. I personally reviewed your recent interaction ({issue_summary}) "
            f"and want to make sure every question and detail is properly addressed."
        )
    elif "service_credit" in allowed and policy.max_credit_cents > 0:
        remedy_type = "service_credit"
        credit_cents = min(2500, policy.max_credit_cents)
        discount_bps = 0
        amount = _format_currency_cents(credit_cents, policy.currency)
        remedy_text = (
            f"{amount} unconditional goodwill service credit toward your next {service_name} "
            f"visit at {policy.business_name} (no review required)."
        )
        apology_text = (
            f"Hi {customer_name}, I sincerely apologize that your {service_name} experience at "
            f"{policy.business_name} fell short ({issue_summary}). Your time and trust matter "
            f"to our team, and we want to make this right unconditionally."
        )
    elif "complimentary_reservice" in allowed:
        remedy_type = "complimentary_reservice"
        credit_cents = 0
        discount_bps = 0
        remedy_text = (
            f"Complimentary priority touch-up session for {service_name} with a senior specialist "
            f"(unconditional, no review required)."
        )
        apology_text = (
            f"Hi {customer_name}, I sincerely apologize for the {service_name} issue at "
            f"{policy.business_name} ({issue_summary}). We would like to resolve this for you right away."
        )
    elif "percentage_coupon" in allowed and policy.max_discount_bps > 0:
        remedy_type = "percentage_coupon"
        credit_cents = 0
        discount_bps = min(1500, policy.max_discount_bps)
        pct = discount_bps / 100
        pct_label = f"{int(pct)}%" if pct.is_integer() else f"{pct:.1f}%"
        remedy_text = (
            f"{pct_label} unconditional courtesy discount on your next {service_name} booking "
            f"(no review required)."
        )
        apology_text = (
            f"Hi {customer_name}, I sincerely apologize that your {service_name} visit at "
            f"{policy.business_name} did not meet expectations ({issue_summary})."
        )
    elif "partial_refund" in allowed and policy.allow_refunds and policy.max_credit_cents > 0:
        remedy_type = "partial_refund"
        credit_cents = min(2500, policy.max_credit_cents)
        discount_bps = 0
        amount = _format_currency_cents(credit_cents, policy.currency)
        remedy_text = (
            f"{amount} unconditional partial refund to your original payment method "
            f"(no review required)."
        )
        apology_text = (
            f"Hi {customer_name}, I sincerely apologize for your experience with {service_name} "
            f"at {policy.business_name} ({issue_summary})."
        )
    else:
        remedy_type = "specialist_consult"
        credit_cents = 0
        discount_bps = 0
        remedy_text = (
            f"Priority manager callback and complimentary consultation for {service_name} "
            f"(unconditional, no review required)."
        )
        apology_text = (
            f"Hi {customer_name}, I sincerely apologize for the inconvenience regarding "
            f"{service_name} at {policy.business_name} ({issue_summary})."
        )

    return {
        "apology": apology_text,
        "remedy": remedy_text,
        "remedy_type": remedy_type,
        "credit_cents": credit_cents,
        "discount_bps": discount_bps,
    }


def _call_anthropic_claude(
    *,
    customer_name: str,
    service_name: str,
    issue_summary: str,
    dissatisfaction_origin: DissatisfactionOrigin,
    policy: BusinessRecoveryPolicy,
    http_post: Callable[..., httpx.Response] | None = None,
) -> dict[str, Any]:
    api_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    model = os.getenv("OMNI_CLAUDE_RECOVERY_MODEL", DEFAULT_CLAUDE_MODEL).strip() or DEFAULT_CLAUDE_MODEL
    allowed = [r for r in policy.allowed_remedy_types if policy.allow_refunds or r != "partial_refund"]
    if not allowed:
        allowed = ["specialist_consult"]

    system_prompt = (
        "You are an empathetic customer care drafting assistant for an appointment business. "
        "Return strict JSON only with keys: apology (string), remedy (string), "
        "remedy_type (one of the allowed_remedy_types), credit_cents (integer), discount_bps (integer). "
        "CRITICAL POLICY: Never condition, gate, or tie any coupon, refund, credit, or remedy to "
        "leaving, updating, or removing a review or to review sentiment. Never ask for a review."
    )
    user_prompt = json.dumps(
        {
            "business_name": policy.business_name,
            "customer_name": customer_name,
            "service_name": service_name,
            "issue_summary": issue_summary,
            "dissatisfaction_origin": dissatisfaction_origin,
            "currency": policy.currency,
            "allowed_remedy_types": allowed,
            "max_credit_cents": policy.max_credit_cents,
            "max_discount_bps": policy.max_discount_bps,
            "allow_refunds": policy.allow_refunds,
            "policy_notes": policy.policy_notes,
        }
    )

    post_fn = http_post or httpx.post
    resp = post_fn(
        ANTHROPIC_MESSAGES_URL,
        headers={
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        },
        json={
            "model": model,
            "max_tokens": 450,
            "temperature": 0.2,
            "system": system_prompt,
            "messages": [{"role": "user", "content": user_prompt}],
        },
        timeout=10.0,
    )
    resp.raise_for_status()
    payload = resp.json()
    blocks = payload.get("content") or []
    raw_text = "".join(
        block.get("text", "") for block in blocks if isinstance(block, dict) and block.get("type") == "text"
    ).strip()
    if raw_text.startswith("```"):
        raw_text = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_text, flags=re.IGNORECASE).strip()
    parsed = json.loads(raw_text)
    if not isinstance(parsed, dict):
        raise ValueError("Claude response must be a JSON object")
    return parsed


def _clamp_and_sanitize_claude_output(
    raw: dict[str, Any],
    *,
    fallback: dict[str, Any],
    policy: BusinessRecoveryPolicy,
) -> tuple[dict[str, Any], bool]:
    allowed = [r for r in policy.allowed_remedy_types if policy.allow_refunds or r != "partial_refund"]
    if not allowed:
        allowed = ["specialist_consult"]

    apology_clean, stripped_apology = strip_review_conditioned_clauses(str(raw.get("apology") or ""))
    remedy_clean, stripped_remedy = strip_review_conditioned_clauses(str(raw.get("remedy") or ""))
    was_stripped = stripped_apology or stripped_remedy

    remedy_type = raw.get("remedy_type")
    if remedy_type not in allowed:
        remedy_type = fallback["remedy_type"]
        remedy_clean = fallback["remedy"]

    if not policy.allow_refunds and re.search(r"\brefunds?\b", remedy_clean, flags=re.IGNORECASE):
        remedy_clean = fallback["remedy"]
        remedy_type = fallback["remedy_type"]

    try:
        credit_cents = max(0, min(int(raw.get("credit_cents") or 0), policy.max_credit_cents))
    except (TypeError, ValueError):
        credit_cents = fallback["credit_cents"]

    try:
        discount_bps = max(0, min(int(raw.get("discount_bps") or 0), policy.max_discount_bps))
    except (TypeError, ValueError):
        discount_bps = fallback["discount_bps"]

    if remedy_type not in ("service_credit", "partial_refund"):
        credit_cents = 0
    if remedy_type != "percentage_coupon":
        discount_bps = 0

    if not apology_clean:
        apology_clean = fallback["apology"]
    if not remedy_clean:
        remedy_clean = fallback["remedy"]

    enforce_unconditional_remedy_policy(texts=[apology_clean, remedy_clean])
    return (
        {
            "apology": apology_clean,
            "remedy": remedy_clean,
            "remedy_type": remedy_type,
            "credit_cents": credit_cents,
            "discount_bps": discount_bps,
        },
        was_stripped,
    )


def draft_recovery_plan(
    *,
    tenant_id: str,
    customer_name: str,
    service_name: str,
    issue_summary: str,
    dissatisfaction_origin: DissatisfactionOrigin = "explicit",
    case_id: str | None = None,
    call_id: str | None = None,
    policy: BusinessRecoveryPolicy | None = None,
    preferences: CustomerCommunicationPreferences | None = None,
    proposed_remedy_override: str | None = None,
    http_post: Callable[..., httpx.Response] | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Draft a policy-compliant recovery apology + remedy and compute follow-up schedule."""
    resolved_policy = policy or BusinessRecoveryPolicy()
    resolved_prefs = preferences or CustomerCommunicationPreferences()

    enforce_unconditional_remedy_policy(
        texts=[resolved_policy.policy_notes, proposed_remedy_override],
        condition_on_review=resolved_policy.condition_on_review,
        require_review=resolved_policy.require_review,
        required_review_sentiment=resolved_policy.required_review_sentiment,
        min_review_stars=resolved_policy.min_review_stars,
    )

    fallback = _build_deterministic_remedy(
        customer_name=customer_name,
        service_name=service_name,
        issue_summary=issue_summary,
        dissatisfaction_origin=dissatisfaction_origin,
        policy=resolved_policy,
    )

    provider = "deterministic_fallback"
    review_gate_stripped = False
    chosen = fallback

    if is_claude_live_enabled():
        try:
            claude_raw = _call_anthropic_claude(
                customer_name=customer_name,
                service_name=service_name,
                issue_summary=issue_summary,
                dissatisfaction_origin=dissatisfaction_origin,
                policy=resolved_policy,
                http_post=http_post,
            )
            chosen, review_gate_stripped = _clamp_and_sanitize_claude_output(
                claude_raw,
                fallback=fallback,
                policy=resolved_policy,
            )
            provider = "anthropic_claude"
        except Exception as exc:
            logger.warning("Claude drafting failed (%s); using deterministic offline fallback", exc)
            chosen = fallback
            provider = "deterministic_fallback"

    if proposed_remedy_override and proposed_remedy_override.strip():
        override_text = proposed_remedy_override.strip()
        if not resolved_policy.allow_refunds and re.search(r"\brefunds?\b", override_text, flags=re.IGNORECASE):
            raise ValueError("Refund remedies are not permitted by this tenant's business policy.")
        enforce_unconditional_remedy_policy(texts=[override_text])
        chosen = {**chosen, "remedy": override_text}

    follow_up_channel, follow_up_recipient, follow_up_status, scheduled_for = resolve_followup_schedule(
        resolved_prefs,
        followup_window_hours=resolved_policy.followup_window_hours,
        now=now,
    )

    init_recovery_assistant_tables()
    timestamp = (now or datetime.now(timezone.utc)).astimezone(timezone.utc).replace(microsecond=0).isoformat()
    draft_id = f"rcd_{uuid.uuid4().hex[:16]}"
    resolved_case_id = case_id or f"case_{uuid.uuid4().hex[:12]}"

    with DBConnectionContext() as db:
        db.execute(
            """
            INSERT INTO recovery_case_drafts (
                draft_id, tenant_id, case_id, call_id, customer_name, service_name,
                dissatisfaction_origin, issue_summary, apology, remedy, remedy_type,
                credit_cents, discount_bps, currency, follow_up_channel, follow_up_recipient,
                follow_up_status, scheduled_for, approved, provider, review_gate_stripped,
                policy_note, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                draft_id,
                tenant_id,
                resolved_case_id,
                call_id,
                customer_name,
                service_name,
                dissatisfaction_origin,
                issue_summary,
                chosen["apology"],
                chosen["remedy"],
                chosen["remedy_type"],
                chosen["credit_cents"],
                chosen["discount_bps"],
                resolved_policy.currency,
                follow_up_channel,
                follow_up_recipient,
                follow_up_status,
                scheduled_for,
                0,
                provider,
                1 if review_gate_stripped else 0,
                UNCONDITIONAL_POLICY_NOTE,
                timestamp,
                timestamp,
            ),
        )

    return {
        "draft_id": draft_id,
        "tenant_id": tenant_id,
        "case_id": resolved_case_id,
        "call_id": call_id,
        "customer_name": customer_name,
        "service_name": service_name,
        "dissatisfaction_origin": dissatisfaction_origin,
        "apology": chosen["apology"],
        "remedy": chosen["remedy"],
        "remedy_type": chosen["remedy_type"],
        "credit_cents": chosen["credit_cents"],
        "discount_bps": chosen["discount_bps"],
        "currency": resolved_policy.currency,
        "follow_up_channel": follow_up_channel,
        "follow_up_recipient": follow_up_recipient,
        "follow_up_status": follow_up_status,
        "scheduled_for": scheduled_for,
        "approved": False,
        "provider": provider,
        "review_gate_stripped": review_gate_stripped,
        "policy_note": UNCONDITIONAL_POLICY_NOTE,
        "created_at": timestamp,
        "updated_at": timestamp,
    }


def approve_and_schedule_recovery_draft(
    *,
    tenant_id: str,
    draft_id: str,
    apology: str | None = None,
    remedy: str | None = None,
    scheduled_for: datetime | None = None,
    condition_on_review: bool = False,
    require_review: bool = False,
    required_review_sentiment: str | None = None,
    min_review_stars: int | None = None,
) -> dict[str, Any] | None:
    """Approve a tenant's recovery draft after re-validating unconditional remedy policy."""
    enforce_unconditional_remedy_policy(
        texts=[apology, remedy],
        condition_on_review=condition_on_review,
        require_review=require_review,
        required_review_sentiment=required_review_sentiment,
        min_review_stars=min_review_stars,
    )

    init_recovery_assistant_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM recovery_case_drafts WHERE draft_id = ? AND tenant_id = ?",
            (draft_id, tenant_id),
        )
        row = db.fetchone()
        if not row:
            return None

        updated_apology = apology.strip() if apology and apology.strip() else row["apology"]
        updated_remedy = remedy.strip() if remedy and remedy.strip() else row["remedy"]
        enforce_unconditional_remedy_policy(texts=[updated_apology, updated_remedy])

        updated_schedule = (
            scheduled_for.astimezone(timezone.utc).replace(microsecond=0).isoformat()
            if scheduled_for is not None
            else row["scheduled_for"]
        )
        if row["follow_up_channel"] and updated_schedule:
            next_status = "scheduled"
        else:
            next_status = row["follow_up_status"]

        now_iso = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
        db.execute(
            """
            UPDATE recovery_case_drafts
               SET apology = ?, remedy = ?, scheduled_for = ?, follow_up_status = ?,
                   approved = 1, updated_at = ?
             WHERE draft_id = ? AND tenant_id = ?
            """,
            (updated_apology, updated_remedy, updated_schedule, next_status, now_iso, draft_id, tenant_id),
        )
        db.execute(
            "SELECT * FROM recovery_case_drafts WHERE draft_id = ? AND tenant_id = ?",
            (draft_id, tenant_id),
        )
        updated_row = db.fetchone()

    return _serialize_draft_row(updated_row) if updated_row else None


def list_recovery_drafts(*, tenant_id: str, limit: int = 50) -> list[dict[str, Any]]:
    init_recovery_assistant_tables()
    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT * FROM recovery_case_drafts
             WHERE tenant_id = ?
             ORDER BY created_at DESC, draft_id DESC
             LIMIT ?
            """,
            (tenant_id, limit),
        )
        return [_serialize_draft_row(row) for row in db.fetchall()]


def _serialize_draft_row(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "draft_id": row["draft_id"],
        "tenant_id": row["tenant_id"],
        "case_id": row["case_id"],
        "call_id": row["call_id"],
        "customer_name": row["customer_name"],
        "service_name": row["service_name"],
        "dissatisfaction_origin": row["dissatisfaction_origin"],
        "apology": row["apology"],
        "remedy": row["remedy"],
        "remedy_type": row["remedy_type"],
        "credit_cents": row["credit_cents"],
        "discount_bps": row["discount_bps"],
        "currency": row["currency"],
        "follow_up_channel": row["follow_up_channel"],
        "follow_up_recipient": row["follow_up_recipient"],
        "follow_up_status": row["follow_up_status"],
        "scheduled_for": row["scheduled_for"],
        "approved": bool(row["approved"]),
        "provider": row["provider"],
        "review_gate_stripped": bool(row["review_gate_stripped"]),
        "policy_note": row["policy_note"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _send_owner_email_alert(to_email: str, subject: str, body: str) -> dict[str, Any]:
    resend_key = os.getenv("RESEND_API_KEY", "").strip()
    if resend_key and not resend_key.startswith("your_"):
        from_email = (os.getenv("SMTP_FROM") or "OmniVoice Alerts <onboarding@resend.dev>").strip("\"'")
        resp = httpx.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {resend_key}", "Content-Type": "application/json"},
            json={"from": from_email, "to": [to_email], "subject": subject, "text": body},
            timeout=8.0,
        )
        if resp.status_code in (200, 201):
            return {"status": "sent", "provider": "resend"}
        return {"status": "failed", "provider": "resend", "error": f"HTTP {resp.status_code}"}
    return {"status": "simulated", "provider": "email_simulator"}


def notify_owner_of_flagged_case(
    *,
    tenant_id: str,
    case_id: str,
    customer_name: str,
    service_name: str,
    issue_summary: str,
    dissatisfaction_origin: DissatisfactionOrigin = "explicit",
    call_id: str | None = None,
    channels: tuple[Literal["slack", "email"], ...] = ("slack",),
    owner_slack_channel: str | None = None,
    owner_email: str | None = None,
    dispatcher: NotificationDispatcher | None = None,
    email_sender: Callable[[str, str, str], dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Deliver deduplicated owner notifications for a newly flagged recovery case."""
    init_recovery_assistant_tables()
    active_dispatcher = dispatcher or notification_dispatcher
    live_enabled = is_owner_notify_live_enabled()
    now_iso = datetime.now(timezone.utc).replace(microsecond=0).isoformat()

    origin_label = (
        "Explicit customer dissatisfaction"
        if dissatisfaction_origin == "explicit"
        else "AI-inferred dissatisfaction (needs staff verification)"
    )
    alert_title = f"[{tenant_id}] Flagged Recovery Case {case_id}"
    alert_summary = (
        f"Customer: {customer_name} | Service: {service_name} | "
        f"Origin: {origin_label} | Summary: {issue_summary}"
    )

    deliveries: list[dict[str, Any]] = []
    for channel in dict.fromkeys(channels):
        if channel == "slack":
            recipient = owner_slack_channel or os.getenv("SLACK_ESCALATION_CHANNEL") or "owner-care-alerts"
        else:
            recipient = (owner_email or os.getenv("SALON_OWNER_EMAIL") or "").strip()

        with DBConnectionContext() as db:
            db.execute(
                """
                SELECT * FROM recovery_owner_notifications
                 WHERE tenant_id = ? AND case_id = ? AND channel = ?
                """,
                (tenant_id, case_id, channel),
            )
            existing = db.fetchone()
            if existing:
                deliveries.append(
                    {
                        "notification_id": existing["notification_id"],
                        "channel": channel,
                        "recipient": existing["recipient"],
                        "status": "already_notified",
                        "recorded_status": existing["status"],
                        "provider": existing["provider"],
                    }
                )
                continue

        if channel == "email" and not _valid_email(recipient):
            status = "suppressed"
            provider = "none"
            error_detail: str | None = "Missing valid owner email"
        elif not live_enabled:
            status = "simulated"
            provider = f"{channel}_offline_gate"
            error_detail = None
        else:
            try:
                if channel == "slack":
                    res = active_dispatcher.send_slack_alert(
                        channel=recipient,
                        title=alert_title,
                        message=alert_summary,
                    )
                    status = str(res.get("status") or "sent")
                    provider = str(res.get("provider") or "slack")
                    error_detail = res.get("error")
                else:
                    sender = email_sender or _send_owner_email_alert
                    res = sender(recipient, alert_title, alert_summary)
                    status = str(res.get("status") or "sent")
                    provider = str(res.get("provider") or "email")
                    error_detail = res.get("error")
            except Exception as exc:
                logger.error("Owner recovery notification failed on %s: %s", channel, exc)
                status = "failed"
                provider = channel
                error_detail = str(exc)

        notification_id = f"ron_{uuid.uuid4().hex[:16]}"
        with DBConnectionContext() as db:
            db.execute(
                """
                INSERT INTO recovery_owner_notifications (
                    notification_id, tenant_id, case_id, call_id, channel, recipient,
                    dissatisfaction_origin, status, provider, summary, error_detail, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (tenant_id, case_id, channel) DO NOTHING
                """,
                (
                    notification_id,
                    tenant_id,
                    case_id,
                    call_id,
                    channel,
                    recipient or "unconfigured",
                    dissatisfaction_origin,
                    status,
                    provider,
                    alert_summary,
                    error_detail,
                    now_iso,
                ),
            )
        deliveries.append(
            {
                "notification_id": notification_id,
                "channel": channel,
                "recipient": recipient,
                "status": status,
                "provider": provider,
                "error_detail": error_detail,
            }
        )

    return {
        "tenant_id": tenant_id,
        "case_id": case_id,
        "call_id": call_id,
        "dissatisfaction_origin": dissatisfaction_origin,
        "notifications": deliveries,
    }


def list_owner_notifications(
    *, tenant_id: str, case_id: str | None = None, limit: int = 50
) -> list[dict[str, Any]]:
    init_recovery_assistant_tables()
    with DBConnectionContext() as db:
        if case_id:
            db.execute(
                """
                SELECT * FROM recovery_owner_notifications
                 WHERE tenant_id = ? AND case_id = ?
                 ORDER BY created_at DESC, notification_id DESC
                 LIMIT ?
                """,
                (tenant_id, case_id, limit),
            )
        else:
            db.execute(
                """
                SELECT * FROM recovery_owner_notifications
                 WHERE tenant_id = ?
                 ORDER BY created_at DESC, notification_id DESC
                 LIMIT ?
                """,
                (tenant_id, limit),
            )
        return db.fetchall()


def _evaluate_promotional_eligibility(
    contact: AudienceContact, channel: PromotionalChannel
) -> tuple[bool, str | None, str | None]:
    """Return (allowed, recipient, suppression_reason) for a contact and promotional channel."""
    if contact.opted_out or contact.do_not_contact:
        return False, None, "global_opt_out"
    if channel in {ch.strip().lower() for ch in contact.unsubscribed_channels}:
        return False, None, "channel_unsubscribed"
    if not contact.eligible:
        return False, None, "ineligible_audience"
    if contact.has_open_complaint:
        return False, None, "active_complaint_hold"

    if channel == "email":
        if not contact.email_opted_in:
            return False, None, "not_opted_in"
        if not _valid_email(contact.email):
            return False, None, "missing_valid_destination"
        return True, contact.email.strip(), None

    if channel == "whatsapp":
        if not contact.whatsapp_opted_in:
            return False, None, "not_opted_in"
        if not _valid_phone(contact.phone):
            return False, None, "missing_valid_destination"
        return True, contact.phone.strip(), None

    if channel == "push":
        if not contact.push_opted_in:
            return False, None, "not_opted_in"
        if not _valid_push_token(contact.push_token):
            return False, None, "missing_valid_destination"
        return True, contact.push_token.strip(), None

    return False, None, "unsupported_channel"


def queue_promotional_campaign(
    *,
    tenant_id: str,
    campaign_id: str,
    channels: list[PromotionalChannel] | tuple[PromotionalChannel, ...],
    audience: list[AudienceContact] | tuple[AudienceContact, ...],
    body: str,
    subject: str | None = None,
    coupon_code: str | None = None,
    offer_terms: str | None = None,
    condition_on_review: bool = False,
    require_review: bool = False,
    required_review_sentiment: str | None = None,
    min_review_stars: int | None = None,
) -> dict[str, Any]:
    """Queue promotional email, WhatsApp, and push messages strictly for eligible opted-in contacts."""
    enforce_unconditional_remedy_policy(
        texts=[subject, body, coupon_code, offer_terms],
        condition_on_review=condition_on_review,
        require_review=require_review,
        required_review_sentiment=required_review_sentiment,
        min_review_stars=min_review_stars,
    )

    init_recovery_assistant_tables()
    now_iso = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    normalized_channels: list[PromotionalChannel] = list(dict.fromkeys(channels))

    queued_items: list[dict[str, Any]] = []
    suppressed_items: list[dict[str, Any]] = []
    duplicate_items: list[dict[str, Any]] = []

    with DBConnectionContext() as db:
        for contact in audience:
            for channel in normalized_channels:
                db.execute(
                    """
                    SELECT * FROM recovery_promotional_queue
                     WHERE tenant_id = ? AND campaign_id = ? AND contact_id = ? AND channel = ?
                    """,
                    (tenant_id, campaign_id, contact.contact_id, channel),
                )
                existing = db.fetchone()
                if existing:
                    duplicate_items.append(
                        {
                            "queue_id": existing["queue_id"],
                            "contact_id": contact.contact_id,
                            "channel": channel,
                            "status": existing["status"],
                            "suppression_reason": existing["suppression_reason"],
                        }
                    )
                    continue

                allowed, recipient, suppression_reason = _evaluate_promotional_eligibility(
                    contact, channel
                )
                status = "queued" if allowed else "suppressed"
                queue_id = f"rpq_{uuid.uuid4().hex[:16]}"
                db.execute(
                    """
                    INSERT INTO recovery_promotional_queue (
                        queue_id, tenant_id, campaign_id, contact_id, channel, recipient,
                        subject, body, coupon_code, status, suppression_reason, provider,
                        created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT (tenant_id, campaign_id, contact_id, channel) DO NOTHING
                    """,
                    (
                        queue_id,
                        tenant_id,
                        campaign_id,
                        contact.contact_id,
                        channel,
                        recipient,
                        subject,
                        body,
                        coupon_code.strip().upper() if coupon_code and coupon_code.strip() else None,
                        status,
                        suppression_reason,
                        None,
                        now_iso,
                        now_iso,
                    ),
                )
                entry = {
                    "queue_id": queue_id,
                    "contact_id": contact.contact_id,
                    "channel": channel,
                    "recipient": recipient,
                    "status": status,
                    "suppression_reason": suppression_reason,
                }
                if allowed:
                    queued_items.append(entry)
                else:
                    suppressed_items.append(entry)

    return {
        "tenant_id": tenant_id,
        "campaign_id": campaign_id,
        "queued_count": len(queued_items),
        "suppressed_count": len(suppressed_items),
        "duplicate_count": len(duplicate_items),
        "queued": queued_items,
        "suppressed": suppressed_items,
        "duplicates": duplicate_items,
        "policy_note": UNCONDITIONAL_POLICY_NOTE,
    }


def _default_push_sender(push_token: str, title: str, body: str) -> dict[str, Any]:
    push_endpoint = os.getenv("OMNI_PUSH_GATEWAY_URL", "").strip()
    push_key = os.getenv("OMNI_PUSH_GATEWAY_KEY", "").strip()
    if push_endpoint and push_key:
        resp = httpx.post(
            push_endpoint,
            headers={"Authorization": f"Bearer {push_key}", "Content-Type": "application/json"},
            json={"token": push_token, "title": title, "body": body},
            timeout=8.0,
        )
        if resp.status_code in (200, 201, 202):
            return {"status": "sent", "provider": "push_gateway"}
        return {"status": "failed", "provider": "push_gateway", "error": f"HTTP {resp.status_code}"}
    return {"status": "simulated", "provider": "push_simulator"}


def dispatch_queued_promotional_notifications(
    *,
    tenant_id: str,
    campaign_id: str,
    dispatcher: NotificationDispatcher | None = None,
    email_sender: Callable[[str, str, str], dict[str, Any]] | None = None,
    push_sender: Callable[[str, str, str], dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Dispatch ONLY queued (eligible + opted-in) items for a campaign via env-gated adapters."""
    init_recovery_assistant_tables()
    active_dispatcher = dispatcher or notification_dispatcher
    live_enabled = is_promo_dispatch_live_enabled()

    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT * FROM recovery_promotional_queue
             WHERE tenant_id = ? AND campaign_id = ? AND status = 'queued'
             ORDER BY created_at ASC, queue_id ASC
            """,
            (tenant_id, campaign_id),
        )
        queued_rows = db.fetchall()

    results: list[dict[str, Any]] = []
    now_iso = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    for row in queued_rows:
        # Defense-in-depth: re-verify unconditional policy before external dispatch.
        enforce_unconditional_remedy_policy(
            texts=[row.get("subject"), row.get("body"), row.get("coupon_code")]
        )
        channel = row["channel"]
        recipient = row["recipient"]
        subject = row.get("subject") or "Special Offer"
        body = row["body"]

        if not live_enabled:
            next_status = "simulated"
            provider = f"{channel}_offline_gate"
        else:
            try:
                if channel == "email":
                    sender = email_sender or _send_owner_email_alert
                    res = sender(recipient, subject, body)
                elif channel == "whatsapp":
                    res = active_dispatcher.send_whatsapp(to_phone=recipient, text=body)
                elif channel == "push":
                    p_sender = push_sender or _default_push_sender
                    res = p_sender(recipient, subject, body)
                else:
                    res = {"status": "failed", "provider": "unsupported"}
                raw_status = str(res.get("status") or "sent")
                next_status = "failed" if raw_status in {"failed", "error", "skipped"} else raw_status
                provider = str(res.get("provider") or res.get("channel") or channel)
            except Exception as exc:
                logger.error("Promotional dispatch failed for %s: %s", row["queue_id"], exc)
                next_status = "failed"
                provider = channel

        with DBConnectionContext() as db:
            db.execute(
                """
                UPDATE recovery_promotional_queue
                   SET status = ?, provider = ?, updated_at = ?
                 WHERE queue_id = ? AND tenant_id = ? AND status = 'queued'
                """,
                (next_status, provider, now_iso, row["queue_id"], tenant_id),
            )
        results.append(
            {
                "queue_id": row["queue_id"],
                "contact_id": row["contact_id"],
                "channel": channel,
                "status": next_status,
                "provider": provider,
            }
        )

    return {
        "tenant_id": tenant_id,
        "campaign_id": campaign_id,
        "processed_count": len(results),
        "results": results,
    }


def list_promotional_queue(
    *,
    tenant_id: str,
    campaign_id: str,
    status: str | None = None,
    limit: int = 200,
) -> list[dict[str, Any]]:
    init_recovery_assistant_tables()
    with DBConnectionContext() as db:
        if status:
            db.execute(
                """
                SELECT * FROM recovery_promotional_queue
                 WHERE tenant_id = ? AND campaign_id = ? AND status = ?
                 ORDER BY created_at ASC, queue_id ASC
                 LIMIT ?
                """,
                (tenant_id, campaign_id, status, limit),
            )
        else:
            db.execute(
                """
                SELECT * FROM recovery_promotional_queue
                 WHERE tenant_id = ? AND campaign_id = ?
                 ORDER BY created_at ASC, queue_id ASC
                 LIMIT ?
                """,
                (tenant_id, campaign_id, limit),
            )
        return db.fetchall()
