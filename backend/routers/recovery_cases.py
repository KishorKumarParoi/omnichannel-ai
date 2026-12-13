"""Customer recovery cases, private personalized video links, and atomic coupon redemption router."""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Header, HTTPException, Query, Response, UploadFile
from pydantic import AwareDatetime, BaseModel, Field, TypeAdapter, ValidationError

from backend.coupon_redemption_store import (
    RedemptionSpec,
    customer_exists_for_tenant,
    customer_has_prior_activity,
    normalize_customer_key,
    redeem_coupon_atomic,
)
from backend.recovery_video_store import (
    _max_video_bytes,
    create_signed_video_link,
    get_recovery_case,
    list_enriched_call_reports,
    list_recovery_cases,
    open_recovery_case,
    override_case_classification,
    override_report_classification,
    revoke_recovery_video,
    send_or_queue_recovery_video,
    set_case_takeover,
    upload_recovery_video,
    verify_and_load_video_stream,
)
from backend.routers import coupon_quotes
from backend.routers.customer_care import require_care_tenant

router = APIRouter(tags=["Customer care"])

CareTenant = Annotated[str, Depends(require_care_tenant)]

SUPPORTED_CURRENCIES = {"USD", "CAD", "EUR", "GBP", "AUD", "BDT"}


# --- Schemas for Atomic Coupon Redemption (Issue #40) ---


class RedeemCouponRule(BaseModel):
    discount_bps: Annotated[int, Field(strict=True, ge=1, le=10_000)]
    expires_at: AwareDatetime
    service_ids: set[str] = Field(min_length=1)
    minimum_cents: Annotated[int, Field(strict=True, ge=0)] = 0
    max_discount_cents: Annotated[int | None, Field(strict=True, ge=1)] = None
    max_uses: Annotated[int | None, Field(strict=True, ge=1)] = None
    max_uses_per_customer: Annotated[int, Field(strict=True, ge=1)] = 1
    eligible_customer_ids: set[str] | None = None
    require_existing_customer: bool = False
    first_time_only: bool = False
    stackable: bool = False


class RedeemTenantCoupons(BaseModel):
    currency: Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
    codes: dict[str, RedeemCouponRule]
    max_discount_bps: Annotated[int, Field(strict=True, ge=1, le=10_000)] = 10_000
    max_discount_cents: Annotated[int | None, Field(strict=True, ge=1)] = None
    allow_stacking: bool = False


class CouponRedeemRequest(BaseModel):
    tenant_id: Annotated[str, Field(min_length=1, max_length=64)]
    service_id: Annotated[str, Field(min_length=1, max_length=128)]
    coupon_code: Annotated[str, Field(min_length=1, max_length=40)]
    customer_id: Annotated[str, Field(min_length=1, max_length=128)]
    idempotency_key: Annotated[str | None, Field(min_length=1, max_length=128)] = None
    booking_id: Annotated[str | None, Field(min_length=1, max_length=128)] = None
    applied_coupon_codes: list[Annotated[str, Field(min_length=1, max_length=40)]] = Field(
        default_factory=list, max_length=10
    )


_redeem_coupons_adapter = TypeAdapter(dict[str, RedeemTenantCoupons])


# --- Schemas for Recovery Cases & Video (Issue #39) ---


class OpenRecoveryCaseRequest(BaseModel):
    call_id: Annotated[str, Field(min_length=1, max_length=128)]
    classification_override: Literal["dissatisfied", "needs_review", "resolved", "false_positive"] | None = None
    dissatisfaction_origin_override: Literal["explicit", "ai_inference"] | None = None
    override_reason: Annotated[str, Field(max_length=500)] = ""
    actor: Annotated[str, Field(min_length=1, max_length=128)] = "owner"


class ClassificationOverrideRequest(BaseModel):
    classification: Literal["dissatisfied", "needs_review", "resolved", "false_positive"]
    dissatisfaction_origin: Literal["explicit", "ai_inference"] | None = None
    reason: Annotated[str, Field(max_length=500)] = ""
    actor: Annotated[str, Field(min_length=1, max_length=128)] = "staff"


class StaffTakeoverRequest(BaseModel):
    active: bool = True
    owner_name: Annotated[str, Field(max_length=128)] = "Owner Desk"
    notes: Annotated[str, Field(max_length=1000)] = ""


