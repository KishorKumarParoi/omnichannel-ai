"""Authenticated FastAPI routes for Master Prompt Tasks 21-100 platform operations."""

from __future__ import annotations

import os
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from backend.billing_ach_invoices import (
    create_invoice_record,
    get_ach_receiving_config,
    list_tenant_invoices,
    mark_invoice_paid,
    render_invoice_html,
    save_ach_receiving_config,
)

from backend.platform_ops import (
    activate_free_trial_subscription,
    apply_reference_code_trial,
    check_ai_reply_allowed,
    check_feature_access,
    confirm_crypto_payment_order,
    create_billing_checkout_session,
    create_crypto_payment_order,
    create_dodo_checkout_session,
    create_trial_setup_intent,
    get_billing_and_unit_economics,
    get_billing_setup_metadata,
    get_stripe_trial_config,
    get_tenant_feature_entitlements,
    get_unified_payment_config,
    handle_dodo_payments_webhook,
    handle_stripe_billing_webhook,
    invite_staff_member,
    list_audit_events,
    list_site_revisions,
    master_prompt_execution_register,
    publish_site_revision,
    record_ledger_entry,
    register_custom_domain,
    revoke_staff_member,
    rollback_agent_config,
    rollback_site_revision,
    save_agent_config_version,
    save_billing_payment_setup,
    save_site_draft,
    set_conversation_takeover,
    set_rollout_flag,
    topup_vapi_credits,
    update_tenant_entitlement,
    validate_billing_coupon,
    validate_reference_code,
    verify_crypto_payment_submission,
    verify_custom_domain,
)
from backend.routers.auth import is_internal_session_authorization, resolve_authenticated_workspace_tenant
from backend.routers.customer_care import CareTenant

router = APIRouter(prefix="/api/platform", tags=["Platform Operations"])


def resolve_platform_tenant(
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
) -> str:
    """Verify logged-in session token or Clerk JWT when Bearer is passed; otherwise X-Workspace-ID / tenant_id."""
    return resolve_authenticated_workspace_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
        default_tenant="default",
        strict_bearer_without_issuer=True,
    )


PlatformConvenienceTenant = Annotated[str, Depends(resolve_platform_tenant)]


def _effective_platform_tenant(
    resolved: str,
    body_tenant_id: str | None,
    authorization: str | None,
    x_workspace_id: str | None,
    x_tenant_id: str | None,
    query_tenant_id: str | None,
) -> str:
    clean_body = (body_tenant_id or "").strip()
    if authorization:
        if os.getenv("OMNI_CLERK_ISSUER") and not is_internal_session_authorization(authorization):
            return resolved
        if clean_body:
            return resolve_authenticated_workspace_tenant(
                authorization=authorization,
                x_workspace_id=x_workspace_id,
                x_tenant_id=x_tenant_id,
                query_tenant_id=query_tenant_id,
                explicit_tenant_id=clean_body,
                default_tenant="default",
                strict_bearer_without_issuer=True,
            )
        return resolved
    if (x_workspace_id or x_tenant_id or query_tenant_id or "").strip():
        return resolved
    if clean_body:
        return clean_body
    return resolved


class SiteDraftPayload(BaseModel):
    subdomain: str = Field(min_length=3, max_length=48)
    sections: dict[str, Any] = Field(default_factory=dict)


class SitePublishPayload(BaseModel):
    revision_id: str = Field(min_length=4, max_length=64)


class SiteRollbackPayload(BaseModel):
    target_version: int = Field(ge=1)


class DomainRegisterPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    domain: str = Field(min_length=4, max_length=253)
    registrar: str = Field(default="namecheap", max_length=64)
    auto_dns: bool = True
    registrar_renewal_usd: float = Field(default=14.99, ge=0.0)
    owner_approved: bool = False


class DomainVerifyPayload(BaseModel):
    domain: str = Field(min_length=4, max_length=253)
    txt_token: str = Field(min_length=6, max_length=128)


class AgentVersionPayload(BaseModel):
    agent_name: str = Field(min_length=1, max_length=64)
    config: dict[str, Any] = Field(default_factory=dict)


class AgentRollbackPayload(BaseModel):
    agent_name: str = Field(min_length=1, max_length=64)
    target_version: int = Field(ge=1)


class TakeoverPayload(BaseModel):
    ai_paused: bool
    reason: str = Field(default="", max_length=240)


class TakeoverAliasPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    thread_id: str = Field(min_length=1, max_length=128)
    action: str | None = Field(default=None, max_length=32)
    ai_paused: bool | None = None
    reason: str = Field(default="", max_length=240)


class EntitlementPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    plan_tier: str
    prepaid_topup_cents: int = Field(default=0, ge=0)


class CheckoutSessionPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    checkout_type: str = Field(default="subscription", max_length=32)
    plan_tier: str = Field(default="premium", max_length=32)
    amount_cents: int | None = Field(default=None, gt=0)
    topup_cents: int | None = Field(default=None, gt=0)
    promo_code: str = Field(default="", max_length=64)
    currency: str = Field(default="usd", max_length=8)
    success_url: str = Field(default="", max_length=500)
    cancel_url: str = Field(default="", max_length=500)
    apply_immediately: bool = False
    payment_method_id: str = Field(default="", max_length=128)
    require_payment_method: bool = False


class ValidateCouponPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    plan_tier: str = Field(default="standard", max_length=32)
    promo_code: str = Field(default="", max_length=64)


class ApplyReferenceCodePayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    reference_code: str = Field(default="", max_length=64)


class PaymentSetupPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    paymentProvider: str | None = Field(default=None, max_length=32)
    payment_provider: str | None = Field(default=None, max_length=32)
    paymentLinkUrl: str | None = Field(default=None, max_length=500)
    payment_link_url: str | None = Field(default=None, max_length=500)
    clickhouseEnabled: bool | None = None
    clickhouse_enabled: bool | None = None
    clickhouseDsnMasked: str | None = Field(default=None, max_length=300)
    clickhouse_dsn_masked: str | None = Field(default=None, max_length=300)
    webhookSecretConfigured: bool | None = None
    webhook_secret_configured: bool | None = None


class TrialSetupIntentPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    full_name: str = Field(default="", max_length=120)
    email: str = Field(default="", max_length=160)
    phone: str = Field(default="", max_length=40)
    company_name: str = Field(default="", max_length=160)
    plan_tier: str = Field(default="premium", max_length=32)


class TrialActivatePayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    plan_tier: str = Field(default="premium", max_length=32)
    full_name: str = Field(default="", max_length=120)
    email: str = Field(default="", max_length=160)
    phone: str = Field(default="", max_length=40)
    company_name: str = Field(default="", max_length=160)
    setup_intent_id: str = Field(default="", max_length=128)
    payment_method_id: str = Field(default="", max_length=128)
    customer_id: str = Field(default="", max_length=128)
    card_brand: str = Field(default="visa", max_length=32)
    card_last4: str = Field(default="4242", max_length=8)
    card_exp_month: int = Field(default=12, ge=1, le=12)
    card_exp_year: int = Field(default=2029, ge=2025, le=2099)


class VapiTopupPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    gross_cents: int = Field(gt=0)
    promo_code: str = Field(default="", max_length=64)
    payment_reference: str = Field(default="", max_length=128)


class LedgerPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    category: str
    cost_basis: str
    amount_cents: int = Field(ge=0)
    bookings_count: int = Field(default=0, ge=0)
    calls_count: int = Field(default=0, ge=0)
    note: str = Field(default="", max_length=240)


class StaffInvitePayload(BaseModel):
    email: str = Field(min_length=5, max_length=160)
    role: str


class RolloutFlagPayload(BaseModel):
    flag_key: str = Field(min_length=2, max_length=80)
    enabled: bool


class DodoCheckoutPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    plan_tier: str = Field(default="premium", max_length=32)
    full_name: str = Field(default="", max_length=160)
    email: str = Field(default="", max_length=160)
    phone: str = Field(default="", max_length=64)
    company_name: str = Field(default="", max_length=160)
    return_url: str = Field(default="", max_length=512)


class CryptoOrderPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    plan_tier: str = Field(default="premium", max_length=32)
    rail: str = Field(default="metamask", max_length=32)
    network: str = Field(default="polygon", max_length=32)
    token_symbol: str = Field(default="USDT", max_length=16)
    payer_email: str = Field(default="", max_length=160)
    payer_wallet: str = Field(default="", max_length=160)


class CryptoVerifyPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    order_id: str = Field(min_length=4, max_length=80)
    tx_hash: str = Field(min_length=8, max_length=200)
    rail: str = Field(default="", max_length=32)
    network: str = Field(default="", max_length=32)
    payer_wallet: str = Field(default="", max_length=160)


class CryptoConfirmPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    order_id: str = Field(min_length=4, max_length=80)


