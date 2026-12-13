"""Tenant-scoped Claude recovery drafting, owner case alerts, and opt-in promotional queues."""

from __future__ import annotations

from typing import Annotated, Literal, Optional

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import AwareDatetime, BaseModel, Field

from backend.routers.customer_care import CareTenant
from core.recovery_assistant import (
    AudienceContact,
    BusinessRecoveryPolicy,
    CustomerCommunicationPreferences,
    DissatisfactionOrigin,
    FollowUpChannel,
    PromotionalChannel,
    RemedyType,
    ReviewGatedRemedyError,
    approve_and_schedule_recovery_draft,
    dispatch_queued_promotional_notifications,
    draft_recovery_plan,
    list_owner_notifications,
    list_promotional_queue,
    list_recovery_drafts,
    notify_owner_of_flagged_case,
    queue_promotional_campaign,
)

router = APIRouter(tags=["Recovery campaigns"])


class PolicyPayload(BaseModel):
    business_name: Annotated[str, Field(min_length=1, max_length=120)] = "Luxe Salon & Spa"
    currency: Annotated[str, Field(pattern=r"^[A-Z]{3}$")] = "USD"
    allowed_remedy_types: list[RemedyType] = Field(
        default_factory=lambda: [
            "service_credit",
            "complimentary_reservice",
            "percentage_coupon",
            "specialist_consult",
        ],
        min_length=1,
    )
    max_credit_cents: Annotated[int, Field(strict=True, ge=0, le=500_000)] = 5000
    max_discount_bps: Annotated[int, Field(strict=True, ge=0, le=10_000)] = 2000
    allow_refunds: bool = False
    followup_window_hours: Annotated[int, Field(strict=True, ge=1, le=168)] = 24
    policy_notes: Annotated[str, Field(max_length=1000)] = ""
    condition_on_review: bool = False
    require_review: bool = False
    required_review_sentiment: Optional[str] = None
    min_review_stars: Optional[int] = None


class CommunicationPreferencesPayload(BaseModel):
    preferred_channel: Optional[FollowUpChannel] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    email_opted_in: bool = False
    whatsapp_opted_in: bool = False
    sms_opted_in: bool = False
    phone_opted_in: bool = False
    do_not_contact: bool = False
    quiet_hours_start: Annotated[int, Field(ge=0, le=23)] = 21
    quiet_hours_end: Annotated[int, Field(ge=0, le=23)] = 9
    preferred_followup_at: Optional[AwareDatetime] = None


class RecoveryDraftRequest(BaseModel):
    tenant_id: Optional[Annotated[str, Field(min_length=1, max_length=64)]] = None
    case_id: Optional[Annotated[str, Field(min_length=1, max_length=128)]] = None
    call_id: Optional[Annotated[str, Field(min_length=1, max_length=128)]] = None
    customer_name: Annotated[str, Field(min_length=1, max_length=128)] = "Valued Guest"
    service_name: Annotated[str, Field(min_length=1, max_length=128)] = "Salon Service"
    issue_summary: Annotated[str, Field(min_length=1, max_length=2000)]
    dissatisfaction_origin: DissatisfactionOrigin = "explicit"
    proposed_remedy_override: Optional[Annotated[str, Field(max_length=1000)]] = None
    policy: PolicyPayload = Field(default_factory=PolicyPayload)
    communication_preferences: CommunicationPreferencesPayload = Field(
        default_factory=CommunicationPreferencesPayload
    )
    notify_owner: bool = False
    owner_channels: list[Literal["slack", "email"]] = Field(default_factory=lambda: ["slack"])
    owner_slack_channel: Optional[str] = None
    owner_email: Optional[str] = None
    condition_on_review: bool = False
    require_review: bool = False
    required_review_sentiment: Optional[str] = None
    min_review_stars: Optional[int] = None


class ApproveDraftRequest(BaseModel):
    apology: Optional[Annotated[str, Field(max_length=2000)]] = None
    remedy: Optional[Annotated[str, Field(max_length=1000)]] = None
    scheduled_for: Optional[AwareDatetime] = None
    condition_on_review: bool = False
    require_review: bool = False
    required_review_sentiment: Optional[str] = None
    min_review_stars: Optional[int] = None


