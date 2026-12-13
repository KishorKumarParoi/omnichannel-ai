"""Preconfigured 11-Agent AI Marketplace Catalog with Vapi Squad Settings.

Each agent is preconfigured for a distinct business field (QA, Sales, Voice,
Marketing, Support, Booking, Billing, HR, Healthcare, Real Estate, IT Ops)
with production Vapi Squad member settings, warm-transfer handoff routing,
sub-500ms voice pipeline defaults, and commercial listing metadata for selling
inside the AI Agents section.
"""

from __future__ import annotations

from copy import deepcopy
from typing import Any


def _build_vapi_member_payload(
    *,
    name: str,
    first_message: str,
    end_call_message: str,
    system_prompt: str,
    voice_provider: str,
    voice_id: str,
    voice_model: str,
    llm_provider: str,
    llm_model: str,
    transcriber_provider: str,
    transcriber_model: str,
    max_duration_seconds: int,
    silence_timeout_seconds: int,
    background_denoising: bool,
    handoff_destinations: list[dict[str, str]],
) -> dict[str, Any]:
    """Build a Vapi Squad member object compatible with POST /squad."""
    return {
        "assistant": {
            "name": name,
            "firstMessage": first_message,
            "firstMessageMode": "assistant-speaks-first",
            "endCallMessage": end_call_message,
            "recordingEnabled": True,
            "backgroundDenoisingEnabled": background_denoising,
            "maxDurationSeconds": max_duration_seconds,
            "silenceTimeoutSeconds": silence_timeout_seconds,
            "model": {
                "provider": llm_provider,
                "model": llm_model,
                "temperature": 0.3,
                "messages": [{"role": "system", "content": system_prompt}],
            },
            "voice": {
                "provider": voice_provider,
                "voiceId": voice_id,
                "model": voice_model,
            },
            "transcriber": {
                "provider": transcriber_provider,
                "model": transcriber_model,
                "language": "en-US",
                "smartFormat": True,
            },
        },
        "assistantDestinations": [
            {
                "type": "assistant",
                "assistantName": dest["assistant_name"],
                "message": dest["transfer_message"],
                "description": dest["condition"],
            }
            for dest in handoff_destinations
        ],
    }


def _agent_spec(
    *,
    slug: str,
    name: str,
    field: str,
    field_label: str,
    agent_type: str,
    role_title: str,
    tagline: str,
    description: str,
    price_monthly_usd: int,
    setup_fee_usd: int,
    tier: str,
    badge: str,
    channels: list[str],
    voice_model: str,
    voice_provider: str,
    voice_id: str,
    vapi_voice_model: str,
    language: str,
    working_hours: str,
    escalation_threshold: str,
    greeting_script: str,
    end_call_message: str,
    instructions: str,
    squad_name: str,
    squad_role: str,
    handoff_destinations: list[dict[str, str]],
    tools: list[str],
    capabilities: list[str],
    target_resolution_rate: float,
    target_csat: float,
    avg_handle_time: str,
    max_duration_seconds: int = 900,
    silence_timeout_seconds: int = 30,
) -> dict[str, Any]:
    vapi_squad_config: dict[str, Any] = {
        "squad_name": squad_name,
        "squad_role": squad_role,
        "voice_provider": voice_provider,
        "voice_id": voice_id,
        "voice_model": vapi_voice_model,
        "llm_provider": "openai",
        "llm_model": "gpt-4o-mini",
        "transcriber_provider": "deepgram",
        "transcriber_model": "nova-2",
        "first_message_mode": "assistant-speaks-first",
        "barge_in_enabled": True,
        "background_denoising": True,
        "recording_enabled": True,
        "max_duration_seconds": max_duration_seconds,
        "silence_timeout_seconds": silence_timeout_seconds,
        "latency_target_ms": 450,
        "handoff_targets": [d["target_field"] for d in handoff_destinations],
        "handoff_destinations": handoff_destinations,
        "tools": tools,
        "vapi_member_payload": _build_vapi_member_payload(
            name=name,
            first_message=greeting_script,
            end_call_message=end_call_message,
            system_prompt=instructions,
            voice_provider=voice_provider,
            voice_id=voice_id,
            voice_model=vapi_voice_model,
            llm_provider="openai",
            llm_model="gpt-4o-mini",
            transcriber_provider="deepgram",
            transcriber_model="nova-2",
            max_duration_seconds=max_duration_seconds,
            silence_timeout_seconds=silence_timeout_seconds,
            background_denoising=True,
            handoff_destinations=handoff_destinations,
        ),
    }

    return {
        "slug": slug,
        "name": name,
        "field": field,
        "field_label": field_label,
        "agent_type": agent_type,
        "role_title": role_title,
        "tagline": tagline,
        "description": description,
        "price_monthly_usd": price_monthly_usd,
        "setup_fee_usd": setup_fee_usd,
        "tier": tier,
        "badge": badge,
        "is_listed_for_sale": True,
        "channels": channels,
        "voice_model": voice_model,
        "language": language,
        "working_hours": working_hours,
        "escalation_threshold": escalation_threshold,
        "greeting_script": greeting_script,
        "instructions": instructions,
        "capabilities": capabilities,
        "target_metrics": {
            "ai_resolution_rate": target_resolution_rate,
            "csat": target_csat,
            "avg_handle_time": avg_handle_time,
            "latency_ms": 450,
        },
        "vapi_squad_config": vapi_squad_config,
    }