@router.post("/sites/draft")
def api_save_site_draft(payload: SiteDraftPayload, tenant: CareTenant):
    return {"status": "success", "revision": save_site_draft(tenant, payload.subdomain, payload.sections, actor="clerk_admin")}


@router.post("/sites/publish")
def api_publish_site(payload: SitePublishPayload, tenant: CareTenant):
    return {"status": "success", "published": publish_site_revision(tenant, payload.revision_id, actor="clerk_admin")}


@router.post("/sites/rollback")
def api_rollback_site(payload: SiteRollbackPayload, tenant: CareTenant):
    return {"status": "success", "published": rollback_site_revision(tenant, payload.target_version, actor="clerk_admin")}


@router.get("/sites")
def api_list_sites(tenant: CareTenant):
    return {"status": "success", "revisions": list_site_revisions(tenant)}


@router.post("/domains/register")
def api_register_domain(payload: DomainRegisterPayload, tenant: CareTenant):
    reg = register_custom_domain(
        tenant,
        payload.domain,
        actor="clerk_admin",
        registrar_renewal_usd=payload.registrar_renewal_usd,
        owner_approved=payload.owner_approved,
    )
    reg["registrar"] = payload.registrar
    reg["auto_dns"] = payload.auto_dns
    return {
        "status": "success",
        "domain": reg,
    }


@router.post("/domains/verify")
def api_verify_domain(payload: DomainVerifyPayload, tenant: CareTenant):
    return {
        "status": "success",
        "domain": verify_custom_domain(tenant, payload.domain, payload.txt_token, actor="clerk_admin"),
    }


@router.post("/agents/versions")
def api_save_agent_version(payload: AgentVersionPayload, tenant: CareTenant):
    return {"status": "success", "version": save_agent_config_version(tenant, payload.agent_name, payload.config, actor="clerk_admin")}


@router.post("/agents/rollback")
def api_rollback_agent_version(payload: AgentRollbackPayload, tenant: CareTenant):
    return {"status": "success", "version": rollback_agent_config(tenant, payload.agent_name, payload.target_version, actor="clerk_admin")}


@router.post("/conversations/{thread_id}/takeover")
def api_set_takeover(thread_id: str, payload: TakeoverPayload, tenant: CareTenant):
    return {
        "status": "success",
        "takeover": set_conversation_takeover(tenant, thread_id, payload.ai_paused, actor="clerk_admin", reason=payload.reason),
    }