class SignedLinkRequest(BaseModel):
    expires_in_seconds: Annotated[int, Field(strict=True, ge=60, le=2_592_000)] = 3600


class SendRecoveryVideoRequest(BaseModel):
    recipient_email: Annotated[str | None, Field(min_length=3, max_length=254)] = None
    message_note: Annotated[str, Field(max_length=2000)] = "We recorded a short personal follow-up for you."
    expires_in_seconds: Annotated[int, Field(strict=True, ge=60, le=2_592_000)] = 72 * 3600
    mode: Literal["queue", "send"] = "send"
    resend: bool = False


# --- Issue #40: Atomic Coupon Redemption Endpoint ---


@router.post("/api/discounts/redeem")
def redeem_coupon(
    request: CouponRedeemRequest,
    response: Response,
    authorization: Annotated[str | None, Header()] = None,
    idempotency_key_header: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
):
    response.headers["Cache-Control"] = "private, no-store"

    require_auth = os.getenv("OMNI_COUPON_REDEEM_REQUIRE_AUTH", "").strip().lower() in {"1", "true", "yes"}
    if require_auth or authorization:
        authenticated_tenant = require_care_tenant(authorization)
        if authenticated_tenant != request.tenant_id:
            raise HTTPException(403, "Authenticated workspace does not match target tenant_id")

    body_key = request.idempotency_key.strip() if request.idempotency_key else None
    header_key = idempotency_key_header.strip() if idempotency_key_header else None
    if body_key and header_key and body_key != header_key:
        raise HTTPException(422, "Conflicting Idempotency-Key header and body idempotency_key")
    effective_idempotency_key = body_key or header_key
    if not effective_idempotency_key or len(effective_idempotency_key) > 128:
        raise HTTPException(422, "idempotency_key is required for coupon redemption")

    try:
        tenants = _redeem_coupons_adapter.validate_json(os.getenv("OMNI_COUPON_QUOTE_RULES", "{}"))
    except ValidationError:
        raise HTTPException(503, "Coupon redemptions are temporarily unavailable") from None

    tenant = tenants.get(request.tenant_id)
    normalized_code = request.coupon_code.strip().upper()
    coupon = tenant.codes.get(normalized_code) if tenant else None
    if not coupon or request.service_id not in coupon.service_ids or coupon.expires_at <= datetime.now(timezone.utc):
        raise HTTPException(404, "Coupon is unavailable for this service")

    if coupon.discount_bps > tenant.max_discount_bps:
        raise HTTPException(422, "Coupon exceeds tenant discount policy limit")

    if coupon.eligible_customer_ids is not None:
        eligible_keys = {normalize_customer_key(cid) for cid in coupon.eligible_customer_ids}
        if normalize_customer_key(request.customer_id) not in eligible_keys:
            raise HTTPException(403, "Customer is not eligible for this coupon")

    if coupon.require_existing_customer and not customer_exists_for_tenant(request.tenant_id, request.customer_id):
        raise HTTPException(403, "Coupon is restricted to existing customers")

    if coupon.first_time_only and customer_has_prior_activity(request.tenant_id, request.customer_id):
        raise HTTPException(403, "Coupon is restricted to first-time customers")

    normalized_applied = [code.strip().upper() for code in request.applied_coupon_codes if code.strip()]
    if normalized_code in normalized_applied:
        raise HTTPException(409, "Coupon is already applied")
    if normalized_applied:
        if not tenant.allow_stacking or not coupon.stackable:
            raise HTTPException(409, "Coupon cannot be stacked with other discounts")
        for other_code in normalized_applied:
            other_rule = tenant.codes.get(other_code)
            if not other_rule or not other_rule.stackable:
                raise HTTPException(409, "Coupon cannot be stacked with other discounts")

    service = next(
        (row for row in coupon_quotes.get_tenant_services(request.tenant_id) if row["id"] == request.service_id),
        None,
    )
    if not service or type(service["price"]) is not int or service["price"] < 0:
        raise HTTPException(404, "Coupon is unavailable for this service")
    if tenant.currency not in SUPPORTED_CURRENCIES:
        raise HTTPException(503, "Coupon redemptions are temporarily unavailable")
    subtotal = service["price"] * 100
    if subtotal < coupon.minimum_cents:
        raise HTTPException(404, "Coupon is unavailable for this service")

    discount = (subtotal * coupon.discount_bps + 5_000) // 10_000
    if coupon.max_discount_cents is not None:
        discount = min(discount, coupon.max_discount_cents)
    if tenant.max_discount_cents is not None:
        discount = min(discount, tenant.max_discount_cents)
    discount = min(discount, subtotal)

    spec = RedemptionSpec(
        tenant_id=request.tenant_id,
        coupon_code=normalized_code,
        service_id=request.service_id,
        customer_id=request.customer_id.strip(),
        customer_key=normalize_customer_key(request.customer_id),
        idempotency_key=effective_idempotency_key,
        booking_id=request.booking_id.strip() if request.booking_id else None,
        applied_coupon_codes=tuple(normalized_applied),
        currency=tenant.currency,
        subtotal_cents=subtotal,
        discount_cents=discount,
        total_cents=subtotal - discount,
        max_uses=coupon.max_uses,
        max_uses_per_customer=coupon.max_uses_per_customer,
        stackable=coupon.stackable,
        tenant_allows_stacking=tenant.allow_stacking,
    )
    return redeem_coupon_atomic(spec)


