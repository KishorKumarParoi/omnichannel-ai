"""Authenticate and resolve the tenant of an end-of-call event, and serve workspace Vapi reports."""

from collections import Counter
from datetime import datetime, timezone
import hmac
import json
import logging
import os
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Header, Query, Request
import httpx

from backend.call_report_store import (
    _compute_call_cost_breakdown,
    list_workspace_call_reports,
    summarize_workspace_call_costs,
)
from backend.database import DBConnectionContext, init_db
from backend.tenant_provider_keys import resolve_tenant_vapi_credentials
from backend.vapi_account_sync import (
    _fetch_vapi_paginated_calls,
    _load_workspace_assignment_context,
    _safe_query_rows,
    build_normalized_vapi_call,
    enrich_calls_with_workspace_assignments,
    import_vapi_account_for_tenant,
    list_workspace_appointments_with_assignments,
    persist_vapi_calls_for_tenant,
)
from backend.webhook_access import split_ingress_enabled

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Vapi Reports"])


def require_vapi_report_access(request: Request):
    if split_ingress_enabled():
        # The ingress middleware authenticates the internal hop before routing.
        return
    secret = os.getenv("VAPI_WEBHOOK_SECRET", "")
    if not secret:
        raise HTTPException(503, "Vapi end-of-call reporting is not configured")
    supplied = request.headers.get("x-vapi-secret", "")
    if not hmac.compare_digest(secret.encode(), supplied.encode()):
        raise HTTPException(401, "Invalid Vapi webhook credential")


def resolve_vapi_report_tenant(call: dict) -> str:
    try:
        mapping = json.loads(os.getenv("OMNI_VAPI_REPORT_TENANTS", "{}"))
    except json.JSONDecodeError:
        mapping = None
    if not isinstance(mapping, dict):
        raise HTTPException(503, "Vapi reporting tenant mappings are invalid")

    number = call.get("phoneNumber")
    number_id = call.get("phoneNumberId") or (number.get("id") if isinstance(number, dict) else None)
    if mapping:
        tenant = mapping.get(number_id) if isinstance(number_id, str) else None
    else:
        tenant = os.getenv("OMNI_VAPI_REPORT_SINGLE_TENANT")
    if not isinstance(tenant, str) or not tenant:
        raise HTTPException(403, "Vapi phone number has no reporting workspace")
    return tenant


def _resolve_workspace_tenant(
    tenant_id: str,
    authorization: str | None = None,
) -> str:
    """Resolve workspace tenant from a logged-in session token or Clerk bearer token, else validated tenant_id."""
    clean = (tenant_id or "default").strip()
    if authorization:
        from backend.routers.auth import (
            is_internal_session_authorization,
            resolve_authenticated_workspace_tenant,
        )

        internal = is_internal_session_authorization(authorization)
        if internal or os.getenv("OMNI_CLERK_ISSUER"):
            try:
                clean = resolve_authenticated_workspace_tenant(
                    authorization=authorization,
                    query_tenant_id=None if clean == "default" else clean,
                    default_tenant="default",
                ).strip()
            except HTTPException as exc:
                # Forged/expired session tokens and rejected Clerk JWTs must never fall back to query scoping.
                if internal or exc.status_code in (401, 403):
                    raise
    if not clean or len(clean) > 64:
        raise HTTPException(400, "Invalid tenant_id")
    return clean


