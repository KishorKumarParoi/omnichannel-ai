"""Authenticated FastAPI routes for the Enterprise Suite (/api/enterprise)."""

from __future__ import annotations

import os
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field

from backend.enterprise_suite import (
    check_appointments_sheets,
    create_customer_payment_link,
    generate_automated_audit_report,
    get_ai_context_feed,
    get_brand_voice_config,
    get_call_minute_summary,
    get_enterprise_insights,
    get_erp_profit_and_cost_summary,
    get_payment_receiving_summary,
    get_vapi_squad_status,
    list_audit_reports,
    list_customer_payment_links,
    list_inventory_items,
    list_staff_commissions,
    mark_payment_link_paid,
    record_call_minute_usage,
    record_ledger_entry,
    record_staff_commission,
    restock_inventory_item,
    sync_sheets_check,
    upsert_brand_voice_config,
    upsert_inventory_item,
)
from backend.routers.auth import is_internal_session_authorization, resolve_authenticated_workspace_tenant
from backend.routers.customer_care import CareTenant

router = APIRouter(prefix="/api/enterprise", tags=["Enterprise Suite"])


def resolve_enterprise_tenant(
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
) -> str:
    """Resolve tenant via logged-in session token or Clerk JWT, else X-Workspace-ID / tenant_id."""
    return resolve_authenticated_workspace_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
        default_tenant="default",
        strict_bearer_without_issuer=True,
    )


EnterpriseTenant = Annotated[str, Depends(resolve_enterprise_tenant)]


def _effective_body_tenant(
    resolved_tenant: str,
    body_tenant_id: str | None,
    authorization: str | None,
    x_workspace_id: str | None,
    x_tenant_id: str | None,
    query_tenant_id: str | None,
) -> str:
    """Prefer Clerk-verified tenant, then explicit header/query, then JSON body tenant_id."""
    if authorization and os.getenv("OMNI_CLERK_ISSUER") and not is_internal_session_authorization(authorization):
        return resolved_tenant
    explicit = (x_workspace_id or x_tenant_id or query_tenant_id or "").strip()
    if explicit:
        return explicit
    if body_tenant_id and body_tenant_id.strip():
        return body_tenant_id.strip()
    return resolved_tenant


# --- Schemas ---


class PaymentLinkCreatePayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    customer_name: str | None = Field(default=None, max_length=160)
    customerName: str | None = Field(default=None, max_length=160)
    service_name: str | None = Field(default=None, max_length=160)
    title: str | None = Field(default=None, max_length=160)
    amount_cents: int | None = Field(default=None, gt=0)
    amountCents: int | None = Field(default=None, gt=0)
    customer_email: str | None = Field(default=None, max_length=200)
    customerEmail: str | None = Field(default=None, max_length=200)
    customer_phone: str = Field(default="", max_length=64)
    appointment_id: str | None = Field(default=None, max_length=64)
    currency: str = Field(default="USD", max_length=8)
    notes: str = Field(default="", max_length=500)


class PaymentReconcilePayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    invoice_id: str | None = Field(default=None, max_length=128)
    payment_id: str | None = Field(default=None, max_length=128)
    provider_ref: str | None = Field(default=None, max_length=128)
    payment_method: str = Field(default="card", max_length=32)


class PaymentLinkMarkPaidPayload(BaseModel):
    provider_ref: str | None = Field(default=None, max_length=128)
    payment_method: str = Field(default="card", max_length=32)


class SheetsSyncPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    workbook_path: str | None = Field(default=None, max_length=260)
    dry_run: bool = True


class ErpRestockPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    item_id: str = Field(min_length=1, max_length=128)
    add_qty: int = Field(default=10, gt=0, le=10000)


class BrandContextUpdatePayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    voiceName: str | None = Field(default=None, max_length=160)
    voice_name: str | None = Field(default=None, max_length=160)
    brand_name: str | None = Field(default=None, max_length=160)
    tone: str = Field(default="Warm Luxury", max_length=200)
    greetingStyle: str | None = Field(default=None, max_length=300)
    signature_greeting: str | None = Field(default=None, max_length=300)
    persona_prompt: str | None = Field(default=None, max_length=4000)
    forbiddenPhrases: str | list[str] | None = Field(default=None)
    forbidden_phrases: list[str] | None = Field(default=None)
    structuredContextJson: str | None = Field(default=None, max_length=20000)
    structured_context_json: str | None = Field(default=None, max_length=20000)
    escalation_style: str = Field(default="empathetic_owner_handoff", max_length=64)
    target_agents: list[str] | None = Field(default=None)