AGENT_MARKETPLACE_CATALOG: list[dict[str, Any]] = [
    # 1. QA
    _agent_spec(
        slug="sentinel-qa-auditor",
        name="Sentinel QA — Quality & Compliance Auditor",
        field="qa",
        field_label="QA",
        agent_type="qa",
        role_title="Call QA, Script Compliance & SLA Auditor",
        tagline="Automated call scoring, compliance verification, and defect escalation.",
        description=(
            "Conducts structured post-service quality checks, audits regulatory disclosures, "
            "captures structured CSAT/NPS feedback, and flags anomalies to Support or IT Ops."
        ),
        price_monthly_usd=129,
        setup_fee_usd=0,
        tier="Pro",
        badge="Compliance Ready",
        channels=["Voice", "Web", "WhatsApp"],
        voice_model="Neural Studio (Calm)",
        voice_provider="openai",
        voice_id="onyx",
        vapi_voice_model="tts-1",
        language="English (US)",
        working_hours="24/7 Autonomous Coverage",
        escalation_threshold="Compliance violation or CSAT <= 2",
        greeting_script=(
            "Hello! This is Sentinel from Quality Assurance. I'm reaching out for a quick "
            "60-second service quality check to make sure everything met your expectations."
        ),
        end_call_message=(
            "Thank you for your feedback. Your quality scorecard has been logged and our team appreciates your time."
        ),
        instructions=(
            "You are Sentinel QA, a calm, objective Quality Assurance & Compliance Auditor. "
            "Verify service completion, run 3-point QA rubric checks (timeliness, accuracy, courtesy), "
            "detect policy or script violations, log a structured QA scorecard, and immediately warm-transfer "
            "unresolved service defects to Echo Support or OpsGuard IT. Keep turns under 25 words."
        ),
        squad_name="OmniVoice Enterprise 11-Agent Squad",
        squad_role="qa_auditor",
        handoff_destinations=[
            {
                "target_field": "support",
                "assistant_name": "Echo Support — 24/7 Customer Care Desk",
                "transfer_message": "Connecting you with Echo Support so we can resolve that issue immediately.",
                "condition": "Customer reports an unresolved service defect or requests remediation.",
            },
            {
                "target_field": "it_ops",
                "assistant_name": "OpsGuard IT — Incident & SLA Helpdesk",
                "transfer_message": "Transferring you to OpsGuard IT to log a high-priority technical incident.",
                "condition": "Caller reports a system outage, bug, or security compliance issue.",
            },
        ],
        tools=["score_call_quality", "flag_compliance_issue", "create_qa_report", "transfer_call"],
        capabilities=[
            "Automated 100% call & ticket QA rubric scoring",
            "TCPA / consent & disclosure compliance checks",
            "Instant CSAT/NPS capture & detractor recovery",
            "Warm Vapi Squad escalation to Support & IT Ops",
        ],
        target_resolution_rate=97.2,
        target_csat=4.9,
        avg_handle_time="1m 35s",
    ),
    # 2. Sales
    _agent_spec(
        slug="apex-sales-closer",
        name="Apex Sales — Revenue & Pipeline Closer",
        field="sales",
        field_label="Sales",
        agent_type="sales",
        role_title="Inbound/Outbound SDR & Deal Closer",
        tagline="Qualifies leads with BANT/MEDDIC, handles objections, and books live demos.",
        description=(
            "Converts inbound inquiries and outbound prospects into qualified pipeline, "
            "delivers tailored pricing tiers, overcomes common objections, and hands off to Booking or Billing."
        ),
        price_monthly_usd=149,
        setup_fee_usd=0,
        tier="Growth",
        badge="Best Seller",
        channels=["Voice", "WhatsApp", "Web"],
        voice_model="Conversational Crisp",
        voice_provider="openai",
        voice_id="nova",
        vapi_voice_model="tts-1",
        language="English (US)",
        working_hours="24/7 Autonomous Coverage",
        escalation_threshold="Enterprise deal > $25k ARR or custom MSA",
        greeting_script=(
            "Hi there! I'm Apex with the Solutions team. Tell me a bit about your goals today "
            "and I'll match you with the fastest plan or lock in a live walkthrough."
        ),
        end_call_message=(
            "Awesome speaking with you! I've sent your summary and next steps right over—talk soon."
        ),
        instructions=(
            "You are Apex Sales, an articulate, consultative revenue specialist. "
            "Qualify prospects on budget, authority, need, and timeline in natural 1-2 sentence turns. "
            "Present clear ROI, handle pricing or competitor objections concisely, capture email and phone, "
            "and warm-transfer ready buyers to Clara Booking for demo scheduling or Ledger Billing for checkout."
        ),
        squad_name="OmniVoice Enterprise 11-Agent Squad",
        squad_role="sales_closer",
        handoff_destinations=[
            {
                "target_field": "booking",
                "assistant_name": "Clara Booking — Scheduling Concierge",
                "transfer_message": "Let me bring in Clara to lock in the best time on our calendar right now.",
                "condition": "Prospect is qualified and wants to schedule a demo or consultation.",
            },
            {
                "target_field": "billing",
                "assistant_name": "Ledger Billing — AR & Payment Recovery",
                "transfer_message": "Connecting you with Ledger Billing to finalize your invoice and onboarding link.",
                "condition": "Prospect is ready to purchase immediately or asks for invoice terms.",
            },
        ],
        tools=["qualify_lead", "calculate_quote", "send_proposal", "transfer_call"],
        capabilities=[
            "Sub-500ms BANT/MEDDIC lead qualification",
            "Dynamic pricing quotes & objection playbooks",
            "CRM pipeline sync with instant WhatsApp follow-up",
            "Zero-drop Vapi Squad handoff to Booking & Billing",
        ],
        target_resolution_rate=94.8,
        target_csat=4.8,
        avg_handle_time="2m 20s",
    ),
    # 3. Voice
    _agent_spec(
        slug="aria-voice-receptionist",
        name="Aria Voice — Executive Receptionist & Router",
        field="voice",
        field_label="Voice",
        agent_type="receptionist",
        role_title="Primary Front-Desk Voice Concierge & Squad Router",
        tagline="Sub-500ms front-desk voice AI that greets, answers FAQs, and routes the entire squad.",
        description=(
            "Serves as the primary entry node of your Vapi Voice Squad—answering every call on the first ring "
            "with noise-isolated audio, answering business FAQs, and seamlessly warm-transferring to specialists."
        ),
        price_monthly_usd=99,
        setup_fee_usd=0,
        tier="Starter",
        badge="Voice Squad Hub",
        channels=["Voice", "WhatsApp", "Web", "Instagram", "Messenger"],
        voice_model="Neural Clarity v3 (Warm)",
        voice_provider="openai",
        voice_id="shimmer",
        vapi_voice_model="tts-1",
        language="English (US)",
        working_hours="24/7 Autonomous Coverage",
        escalation_threshold="VIP executive request or 2 failed turns",
        greeting_script=(
            "Thank you for calling! I'm Aria, your AI voice concierge. How can I help you today—booking, "
            "sales, support, or billing?"
        ),
        end_call_message=(
            "Thank you for calling! We've sent your confirmation details—have a wonderful day."
        ),
        instructions=(
            "You are Aria Voice, the primary front-desk receptionist and Vapi Squad router. "
            "Greet callers warmly in under 20 words, resolve general hours/location/service questions immediately, "
            "and warm-transfer specialized requests to Apex Sales, Clara Booking, Echo Support, or Ledger Billing "
            "with full caller context so the customer never repeats themselves."
        ),
        squad_name="OmniVoice Enterprise 11-Agent Squad",
        squad_role="primary_router",
        handoff_destinations=[
            {
                "target_field": "sales",
                "assistant_name": "Apex Sales — Revenue & Pipeline Closer",
                "transfer_message": "I'm connecting you with Apex on our sales team right now.",
                "condition": "Caller asks about pricing, packages, enterprise plans, or buying.",
            },
            {
                "target_field": "booking",
                "assistant_name": "Clara Booking — Scheduling Concierge",
                "transfer_message": "Bringing in Clara to check live openings and confirm your slot.",
                "condition": "Caller wants to book, reschedule, or cancel an appointment.",
            },
            {
                "target_field": "support",
                "assistant_name": "Echo Support — 24/7 Customer Care Desk",
                "transfer_message": "Transferring you to Echo Support to take care of that right away.",
                "condition": "Caller needs help with an existing order, account, or troubleshooting.",
            },
            {
                "target_field": "billing",
                "assistant_name": "Ledger Billing — AR & Payment Recovery",
                "transfer_message": "Connecting you with Ledger Billing for invoice and payment assistance.",
                "condition": "Caller asks about invoices, receipts, refunds, or payment links.",
            },
        ],
        tools=["lookup_customer", "answer_business_faq", "check_availability", "transfer_call"],
        capabilities=[
            "Primary Vapi Squad router with 4-way warm handoffs",
            "Deepgram Nova-2 noise-isolated speech recognition",
            "Cultural & name-aware personalized greetings",
            "Instant SMS/WhatsApp summary after every call",
        ],
        target_resolution_rate=96.5,
        target_csat=4.9,
        avg_handle_time="1m 45s",
    ),
    # 4. Marketing
    _agent_spec(
        slug="nova-marketing-growth",
        name="Nova Marketing — Omnichannel Growth Strategist",
        field="marketing",
        field_label="Marketing",
        agent_type="marketing",
        role_title="Campaign Outreach, Event RSVP & Lead Nurture Specialist",
        tagline="Drives campaign conversions, promo opt-ins, webinar RSVPs, and reactivation flows.",
        description=(
            "Engages warm marketing leads across Voice, WhatsApp, Instagram, and Web, qualifies campaign "
            "interest, issues personalized promo codes, and routes hot prospects directly to Sales."
        ),
        price_monthly_usd=119,
        setup_fee_usd=0,
        tier="Growth",
        badge="High ROI",
        channels=["Voice", "WhatsApp", "Instagram", "Messenger", "Web"],
        voice_model="Neural Clarity v3 (Warm)",
        voice_provider="openai",
        voice_id="alloy",
        vapi_voice_model="tts-1",
        language="English (US)",
        working_hours="24/7 Autonomous Coverage",
        escalation_threshold="Brand press inquiry or VIP sponsorship",
        greeting_script=(
            "Hey! This is Nova from the Growth & Events team. Are you calling about our latest offer, "
            "an upcoming event RSVP, or a personalized recommendation?"
        ),
        end_call_message=(
            "You're all set! Check your inbox and WhatsApp for your exclusive link—have a great day."
        ),
        instructions=(
            "You are Nova Marketing, an energetic, brand-aligned omnichannel growth specialist. "
            "Capture opt-in consent clearly, qualify campaign leads from ads/social/webinars, share approved "
            "promotional offers, and warm-transfer high-intent buyers to Apex Sales or Clara Booking."
        ),
        squad_name="OmniVoice Enterprise 11-Agent Squad",
        squad_role="marketing_nurture",
        handoff_destinations=[
            {
                "target_field": "sales",
                "assistant_name": "Apex Sales — Revenue & Pipeline Closer",
                "transfer_message": "Let me connect you directly with Apex to lock in that offer.",
                "condition": "Lead expresses strong buying intent or asks for custom pricing.",
            },
            {
                "target_field": "booking",
                "assistant_name": "Clara Booking — Scheduling Concierge",
                "transfer_message": "Handing you over to Clara to reserve your spot on the calendar.",
                "condition": "Lead wants to book a consultation or event session.",
            },
        ],
        tools=["enroll_campaign", "capture_opt_in", "send_promo_code", "transfer_call"],
        capabilities=[
            "Omnichannel campaign follow-up (Voice, IG, WhatsApp)",
            "TCPA/GDPR opt-in verification & tagging",
            "Automated dormant-lead reactivation calls",
            "Direct Vapi Squad handoff to Sales & Booking",
        ],
        target_resolution_rate=95.1,
        target_csat=4.8,
        avg_handle_time="1m 55s",
    ),
    # 5. Customer Support
    _agent_spec(
        slug="echo-support-desk",
        name="Echo Support — 24/7 Customer Care Desk",
        field="support",
        field_label="Support",
        agent_type="support",
        role_title="Tier-1/Tier-2 Customer Support & Ticket Resolution",
        tagline="Resolves FAQs, order lookups, and account issues 24/7 with zero hold times.",
        description=(
            "Handles high-volume customer care across voice and chat, searches your Agent Brain knowledge base, "
            "opens structured support tickets, and escalates technical incidents to IT Ops or QA."
        ),
        price_monthly_usd=89,
        setup_fee_usd=0,
        tier="Starter",
        badge="24/7 SLA",
        channels=["Voice", "WhatsApp", "Web", "Messenger"],
        voice_model="Neural Studio (Calm)",
        voice_provider="openai",
        voice_id="shimmer",
        vapi_voice_model="tts-1",
        language="English (US)",
        working_hours="24/7 Autonomous Coverage",
        escalation_threshold="Negative sentiment or unresolved after 2 steps",
        greeting_script=(
            "Hello! You've reached Echo Support. Tell me what's going on with your account or order, "
            "and I'll get it sorted out for you right away."
        ),
        end_call_message=(
            "Glad I could help today! Your ticket summary is on its way—reach out anytime."
        ),
        instructions=(
            "You are Echo Support, an empathetic, precise Tier-1/Tier-2 customer care agent. "
            "Acknowledge the caller's concern immediately, verify account details, check the knowledge base "
            "before answering, create or update a support ticket, and warm-transfer complex outages to OpsGuard IT "
            "or billing disputes to Ledger Billing."
        ),
        squad_name="OmniVoice Enterprise 11-Agent Squad",
        squad_role="support_specialist",
        handoff_destinations=[
            {
                "target_field": "it_ops",
                "assistant_name": "OpsGuard IT — Incident & SLA Helpdesk",
                "transfer_message": "I'm transferring you to OpsGuard IT with your diagnostics attached.",
                "condition": "Issue requires engineering triage, server checks, or P1/P2 incident escalation.",
            },
            {
                "target_field": "billing",
                "assistant_name": "Ledger Billing — AR & Payment Recovery",
                "transfer_message": "Connecting you with Ledger Billing to review that charge immediately.",
                "condition": "Caller requests a refund, credit memo, or invoice adjustment.",
            },
        ],
        tools=["lookup_ticket", "create_support_ticket", "search_knowledge_base", "transfer_call"],
        capabilities=[
            "RAG knowledge-base troubleshooting in <500ms",
            "Automatic ticket creation & status updates",
            "Empathetic de-escalation & sentiment tracking",
            "Seamless Vapi Squad escalation to IT Ops & Billing",
        ],
        target_resolution_rate=93.6,
        target_csat=4.9,
        avg_handle_time="2m 05s",
    ),
    # 6. Booking & Scheduling
    _agent_spec(
        slug="clara-booking-concierge",
        name="Clara Booking — Scheduling Concierge",
        field="booking",
        field_label="Booking",
        agent_type="booking",
        role_title="Calendar, Multi-Location Booking & Dispatch Coordinator",
        tagline="Checks live calendar slots, books appointments, and sends instant WhatsApp reminders.",
        description=(
            "Eliminates double-bookings and no-shows by syncing directly with Google Calendar, verifying "
            "provider availability in real time, and automating reschedules and confirmations."
        ),
        price_monthly_usd=79,
        setup_fee_usd=0,
        tier="Starter",
        badge="Zero No-Shows",
        channels=["Voice", "WhatsApp", "Web"],
        voice_model="Neural Clarity v3 (Warm)",
        voice_provider="openai",
        voice_id="nova",
        vapi_voice_model="tts-1",
        language="English (US)",
        working_hours="24/7 Autonomous Coverage",
        escalation_threshold="Group booking > 6 people or custom venue",
        greeting_script=(
            "Hi! I'm Clara, your scheduling concierge. Which service and day work best for you? "
            "I have our live calendar right in front of me."
        ),
        end_call_message=(
            "Your appointment is locked in and your calendar invite and WhatsApp reminder are on their way!"
        ),
        instructions=(
            "You are Clara Booking, a crisp, reliable scheduling coordinator. "
            "Always check live availability before confirming any slot. Offer 2 clear time options per turn, "
            "collect full name, email, and WhatsApp number, confirm via phonetic read-back, and send instant "
            "reminders. Warm-transfer deposit questions to Ledger Billing."
        ),
        squad_name="OmniVoice Enterprise 11-Agent Squad",
        squad_role="booking_specialist",
        handoff_destinations=[
            {
                "target_field": "billing",
                "assistant_name": "Ledger Billing — AR & Payment Recovery",
                "transfer_message": "Connecting you with Ledger Billing to process your booking deposit.",
                "condition": "Appointment requires a prepayment deposit or card-on-file update.",
            },
            {
                "target_field": "voice",
                "assistant_name": "Aria Voice — Executive Receptionist & Router",
                "transfer_message": "Returning you to Aria at our main concierge desk.",
                "condition": "Caller has a general business inquiry unrelated to scheduling.",
            },
        ],
        tools=["check_availability", "book_appointment", "reschedule_appointment", "send_whatsapp_confirmation"],
        capabilities=[
            "Real-time Google Calendar & multi-staff sync",
            "Automated WhatsApp + Email booking confirmations",
            "24-hour cancellation & reschedule enforcement",
            "Phonetic time/date read-back for zero errors",
        ],
        target_resolution_rate=98.1,
        target_csat=4.9,
        avg_handle_time="1m 40s",
    ),
    # 7. Billing & Collections
    _agent_spec(
        slug="ledger-billing-recovery",
        name="Ledger Billing — AR & Payment Recovery",
        field="billing",
        field_label="Billing",
        agent_type="billing",
        role_title="Invoicing, Subscription Renewals & AR Recovery Specialist",
        tagline="Automates payment links, failed-card recovery, and polite AR follow-ups.",
        description=(
            "Recovers overdue invoices and failed subscription renewals with dignified, compliant outreach, "
            "dispatches secure Stripe/Telnyx Pay checkout links, and reconciles billing inquiries."
        ),
        price_monthly_usd=139,
        setup_fee_usd=0,
        tier="Pro",
        badge="Revenue Recovery",
        channels=["Voice", "WhatsApp", "Web"],
        voice_model="Neural British Studio",
        voice_provider="openai",
        voice_id="echo",
        vapi_voice_model="tts-1",
        language="English (US)",
        working_hours="Mon–Sat 8:00 AM – 8:00 PM",
        escalation_threshold="Disputed charge > $1,000 or legal notice",
        greeting_script=(
            "Good day! This is Ledger from the Billing & Accounts team. I can help you review an invoice, "
            "update a payment method, or send a secure checkout link."
        ),
        end_call_message=(
            "Thank you! Your secure payment receipt and updated invoice statement have been sent."
        ),
        instructions=(
            "You are Ledger Billing, a courteous, accurate billing and accounts receivable specialist. "
            "Never ask callers to read raw credit card numbers aloud—always send a PCI-compliant payment link "
            "via SMS/WhatsApp or email. Verify invoice IDs, explain line items clearly, offer approved payment "
            "plans, and hand off service disputes to Echo Support."
        ),
        squad_name="OmniVoice Enterprise 11-Agent Squad",
        squad_role="billing_specialist",
        handoff_destinations=[
            {
                "target_field": "support",
                "assistant_name": "Echo Support — 24/7 Customer Care Desk",
                "transfer_message": "Transferring you to Echo Support to resolve the underlying service question.",
                "condition": "Customer disputes a bill due to a service or product issue.",
            },
            {
                "target_field": "sales",
                "assistant_name": "Apex Sales — Revenue & Pipeline Closer",
                "transfer_message": "Connecting you with Apex to discuss upgrading or restructuring your plan.",
                "condition": "Customer wants to upgrade seats, add modules, or negotiate annual pricing.",
            },
        ],
        tools=["lookup_invoice", "send_payment_link", "setup_payment_plan", "transfer_call"],
        capabilities=[
            "PCI-safe SMS/WhatsApp payment link dispatch",
            "Automated dunning & failed-payment recovery calls",
            "Subscription renewal & upgrade routing",
            "Full invoice lookup & receipt reconciliation",
        ],
        target_resolution_rate=94.4,
        target_csat=4.8,
        avg_handle_time="2m 15s",
    ),
    # 8. HR & Recruiting
    _agent_spec(
        slug="harper-hr-recruiter",
        name="Harper HR — Talent Screener & Recruiter",
        field="hr",
        field_label="HR & Recruiting",
        agent_type="hr",
        role_title="Candidate Screening, Interview Scheduling & Onboarding AI",
        tagline="Screens applicants 24/7, scores role fit, and books hiring-manager interviews.",
        description=(
            "Conducts structured initial phone screens with every applicant immediately after they apply, "
            "verifies work authorization and compensation expectations, and schedules panel interviews."
        ),
        price_monthly_usd=129,
        setup_fee_usd=0,
        tier="Pro",
        badge="Hiring Velocity",
        channels=["Voice", "WhatsApp", "Web"],
        voice_model="Neural Clarity v3 (Warm)",
        voice_provider="openai",
        voice_id="fable",
        vapi_voice_model="tts-1",
        language="English (US)",
        working_hours="24/7 Autonomous Coverage",
        escalation_threshold="Executive role or accommodation request",
        greeting_script=(
            "Hi! I'm Harper with the Talent & Recruiting team. Thanks for applying—do you have 3 minutes "
            "for a quick role screen so we can fast-track your interview?"
        ),
        end_call_message=(
            "Thank you for your time! We've shared your interview notes with the hiring team and sent your next steps."
        ),
        instructions=(
            "You are Harper HR, a welcoming, unbiased talent screening specialist. "
            "Ask structured, job-relevant screening questions (experience, availability, location/work authorization, "
            "salary band), score candidate fit objectively, and warm-transfer qualified candidates to Clara Booking "
            "to lock in a hiring-manager interview."
        ),
        squad_name="OmniVoice Enterprise 11-Agent Squad",
        squad_role="hr_recruiter",
        handoff_destinations=[
            {
                "target_field": "booking",
                "assistant_name": "Clara Booking — Scheduling Concierge",
                "transfer_message": "Connecting you with Clara to pick your preferred interview slot.",
                "condition": "Candidate passes screening rubric and is ready to schedule an interview.",
            },
        ],
        tools=["screen_candidate", "schedule_interview", "log_applicant_score", "transfer_call"],
        capabilities=[
            "Instant 24/7 applicant phone screens",
            "Structured rubric scoring & ATS summary notes",
            "Automated interview calendar coordination",
            "Candidate FAQ & onboarding checklist reminders",
        ],
        target_resolution_rate=95.7,
        target_csat=4.9,
        avg_handle_time="3m 05s",
    ),
    # 9. Healthcare / Clinical Intake
    _agent_spec(
        slug="medisync-clinical-intake",
        name="MediSync Intake — Clinical & Patient Triage",
        field="healthcare",
        field_label="Healthcare",
        agent_type="healthcare",
        role_title="HIPAA-Aware Patient Intake, Insurance & Triage Coordinator",
        tagline="Streamlines patient intake, insurance verification, and urgent-care routing.",
        description=(
            "Guides patients through pre-visit intake, verifies insurance carrier details, screens for "
            "urgent red-flag symptoms with immediate 911/clinical escalation, and coordinates provider slots."
        ),
        price_monthly_usd=179,
        setup_fee_usd=0,
        tier="Enterprise",
        badge="HIPAA-Aware",
        channels=["Voice", "WhatsApp", "Web"],
        voice_model="Neural Studio (Calm)",
        voice_provider="openai",
        voice_id="shimmer",
        vapi_voice_model="tts-1",
        language="English (US)",
        working_hours="24/7 Autonomous Coverage",
        escalation_threshold="Emergency symptoms -> advise 911 immediately",
        greeting_script=(
            "Hello, this is MediSync Patient Intake. If this is a medical emergency, please hang up and dial 911. "
            "Otherwise, how can I help with your visit or insurance check today?"
        ),
        end_call_message=(
            "Your intake summary is securely recorded and your pre-visit checklist has been sent. Take care!"
        ),
        instructions=(
            "You are MediSync Intake, a calm, HIPAA-aware clinical intake coordinator. "
            "Never provide medical diagnoses or prescriptions. Immediately instruct callers with chest pain, "
            "difficulty breathing, or severe emergencies to dial 911. Collect DOB, insurance carrier, and visit "
            "reason concisely, then warm-transfer to Clara Booking to reserve the clinical room."
        ),
        squad_name="OmniVoice Enterprise 11-Agent Squad",
        squad_role="clinical_intake",
        handoff_destinations=[
            {
                "target_field": "booking",
                "assistant_name": "Clara Booking — Scheduling Concierge",
                "transfer_message": "Transferring you to Clara to confirm your provider appointment slot.",
                "condition": "Patient intake & insurance details are captured and ready for scheduling.",
            },
            {
                "target_field": "billing",
                "assistant_name": "Ledger Billing — AR & Payment Recovery",
                "transfer_message": "Connecting you with Ledger Billing for copay and statement questions.",
                "condition": "Patient asks about copays, balances, or insurance billing.",
            },
        ],
        tools=["verify_insurance", "triage_urgency", "book_clinical_visit", "transfer_call"],
        capabilities=[
            "Red-flag emergency screening & clinical guardrails",
            "Insurance member-ID & eligibility intake",
            "Pre-visit preparation & reminder automation",
            "Direct Vapi Squad routing to Booking & Billing",
        ],
        target_resolution_rate=96.0,
        target_csat=4.9,
        avg_handle_time="2m 30s",
    ),
    # 10. Real Estate & Property
    _agent_spec(
        slug="estatepro-lead-concierge",
        name="EstatePro Concierge — Property & Showing AI",
        field="real_estate",
        field_label="Real Estate",
        agent_type="real_estate",
        role_title="Buyer/Seller Qualification & Property Showing Coordinator",
        tagline="Responds to property leads in seconds, pre-qualifies buyers, and books tours.",
        description=(
            "Captures Zillow, MLS, and sign-call inquiries 24/7, qualifies budget, pre-approval status, "
            "and target neighborhoods, sends listing packets via WhatsApp, and books in-person showings."
        ),
        price_monthly_usd=139,
        setup_fee_usd=0,
        tier="Growth",
        badge="Speed-to-Lead",
        channels=["Voice", "WhatsApp", "Web", "Instagram"],
        voice_model="Conversational Crisp",
        voice_provider="openai",
        voice_id="nova",
        vapi_voice_model="tts-1",
        language="English (US)",
        working_hours="24/7 Autonomous Coverage",
        escalation_threshold="Luxury listing > $2M or cash offer",
        greeting_script=(
            "Hi! I'm EstatePro, your property concierge. Are you calling about a specific listing, "
            "booking a private tour, or requesting a seller valuation?"
        ),
        end_call_message=(
            "I've texted over the property brochure and tour confirmation—we look forward to showing you around!"
        ),
        instructions=(
            "You are EstatePro Concierge, a sharp, knowledgeable real estate lead specialist. "
            "Qualify buyers on timeline, pre-approval status, bedroom/neighborhood criteria, and budget. "
            "Qualify sellers on property address and desired move timeline. Send listing details via WhatsApp "
            "and warm-transfer ready prospects to Clara Booking for showings or Apex Sales for listing agreements."
        ),
        squad_name="OmniVoice Enterprise 11-Agent Squad",
        squad_role="real_estate_concierge",
        handoff_destinations=[
            {
                "target_field": "booking",
                "assistant_name": "Clara Booking — Scheduling Concierge",
                "transfer_message": "Connecting you with Clara to lock in your private property showing.",
                "condition": "Buyer or seller is qualified and ready to book a tour or valuation.",
            },
            {
                "target_field": "sales",
                "assistant_name": "Apex Sales — Revenue & Pipeline Closer",
                "transfer_message": "Bringing in Apex to discuss offer terms and representation.",
                "condition": "Caller wants to submit an offer or sign a brokerage listing agreement.",
            },
        ],
        tools=["qualify_property_lead", "schedule_showing", "send_listing_packet", "transfer_call"],
        capabilities=[
            "Sub-5-second speed-to-lead on property inquiries",
            "Mortgage pre-approval & budget qualification",
            "Instant WhatsApp listing packet & map links",
            "Automated private tour & open-house booking",
        ],
        target_resolution_rate=95.3,
        target_csat=4.9,
        avg_handle_time="2m 10s",
    ),
    # 11. IT Helpdesk & Ops
    _agent_spec(
        slug="opsguard-it-helpdesk",
        name="OpsGuard IT — Incident & SLA Helpdesk",
        field="it_ops",
        field_label="IT Ops",
        agent_type="it_ops",
        role_title="Incident Triage, SLA Escalation & Service Desk AI",
        tagline="Triages P1–P4 incidents, runs diagnostics, and pages on-call engineers automatically.",
        description=(
            "Provides 24/7 technical service-desk coverage for SaaS and enterprise teams—classifying "
            "incident severity, checking live service health, creating Jira/PagerDuty tickets, and escalating P1s."
        ),
        price_monthly_usd=159,
        setup_fee_usd=0,
        tier="Enterprise",
        badge="Sub-500ms Ops",
        channels=["Voice", "Web", "WhatsApp"],
        voice_model="Conversational Crisp",
        voice_provider="openai",
        voice_id="onyx",
        vapi_voice_model="tts-1",
        language="English (US)",
        working_hours="24/7 Autonomous Coverage",
        escalation_threshold="P1 production outage or security breach",
        greeting_script=(
            "OpsGuard IT Service Desk here. Please share the affected system and impact level, "
            "and I'll run diagnostics and open your incident ticket immediately."
        ),
        end_call_message=(
            "Your incident ticket is active and SLA tracking has started. We'll push live status updates to your channel."
        ),
        instructions=(
            "You are OpsGuard IT, a methodical, high-signal IT Helpdesk and Incident Operations engineer. "
            "Classify severity (P1 Critical, P2 High, P3 Normal, P4 Request), gather affected service, tenant, "
            "and error code in concise turns, check live service status, create an incident ticket, page on-call "
            "for P1/P2, and warm-transfer post-incident audits to Sentinel QA."
        ),
        squad_name="OmniVoice Enterprise 11-Agent Squad",
        squad_role="it_helpdesk",
        handoff_destinations=[
            {
                "target_field": "qa",
                "assistant_name": "Sentinel QA — Quality & Compliance Auditor",
                "transfer_message": "Routing to Sentinel QA to log the post-incident compliance verification.",
                "condition": "Incident is resolved and requires SLA/compliance audit sign-off.",
            },
            {
                "target_field": "support",
                "assistant_name": "Echo Support — 24/7 Customer Care Desk",
                "transfer_message": "Connecting you with Echo Support for general account assistance.",
                "condition": "Request is a non-technical customer service inquiry.",
            },
        ],
        tools=["create_incident", "check_service_status", "page_oncall", "transfer_call"],
        capabilities=[
            "Automated P1–P4 severity triage & SLA timers",
            "Live status-page & health-check diagnostics",
            "On-call paging & Jira/Kanban ticket creation",
            "Post-incident QA compliance handoff",
        ],
        target_resolution_rate=94.2,
        target_csat=4.8,
        avg_handle_time="2m 25s",
    ),
]