def _normalize_vapi_call(
    call: dict[str, Any],
    tenant_id: str,
    assistant_map: dict[str, str] | None = None,
    context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Normalize a Vapi REST API call payload into the workspace call report format."""
    return build_normalized_vapi_call(
        call,
        tenant_id,
        assistant_map=assistant_map,
        context=context,
    )


def _enrich_call_with_insights(row: dict[str, Any]) -> dict[str, Any]:
    """Ensure every call log includes recording_url, transcript, and structured per-call insights."""
    item = dict(row)
    item["recording_url"] = str(item.get("recording_url") or "")
    item["transcript"] = str(item.get("transcript") or "")

    sentiment_raw = str(item.get("sentiment") or "Neutral").strip()
    sentiment_low = sentiment_raw.lower()
    outcome_raw = str(item.get("call_outcome") or "Info Provided").strip()
    outcome_low = outcome_raw.lower()
    service_name = str(item.get("service_name") or "").strip()
    duration = int(item.get("duration_seconds") or 0)
    caller_name = str(item.get("caller_name") or "Inbound Caller").strip()
    summary = str(item.get("summary") or "").strip()

    if sentiment_low in {"positive", "happy", "satisfied", "delighted"}:
        sentiment_score = 94 if "book" in outcome_low else 88
    elif sentiment_low in {"negative", "frustrated", "angry", "upset", "dissatisfied"}:
        sentiment_score = 28
    else:
        sentiment_score = 72 if "book" in outcome_low else 62

    if "book" in outcome_low or "resched" in outcome_low or sentiment_score >= 85 or (duration >= 60 and service_name):
        lead_potential = "High"
    elif sentiment_score < 40 or "miss" in str(item.get("status") or "").lower() or duration < 15:
        lead_potential = "Low"
    else:
        lead_potential = "Medium"

    positive_signals: list[str] = []
    if sentiment_score >= 80:
        positive_signals.append("Positive caller tone and rapport")
    if "book" in outcome_low:
        positive_signals.append(f"Converted to {outcome_raw}")
    if service_name:
        positive_signals.append(f"Requested {service_name}")
    if duration >= 60:
        positive_signals.append(f"Engaged session ({duration}s)")
    if item["transcript"]:
        positive_signals.append("Full transcript captured")
    if not positive_signals:
        positive_signals.append("Inbound caller intent logged")

    customer_report = (
        summary
        or f"{caller_name} connected for {duration}s ({outcome_raw}, {sentiment_raw} sentiment)."
    )

    existing_insights = item.get("insights") if isinstance(item.get("insights"), dict) else {}
    item["insights"] = {
        "lead_potential": str(existing_insights.get("lead_potential") or lead_potential),
        "positive_signals": list(existing_insights.get("positive_signals") or positive_signals),
        "customer_report": str(existing_insights.get("customer_report") or customer_report),
        "sentiment_score": int(existing_insights.get("sentiment_score") or sentiment_score),
    }
    return item


async def _fetch_vapi_api_calls(tenant_id: str, limit: int = 50) -> list[dict[str, Any]] | None:
    """Fetch recent calls from tenant's custom Vapi account or platform Vapi API key."""
    creds = resolve_tenant_vapi_credentials(tenant_id)
    vapi_key = str(creds.get("api_key") or "").strip()
    if not vapi_key:
        return None
    is_custom_tenant_key = creds.get("source") == "tenant_custom"

    if is_custom_tenant_key:
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                raw_calls, errs = await _fetch_vapi_paginated_calls(
                    client, vapi_key, max_calls=limit
                )
        except Exception as exc:
            logger.warning("Custom Vapi call list fetch failed for %s: %s", tenant_id, exc)
            return None
        if errs and not raw_calls:
            return None
        ctx = _load_workspace_assignment_context(tenant_id)
        normalized = [
            _normalize_vapi_call(call, tenant_id, context=ctx)
            for call in raw_calls
            if isinstance(call, dict)
        ]
        try:
            persist_vapi_calls_for_tenant(tenant_id, normalized[:limit])
        except Exception:
            pass
        return normalized[:limit]

    try:
        mapping = json.loads(os.getenv("OMNI_VAPI_REPORT_TENANTS", "{}"))
    except json.JSONDecodeError:
        mapping = {}
    if not isinstance(mapping, dict):
        mapping = {}
    single_tenant = os.getenv("OMNI_VAPI_REPORT_SINGLE_TENANT", "").strip()
    allow_all_unmapped = os.getenv("OMNI_VAPI_REPORT_ALLOW_UNMAPPED", "").strip() == "1"

    if not mapping and not single_tenant and not allow_all_unmapped and tenant_id not in ("default", "salon"):
        return None

    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.get(
                "https://api.vapi.ai/call",
                params={"limit": min(max(limit, 1), 100)},
                headers={"Authorization": f"Bearer {vapi_key}"},
            )
            if resp.status_code != 200:
                logger.warning("Vapi call list returned HTTP %s", resp.status_code)
                return None
            payload = resp.json()
    except Exception as exc:
        logger.warning("Vapi call list fetch failed, falling back to local store: %s", exc)
        return None

    raw_calls = payload if isinstance(payload, list) else payload.get("results", [])
    if not isinstance(raw_calls, list):
        return []

    ctx = _load_workspace_assignment_context(tenant_id)
    normalized: list[dict[str, Any]] = []
    for call in raw_calls:
        if not isinstance(call, dict):
            continue
        phone_obj = call.get("phoneNumber")
        number_id = call.get("phoneNumberId") or (phone_obj.get("id") if isinstance(phone_obj, dict) else None)
        if mapping:
            mapped_tenant = mapping.get(number_id) if isinstance(number_id, str) else None
            if mapped_tenant != tenant_id:
                continue
        elif single_tenant and single_tenant != tenant_id:
            continue
        normalized.append(_normalize_vapi_call(call, tenant_id, context=ctx))
    return normalized[:limit]


def _merge_call_logs(vapi_calls: list[dict[str, Any]] | None, local_calls: list[dict[str, Any]], limit: int) -> list[dict[str, Any]]:
    merged: dict[str, dict[str, Any]] = {}
    for row in local_calls:
        cid = str(row.get("call_id") or "")
        if cid:
            merged[cid] = row
    if vapi_calls:
        for row in vapi_calls:
            cid = str(row.get("call_id") or "")
            if cid:
                merged[cid] = row
    items = sorted(merged.values(), key=lambda r: str(r.get("created_at") or ""), reverse=True)
    return items[:limit]


@router.get("/api/vapi/call-logs")
@router.get("/api/voice/call-logs")
async def api_vapi_call_logs(
    tenant_id: str = Query(default="default"),
    limit: Annotated[int, Query(ge=1, le=500)] = 50,
    include_vapi: bool = Query(default=True),
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
):
    """Fetch workspace-scoped voice call logs with recording_url, transcript, and structured insights."""
    effective_tid = (x_workspace_id or "").strip() or tenant_id
    resolved_tenant = _resolve_workspace_tenant(effective_tid, authorization)
    vapi_creds = resolve_tenant_vapi_credentials(resolved_tenant)
    vapi_configured = bool(vapi_creds.get("api_key"))
    vapi_calls = await _fetch_vapi_api_calls(resolved_tenant, limit=limit) if include_vapi else None
    local_calls = list_workspace_call_reports(resolved_tenant, limit=limit)
    merged = _merge_call_logs(vapi_calls, local_calls, limit)
    enriched = enrich_calls_with_workspace_assignments(resolved_tenant, merged)
    combined = [_enrich_call_with_insights(r) for r in enriched]

    outcomes, sentiments = Counter(), Counter()
    total_duration = 0
    for row in combined:
        total_duration += int(row.get("duration_seconds") or 0)
        outcomes[str(row.get("call_outcome") or "unknown")] += 1
        sentiments[str(row.get("sentiment") or "neutral")] += 1

    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "source": "vapi_api" if vapi_calls is not None else "local_store",
        "credential_source": vapi_creds.get("source", "platform_default"),
        "provider_label": "OmniVoice Voice Engine" if vapi_calls is not None else "OmniVoice Local Store",
        "vapi_configured": vapi_configured,
        "voice_engine_configured": vapi_configured,
        "total": len(combined),
        "analytics": {
            "total_calls": len(combined),
            "avg_duration_seconds": round(total_duration / len(combined), 1) if combined else 0,
            "outcome_distribution": dict(outcomes),
            "sentiment_distribution": dict(sentiments),
        },
        "call_logs": combined,
    }