class InventoryUpsertPayload(BaseModel):
    sku: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=160)
    category: str = Field(default="salon_supplies", max_length=64)
    quantity_on_hand: int = Field(ge=0)
    reorder_threshold: int = Field(default=5, ge=0)
    unit_cost_cents: int = Field(default=0, ge=0)
    supplier: str = Field(default="", max_length=160)


class StaffCommissionPayload(BaseModel):
    staff_name: str = Field(min_length=1, max_length=120)
    service_name: str = Field(min_length=1, max_length=160)
    gross_amount_cents: int = Field(ge=0)
    commission_rate: float = Field(default=0.45, ge=0.0, le=1.0)
    tips_cents: int = Field(default=0, ge=0)
    appointment_id: str | None = Field(default=None, max_length=64)


class LedgerEntryPayload(BaseModel):
    entry_type: str = Field(min_length=1, max_length=16)
    category: str = Field(default="operations", max_length=64)
    description: str = Field(min_length=1, max_length=300)
    amount_cents: int = Field(ge=0)
    reference_id: str | None = Field(default=None, max_length=64)


class BrandVoicePayload(BaseModel):
    brand_name: str = Field(min_length=1, max_length=160)
    tone: str = Field(min_length=1, max_length=200)
    persona_prompt: str = Field(min_length=1, max_length=4000)
    forbidden_phrases: list[str] = Field(default_factory=list)
    signature_greeting: str = Field(default="", max_length=300)
    escalation_style: str = Field(default="empathetic_owner_handoff", max_length=64)
    target_agents: list[str] = Field(default_factory=lambda: ["claude", "codex", "antigravity"])


class CallMinuteRecordPayload(BaseModel):
    call_id: str = Field(min_length=1, max_length=128)
    assistant_role: str = Field(default="receptionist-inbound", max_length=64)
    duration_seconds: int = Field(ge=0)
    cost_cents: int | None = Field(default=None, ge=0)
    outcome: str = Field(default="completed", max_length=64)


class AuditReportGeneratePayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=64)
    period_days: int = Field(default=30, ge=1, le=365)
    report_type: str = Field(default="monthly", max_length=32)


# --- 1. Payment Receiving ---