class FlagRecoveryCaseRequest(BaseModel):
    tenant_id: Optional[Annotated[str, Field(min_length=1, max_length=64)]] = None
    case_id: Annotated[str, Field(min_length=1, max_length=128)]
    call_id: Optional[Annotated[str, Field(min_length=1, max_length=128)]] = None
    customer_name: Annotated[str, Field(min_length=1, max_length=128)] = "Valued Guest"
    service_name: Annotated[str, Field(min_length=1, max_length=128)] = "Salon Service"
    issue_summary: Annotated[str, Field(min_length=1, max_length=2000)]
    dissatisfaction_origin: DissatisfactionOrigin = "explicit"
    channels: list[Literal["slack", "email"]] = Field(
        default_factory=lambda: ["slack"], min_length=1
    )
    owner_slack_channel: Optional[str] = None
    owner_email: Optional[str] = None
    auto_draft: bool = False
    policy: PolicyPayload = Field(default_factory=PolicyPayload)
    communication_preferences: CommunicationPreferencesPayload = Field(
        default_factory=CommunicationPreferencesPayload
    )


class AudienceContactPayload(BaseModel):
    contact_id: Annotated[str, Field(min_length=1, max_length=128)]
    name: Annotated[str, Field(max_length=128)] = "Valued Guest"
    email: Optional[str] = None
    phone: Optional[str] = None
    push_token: Optional[str] = None
    eligible: bool = True
    has_open_complaint: bool = False
    opted_out: bool = False
    do_not_contact: bool = False
    email_opted_in: bool = False
    whatsapp_opted_in: bool = False
    push_opted_in: bool = False
    unsubscribed_channels: list[str] = Field(default_factory=list)


class PromotionalQueueRequest(BaseModel):
    tenant_id: Optional[Annotated[str, Field(min_length=1, max_length=64)]] = None
    campaign_id: Annotated[str, Field(min_length=1, max_length=128)]
    channels: list[PromotionalChannel] = Field(min_length=1)
    subject: Optional[Annotated[str, Field(max_length=200)]] = None
    body: Annotated[str, Field(min_length=1, max_length=2000)]
    coupon_code: Optional[Annotated[str, Field(max_length=40)]] = None
    offer_terms: Optional[Annotated[str, Field(max_length=1000)]] = None
    audience: list[AudienceContactPayload] = Field(min_length=1, max_length=500)
    condition_on_review: bool = False
    require_review: bool = False
    required_review_sentiment: Optional[str] = None
    min_review_stars: Optional[int] = None


def _assert_same_tenant(authenticated_tenant: str, payload_tenant: Optional[str]) -> None:
    if payload_tenant is not None and payload_tenant != authenticated_tenant:
        raise HTTPException(403, "Authenticated organization cannot act on another tenant")


def _to_policy(payload: PolicyPayload, top_level: Optional[RecoveryDraftRequest] = None) -> BusinessRecoveryPolicy:
    condition_on_review = payload.condition_on_review or bool(
        top_level and top_level.condition_on_review
    )
    require_review = payload.require_review or bool(top_level and top_level.require_review)
    required_sentiment = payload.required_review_sentiment or (
        top_level.required_review_sentiment if top_level else None
    )
    min_stars = (
        payload.min_review_stars
        if payload.min_review_stars is not None
        else (top_level.min_review_stars if top_level else None)
    )
    return BusinessRecoveryPolicy(
        business_name=payload.business_name,
        currency=payload.currency,
        allowed_remedy_types=tuple(payload.allowed_remedy_types),
        max_credit_cents=payload.max_credit_cents,
        max_discount_bps=payload.max_discount_bps,
        allow_refunds=payload.allow_refunds,
        followup_window_hours=payload.followup_window_hours,
        policy_notes=payload.policy_notes,
        condition_on_review=condition_on_review,
        require_review=require_review,
        required_review_sentiment=required_sentiment,
        min_review_stars=min_stars,
    )