@router.post("/api/vapi/import")
@router.post("/api/voice/vapi-import")
async def api_vapi_import_account(
    tenant_id: str = Query(default="default"),
    max_calls: Annotated[int, Query(ge=1, le=500)] = 250,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
):
    """Import assistants, phone numbers, ALL calls, and appointments from this workspace's Vapi account."""
    effective_tid = (x_workspace_id or "").strip() or tenant_id
    resolved_tenant = _resolve_workspace_tenant(effective_tid, authorization)
    import_result = await import_vapi_account_for_tenant(resolved_tenant, max_calls=max_calls)
    local_calls = enrich_calls_with_workspace_assignments(
        resolved_tenant, list_workspace_call_reports(resolved_tenant, limit=min(max_calls, 200))
    )
    enriched_calls = [_enrich_call_with_insights(r) for r in local_calls]
    appointments = list_workspace_appointments_with_assignments(resolved_tenant, limit=100)
    return {
        **import_result,
        "call_logs": enriched_calls,
        "appointments": appointments,
    }


@router.get("/api/vapi/dashboard-live")
@router.get("/api/voice/dashboard-live")
async def api_vapi_dashboard_live(
    tenant_id: str = Query(default="default"),
    limit: Annotated[int, Query(ge=1, le=500)] = 200,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
):
    """Unified realtime dashboard telemetry: live Vapi calls, booking times, assigned agent & teammate."""
    effective_tid = (x_workspace_id or "").strip() or tenant_id
    resolved_tenant = _resolve_workspace_tenant(effective_tid, authorization)
    vapi_creds = resolve_tenant_vapi_credentials(resolved_tenant)
    vapi_calls = await _fetch_vapi_api_calls(resolved_tenant, limit=limit)
    local_calls = list_workspace_call_reports(resolved_tenant, limit=limit)
    merged = _merge_call_logs(vapi_calls, local_calls, limit)
    enriched_calls = [
        _enrich_call_with_insights(r)
        for r in enrich_calls_with_workspace_assignments(resolved_tenant, merged)
    ]
    appointments = list_workspace_appointments_with_assignments(resolved_tenant, limit=limit)
    agents = _safe_query_rows(
        """SELECT id, name, role_title, status, assigned_number, voice_model, updated_at
           FROM workspace_ai_agents WHERE tenant_id = ? ORDER BY created_at ASC LIMIT 50""",
        (resolved_tenant,),
    )
    phone_numbers = _safe_query_rows(
        """SELECT id, phone_number, telnyx_number_id, status, created_at
           FROM workspace_telnyx_numbers WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50""",
        (resolved_tenant,),
    )
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "source": "vapi_api" if vapi_calls is not None else "local_store",
        "vapi_connected": bool(vapi_creds.get("api_key")),
        "credential_source": vapi_creds.get("source", "platform_default"),
        "synced_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "total_calls": len(enriched_calls),
        "call_logs": enriched_calls,
        "total_appointments": len(appointments),
        "appointments": appointments,
        "agents": agents,
        "phone_numbers": phone_numbers,
    }