@router.post("/payments/links")
def api_create_payment_link(
    payload: PaymentLinkCreatePayload,
    tenant: EnterpriseTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective_tenant = _effective_body_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    service_name = (payload.service_name or payload.title or "").strip()
    customer_email = (payload.customer_email or payload.customerEmail or "").strip()
    customer_name = (
        payload.customer_name
        or payload.customerName
        or (customer_email.split("@")[0].replace(".", " ").title() if "@" in customer_email else "")
        or service_name
    ).strip()
    amount_cents = payload.amount_cents if payload.amount_cents is not None else payload.amountCents
    if not service_name or not customer_name or amount_cents is None or amount_cents <= 0:
        raise HTTPException(422, "Provide service_name/title, customer_name/customerEmail, and positive amount_cents/amountCents")

    return {
        "status": "success",
        "payment_link": create_customer_payment_link(
            effective_tenant,
            customer_name=customer_name,
            service_name=service_name,
            amount_cents=amount_cents,
            customer_email=customer_email,
            customer_phone=payload.customer_phone,
            appointment_id=payload.appointment_id,
            currency=payload.currency,
            notes=payload.notes,
        ),
    }


@router.get("/payments/links")
def api_list_payment_links(
    tenant: EnterpriseTenant,
    status: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
):
    return {
        "status": "success",
        "payment_links": list_customer_payment_links(tenant, status=status, limit=limit),
    }


@router.post("/payments/reconcile")
def api_reconcile_payment_invoice(
    payload: PaymentReconcilePayload,
    tenant: EnterpriseTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective_tenant = _effective_body_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    target_id = (payload.invoice_id or payload.payment_id or "").strip()
    if not target_id:
        raise HTTPException(422, "invoice_id is required")
    updated = mark_payment_link_paid(
        effective_tenant,
        target_id,
        provider_ref=payload.provider_ref,
        payment_method=payload.payment_method,
    )
    return {
        "status": "success",
        "reconciled": True,
        "invoice_id": target_id,
        "payment_link": updated,
    }


@router.post("/payments/links/{payment_id}/mark-paid")
def api_mark_payment_paid(payment_id: str, payload: PaymentLinkMarkPaidPayload, tenant: CareTenant):
    return {
        "status": "success",
        "payment_link": mark_payment_link_paid(
            tenant,
            payment_id,
            provider_ref=payload.provider_ref,
            payment_method=payload.payment_method,
        ),
    }


@router.get("/payments/summary")
def api_payment_summary(tenant: CareTenant):
    return {"status": "success", "summary": get_payment_receiving_summary(tenant)}


# --- 2. Sheets Checking & Sync ---


@router.get("/sheets/check")
def api_check_sheets(
    tenant: CareTenant,
    workbook_path: str | None = Query(default=None),
    include_google_sheets: bool = Query(default=True),
):
    return {
        "status": "success",
        "check": check_appointments_sheets(
            tenant,
            workbook_path=workbook_path,
            include_google_sheets=include_google_sheets,
        ),
    }


@router.post("/sheets/sync")
def api_sync_sheets(
    payload: SheetsSyncPayload,
    tenant: EnterpriseTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective_tenant = _effective_body_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    return {
        "status": "success",
        "sync": sync_sheets_check(
            effective_tenant,
            workbook_path=payload.workbook_path,
            dry_run=payload.dry_run,
        ),
    }


# --- 3. ERP & Salon Operations ---


@router.get("/erp/inventory")
def api_list_inventory(tenant: CareTenant):
    return {"status": "success", "items": list_inventory_items(tenant)}


@router.post("/erp/inventory")
def api_upsert_inventory(payload: InventoryUpsertPayload, tenant: CareTenant):
    return {
        "status": "success",
        "item": upsert_inventory_item(
            tenant,
            sku=payload.sku,
            name=payload.name,
            category=payload.category,
            quantity_on_hand=payload.quantity_on_hand,
            reorder_threshold=payload.reorder_threshold,
            unit_cost_cents=payload.unit_cost_cents,
            supplier=payload.supplier,
        ),
    }


@router.get("/erp/commissions")
def api_list_commissions(tenant: CareTenant, limit: int = Query(default=100, ge=1, le=500)):
    return {"status": "success", "commissions": list_staff_commissions(tenant, limit=limit)}


@router.post("/erp/commissions")
def api_record_commission(payload: StaffCommissionPayload, tenant: CareTenant):
    return {
        "status": "success",
        "commission": record_staff_commission(
            tenant,
            staff_name=payload.staff_name,
            service_name=payload.service_name,
            gross_amount_cents=payload.gross_amount_cents,
            commission_rate=payload.commission_rate,
            tips_cents=payload.tips_cents,
            appointment_id=payload.appointment_id,
        ),
    }


@router.post("/erp/ledger")
def api_record_ledger_entry(payload: LedgerEntryPayload, tenant: CareTenant):
    return {
        "status": "success",
        "entry": record_ledger_entry(
            tenant,
            entry_type=payload.entry_type,
            category=payload.category,
            description=payload.description,
            amount_cents=payload.amount_cents,
            reference_id=payload.reference_id,
        ),
    }


@router.post("/erp/restock")
def api_restock_inventory(
    payload: ErpRestockPayload,
    tenant: EnterpriseTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective_tenant = _effective_body_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    item = restock_inventory_item(effective_tenant, payload.item_id, payload.add_qty)
    return {
        "status": "success",
        "item_id": item["id"],
        "added": payload.add_qty,
        "item": item,
    }


@router.get("/erp/summary")
def api_erp_summary(tenant: CareTenant):
    return {"status": "success", "summary": get_erp_profit_and_cost_summary(tenant)}


# --- 4. Custom Brand Voices & AI Context Feed ---


@router.get("/brand-voice")
def api_get_brand_voice(tenant: CareTenant):
    return {"status": "success", "brand_voice": get_brand_voice_config(tenant)}


@router.put("/brand-voice")
def api_upsert_brand_voice(payload: BrandVoicePayload, tenant: CareTenant):
    return {
        "status": "success",
        "brand_voice": upsert_brand_voice_config(
            tenant,
            brand_name=payload.brand_name,
            tone=payload.tone,
            persona_prompt=payload.persona_prompt,
            forbidden_phrases=payload.forbidden_phrases,
            signature_greeting=payload.signature_greeting,
            escalation_style=payload.escalation_style,
            target_agents=payload.target_agents,
        ),
    }


@router.get("/ai-context-feed")
def api_get_ai_context_feed(tenant: CareTenant):
    return {"status": "success", "feed": get_ai_context_feed(tenant)}


# --- 5. Vapi Call Squad & Call-Minute Tracking ---


@router.get("/vapi/squad")
def api_vapi_squad_status(tenant: CareTenant):
    return {"status": "success", "squad": get_vapi_squad_status(tenant)}


@router.get("/vapi/call-minutes")
def api_call_minutes(tenant: CareTenant, period_days: int = Query(default=30, ge=1, le=365)):
    return {"status": "success", "usage": get_call_minute_summary(tenant, period_days=period_days)}


@router.post("/vapi/call-minutes")
def api_record_call_minutes(payload: CallMinuteRecordPayload, tenant: CareTenant):
    return {
        "status": "success",
        "record": record_call_minute_usage(
            tenant,
            call_id=payload.call_id,
            assistant_role=payload.assistant_role,
            duration_seconds=payload.duration_seconds,
            cost_cents=payload.cost_cents,
            outcome=payload.outcome,
        ),
    }


@router.post("/audit-reports/generate")
def api_generate_audit_report(payload: AuditReportGeneratePayload, tenant: CareTenant):
    return {
        "status": "success",
        "report": generate_automated_audit_report(
            tenant,
            period_days=payload.period_days,
            report_type=payload.report_type,
        ),
    }


@router.get("/audit-reports")
def api_list_audit_reports(tenant: CareTenant, limit: int = Query(default=20, ge=1, le=100)):
    return {"status": "success", "reports": list_audit_reports(tenant, limit=limit)}


# --- Convenience & White-Label Workspace Routes for Frontend EnterpriseSuiteView ---
@router.get("/payments")
def api_enterprise_payments_alias(tenant: EnterpriseTenant):
    summary = get_payment_receiving_summary(tenant)
    return {
        **summary,
        "links": list_customer_payment_links(tenant),
        "insights": {
            "mrr_cents": summary["mrr_cents"],
            "collection_rate_pct": summary["collection_rate_pct"],
            "overdue_invoices_count": summary["overdue_invoices_count"],
            "top_services": summary["top_services"],
        },
    }


@router.get("/sheets/audit")
def api_enterprise_sheets_audit_alias(tenant: EnterpriseTenant):
    return check_appointments_sheets(tenant)


@router.get("/erp")
@router.get("/erp/overview")
def api_enterprise_erp_alias(tenant: EnterpriseTenant):
    erp = get_erp_profit_and_cost_summary(tenant)
    return {
        **erp,
        "inventory": list_inventory_items(tenant),
        "commissions": list_staff_commissions(tenant),
    }


@router.get("/brand-context")
def api_enterprise_brand_context_alias(tenant: EnterpriseTenant):
    return {
        "brand_voice": get_brand_voice_config(tenant),
        "ai_context": get_ai_context_feed(tenant),
    }


@router.post("/brand-context")
def api_enterprise_brand_context_update(
    payload: BrandContextUpdatePayload,
    tenant: EnterpriseTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective_tenant = _effective_body_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    brand_name = (payload.brand_name or payload.voiceName or payload.voice_name or "OmniVoice Studio").strip()
    greeting = (payload.signature_greeting or payload.greetingStyle or "").strip()
    persona = (payload.persona_prompt or f"{brand_name} ({payload.tone})").strip()
    raw_forbidden = payload.forbidden_phrases if payload.forbidden_phrases is not None else payload.forbiddenPhrases
    if isinstance(raw_forbidden, str):
        forbidden_list = [p.strip() for p in raw_forbidden.split(",") if p.strip()]
    elif isinstance(raw_forbidden, list):
        forbidden_list = [str(p).strip() for p in raw_forbidden if str(p).strip()]
    else:
        forbidden_list = []
    structured_ctx = (payload.structured_context_json or payload.structuredContextJson or "{}").strip()
    updated = upsert_brand_voice_config(
        effective_tenant,
        brand_name=brand_name,
        tone=payload.tone,
        persona_prompt=persona,
        forbidden_phrases=forbidden_list,
        signature_greeting=greeting,
        escalation_style=payload.escalation_style,
        target_agents=payload.target_agents,
        structured_context_json=structured_ctx,
    )
    return {
        "status": "success",
        "brand_voice": updated,
        "ai_context": get_ai_context_feed(effective_tenant),
    }


@router.get("/vapi-squad")
@router.get("/voice-squad")
def api_enterprise_vapi_squad_alias(tenant: EnterpriseTenant):
    reports = list_audit_reports(tenant)
    return {
        "squad": get_vapi_squad_status(tenant),
        "minutes": get_call_minute_summary(tenant),
        "reports": reports,
        "latest_audit_report": reports[0] if reports else None,
    }


@router.post("/vapi-squad/audit-report")
@router.post("/voice-squad/audit-report")
def api_enterprise_squad_audit_report(
    payload: AuditReportGeneratePayload | None = None,
    tenant: EnterpriseTenant = "default",
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    body_tid = payload.tenant_id if payload else None
    effective_tenant = _effective_body_tenant(
        tenant, body_tid, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    period_days = payload.period_days if payload else 30
    report_type = payload.report_type if payload else "monthly"
    report = generate_automated_audit_report(
        effective_tenant,
        period_days=period_days,
        report_type=report_type,
    )
    return {"status": "success", "report": report}


@router.get("/insights")
def api_enterprise_insights(tenant: EnterpriseTenant):
    return {"status": "success", **get_enterprise_insights(tenant)}
