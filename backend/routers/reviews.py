"""Review invitation trigger and delivery status endpoints."""

from __future__ import annotations

import os
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response
from pydantic import BaseModel, Field

from backend.review_delivery import (
    DeliveryStatus,
    UnsupportedReviewTriggerError,
    list_review_deliveries,
    process_appointment_completed_event,
    verify_review_event_secret,
)
from backend.routers.customer_care import CareTenant, require_care_tenant

router = APIRouter(tags=["Reviews"])


class AppointmentCompletedEventRequest(BaseModel):
    event_type: Annotated[str, Field(min_length=1, max_length=64)]
    tenant_id: Annotated[str, Field(min_length=1, max_length=64)]
    appointment_id: Annotated[str, Field(min_length=1, max_length=128)]
    appointment_status: Annotated[str, Field(min_length=1, max_length=32)] = "completed"
    canceled: bool = False
    customer_name: Annotated[str, Field(max_length=128)] = "Valued Guest"
    customer_email: Optional[str] = None
    customer_phone: Optional[str] = None
    email_opted_in: bool = False
    whatsapp_opted_in: bool = False
    customer_opted_out: bool = False
    sentiment: Optional[str] = None


def _authorize_review_event(
    tenant_id: str,
    authorization: Optional[str],
    x_review_event_secret: Optional[str],
) -> None:
    configured_secret = os.getenv("OMNI_REVIEW_EVENT_SECRET", "").strip()
    if configured_secret and x_review_event_secret is not None:
        if not verify_review_event_secret(x_review_event_secret):
            raise HTTPException(401, "Invalid review event credential")
        return

    care_tenant = require_care_tenant(authorization=authorization)
    if care_tenant != tenant_id:
        raise HTTPException(403, "Authenticated organization cannot trigger reviews for another tenant")


@router.post("/api/reviews/events/appointment-completed")
def trigger_appointment_completed_review(
    payload: AppointmentCompletedEventRequest,
    response: Response,
    authorization: Annotated[Optional[str], Header()] = None,
    x_review_event_secret: Annotated[Optional[str], Header()] = None,
):
    _authorize_review_event(payload.tenant_id, authorization, x_review_event_secret)
    response.headers["Cache-Control"] = "no-store"
    try:
        result = process_appointment_completed_event(
            event_type=payload.event_type,
            tenant_id=payload.tenant_id,
            appointment_id=payload.appointment_id,
            appointment_status=payload.appointment_status,
            canceled=payload.canceled,
            customer_name=payload.customer_name,
            customer_email=payload.customer_email,
            customer_phone=payload.customer_phone,
            email_opted_in=payload.email_opted_in,
            whatsapp_opted_in=payload.whatsapp_opted_in,
            customer_opted_out=payload.customer_opted_out,
            sentiment=payload.sentiment,
        )
    except UnsupportedReviewTriggerError as exc:
        raise HTTPException(400, str(exc)) from None
    return {"status": "success", **result}


@router.get("/api/reviews/deliveries")
def get_review_deliveries(
    tenant: CareTenant,
    response: Response,
    appointment_id: Optional[str] = None,
    status: Optional[DeliveryStatus] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
):
    response.headers["Cache-Control"] = "private, no-store"
    deliveries = list_review_deliveries(
        tenant_id=tenant,
        appointment_id=appointment_id,
        status=status,
        limit=limit,
    )
    return {"status": "success", "deliveries": deliveries}