# --- Issue #39: Recovery Cases & Private Video Endpoints ---


@router.get("/api/recovery/call-reports")
def recovery_call_reports(
    tenant: CareTenant,
    response: Response,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
):
    response.headers["Cache-Control"] = "private, no-store"
    return {
        "status": "success",
        "reports": list_enriched_call_reports(tenant_id=tenant, limit=limit),
    }


@router.post("/api/recovery/reports/{call_id}/classification")
def update_report_classification(
    call_id: str,
    request: ClassificationOverrideRequest,
    tenant: CareTenant,
    response: Response,
):
    response.headers["Cache-Control"] = "private, no-store"
    result = override_report_classification(
        tenant_id=tenant,
        call_id=call_id,
        classification=request.classification,
        dissatisfaction_origin=request.dissatisfaction_origin,
        reason=request.reason,
        actor=request.actor,
    )
    return {"status": "success", "classification": result}


@router.post("/api/recovery/cases")
def create_recovery_case_endpoint(
    request: OpenRecoveryCaseRequest,
    tenant: CareTenant,
    response: Response,
):
    response.headers["Cache-Control"] = "private, no-store"
    case = open_recovery_case(
        tenant_id=tenant,
        call_id=request.call_id,
        classification_override=request.classification_override,
        dissatisfaction_origin_override=request.dissatisfaction_origin_override,
        override_reason=request.override_reason,
        actor=request.actor,
    )
    return {"status": "success", "case": case}


@router.get("/api/recovery/cases")
def list_recovery_cases_endpoint(
    tenant: CareTenant,
    response: Response,
    delivery_state: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
):
    response.headers["Cache-Control"] = "private, no-store"
    cases = list_recovery_cases(tenant_id=tenant, delivery_state=delivery_state, limit=limit)
    return {"status": "success", "cases": cases}


@router.get("/api/recovery/cases/{case_id}")
def get_recovery_case_endpoint(case_id: str, tenant: CareTenant, response: Response):
    response.headers["Cache-Control"] = "private, no-store"
    return {"status": "success", "case": get_recovery_case(tenant_id=tenant, case_id=case_id)}


@router.post("/api/recovery/cases/{case_id}/classification")
def override_case_classification_endpoint(
    case_id: str,
    request: ClassificationOverrideRequest,
    tenant: CareTenant,
    response: Response,
):
    response.headers["Cache-Control"] = "private, no-store"
    case = override_case_classification(
        tenant_id=tenant,
        case_id=case_id,
        classification=request.classification,
        dissatisfaction_origin=request.dissatisfaction_origin,
        reason=request.reason,
        actor=request.actor,
    )
    return {"status": "success", "case": case}


@router.post("/api/recovery/cases/{case_id}/takeover")
def takeover_case_endpoint(
    case_id: str,
    request: StaffTakeoverRequest,
    tenant: CareTenant,
    response: Response,
):
    response.headers["Cache-Control"] = "private, no-store"
    case = set_case_takeover(
        tenant_id=tenant,
        case_id=case_id,
        active=request.active,
        owner_name=request.owner_name,
        notes=request.notes,
    )
    return {"status": "success", "case": case}