@router.post("/takeover")
def api_takeover_alias(
    payload: TakeoverAliasPayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    if payload.ai_paused is not None:
        ai_paused = payload.ai_paused
    elif payload.action:
        ai_paused = payload.action.strip().lower() in {"pause", "paused", "takeover", "true"}
    else:
        ai_paused = True
    return {
        "status": "success",
        "takeover": set_conversation_takeover(
            effective,
            payload.thread_id,
            ai_paused,
            actor="workspace_admin",
            reason=payload.reason or ("owner_takeover" if ai_paused else "ai_resumed"),
        ),
    }


@router.get("/conversations/{thread_id}/ai-allowed")
def api_check_ai_allowed(thread_id: str, tenant: CareTenant):
    return {"status": "success", "policy": check_ai_reply_allowed(tenant, thread_id)}


@router.post("/billing/entitlement")
def api_update_entitlement(
    payload: EntitlementPayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    return {
        "status": "success",
        "entitlement": update_tenant_entitlement(effective, payload.plan_tier, payload.prepaid_topup_cents, actor="clerk_admin"),
    }


@router.post("/billing/ledger")
def api_record_ledger(
    payload: LedgerPayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    return {
        "status": "success",
        "entry": record_ledger_entry(
            effective,
            payload.category,
            payload.cost_basis,
            payload.amount_cents,
            actor="clerk_admin",
            bookings_count=payload.bookings_count,
            calls_count=payload.calls_count,
            note=payload.note,
        ),
    }


@router.get("/billing/summary")
def api_billing_summary(tenant: PlatformConvenienceTenant):
    return {"status": "success", "summary": get_billing_and_unit_economics(tenant)}


@router.post("/billing/credits-topup")
@router.post("/billing/vapi-topup")
def api_vapi_topup(
    payload: VapiTopupPayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    return {
        "status": "success",
        "topup": topup_vapi_credits(
            effective,
            payload.gross_cents,
            actor="clerk_admin",
            payment_reference=payload.payment_reference,
            promo_code=payload.promo_code,
        ),
    }


@router.post("/billing/checkout-session")
def api_billing_checkout_session(
    payload: CheckoutSessionPayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    effective_amount = payload.amount_cents if payload.amount_cents is not None else payload.topup_cents
    effective_type = "topup" if (payload.topup_cents is not None and payload.checkout_type == "subscription") else payload.checkout_type
    session = create_billing_checkout_session(
        effective,
        checkout_type=effective_type,
        plan_tier=payload.plan_tier,
        amount_cents=effective_amount,
        promo_code=payload.promo_code,
        currency=payload.currency,
        success_url=payload.success_url,
        cancel_url=payload.cancel_url,
        apply_immediately=payload.apply_immediately,
        payment_method_id=payload.payment_method_id,
        require_payment_method=payload.require_payment_method,
        actor="workspace_admin",
    )
    invoice = None
    try:
        invoice = create_invoice_record(
            effective,
            plan_tier=payload.plan_tier,
            checkout_type=effective_type,
            payment_method=str(session.get("provider") or "card_checkout"),
            subtotal_cents=session.get("subtotal_cents") or effective_amount,
            discount_cents=int(session.get("discount_cents") or 0),
            currency=payload.currency,
            promo_code=payload.promo_code or "",
            status="paid" if payload.apply_immediately else "pending",
            payment_ref=str(session.get("session_id") or session.get("id") or ""),
        )
    except Exception:
        invoice = None
    return {"status": "success", "session": session, "invoice": invoice}


@router.post("/billing/validate-coupon")
def api_validate_billing_coupon(
    payload: ValidateCouponPayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    quote = validate_billing_coupon(
        effective,
        plan_tier=payload.plan_tier,
        promo_code=payload.promo_code,
        require_payment_method=True,
    )
    return {"status": "success", "coupon": quote}


@router.post("/billing/apply-reference-code")
def api_apply_reference_code(
    payload: ApplyReferenceCodePayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    trial = apply_reference_code_trial(
        effective,
        payload.reference_code,
        actor="workspace_admin",
    )
    return {"status": "success", "trial": trial}


@router.post("/billing/payment-setup")
def api_billing_payment_setup(
    payload: PaymentSetupPayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    saved = save_billing_payment_setup(
        effective,
        payment_provider=payload.payment_provider or payload.paymentProvider or "stripe",
        payment_link_url=payload.payment_link_url or payload.paymentLinkUrl or "",
        clickhouse_enabled=payload.clickhouse_enabled if payload.clickhouse_enabled is not None else bool(payload.clickhouseEnabled),
        clickhouse_dsn_masked=payload.clickhouse_dsn_masked or payload.clickhouseDsnMasked or "",
        webhook_secret_configured=payload.webhook_secret_configured if payload.webhook_secret_configured is not None else bool(payload.webhookSecretConfigured),
        actor="workspace_admin",
    )
    return {"status": "success", "payment_setup": saved, **saved}


@router.get("/billing/features")
def api_billing_features(tenant: PlatformConvenienceTenant, feature: str | None = None):
    if feature:
        return {"status": "success", "access": check_feature_access(tenant, feature)}
    return {"status": "success", "entitlements": get_tenant_feature_entitlements(tenant)}


@router.get("/billing/setup-metadata")
def api_billing_setup_metadata(tenant: PlatformConvenienceTenant):
    return {"status": "success", "metadata": get_billing_setup_metadata(tenant)}


@router.get("/billing/stripe-config")
def api_billing_stripe_config():
    """Return Stripe trial publishable key, configuration status, and 14-day trial plans."""
    return {"status": "success", **get_stripe_trial_config()}


@router.post("/billing/trial/setup-intent")
def api_billing_trial_setup_intent(
    payload: TrialSetupIntentPayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    return create_trial_setup_intent(
        effective,
        full_name=payload.full_name,
        email=payload.email,
        phone=payload.phone,
        company_name=payload.company_name,
        plan_tier=payload.plan_tier,
    )


@router.post("/billing/trial/activate")
def api_billing_trial_activate(
    payload: TrialActivatePayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    return activate_free_trial_subscription(
        effective,
        plan_tier=payload.plan_tier,
        full_name=payload.full_name,
        email=payload.email,
        phone=payload.phone,
        company_name=payload.company_name,
        setup_intent_id=payload.setup_intent_id,
        payment_method_id=payload.payment_method_id,
        customer_id=payload.customer_id,
        card_brand=payload.card_brand,
        card_last4=payload.card_last4,
        card_exp_month=payload.card_exp_month,
        card_exp_year=payload.card_exp_year,
        actor="workspace_admin",
    )


@router.post("/billing/stripe-webhook")
async def api_billing_stripe_webhook(request: Request):
    raw = await request.body()
    sig = request.headers.get("stripe-signature", "")
    return handle_stripe_billing_webhook(raw, sig)


@router.get("/billing/payment-config")
def api_billing_payment_config():
    """Return unified Dodo Payments, Stripe fallback, and 0%-fee Crypto payment readiness."""
    return {"status": "success", **get_unified_payment_config()}


@router.post("/billing/dodo/checkout")
def api_billing_dodo_checkout(
    payload: DodoCheckoutPayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    return create_dodo_checkout_session(
        effective,
        plan_tier=payload.plan_tier,
        full_name=payload.full_name,
        email=payload.email,
        phone=payload.phone,
        company_name=payload.company_name,
        return_url=payload.return_url,
    )


@router.post("/billing/dodo-webhook")
async def api_billing_dodo_webhook(request: Request):
    raw = await request.body()
    return handle_dodo_payments_webhook(
        raw,
        webhook_id=request.headers.get("webhook-id", ""),
        webhook_timestamp=request.headers.get("webhook-timestamp", ""),
        webhook_signature=request.headers.get("webhook-signature", ""),
    )


@router.post("/billing/crypto/order")
def api_billing_crypto_order(
    payload: CryptoOrderPayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    return create_crypto_payment_order(
        effective,
        plan_tier=payload.plan_tier,
        rail=payload.rail,
        network=payload.network,
        token_symbol=payload.token_symbol,
        payer_email=payload.payer_email,
        payer_wallet=payload.payer_wallet,
    )


@router.post("/billing/crypto/verify")
def api_billing_crypto_verify(
    payload: CryptoVerifyPayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    return verify_crypto_payment_submission(
        effective,
        order_id=payload.order_id,
        tx_hash=payload.tx_hash,
        rail=payload.rail,
        network=payload.network,
        payer_wallet=payload.payer_wallet,
        actor="workspace_admin",
    )


@router.post("/billing/crypto/confirm")
def api_billing_crypto_confirm(
    payload: CryptoConfirmPayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    confirmed = confirm_crypto_payment_order(
        effective,
        order_id=payload.order_id,
        actor="workspace_owner",
    )
    try:
        order = confirmed.get("order") if isinstance(confirmed, dict) else {}
        inv = create_invoice_record(
            effective,
            plan_tier=str((order or {}).get("plan_tier") or "standard"),
            checkout_type="subscription",
            payment_method=f"crypto_{(order or {}).get('rail') or 'usdc'}",
            subtotal_cents=int((order or {}).get("amount_cents") or 0) or None,
            currency="USD",
            status="paid",
            payment_ref=str((order or {}).get("tx_hash") or payload.order_id),
        )
        if isinstance(confirmed, dict):
            confirmed["invoice"] = inv
    except Exception:
        pass
    return confirmed


# --- US ACH Receiving & Automatic Invoices ---


class AchConfigPayload(BaseModel):
    account_holder_name: str = Field(min_length=2, max_length=160)
    bank_name: str = Field(min_length=2, max_length=160)
    routing_number: str = Field(min_length=9, max_length=16)
    account_number: str = Field(default="", max_length=32)
    account_type: str = Field(default="checking", max_length=24)
    swift_bic: str = Field(default="", max_length=24)
    memo_prefix: str = Field(default="OV-INV", max_length=24)
    billing_email: str = Field(default="billing@omnivoice.chat", max_length=160)
    company_name: str = Field(default="OmniVoice AI", max_length=160)
    auto_invoice_enabled: bool = True
    tenant_id: str | None = Field(default=None, max_length=64)


class AchCheckoutPayload(BaseModel):
    plan_tier: str = Field(default="standard", max_length=32)
    checkout_type: str = Field(default="subscription", max_length=32)
    amount_cents: int | None = Field(default=None, ge=100, le=5000000)
    promo_code: str = Field(default="", max_length=64)
    customer_name: str = Field(default="", max_length=160)
    customer_email: str = Field(default="", max_length=160)
    description: str = Field(default="", max_length=240)
    tenant_id: str | None = Field(default=None, max_length=64)


class MarkInvoicePaidPayload(BaseModel):
    payment_ref: str = Field(default="", max_length=128)
    tenant_id: str | None = Field(default=None, max_length=64)


@router.get("/billing/ach-config")
def api_get_billing_ach_config(
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(tenant, None, authorization, x_workspace_id, x_tenant_id, tenant_id)
    return {"status": "success", "ach_config": get_ach_receiving_config(effective)}


@router.post("/billing/ach-config")
def api_save_billing_ach_config(
    payload: AchConfigPayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    saved = save_ach_receiving_config(
        effective,
        account_holder_name=payload.account_holder_name,
        bank_name=payload.bank_name,
        routing_number=payload.routing_number,
        account_number=payload.account_number,
        account_type=payload.account_type,
        swift_bic=payload.swift_bic,
        memo_prefix=payload.memo_prefix,
        billing_email=payload.billing_email,
        company_name=payload.company_name,
        auto_invoice_enabled=payload.auto_invoice_enabled,
    )
    return {"status": "success", "ach_config": saved}


@router.post("/billing/ach/checkout")
def api_billing_ach_checkout(
    payload: AchCheckoutPayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    """Create a US ACH payment invoice with automatic bank transfer instructions and coupon support."""
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    discount_cents = 0
    promo_code = (payload.promo_code or "").strip().upper()
    if promo_code:
        try:
            quote = validate_billing_coupon(
                effective,
                plan_tier=payload.plan_tier,
                promo_code=promo_code,
                require_payment_method=False,
            )
            if quote.get("valid"):
                discount_cents = int(quote.get("discount_cents") or 0)
        except Exception:
            discount_cents = 0

    invoice = create_invoice_record(
        effective,
        plan_tier=payload.plan_tier,
        checkout_type=payload.checkout_type,
        payment_method="us_ach",
        subtotal_cents=payload.amount_cents,
        discount_cents=discount_cents,
        currency="USD",
        promo_code=promo_code,
        customer_name=payload.customer_name,
        customer_email=payload.customer_email,
        status="pending_ach",
        description=payload.description,
    )
    ach_config = get_ach_receiving_config(effective)
    return {"status": "success", "invoice": invoice, "ach_config": ach_config}


@router.get("/billing/invoices")
def api_list_billing_invoices(
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
):
    effective = _effective_platform_tenant(tenant, None, authorization, x_workspace_id, x_tenant_id, tenant_id)
    return {
        "status": "success",
        "invoices": list_tenant_invoices(effective, limit=limit),
        "ach_config": get_ach_receiving_config(effective),
    }


@router.post("/billing/invoices/{invoice_id}/mark-paid")
def api_mark_billing_invoice_paid(
    invoice_id: str,
    payload: MarkInvoicePaidPayload,
    tenant: PlatformConvenienceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_platform_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    invoice = mark_invoice_paid(effective, invoice_id, payment_ref=payload.payment_ref)
    if invoice.get("checkout_type") == "subscription" and invoice.get("plan_tier") in {
        "standard",
        "advanced",
        "premium",
    }:
        try:
            update_tenant_entitlement(
                effective,
                plan_tier=invoice["plan_tier"],
                actor="ach_invoice_settlement",
            )
        except Exception:
            pass
    return {"status": "success", "invoice": invoice}


@router.get("/billing/invoices/{invoice_id}/html", response_class=HTMLResponse)
def api_render_billing_invoice_html(invoice_id: str):
    """Render a print-to-PDF ready HTML invoice with US ACH bank instructions."""
    return HTMLResponse(render_invoice_html(invoice_id))


@router.post("/team/invite")
def api_invite_staff(payload: StaffInvitePayload, tenant: CareTenant):
    return {"status": "success", "membership": invite_staff_member(tenant, payload.email, payload.role, actor="clerk_admin")}


@router.post("/team/{membership_id}/revoke")
def api_revoke_staff(membership_id: str, tenant: CareTenant):
    return {"status": "success", "membership": revoke_staff_member(tenant, membership_id, actor="clerk_admin")}


@router.get("/team/audit")
def api_team_audit(tenant: CareTenant, limit: Annotated[int, Query(ge=1, le=200)] = 50):
    return {"status": "success", "events": list_audit_events(tenant, limit=limit)}


@router.post("/flags")
def api_set_flag(payload: RolloutFlagPayload, tenant: CareTenant):
    return {"status": "success", "flag": set_rollout_flag(tenant, payload.flag_key, payload.enabled, actor="clerk_admin")}


@router.get("/master-checklist")
def api_master_checklist(tenant: CareTenant):
    return {"status": "success", "tenant_id": tenant, "register": master_prompt_execution_register()}
