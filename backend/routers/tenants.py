"""
Tenants & Universal Blueprint API Router.
Enables instant plug-and-play vertical switching across:
- Salon & Spa
- Dental Health Clinic
- Automotive Repair & Tires
- Family Medical Clinic
And multi-accent English pronunciation configuration.
"""

import logging
from typing import Dict, Any, List, Optional
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from core.blueprint.tenant_manager import tenant_registry
from core.blueprint.schema import BusinessProfile, AccentProfile
from core.engine.rag_engine import knowledge_engine
from integrations.google_calendar import calendar_service
from backend.founder_access import ensure_default_founder_membership

logger = logging.getLogger("TenantsRouter")
router = APIRouter(prefix="/api/blueprint", tags=["Blueprint"])


class RagToggleRequest(BaseModel):
    enabled: bool


@router.get("/status")
def get_blueprint_status():
    """System health, Google Calendar sync status, RAG mode, and tenant count."""
    return {
        "status": "operational",
        "google_calendar_connected": calendar_service.is_connected() if calendar_service else False,
        "rag_mode_enabled": knowledge_engine.use_rag,
        "available_verticals": [t.id for t in tenant_registry.list_tenants()],
        "available_accents": [a.key for a in tenant_registry.list_accents()]
    }


@router.get("/tenants")
def list_blueprint_tenants():
    """Returns all ready-to-sell vertical industry manifests."""
    tenants = tenant_registry.list_tenants()
    return {
        "tenants": [
            {
                "id": t.id,
                "name": t.name,
                "industry": t.industry,
                "phone": t.phone,
                "address": t.address,
                "services_count": len(t.services),
                "staff_count": len(t.staff),
                "currency": t.currency,
                "lead_time_hours": t.business_rules.min_lead_time_hours,
                "cancellation_window_hours": t.business_rules.cancellation_window_hours
            }
            for t in tenants
        ]
    }


@router.get("/tenants/{tenant_id}")
def get_tenant_details(tenant_id: str):
    """Retrieves full manifest for a specific industry tenant."""
    tenant = tenant_registry.get_tenant(tenant_id)
    return {"tenant": tenant.model_dump()}


@router.get("/accents")
def list_accent_profiles():
    """Returns available English pronunciation / accent profiles."""
    accents = tenant_registry.list_accents()
    return {
        "accents": [a.model_dump() for a in accents]
    }


class CustomerOnboardRequest(BaseModel):
    business_name: str
    vertical: str = "real_estate"
    phone_number: str
    address: str
    currency: str = "USD"
    whatsapp_phone_number_id: Optional[str] = ""
    meta_page_id: Optional[str] = ""
    instagram_account_id: Optional[str] = ""
    google_calendar_id: Optional[str] = "primary"
    primary_accent: Optional[str] = "general_american"
    services: Optional[List[Dict[str, Any]]] = None
    staff: Optional[List[Dict[str, Any]]] = None


@router.post("/onboard-customer")
def onboard_new_customer(payload: CustomerOnboardRequest):
    """
    Customer Self-Serve / Sales Onboarding Endpoint.
    Instantly provisions a customized AI Voice & Chat Receptionist tenant
    with Google Calendar sync, Meta omnichannel webhooks, and regional accent voice.
    """
    clean_id = payload.business_name.lower().replace(" ", "_").replace("&", "and")
    clean_id = "".join(c for c in clean_id if c.isalnum() or c == "_")[:32]

    profile = tenant_registry.onboard_custom_tenant(
        tenant_id=clean_id,
        business_name=payload.business_name,
        vertical=payload.vertical,
        phone_number=payload.phone_number,
        address=payload.address,
        currency=payload.currency,
        services=payload.services,
        staff=payload.staff,
        whatsapp_phone_number_id=payload.whatsapp_phone_number_id or "",
        meta_page_id=payload.meta_page_id or "",
        instagram_account_id=payload.instagram_account_id or "",
        google_calendar_id=payload.google_calendar_id or "primary",
        primary_accent=payload.primary_accent or "general_american"
    )
    try:
        ensure_default_founder_membership(profile.id, workspace_name=profile.name)
    except Exception:
        pass

    return {
        "status": "success",
        "message": f"Tenant '{profile.name}' provisioned and active immediately!",
        "tenant_id": profile.id,
        "tenant": profile.model_dump(),
        "webhooks": {
            "whatsapp_webhook": f"/webhook/whatsapp?tenant_id={profile.id}",
            "messenger_webhook": f"/webhook/messenger?tenant_id={profile.id}",
            "instagram_webhook": f"/webhook/instagram?tenant_id={profile.id}",
            "twilio_voice_webhook": f"/webhook/twilio-voice?tenant_id={profile.id}",
            "vapi_tool_webhook": f"/webhook/vapi-tools?tenant_id={profile.id}"
        },
        "shareable_studio_url": f"/?tenant_id={profile.id}&accent={payload.primary_accent or 'general_american'}"
    }


@router.post("/set-rag")
def toggle_rag_mode(payload: RagToggleRequest):
    """Toggle between RAG (vector retrieval) and RAGless (unified context) modes."""
    knowledge_engine.set_rag_mode(payload.enabled)
    mode_str = "RAG (Vector Cosine Retrieval)" if payload.enabled else "RAGless (Direct Prompt Assembly)"
    logger.info(f"Knowledge Retrieval Mode switched to: {mode_str}")
    return {"status": "success", "rag_mode": payload.enabled, "mode_description": mode_str}


class SyncWorkspaceRequest(BaseModel):
    org_id: Optional[str] = ""
    org_name: Optional[str] = ""
    org_slug: Optional[str] = ""
    vertical: Optional[str] = "salon"
    owner_email: Optional[str] = ""
    clerk_user_id: Optional[str] = ""


@router.post("/sync-workspace")
def sync_clerk_organization_workspace(payload: SyncWorkspaceRequest):
    """
    Synchronizes a Clerk Organization with a real-time tenant workspace in the registry.
    Idempotent: creates or updates the tenant manifest for the organization.
    """
    raw_org_id = (payload.org_id or "").strip()
    raw_source = (payload.org_slug or raw_org_id or payload.org_name or "").strip()
    if raw_org_id.startswith("org_") and not (payload.org_slug or "").strip():
        clean_id = raw_org_id[:64]
    else:
        raw_id = raw_source.lower().replace("-", "_").replace(" ", "_").replace("&", "and")
        clean_id = "".join(c for c in raw_id if c.isalnum() or c == "_")[:64]
    if not clean_id:
        clean_id = "workspace"

    profile = tenant_registry.onboard_custom_tenant(
        tenant_id=clean_id,
        business_name=(payload.org_name or "").strip() or "My Business Workspace",
        vertical=payload.vertical or "business",
        phone_number="+18005550199",
        address="Commercial Center",
        primary_accent="general_american",
    )
    try:
        ensure_default_founder_membership(
            profile.id,
            clerk_org_id=(payload.org_id or "").strip() or None,
            workspace_name=profile.name,
        )
    except Exception:
        pass

    return {
        "status": "success",
        "tenant_id": profile.id,
        "org_id": payload.org_id or "",
        "tenant": profile.model_dump(),
    }