def _to_preferences(payload: CommunicationPreferencesPayload) -> CustomerCommunicationPreferences:
    return CustomerCommunicationPreferences(
        preferred_channel=payload.preferred_channel,
        email=payload.email,
        phone=payload.phone,
        email_opted_in=payload.email_opted_in,
        whatsapp_opted_in=payload.whatsapp_opted_in,
        sms_opted_in=payload.sms_opted_in,
        phone_opted_in=payload.phone_opted_in,
        do_not_contact=payload.do_not_contact,
        quiet_hours_start=payload.quiet_hours_start,
        quiet_hours_end=payload.quiet_hours_end,
        preferred_followup_at=payload.preferred_followup_at,
    )


@router.post("/api/owner/recovery-campaigns/draft")
def create_recovery_draft(
    payload: RecoveryDraftRequest,
    tenant: CareTenant,
    response: Response,
):
    _assert_same_tenant(tenant, payload.tenant_id)
    response.headers["Cache-Control"] = "private, no-store"
    try:
        draft = draft_recovery_plan(
            tenant_id=tenant,
            case_id=payload.case_id,
            call_id=payload.call_id,
            customer_name=payload.customer_name,
            service_name=payload.service_name,
            issue_summary=payload.issue_summary,
            dissatisfaction_origin=payload.dissatisfaction_origin,
            policy=_to_policy(payload.policy, payload),
            preferences=_to_preferences(payload.communication_preferences),
            proposed_remedy_override=payload.proposed_remedy_override,
        )
    except ReviewGatedRemedyError as exc:
        raise HTTPException(400, str(exc)) from None
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from None

    owner_notification = None
    if payload.notify_owner:
        owner_notification = notify_owner_of_flagged_case(
            tenant_id=tenant,
            case_id=draft["case_id"],
            call_id=payload.call_id,
            customer_name=payload.customer_name,
            service_name=payload.service_name,
            issue_summary=payload.issue_summary,
            dissatisfaction_origin=payload.dissatisfaction_origin,
            channels=tuple(payload.owner_channels),
            owner_slack_channel=payload.owner_slack_channel,
            owner_email=payload.owner_email,
        )

    return {
        "status": "success",
        "draft": draft,
        "owner_notification": owner_notification,
    }


@router.post("/api/owner/recovery-campaigns/drafts/{draft_id}/approve")
def approve_recovery_draft(
    draft_id: str,
    payload: ApproveDraftRequest,
    tenant: CareTenant,
    response: Response,
):
    response.headers["Cache-Control"] = "private, no-store"
    try:
        approved = approve_and_schedule_recovery_draft(
            tenant_id=tenant,
            draft_id=draft_id,
            apology=payload.apology,
            remedy=payload.remedy,
            scheduled_for=payload.scheduled_for,
            condition_on_review=payload.condition_on_review,
            require_review=payload.require_review,
            required_review_sentiment=payload.required_review_sentiment,
            min_review_stars=payload.min_review_stars,
        )
    except ReviewGatedRemedyError as exc:
        raise HTTPException(400, str(exc)) from None

    if approved is None:
        raise HTTPException(404, "Recovery draft not found")
    return {"status": "success", "draft": approved}


@router.get("/api/owner/recovery-campaigns/drafts")
def get_recovery_drafts(
    tenant: CareTenant,
    response: Response,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
):
    response.headers["Cache-Control"] = "private, no-store"
    return {
        "status": "success",
        "drafts": list_recovery_drafts(tenant_id=tenant, limit=limit),
    }


