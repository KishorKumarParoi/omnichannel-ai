"""Full Vapi account importer, assignment enricher, and realtime appointment reader."""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import math
import re
from typing import Any

import httpx

from backend.call_report_store import _compute_call_cost_breakdown
from backend.database import (
    DBConnectionContext,
    get_tenant_integrations,
    init_db,
    save_call_log,
    save_tenant_integrations,
)
from backend.founder_access import PLATFORM_FOUNDER_ROLE
from backend.tenant_provider_keys import resolve_tenant_vapi_credentials


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _safe_json(raw: Any, default: Any) -> Any:
    if isinstance(raw, type(default)):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, type(default)):
                return parsed
        except Exception:
            return default
    return default


def _norm_phone(raw: Any) -> str:
    digits = re.sub(r"\D+", "", str(raw or ""))
    if len(digits) > 10:
        return digits[-10:]
    return digits


def _first_non_empty(*values: Any) -> str:
    for v in values:
        if v is None:
            continue
        s = str(v).strip()
        if s:
            return s
    return ""


def _safe_query_rows(sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
    try:
        with DBConnectionContext() as db:
            rows = db.execute(sql, params).fetchall() or []
            return [dict(r) for r in rows]
    except Exception:
        return []


def _extract_tool_booking_args(call: dict[str, Any]) -> dict[str, Any]:
    """Scan Vapi call artifact/messages for booking tool call arguments."""
    artifact = call.get("artifact") if isinstance(call.get("artifact"), dict) else {}
    msg_lists = [
        call.get("messages"),
        artifact.get("messages"),
        artifact.get("messagesOpenAIFormatted"),
    ]
    extracted: dict[str, Any] = {}

    def _inspect_tool_entry(entry: Any) -> None:
        if not isinstance(entry, dict):
            return
        fn = entry.get("function") if isinstance(entry.get("function"), dict) else {}
        name = str(entry.get("name") or fn.get("name") or "").lower()
        if not any(k in name for k in ("book", "appoint", "schedul", "reserv", "resched")):
            return
        raw_args = entry.get("arguments") if "arguments" in entry else fn.get("arguments")
        args = _safe_json(raw_args, {}) if not isinstance(raw_args, dict) else raw_args
        if isinstance(args, dict):
            for k, v in args.items():
                if v is not None and str(v).strip():
                    extracted.setdefault(k, v)

    for lst in msg_lists:
        if not isinstance(lst, list):
            continue
        for msg in lst:
            if not isinstance(msg, dict):
                continue
            _inspect_tool_entry(msg)
            for key in ("toolCalls", "tool_calls"):
                tc = msg.get(key)
                if isinstance(tc, list):
                    for item in tc:
                        _inspect_tool_entry(item)

    if isinstance(artifact.get("toolCalls"), list):
        for item in artifact["toolCalls"]:
            _inspect_tool_entry(item)

    return extracted


def extract_appointment_from_vapi_call(call: dict[str, Any]) -> dict[str, Any]:
    """Extract normalized appointment & assignment fields from a Vapi call object."""
    customer = call.get("customer") if isinstance(call.get("customer"), dict) else {}
    analysis = call.get("analysis") if isinstance(call.get("analysis"), dict) else {}
    structured = analysis.get("structuredData") if isinstance(analysis.get("structuredData"), dict) else {}
    assistant_obj = call.get("assistant") if isinstance(call.get("assistant"), dict) else {}
    overrides = call.get("assistantOverrides") if isinstance(call.get("assistantOverrides"), dict) else {}
    override_vars = overrides.get("variableValues") if isinstance(overrides.get("variableValues"), dict) else {}
    tool_args = _extract_tool_booking_args(call)

    date_part = _first_non_empty(
        structured.get("appointment_date"),
        structured.get("date"),
        tool_args.get("appointment_date"),
        tool_args.get("date"),
    )
    time_part = _first_non_empty(
        structured.get("appointment_slot"),
        structured.get("time"),
        tool_args.get("time"),
        tool_args.get("slot"),
    )
    combined_date_time = f"{date_part} {time_part}".strip() if (date_part and time_part) else date_part

    appointment_time = _first_non_empty(
        structured.get("appointment_time"),
        structured.get("start_time"),
        structured.get("booking_time"),
        structured.get("scheduled_time"),
        structured.get("appointmentTime"),
        structured.get("startTime"),
        structured.get("bookingTime"),
        tool_args.get("start_time"),
        tool_args.get("appointment_time"),
        tool_args.get("booking_time"),
        tool_args.get("datetime"),
        tool_args.get("date_time"),
        combined_date_time,
    )
    appointment_end_time = _first_non_empty(
        structured.get("appointment_end_time"),
        structured.get("end_time"),
        structured.get("endTime"),
        tool_args.get("end_time"),
    )
    service_name = _first_non_empty(
        structured.get("service_name"),
        structured.get("service"),
        structured.get("service_type"),
        tool_args.get("service_name"),
        tool_args.get("service"),
        tool_args.get("service_type"),
    )
    assigned_teammate = _first_non_empty(
        structured.get("assigned_teammate"),
        structured.get("teammate"),
        structured.get("stylist_name"),
        structured.get("stylist"),
        structured.get("staff_name"),
        structured.get("specialist"),
        structured.get("provider_name"),
        tool_args.get("assigned_teammate"),
        tool_args.get("stylist_name"),
        tool_args.get("stylist"),
        tool_args.get("staff_name"),
        override_vars.get("assigned_teammate"),
    )
    assistant_id = _first_non_empty(
        call.get("assistantId"),
        assistant_obj.get("id"),
        structured.get("assistant_id"),
    )
    agent_name = _first_non_empty(
        assistant_obj.get("name"),
        structured.get("agent_name"),
        structured.get("assigned_agent"),
        structured.get("assistant_name"),
        override_vars.get("agent_name"),
    )
    appointment_status = _first_non_empty(
        structured.get("appointment_status"),
        tool_args.get("status"),
        "confirmed" if appointment_time else "",
    )
    caller_name = _first_non_empty(
        structured.get("caller_name"),
        structured.get("customer_name"),
        tool_args.get("caller_name"),
        tool_args.get("customer_name"),
        tool_args.get("name"),
        customer.get("name"),
    )
    caller_phone = _first_non_empty(
        structured.get("caller_phone"),
        structured.get("customer_phone"),
        tool_args.get("caller_phone"),
        tool_args.get("phone"),
        customer.get("number"),
    )
    caller_email = _first_non_empty(
        structured.get("caller_email"),
        structured.get("email"),
        tool_args.get("caller_email"),
        tool_args.get("email"),
        customer.get("email"),
    )

    return {
        "assistant_id": assistant_id,
        "agent_name": agent_name,
        "assigned_teammate": assigned_teammate,
        "appointment_time": appointment_time,
        "appointment_end_time": appointment_end_time,
        "appointment_status": appointment_status,
        "service_name": service_name,
        "caller_name": caller_name,
        "caller_phone": caller_phone,
        "caller_email": caller_email,
    }


def _load_workspace_assignment_context(tenant_id: str) -> dict[str, Any]:
    """Load AI agents, phone numbers, CRM teammate assignments, and appointments for enrichment."""
    agents_by_vapi_id: dict[str, str] = {}
    default_agent_name = ""
    agent_names_lower: set[str] = set()

    agent_rows = _safe_query_rows(
        """SELECT id, name, status, assigned_number, vapi_squad_config_json
           FROM workspace_ai_agents WHERE tenant_id = ? ORDER BY created_at ASC""",
        (tenant_id,),
    )
    for row in agent_rows:
        name = str(row.get("name") or "").strip()
        if not name:
            continue
        agent_names_lower.add(name.lower())
        if not default_agent_name:
            default_agent_name = name
        cfg = _safe_json(row.get("vapi_squad_config_json"), {})
        vapi_asst_id = _first_non_empty(cfg.get("vapi_assistant_id"), cfg.get("assistant_id"))
        if vapi_asst_id:
            agents_by_vapi_id[vapi_asst_id] = name

    crm_by_phone: dict[str, str] = {}
    crm_by_name: dict[str, str] = {}
    crm_rows = _safe_query_rows(
        """SELECT name, phone, assigned_member_name
           FROM workspace_crm_customers WHERE tenant_id = ? LIMIT 300""",
        (tenant_id,),
    )
    for row in crm_rows:
        member = str(row.get("assigned_member_name") or "").strip()
        if not member:
            continue
        p = _norm_phone(row.get("phone"))
        n = str(row.get("name") or "").strip().lower()
        if p:
            crm_by_phone[p] = member
        if n:
            crm_by_name[n] = member

    team_rows = _safe_query_rows(
        """SELECT full_name, role, status
           FROM workspace_team_members
           WHERE tenant_id = ? AND LOWER(COALESCE(role, '')) != ? AND LOWER(COALESCE(status, 'active')) = 'active'
           ORDER BY created_at ASC LIMIT 50""",
        (tenant_id, PLATFORM_FOUNDER_ROLE.lower()),
    )
    team_names = [str(r.get("full_name") or "").strip() for r in team_rows if str(r.get("full_name") or "").strip()]

    appt_by_call_id: dict[str, dict[str, Any]] = {}
    appt_by_phone: dict[str, dict[str, Any]] = {}
    appt_by_name: dict[str, dict[str, Any]] = {}
    appt_rows = _safe_query_rows(
        """SELECT id, caller_name, caller_phone, service_name, stylist_name, start_time, end_time, status, channel, notes
           FROM appointments WHERE tenant_id = ? ORDER BY start_time DESC, created_at DESC LIMIT 300""",
        (tenant_id,),
    )
    call_tag_re = re.compile(r"call\s+([A-Za-z0-9_.:-]+)")
    for row in appt_rows:
        notes = str(row.get("notes") or "")
        m = call_tag_re.search(notes)
        if m:
            appt_by_call_id.setdefault(m.group(1), row)
        p = _norm_phone(row.get("caller_phone"))
        if p:
            appt_by_phone.setdefault(p, row)
        n = str(row.get("caller_name") or "").strip().lower()
        if n:
            appt_by_name.setdefault(n, row)

    return {
        "agents_by_vapi_id": agents_by_vapi_id,
        "default_agent_name": default_agent_name,
        "agent_names_lower": agent_names_lower,
        "crm_by_phone": crm_by_phone,
        "crm_by_name": crm_by_name,
        "team_names": team_names,
        "appt_by_call_id": appt_by_call_id,
        "appt_by_phone": appt_by_phone,
        "appt_by_name": appt_by_name,
    }


def build_normalized_vapi_call(
    call: dict[str, Any],
    tenant_id: str,
    assistant_map: dict[str, str] | None = None,
    context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Normalize a Vapi REST API call object including assistant, teammate, and appointment metadata."""
    customer = call.get("customer") if isinstance(call.get("customer"), dict) else {}
    analysis = call.get("analysis") if isinstance(call.get("analysis"), dict) else {}
    structured = analysis.get("structuredData") if isinstance(analysis.get("structuredData"), dict) else {}
    artifact = call.get("artifact") if isinstance(call.get("artifact"), dict) else {}

    extracted = extract_appointment_from_vapi_call(call)
    ctx = context or {}
    asst_map = {**(ctx.get("agents_by_vapi_id") or {}), **(assistant_map or {})}

    started_at = str(call.get("startedAt") or call.get("createdAt") or "")
    ended_at = str(call.get("endedAt") or "")
    duration_seconds = 0
    if isinstance(call.get("durationSeconds"), (int, float)):
        duration_seconds = max(0, int(call["durationSeconds"]))
    elif started_at and ended_at:
        try:
            s_dt = datetime.fromisoformat(started_at.replace("Z", "+00:00"))
            e_dt = datetime.fromisoformat(ended_at.replace("Z", "+00:00"))
            duration_seconds = max(0, int((e_dt - s_dt).total_seconds()))
        except ValueError:
            duration_seconds = 0

    raw_call_id = str(call.get("id") or "")
    assistant_id = extracted["assistant_id"]
    resolved_agent = _first_non_empty(
        asst_map.get(assistant_id),
        extracted["agent_name"],
        ctx.get("default_agent_name"),
    )

    caller_name = extracted["caller_name"] or "Inbound Caller"
    caller_phone = extracted["caller_phone"] or "Unknown"
    p_key = _norm_phone(caller_phone)
    n_key = caller_name.strip().lower()
    matched_crm_teammate = (ctx.get("crm_by_phone") or {}).get(p_key) or (ctx.get("crm_by_name") or {}).get(n_key) or ""
    matched_appt = (
        (ctx.get("appt_by_call_id") or {}).get(raw_call_id)
        or (ctx.get("appt_by_phone") or {}).get(p_key)
        or (ctx.get("appt_by_name") or {}).get(n_key)
    )

    appointment_time = extracted["appointment_time"] or str((matched_appt or {}).get("start_time") or "").strip()
    appointment_end_time = extracted["appointment_end_time"] or str((matched_appt or {}).get("end_time") or "").strip()
    appointment_status = extracted["appointment_status"] or str((matched_appt or {}).get("status") or "").strip()
    service_name = extracted["service_name"] or str((matched_appt or {}).get("service_name") or "").strip()

    assigned_teammate = _first_non_empty(
        extracted["assigned_teammate"],
        matched_crm_teammate,
        (matched_appt or {}).get("stylist_name") if str((matched_appt or {}).get("stylist_name") or "").strip().lower() != resolved_agent.lower() else "",
    )

    ended_reason = str(call.get("endedReason") or "").lower()
    raw_status = str(call.get("status") or "").lower()
    outcome = str(
        structured.get("call_outcome")
        or ("Appointment Booked" if appointment_time else (
            "Transferred" if "forward" in ended_reason or "transfer" in ended_reason else "Info Provided"
        ))
    )
    sentiment = str(structured.get("sentiment") or "Neutral")

    transcript_raw = call.get("transcript") or artifact.get("transcript") or ""
    if isinstance(transcript_raw, list):
        transcript_text = "\n".join(
            f"{m.get('role', 'speaker')}: {m.get('message', '')}"
            for m in transcript_raw
            if isinstance(m, dict)
        )
    else:
        transcript_text = str(transcript_raw)

    enriched_structured = dict(structured)
    if call.get("cost") is not None:
        enriched_structured["cost"] = call["cost"]
    if isinstance(call.get("costBreakdown"), dict):
        enriched_structured["costBreakdown"] = call["costBreakdown"]
    enriched_structured["_vapi_raw_call_id"] = raw_call_id
    if assistant_id:
        enriched_structured["assistant_id"] = assistant_id
    if resolved_agent:
        enriched_structured["agent_name"] = resolved_agent
        enriched_structured["assigned_agent"] = resolved_agent
    if assigned_teammate:
        enriched_structured["assigned_teammate"] = assigned_teammate
    if appointment_time:
        enriched_structured["appointment_time"] = appointment_time
    if appointment_end_time:
        enriched_structured["appointment_end_time"] = appointment_end_time
    if appointment_status:
        enriched_structured["appointment_status"] = appointment_status

    return {
        "call_id": raw_call_id,
        "tenant_id": tenant_id,
        "caller_name": caller_name,
        "caller_phone": caller_phone,
        "caller_email": extracted["caller_email"] or str(customer.get("email") or ""),
        "service_name": service_name,
        "call_outcome": outcome,
        "sentiment": sentiment,
        "status": "Missed" if "no-answer" in ended_reason or raw_status == "failed" else (
            "Escalated" if "transfer" in ended_reason or "escalat" in outcome.lower() else "Answered"
        ),
        "summary": str(analysis.get("summary") or call.get("summary") or "Voice session completed."),
        "transcript": transcript_text,
        "recording_url": str(call.get("recordingUrl") or artifact.get("recordingUrl") or ""),
        "duration_seconds": duration_seconds,
        "evaluation_score": str(analysis.get("successEvaluation") or ""),
        "action_items": structured.get("action_items") if isinstance(structured.get("action_items"), list) else [],
        "structured_data": enriched_structured,
        "cost_breakdown": _compute_call_cost_breakdown(duration_seconds, enriched_structured),
        "created_at": started_at or datetime.now(timezone.utc).isoformat(),
        "assistant_id": assistant_id,
        "agent_name": resolved_agent,
        "assigned_agent": resolved_agent,
        "assigned_teammate": assigned_teammate,
        "appointment_time": appointment_time,
        "appointment_end_time": appointment_end_time,
        "appointment_status": appointment_status,
        "source": "vapi_api",
    }


def persist_vapi_calls_for_tenant(
    tenant_id: str,
    normalized_calls: list[dict[str, Any]],
) -> dict[str, int]:
    """Persist imported Vapi calls (with collision-safe call IDs) and extracted appointments."""
    init_db()
    calls_saved = 0
    appointments_saved = 0

    for item in normalized_calls:
        raw_cid = str(item.get("call_id") or "").strip()
        if not raw_cid:
            continue

        stored_cid = raw_cid
        try:
            with DBConnectionContext() as db:
                row = db.execute(
                    "SELECT tenant_id FROM call_logs WHERE call_id = ? LIMIT 1",
                    (raw_cid,),
                ).fetchone()
                if row and str(dict(row).get("tenant_id") or "") != tenant_id:
                    stored_cid = f"{tenant_id}:{raw_cid}"
        except Exception:
            stored_cid = f"{tenant_id}:{raw_cid}"

        structured = dict(item.get("structured_data") or {})
        structured["_vapi_raw_call_id"] = raw_cid
        structured["source"] = "vapi_import"
        for field in (
            "assistant_id",
            "agent_name",
            "assigned_agent",
            "assigned_teammate",
            "appointment_time",
            "appointment_end_time",
            "appointment_status",
        ):
            val = str(item.get(field) or "").strip()
            if val:
                structured[field] = val

        save_payload = {
            **item,
            "call_id": stored_cid,
            "tenant_id": tenant_id,
            "structured_data": structured,
        }
        try:
            save_call_log(save_payload)
            calls_saved += 1
        except Exception:
            continue

        appt_time = str(item.get("appointment_time") or "").strip()
        if appt_time:
            appt_digest = hashlib.sha256(f"{tenant_id}:{raw_cid}".encode()).hexdigest()[:24]
            appt_id = f"vapi-appt-{appt_digest}"
            end_time = str(item.get("appointment_end_time") or "").strip() or appt_time
            agent_label = _first_non_empty(item.get("assigned_agent"), item.get("agent_name"), "OmniVoice AI Receptionist")
            teammate_label = str(item.get("assigned_teammate") or "").strip()
            stylist_value = teammate_label or agent_label
            notes_parts = [f"Imported from Vapi call {raw_cid}", f"Agent: {agent_label}"]
            if teammate_label:
                notes_parts.append(f"Teammate: {teammate_label}")
            notes = " | ".join(notes_parts)
            appt_status = str(item.get("appointment_status") or "confirmed").strip() or "confirmed"
            created_at = str(item.get("created_at") or _utc_now_iso())

            try:
                with DBConnectionContext() as db:
                    db.execute(
                        """
                        INSERT INTO appointments (
                            id, tenant_id, caller_name, caller_phone, caller_email,
                            service_name, stylist_name, start_time, end_time, status,
                            created_at, channel, notes
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'voice', ?)
                        ON CONFLICT(id) DO UPDATE SET
                            caller_name = excluded.caller_name,
                            caller_phone = excluded.caller_phone,
                            caller_email = excluded.caller_email,
                            service_name = excluded.service_name,
                            stylist_name = excluded.stylist_name,
                            start_time = excluded.start_time,
                            end_time = excluded.end_time,
                            status = excluded.status,
                            notes = excluded.notes
                        """,
                        (
                            appt_id,
                            tenant_id,
                            str(item.get("caller_name") or "Inbound Caller"),
                            str(item.get("caller_phone") or "Unknown"),
                            str(item.get("caller_email") or ""),
                            str(item.get("service_name") or "Receptionist Appointment"),
                            stylist_value,
                            appt_time,
                            end_time,
                            appt_status,
                            created_at,
                            notes,
                        ),
                    )
                    appointments_saved += 1
            except Exception:
                pass

    return {"calls_saved": calls_saved, "appointments_saved": appointments_saved}


async def _fetch_vapi_paginated_calls(
    client: httpx.AsyncClient,
    api_key: str,
    *,
    max_calls: int = 500,
) -> tuple[list[dict[str, Any]], list[str]]:
    headers = {"Authorization": f"Bearer {api_key}"}
    collected: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    errors: list[str] = []
    cursor_lt: str | None = None
    pages = max(1, math.ceil(max_calls / 100))

    for _ in range(pages):
        remaining = max_calls - len(collected)
        if remaining <= 0:
            break
        params: dict[str, Any] = {"limit": min(100, remaining)}
        if cursor_lt:
            params["createdAtLt"] = cursor_lt
        resp = await client.get("https://api.vapi.ai/call", params=params, headers=headers)
        if resp.status_code != 200:
            errors.append(f"Vapi /call returned HTTP {resp.status_code}")
            break
        payload = resp.json()
        batch = payload if isinstance(payload, list) else payload.get("results", [])
        if not isinstance(batch, list) or not batch:
            break

        oldest_ts = ""
        new_in_batch = 0
        for item in batch:
            if not isinstance(item, dict):
                continue
            cid = str(item.get("id") or "")
            ts = str(item.get("createdAt") or item.get("startedAt") or "")
            if ts and (not oldest_ts or ts < oldest_ts):
                oldest_ts = ts
            if cid and cid not in seen_ids:
                seen_ids.add(cid)
                collected.append(item)
                new_in_batch += 1

        if len(batch) < params["limit"] or new_in_batch == 0:
            break
        if not oldest_ts or oldest_ts == cursor_lt:
            break
        cursor_lt = oldest_ts

    return collected[:max_calls], errors


async def import_vapi_account_for_tenant(
    tenant_id: str,
    *,
    max_calls: int = 500,
) -> dict[str, Any]:
    """Import assistants, phone numbers, ALL calls, and appointments from a tenant's Vapi account."""
    clean_tid = (tenant_id or "default").strip() or "default"
    creds = resolve_tenant_vapi_credentials(clean_tid)
    api_key = creds.get("api_key", "").strip()
    if not api_key:
        return {
            "status": "not_configured",
            "tenant_id": clean_tid,
            "credential_source": creds.get("source", "platform_default"),
            "synced_at": _utc_now_iso(),
            "imported_assistants": 0,
            "imported_phone_numbers": 0,
            "imported_calls": 0,
            "imported_appointments": 0,
            "assistants": [],
            "phone_numbers": [],
            "errors": ["No Vapi API key configured for this workspace."],
        }

    init_db()
    try:
        from backend.workspace_suite import init_workspace_suite_tables

        init_workspace_suite_tables()
    except Exception:
        pass

    headers = {"Authorization": f"Bearer {api_key}"}
    errors: list[str] = []
    assistant_map: dict[str, str] = {}
    assistants_out: list[dict[str, Any]] = []
    phone_numbers_out: list[dict[str, Any]] = []
    imported_assistants = 0
    imported_phone_numbers = 0

    async with httpx.AsyncClient(timeout=15.0) as client:
        # 1. Import Vapi Assistants -> workspace_ai_agents
        try:
            asst_resp = await client.get(
                "https://api.vapi.ai/assistant",
                params={"limit": 100},
                headers=headers,
            )
            if asst_resp.status_code == 200:
                raw_asst = asst_resp.json()
                asst_list = raw_asst if isinstance(raw_asst, list) else raw_asst.get("results", [])
                if isinstance(asst_list, list):
                    now = _utc_now_iso()
                    for asst in asst_list:
                        if not isinstance(asst, dict):
                            continue
                        aid = str(asst.get("id") or "").strip()
                        name = str(asst.get("name") or f"Vapi Assistant {aid[:6]}").strip()
                        if aid:
                            assistant_map[aid] = name
                        assistants_out.append({"id": aid, "name": name})
                        if not aid:
                            continue
                        digest = hashlib.sha256(f"{clean_tid}:{aid}".encode()).hexdigest()[:20]
                        ws_agent_id = f"vapi-asst-{digest}"
                        first_msg = str(asst.get("firstMessage") or "")
                        voice_obj = asst.get("voice") if isinstance(asst.get("voice"), dict) else {}
                        voice_model = str(voice_obj.get("model") or voice_obj.get("provider") or "Vapi Voice")
                        vapi_cfg = json.dumps({"vapi_assistant_id": aid, "source": "vapi_import"})
                        market_meta = json.dumps({"source": "vapi_import", "vapi_assistant_id": aid})
                        try:
                            with DBConnectionContext() as db:
                                existing = db.execute(
                                    "SELECT id, assigned_number FROM workspace_ai_agents WHERE id = ? LIMIT 1",
                                    (ws_agent_id,),
                                ).fetchone()
                                existing_num = str(dict(existing).get("assigned_number") or "") if existing else ""
                                if existing:
                                    db.execute(
                                        """UPDATE workspace_ai_agents
                                           SET name = ?, greeting_script = ?, voice_model = ?,
                                               vapi_squad_config_json = ?, marketplace_meta_json = ?, updated_at = ?
                                           WHERE id = ? AND tenant_id = ?""",
                                        (name, first_msg, voice_model, vapi_cfg, market_meta, now, ws_agent_id, clean_tid),
                                    )
                                else:
                                    db.execute(
                                        """INSERT INTO workspace_ai_agents (
                                            id, tenant_id, name, role_title, agent_type, status,
                                            assigned_number, voice_model, greeting_script,
                                            vapi_squad_config_json, marketplace_meta_json, created_at, updated_at
                                        ) VALUES (?, ?, ?, ?, 'custom', 'Active', ?, ?, ?, ?, ?, ?, ?)""",
                                        (
                                            ws_agent_id,
                                            clean_tid,
                                            name,
                                            "AI Voice Receptionist",
                                            existing_num,
                                            voice_model,
                                            first_msg,
                                            vapi_cfg,
                                            market_meta,
                                            now,
                                            now,
                                        ),
                                    )
                                imported_assistants += 1
                        except Exception:
                            pass
            else:
                errors.append(f"Vapi /assistant returned HTTP {asst_resp.status_code}")
        except Exception as exc:
            errors.append(f"Assistant sync failed: {type(exc).__name__}")

        # 2. Import Vapi Phone Numbers -> workspace_telnyx_numbers + link assistant number
        first_phone_number = ""
        first_phone_id = ""
        try:
            num_resp = await client.get(
                "https://api.vapi.ai/phone-number",
                params={"limit": 100},
                headers=headers,
            )
            if num_resp.status_code == 200:
                raw_nums = num_resp.json()
                num_list = raw_nums if isinstance(raw_nums, list) else raw_nums.get("results", [])
                if isinstance(num_list, list):
                    now = _utc_now_iso()
                    for num in num_list:
                        if not isinstance(num, dict):
                            continue
                        nid = str(num.get("id") or "").strip()
                        phone_val = _first_non_empty(num.get("number"), num.get("phoneNumber"), num.get("sipUri"))
                        asst_ref = str(num.get("assistantId") or "").strip()
                        if phone_val and not first_phone_number:
                            first_phone_number = phone_val
                            first_phone_id = nid
                        phone_numbers_out.append(
                            {
                                "id": nid,
                                "number": phone_val,
                                "assistant_id": asst_ref,
                                "assistant_name": assistant_map.get(asst_ref, ""),
                            }
                        )
                        if not phone_val:
                            continue
                        digest = hashlib.sha256(f"{clean_tid}:{nid or phone_val}".encode()).hexdigest()[:20]
                        row_id = f"vapi-num-{digest}"
                        area_match = re.search(r"^\+?1?(\d{3})", re.sub(r"[^\d+]", "", phone_val))
                        area_code = area_match.group(1) if area_match else ""
                        try:
                            with DBConnectionContext() as db:
                                db.execute(
                                    """INSERT INTO workspace_telnyx_numbers (
                                        id, tenant_id, phone_number, telnyx_number_id, country,
                                        area_code, monthly_cost_usd, status, created_at
                                    ) VALUES (?, ?, ?, ?, 'US', ?, 0.0, 'vapi_synced', ?)
                                    ON CONFLICT(id) DO UPDATE SET
                                        phone_number = excluded.phone_number,
                                        telnyx_number_id = excluded.telnyx_number_id,
                                        status = excluded.status""",
                                    (row_id, clean_tid, phone_val, nid, area_code, now),
                                )
                                imported_phone_numbers += 1
                                if asst_ref:
                                    asst_digest = hashlib.sha256(f"{clean_tid}:{asst_ref}".encode()).hexdigest()[:20]
                                    db.execute(
                                        "UPDATE workspace_ai_agents SET assigned_number = ?, updated_at = ? WHERE id = ? AND tenant_id = ?",
                                        (phone_val, now, f"vapi-asst-{asst_digest}", clean_tid),
                                    )
                        except Exception:
                            pass
            else:
                errors.append(f"Vapi /phone-number returned HTTP {num_resp.status_code}")
        except Exception as exc:
            errors.append(f"Phone number sync failed: {type(exc).__name__}")

        if first_phone_number or first_phone_id or assistants_out:
            try:
                cur = get_tenant_integrations(clean_tid) or {}
                save_tenant_integrations(
                    tenant_id=clean_tid,
                    whatsapp_phone_number_id=str(cur.get("whatsapp_phone_number_id") or ""),
                    whatsapp_business_account_id=str(cur.get("whatsapp_business_account_id") or ""),
                    meta_page_id=str(cur.get("meta_page_id") or ""),
                    instagram_account_id=str(cur.get("instagram_account_id") or ""),
                    google_calendar_id=str(cur.get("google_calendar_id") or "primary"),
                    telephony_provider=str(cur.get("telephony_provider") or "vapi"),
                    telephony_number=str(cur.get("telephony_number") or first_phone_number),
                    vapi_phone_id=str(cur.get("vapi_phone_id") or first_phone_id),
                    vapi_assistant_id=str(cur.get("vapi_assistant_id") or (assistants_out[0]["id"] if assistants_out else "")),
                    telegram_bot_token=str(cur.get("telegram_bot_token") or ""),
                    telegram_chat_id=str(cur.get("telegram_chat_id") or ""),
                    twitter_api_key=str(cur.get("twitter_api_key") or ""),
                    twitter_bearer_token=str(cur.get("twitter_bearer_token") or ""),
                    linkedin_client_id=str(cur.get("linkedin_client_id") or ""),
                    linkedin_access_token=str(cur.get("linkedin_access_token") or ""),
                    tiktok_client_key=str(cur.get("tiktok_client_key") or ""),
                    tiktok_access_token=str(cur.get("tiktok_access_token") or ""),
                )
            except Exception:
                pass

        # 3. Paginated import of ALL Vapi Calls -> call_logs + extracted appointments
        raw_calls, call_errors = await _fetch_vapi_paginated_calls(client, api_key, max_calls=max_calls)
        errors.extend(call_errors)

    ctx = _load_workspace_assignment_context(clean_tid)
    normalized_calls = [
        build_normalized_vapi_call(c, clean_tid, assistant_map=assistant_map, context=ctx)
        for c in raw_calls
    ]
    persisted = persist_vapi_calls_for_tenant(clean_tid, normalized_calls)

    return {
        "status": "success",
        "tenant_id": clean_tid,
        "credential_source": creds.get("source", "platform_default"),
        "synced_at": _utc_now_iso(),
        "imported_assistants": imported_assistants,
        "imported_phone_numbers": imported_phone_numbers,
        "imported_calls": persisted["calls_saved"],
        "imported_appointments": persisted["appointments_saved"],
        "assistants": assistants_out,
        "phone_numbers": phone_numbers_out,
        "errors": errors,
    }


def enrich_calls_with_workspace_assignments(
    tenant_id: str,
    calls: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Attach assigned AI agent, teammate, and appointment booking time onto every call record."""
    if not calls:
        return []
    ctx = _load_workspace_assignment_context(tenant_id)
    out: list[dict[str, Any]] = []
    for row in calls:
        item = dict(row)
        structured = item.get("structured_data")
        if not isinstance(structured, dict):
            structured = _safe_json(structured, {})

        cid = str(item.get("call_id") or structured.get("_vapi_raw_call_id") or "").strip()
        p_key = _norm_phone(item.get("caller_phone"))
        n_key = str(item.get("caller_name") or "").strip().lower()
        asst_id = _first_non_empty(item.get("assistant_id"), structured.get("assistant_id"))
        matched_appt = (
            ctx["appt_by_call_id"].get(cid)
            or (ctx["appt_by_phone"].get(p_key) if p_key else None)
            or (ctx["appt_by_name"].get(n_key) if n_key and n_key != "inbound caller" else None)
        )
        crm_teammate = (ctx["crm_by_phone"].get(p_key) if p_key else "") or (
            ctx["crm_by_name"].get(n_key) if n_key else ""
        )

        agent_name = _first_non_empty(
            item.get("agent_name"),
            item.get("assigned_agent"),
            structured.get("agent_name"),
            structured.get("assigned_agent"),
            ctx["agents_by_vapi_id"].get(asst_id),
            ctx["default_agent_name"],
        )
        appt_stylist = str((matched_appt or {}).get("stylist_name") or "").strip()
        if appt_stylist.lower() in ctx["agent_names_lower"] or appt_stylist.lower() == agent_name.lower():
            appt_stylist = ""

        assigned_teammate = _first_non_empty(
            item.get("assigned_teammate"),
            structured.get("assigned_teammate"),
            crm_teammate,
            appt_stylist,
        )
        appointment_time = _first_non_empty(
            item.get("appointment_time"),
            structured.get("appointment_time"),
            (matched_appt or {}).get("start_time"),
        )
        appointment_end_time = _first_non_empty(
            item.get("appointment_end_time"),
            structured.get("appointment_end_time"),
            (matched_appt or {}).get("end_time"),
        )
        appointment_status = _first_non_empty(
            item.get("appointment_status"),
            structured.get("appointment_status"),
            (matched_appt or {}).get("status"),
        )
        service_name = _first_non_empty(
            item.get("service_name"),
            (matched_appt or {}).get("service_name"),
        )

        item["assistant_id"] = asst_id
        item["agent_name"] = agent_name
        item["assigned_agent"] = agent_name
        item["assigned_teammate"] = assigned_teammate
        item["appointment_time"] = appointment_time
        item["appointment_end_time"] = appointment_end_time
        item["appointment_status"] = appointment_status
        item["service_name"] = service_name
        out.append(item)
    return out


def list_workspace_appointments_with_assignments(
    tenant_id: str,
    limit: int = 100,
) -> list[dict[str, Any]]:
    """Return workspace appointments with explicit booking time, assigned AI agent, and assigned teammate."""
    init_db()
    ctx = _load_workspace_assignment_context(tenant_id)
    rows = _safe_query_rows(
        """SELECT id, caller_name, caller_phone, caller_email, service_name,
                  stylist_name, start_time, end_time, status, channel, notes, created_at
           FROM appointments
           WHERE tenant_id = ?
           ORDER BY start_time DESC, created_at DESC
           LIMIT ?""",
        (tenant_id, max(1, min(limit, 500))),
    )

    call_tag_re = re.compile(r"call\s+([A-Za-z0-9_.:-]+)")
    agent_tag_re = re.compile(r"Agent:\s*([^|]+)")
    teammate_tag_re = re.compile(r"Teammate:\s*([^|]+)")

    recent_calls = _safe_query_rows(
        """SELECT call_id, caller_phone, caller_name, structured_data
           FROM call_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 200""",
        (tenant_id,),
    )
    call_by_id: dict[str, dict[str, Any]] = {}
    call_by_phone: dict[str, dict[str, Any]] = {}
    for c in recent_calls:
        st = _safe_json(c.get("structured_data"), {})
        raw_id = str(st.get("_vapi_raw_call_id") or c.get("call_id") or "").strip()
        info = {"call_id": raw_id, "structured": st}
        if raw_id:
            call_by_id[raw_id] = info
        p = _norm_phone(c.get("caller_phone"))
        if p:
            call_by_phone.setdefault(p, info)

    result: list[dict[str, Any]] = []
    for row in rows:
        notes = str(row.get("notes") or "")
        stylist = str(row.get("stylist_name") or "").strip()
        p_key = _norm_phone(row.get("caller_phone"))
        n_key = str(row.get("caller_name") or "").strip().lower()

        m_call = call_tag_re.search(notes)
        linked_call = (call_by_id.get(m_call.group(1)) if m_call else None) or (
            call_by_phone.get(p_key) if p_key else None
        )
        linked_st = (linked_call or {}).get("structured") or {}

        m_agent = agent_tag_re.search(notes)
        m_team = teammate_tag_re.search(notes)

        assigned_agent = _first_non_empty(
            m_agent.group(1).strip() if m_agent else "",
            linked_st.get("assigned_agent"),
            linked_st.get("agent_name"),
            stylist if stylist.lower() in ctx["agent_names_lower"] else "",
            ctx["default_agent_name"],
            "OmniVoice AI Receptionist",
        )
        crm_teammate = (ctx["crm_by_phone"].get(p_key) if p_key else "") or (
            ctx["crm_by_name"].get(n_key) if n_key else ""
        )
        stylist_is_teammate = stylist and stylist.lower() not in ctx["agent_names_lower"] and stylist.lower() != assigned_agent.lower()
        assigned_teammate = _first_non_empty(
            m_team.group(1).strip() if m_team else "",
            linked_st.get("assigned_teammate"),
            crm_teammate,
            stylist if stylist_is_teammate else "",
        )

        start_time = str(row.get("start_time") or "").strip()
        result.append(
            {
                "id": str(row.get("id") or ""),
                "caller_name": str(row.get("caller_name") or "Customer"),
                "caller_phone": str(row.get("caller_phone") or ""),
                "caller_email": str(row.get("caller_email") or ""),
                "service_name": str(row.get("service_name") or "Appointment"),
                "booking_time": start_time,
                "start_time": start_time,
                "end_time": str(row.get("end_time") or "").strip(),
                "status": str(row.get("status") or "confirmed"),
                "channel": str(row.get("channel") or "voice"),
                "stylist_name": stylist,
                "assigned_agent": assigned_agent,
                "assigned_teammate": assigned_teammate,
                "call_id": str((linked_call or {}).get("call_id") or (m_call.group(1) if m_call else "")),
                "notes": notes,
                "created_at": str(row.get("created_at") or ""),
            }
        )
    return result
