"""Estimate a tenant's configured percentage discount on a server-priced service."""

import os
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, HTTPException, Response
from pydantic import AwareDatetime, BaseModel, Field, TypeAdapter, ValidationError

from backend.database import get_tenant_services

router = APIRouter(tags=["Customer care"])


class CouponRule(BaseModel):
    discount_bps: Annotated[int, Field(strict=True, ge=1, le=10_000)]
    expires_at: AwareDatetime
    service_ids: set[str] = Field(min_length=1)
    minimum_cents: Annotated[int, Field(strict=True, ge=0)] = 0


class TenantCoupons(BaseModel):
    currency: Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
    codes: dict[str, CouponRule]


class QuoteRequest(BaseModel):
    tenant_id: Annotated[str, Field(min_length=1, max_length=64)]
    service_id: Annotated[str, Field(min_length=1, max_length=128)]
    coupon_code: Annotated[str, Field(min_length=1, max_length=40)]


_tenant_coupons = TypeAdapter(dict[str, TenantCoupons])


@router.post("/api/discounts/quote")
def quote_coupon(request: QuoteRequest, response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        tenants = _tenant_coupons.validate_json(os.getenv("OMNI_COUPON_QUOTE_RULES", "{}"))
    except ValidationError:
        raise HTTPException(503, "Coupon quotes are temporarily unavailable") from None

    tenant = tenants.get(request.tenant_id)
    coupon = tenant.codes.get(request.coupon_code.strip().upper()) if tenant else None
    if not coupon or request.service_id not in coupon.service_ids or coupon.expires_at <= datetime.now(timezone.utc):
        raise HTTPException(404, "Coupon is unavailable for this service")

    service = next(
        (row for row in get_tenant_services(request.tenant_id) if row["id"] == request.service_id),
        None,
    )
    # The existing catalog stores whole currency units. Return minor units for
    # these two-decimal currencies with integer, half-up rounding.
    if not service or type(service["price"]) is not int or service["price"] < 0:
        raise HTTPException(404, "Coupon is unavailable for this service")
    if tenant.currency not in {"USD", "CAD", "EUR", "GBP", "AUD", "BDT"}:
        raise HTTPException(503, "Coupon quotes are temporarily unavailable")
    subtotal = service["price"] * 100
    if subtotal < coupon.minimum_cents:
        raise HTTPException(404, "Coupon is unavailable for this service")
    discount = (subtotal * coupon.discount_bps + 5_000) // 10_000
    return {
        "kind": "quote",
        "currency": tenant.currency,
        "subtotal_cents": subtotal,
        "discount_cents": discount,
        "total_cents": subtotal - discount,
        "expires_at": coupon.expires_at,
    }