@router.post("/api/owner/recovery-campaigns/cases/flag")
def flag_recovery_case(
    payload: FlagRecoveryCaseRequest,
    tenant: CareTenant,
    response: Response,
):
    _assert_same_tenant(tenant, payload.tenant_id)
    response.headers["Cache-Control"] = "private, no-store"

    draft = None
    if payload.auto_draft:
        try:
            draft = draft_recovery_plan(
                tenant_id=tenant,
                case_id=payload.case_id,
                call_id=payload.call_id,
                customer_name=payload.customer_name,
                service_name=payload.service_name,
                issue_summary=payload.issue_summary,
                dissatisfaction_origin=payload.dissatisfaction_origin,
                policy=_to_policy(payload.policy),
                preferences=_to_preferences(payload.communication_preferences),
            )
        except ReviewGatedRemedyError as exc:
            raise HTTPException(400, str(exc)) from None
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from None

    notification_result = notify_owner_of_flagged_case(
        tenant_id=tenant,
        case_id=payload.case_id,
        call_id=payload.call_id,
        customer_name=payload.customer_name,
        service_name=payload.service_name,
        issue_summary=payload.issue_summary,
        dissatisfaction_origin=payload.dissatisfaction_origin,
        channels=tuple(payload.channels),
        owner_slack_channel=payload.owner_slack_channel,
        owner_email=payload.owner_email,
    )
    return {
        "status": "success",
        "owner_notification": notification_result,
        "draft": draft,
    }


@router.get("/api/owner/recovery-campaigns/owner-notifications")
def get_owner_notifications(
    tenant: CareTenant,
    response: Response,
    case_id: Optional[str] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
):
    response.headers["Cache-Control"] = "private, no-store"
    return {
        "status": "success",
        "notifications": list_owner_notifications(
            tenant_id=tenant,
            case_id=case_id,
            limit=limit,
        ),
    }


@router.post("/api/owner/recovery-campaigns/promotions/queue")
def queue_promotions(
    payload: PromotionalQueueRequest,
    tenant: CareTenant,
    response: Response,
):
    _assert_same_tenant(tenant, payload.tenant_id)
    response.headers["Cache-Control"] = "private, no-store"
    contacts = [
        AudienceContact(
            contact_id=item.contact_id,
            name=item.name,
            email=item.email,
            phone=item.phone,
            push_token=item.push_token,
            eligible=item.eligible,
            has_open_complaint=item.has_open_complaint,
            opted_out=item.opted_out,
            do_not_contact=item.do_not_contact,
            email_opted_in=item.email_opted_in,
            whatsapp_opted_in=item.whatsapp_opted_in,
            push_opted_in=item.push_opted_in,
            unsubscribed_channels=tuple(item.unsubscribed_channels),
        )
        for item in payload.audience
    ]
    try:
        result = queue_promotional_campaign(
            tenant_id=tenant,
            campaign_id=payload.campaign_id,
            channels=payload.channels,
            audience=contacts,
            subject=payload.subject,
            body=payload.body,
            coupon_code=payload.coupon_code,
            offer_terms=payload.offer_terms,
            condition_on_review=payload.condition_on_review,
            require_review=payload.require_review,
            required_review_sentiment=payload.required_review_sentiment,
            min_review_stars=payload.min_review_stars,
        )
    except ReviewGatedRemedyError as exc:
        raise HTTPException(400, str(exc)) from None
    return {"status": "success", **result}


@router.post("/api/owner/recovery-campaigns/promotions/{campaign_id}/dispatch")
def dispatch_promotions(
    campaign_id: str,
    tenant: CareTenant,
    response: Response,
):
    response.headers["Cache-Control"] = "private, no-store"
    try:
        result = dispatch_queued_promotional_notifications(
            tenant_id=tenant,
            campaign_id=campaign_id,
        )
    except ReviewGatedRemedyError as exc:
        raise HTTPException(400, str(exc)) from None
    return {"status": "success", **result}


@router.get("/api/owner/recovery-campaigns/promotions/{campaign_id}/queue")
def get_promotions_queue(
    campaign_id: str,
    tenant: CareTenant,
    response: Response,
    status: Optional[Literal["queued", "suppressed", "sent", "simulated", "failed"]] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
):
    response.headers["Cache-Control"] = "private, no-store"
    items = list_promotional_queue(
        tenant_id=tenant,
        campaign_id=campaign_id,
        status=status,
        limit=limit,
    )
    return {
        "status": "success",
        "campaign_id": campaign_id,
        "items": items,
    }