@router.post("/api/recovery/cases/{case_id}/video")
async def upload_case_video_endpoint(
    case_id: str,
    tenant: CareTenant,
    response: Response,
    file: Annotated[UploadFile, File(...)],
):
    response.headers["Cache-Control"] = "private, no-store"
    max_bytes = _max_video_bytes()
    buffer = bytearray()
    while True:
        chunk = await file.read(65_536)
        if not chunk:
            break
        buffer.extend(chunk)
        if len(buffer) > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"Recovery video exceeds maximum size limit of {max_bytes} bytes",
            )

    case = upload_recovery_video(
        tenant_id=tenant,
        case_id=case_id,
        filename=file.filename or "",
        content_type=file.content_type or "",
        data=bytes(buffer),
        actor=f"owner:{tenant}",
    )
    return {"status": "success", "case": case}


@router.get("/api/recovery/cases/{case_id}/video/preview")
def preview_case_video_endpoint(
    case_id: str,
    tenant: CareTenant,
    response: Response,
    expires_in_seconds: Annotated[int, Query(ge=60, le=3600)] = 900,
):
    response.headers["Cache-Control"] = "private, no-store"
    case = get_recovery_case(tenant_id=tenant, case_id=case_id)
    signed = create_signed_video_link(
        tenant_id=tenant,
        case_id=case_id,
        expires_in_seconds=expires_in_seconds,
        audience_email=f"owner-preview@{tenant}",
    )
    return {"status": "success", "case": case, "preview_link": signed}


@router.post("/api/recovery/cases/{case_id}/video/link")
def create_case_video_link_endpoint(
    case_id: str,
    request: SignedLinkRequest,
    tenant: CareTenant,
    response: Response,
):
    response.headers["Cache-Control"] = "private, no-store"
    signed = create_signed_video_link(
        tenant_id=tenant,
        case_id=case_id,
        expires_in_seconds=request.expires_in_seconds,
    )
    return {"status": "success", "signed_link": signed}


@router.post("/api/recovery/cases/{case_id}/video/revoke")
def revoke_case_video_endpoint(
    case_id: str,
    tenant: CareTenant,
    response: Response,
):
    response.headers["Cache-Control"] = "private, no-store"
    case = revoke_recovery_video(tenant_id=tenant, case_id=case_id, actor=f"owner:{tenant}")
    return {"status": "success", "case": case}


@router.post("/api/recovery/cases/{case_id}/send")
def send_case_video_endpoint(
    case_id: str,
    request: SendRecoveryVideoRequest,
    tenant: CareTenant,
    response: Response,
):
    response.headers["Cache-Control"] = "private, no-store"
    result = send_or_queue_recovery_video(
        tenant_id=tenant,
        case_id=case_id,
        recipient_email=request.recipient_email,
        message_note=request.message_note,
        expires_in_seconds=request.expires_in_seconds,
        mode=request.mode,
        resend=request.resend,
    )
    return {"status": "success", **result}


@router.get("/api/recovery/videos/{video_id}/access")
def stream_signed_recovery_video(
    video_id: str,
    tenant_id: Annotated[str, Query(min_length=1, max_length=64)],
    case_id: Annotated[str, Query(min_length=1, max_length=64)],
    rh: Annotated[str, Query(min_length=16, max_length=64)],
    v: Annotated[int, Query(ge=1)],
    expires: Annotated[int, Query(ge=1)],
    sig: Annotated[str, Query(min_length=64, max_length=128)],
):
    stream_info = verify_and_load_video_stream(
        video_id=video_id,
        tenant_id=tenant_id,
        case_id=case_id,
        recipient_hash=rh,
        token_version=v,
        expires_unix=expires,
        signature=sig,
    )
    ext = stream_info["extension"]
    headers = {
        "Cache-Control": "private, no-store, max-age=0",
        "Content-Disposition": f'inline; filename="recovery-message{ext}"',
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
    }
    return Response(
        content=stream_info["content"],
        media_type=stream_info["mime_type"],
        headers=headers,
    )