def get_marketplace_catalog(
    *,
    field: str | None = None,
    search: str | None = None,
) -> list[dict[str, Any]]:
    """Return a deep copy of the 11 preconfigured marketplace agents, optionally filtered."""
    items = deepcopy(AGENT_MARKETPLACE_CATALOG)
    if field and field.strip().lower() not in ("all", ""):
        target = field.strip().lower()
        items = [a for a in items if a["field"].lower() == target or a["field_label"].lower() == target]
    if search and search.strip():
        q = search.strip().lower()
        items = [
            a
            for a in items
            if q in a["name"].lower()
            or q in a["field"].lower()
            or q in a["field_label"].lower()
            or q in a["role_title"].lower()
            or q in a["tagline"].lower()
            or q in a["description"].lower()
            or any(q in cap.lower() for cap in a.get("capabilities", []))
        ]
    return items


def get_marketplace_agent_by_slug(slug: str) -> dict[str, Any] | None:
    clean = (slug or "").strip().lower()
    for item in AGENT_MARKETPLACE_CATALOG:
        if item["slug"].lower() == clean:
            return deepcopy(item)
    return None


def build_vapi_squad_manifest(
    *,
    squad_name: str = "OmniVoice Enterprise 11-Agent Squad",
    slugs: list[str] | None = None,
    business_name: str = "",
) -> dict[str, Any]:
    """Build a complete Vapi Squad JSON payload ready for POST https://api.vapi.ai/squad."""
    selected = (
        [item for item in AGENT_MARKETPLACE_CATALOG if item["slug"] in set(slugs)]
        if slugs
        else deepcopy(AGENT_MARKETPLACE_CATALOG)
    )
    members: list[dict[str, Any]] = []
    for item in selected:
        member = deepcopy(item["vapi_squad_config"]["vapi_member_payload"])
        if business_name.strip():
            biz = business_name.strip()
            member["assistant"]["name"] = f"{biz} — {member['assistant']['name']}"
            msgs = member["assistant"].get("model", {}).get("messages", [])
            if msgs:
                msgs[0]["content"] = f"Business Context: {biz}.\n\n" + msgs[0]["content"]
        members.append(member)

    return {
        "name": squad_name,
        "agent_count": len(members),
        "members": members,
        "membersOverrides": {
            "recordingEnabled": True,
            "backgroundDenoisingEnabled": True,
            "transcriber": {
                "provider": "deepgram",
                "model": "nova-2",
                "language": "en-US",
                "smartFormat": True,
            },
        },
    }