@router.get("/api/vapi/cost-report")
@router.get("/api/voice/cost-report")
async def api_vapi_cost_report(
    tenant_id: str = Query(default="default"),
    period_days: Annotated[int, Query(ge=1, le=365)] = 30,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
):
    """Return workspace-scoped per-call, per-provider, and trend cost report analysis."""
    effective_tid = (x_workspace_id or "").strip() or tenant_id
    resolved_tenant = _resolve_workspace_tenant(effective_tid, authorization)
    vapi_creds = resolve_tenant_vapi_credentials(resolved_tenant)
    vapi_configured = bool(vapi_creds.get("api_key"))
    vapi_calls = await _fetch_vapi_api_calls(resolved_tenant, limit=100)
    local_calls = list_workspace_call_reports(resolved_tenant, limit=100)
    combined = _merge_call_logs(vapi_calls, local_calls, 100)

    summary = summarize_workspace_call_costs(resolved_tenant, calls=combined)
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "period_days": period_days,
        "source": "vapi_api" if vapi_calls is not None else "local_store",
        "provider_label": "OmniVoice Voice Engine" if vapi_calls is not None else "OmniVoice Local Store",
        "vapi_configured": vapi_configured,
        "voice_engine_configured": vapi_configured,
        **summary,
    }


@router.get("/api/vapi/audit-report")
@router.get("/api/voice/audit-report")
async def api_vapi_audit_report(
    tenant_id: str = Query(default="default"),
    category: str | None = Query(default=None),
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
):
    """Return unified workspace audit trail across auth, org, CRM, post scheduling, and call logs."""
    effective_tid = (x_workspace_id or "").strip() or tenant_id
    resolved_tenant = _resolve_workspace_tenant(effective_tid, authorization)
    init_db()
    events: list[dict[str, Any]] = []

    # 1. Platform / Auth / Org audit events
    try:
        from backend.platform_ops import list_audit_events

        for ev in list_audit_events(resolved_tenant, limit=limit):
            action = str(ev.get("action") or "platform.event")
            ev_cat = "auth" if "auth" in action or "login" in action else "org"
            events.append(
                {
                    "id": f"plat-{ev.get('id')}",
                    "category": ev_cat,
                    "action": action,
                    "actor": str(ev.get("actor") or "system"),
                    "target": str(ev.get("target") or resolved_tenant),
                    "detail": json.dumps(ev.get("metadata") or {}),
                    "created_at": str(ev.get("created_at") or ""),
                }
            )
    except Exception:
        pass

    # 2. Call Log audit trail
    for call in list_workspace_call_reports(resolved_tenant, limit=min(limit, 50)):
        events.append(
            {
                "id": f"call-{call.get('call_id')}",
                "category": "call",
                "action": f"call.{str(call.get('call_outcome') or 'completed').lower().replace(' ', '_')}",
                "actor": "OmniVoice AI Receptionist",
                "target": str(call.get("caller_name") or call.get("caller_phone") or "Guest"),
                "detail": f"Duration {call.get('duration_seconds', 0)}s · Cost ${call.get('cost_breakdown', {}).get('total_usd', 0):.4f} · Sentiment: {call.get('sentiment', 'neutral')}",
                "created_at": str(call.get("created_at") or ""),
            }
        )

    # 3. CRM & Appointment audit trail
    try:
        with DBConnectionContext() as db:
            db.execute(
                """SELECT id, caller_name, service_name, status, start_time, stylist_name, created_at
                   FROM appointments WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?""",
                (resolved_tenant, min(limit, 25)),
            )
            for row in db.fetchall():
                stylist = str(row.get("stylist_name") or "").strip()
                suffix = f" ({stylist})" if stylist else ""
                events.append(
                    {
                        "id": f"crm-appt-{row.get('id')}",
                        "category": "crm",
                        "action": f"crm.appointment.{str(row.get('status') or 'booked').lower()}",
                        "actor": "CRM / Booking Engine",
                        "target": str(row.get("caller_name") or "Customer"),
                        "detail": f"{row.get('service_name') or 'Service'} on {row.get('start_time') or ''}{suffix}",
                        "created_at": str(row.get("created_at") or ""),
                    }
                )
    except Exception:
        pass

    # 4. Scheduled social posts audit trail
    try:
        with DBConnectionContext() as db:
            db.execute(
                """SELECT id, platform, status, scheduled_for, created_at
                   FROM scheduled_posts WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?""",
                (resolved_tenant, min(limit, 25)),
            )
            for row in db.fetchall():
                events.append(
                    {
                        "id": f"post-{row.get('id')}",
                        "category": "post",
                        "action": f"post.{str(row.get('status') or 'scheduled').lower()}",
                        "actor": "Marketing Studio",
                        "target": str(row.get("platform") or "social"),
                        "detail": f"Scheduled for {row.get('scheduled_for') or ''}",
                        "created_at": str(row.get("created_at") or ""),
                    }
                )
    except Exception:
        pass

    # 5. Enterprise audit reports
    try:
        from backend.enterprise_suite import list_audit_reports

        for rep in list_audit_reports(resolved_tenant, limit=min(limit, 15)):
            events.append(
                {
                    "id": f"audit-rep-{rep.get('id')}",
                    "category": "org",
                    "action": "audit.report.generated",
                    "actor": "Audit Engine",
                    "target": str(rep.get("report_type") or "voice_squad"),
                    "detail": f"Resolution {rep.get('resolution_rate_pct', 0)}% · Avg handle {rep.get('avg_handle_time_sec', 0)}s",
                    "created_at": str(rep.get("created_at") or ""),
                }
            )
    except Exception:
        pass

    if category and category.lower() not in ("all", ""):
        cat_lower = category.lower()
        events = [e for e in events if e["category"] == cat_lower]

    events.sort(key=lambda e: e["created_at"], reverse=True)
    events = events[:limit]

    category_counts = Counter(e["category"] for e in events)
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "total": len(events),
        "categories": dict(category_counts),
        "events": events,
    }
