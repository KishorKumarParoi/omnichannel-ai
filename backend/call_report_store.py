"""Keep verified call reports separate from historically unverified rows."""

from collections import Counter
import hashlib
import hmac
import json
import os

from fastapi import HTTPException

from backend.database import DBConnectionContext, get_call_log, init_db, save_call_log


def _storage_key() -> bytes:
    key = os.getenv("OMNI_VAPI_REPORT_STORAGE_KEY", "").encode()
    if len(key) < 32:
        raise HTTPException(503, "Verified call report storage is not configured")
    return key


def _namespace(tenant_id: str) -> str:
    mac = hmac.digest(_storage_key(), b"namespace\0" + tenant_id.encode(), "sha256")
    return f"care-v1-{mac.hex()[:32]}-"


def _record_id(tenant_id: str, provider_call_id: str) -> str:
    return _namespace(tenant_id) + hashlib.sha256(provider_call_id.encode()).hexdigest()


def save_verified_call_report(report: dict):
    stored = report.copy()
    stored["call_id"] = _record_id(report["tenant_id"], report["call_id"])
    stored["structured_data"] = report["structured_data"] | {"_omni_provider_call_id": report["call_id"]}
    save_call_log(stored)


def _restore(row: dict) -> dict:
    analysis = json.loads(row["structured_data"])
    row["call_id"] = analysis.pop("_omni_provider_call_id")
    row["structured_data"] = analysis
    return row


def find_verified_call_report(tenant_id: str, call_id: str) -> dict | None:
    row = get_call_log(_record_id(tenant_id, call_id))
    if row and row["tenant_id"] == tenant_id:
        return _restore(row)
    return None


def list_verified_call_reports(tenant_id: str, limit: int) -> list[dict]:
    pattern = _namespace(tenant_id) + "%"
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """SELECT * FROM call_logs WHERE tenant_id = ? AND call_id LIKE ?
               ORDER BY created_at DESC, call_id DESC LIMIT ?""",
            (tenant_id, pattern, limit),
        )
        return [_restore(row) for row in db.fetchall()]


def verified_call_analytics(tenant_id: str) -> dict:
    pattern = _namespace(tenant_id) + "%"
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """SELECT call_outcome, sentiment, COUNT(*) AS count,
                      SUM(duration_seconds) AS duration
               FROM call_logs WHERE tenant_id = ? AND call_id LIKE ?
               GROUP BY call_outcome, sentiment""",
            (tenant_id, pattern),
        )
        groups = db.fetchall()
    outcomes, sentiments = Counter(), Counter()
    total, total_duration = 0, 0
    for group in groups:
        count = group["count"]
        total += count
        total_duration += group["duration"] or 0
        outcomes[group["call_outcome"]] += count
        sentiments[group["sentiment"]] += count
    return {
        "total_calls": total,
        "avg_duration_seconds": round(total_duration / total, 1) if total else 0,
        "outcome_distribution": dict(outcomes),
        "sentiment_distribution": dict(sentiments),
    }


def _safe_json_loads(raw: object, default: object) -> object:
    if isinstance(raw, (dict, list)):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return default
    return default


def _compute_call_cost_breakdown(duration_seconds: int, structured_data: dict) -> dict:
    """Return per-provider and total USD/cents cost for a single call."""
    raw_breakdown = structured_data.get("costBreakdown") or structured_data.get("cost_breakdown")
    if isinstance(raw_breakdown, dict) and raw_breakdown:
        vapi_usd = float(raw_breakdown.get("vapi", 0) or 0)
        llm_usd = float(raw_breakdown.get("llm", 0) or 0)
        stt_usd = float(raw_breakdown.get("stt", 0) or 0)
        tts_usd = float(raw_breakdown.get("tts", 0) or 0)
        transport_usd = float(raw_breakdown.get("transport", 0) or 0)
        total_usd = float(
            raw_breakdown.get("total")
            or structured_data.get("cost")
            or (vapi_usd + llm_usd + stt_usd + tts_usd + transport_usd)
        )
    elif isinstance(structured_data.get("cost"), (int, float)):
        total_usd = max(0.0, float(structured_data["cost"]))
        vapi_usd = round(total_usd * 0.34, 4)
        llm_usd = round(total_usd * 0.28, 4)
        stt_usd = round(total_usd * 0.14, 4)
        tts_usd = round(total_usd * 0.16, 4)
        transport_usd = round(max(0.0, total_usd - vapi_usd - llm_usd - stt_usd - tts_usd), 4)
    else:
        minutes = max(0.0, float(duration_seconds or 0) / 60.0)
        # Standard Vapi + Deepgram + OpenAI + Cartesia + Twilio blended per-minute rates
        vapi_usd = round(minutes * 0.05, 4)
        llm_usd = round(minutes * 0.035, 4)
        stt_usd = round(minutes * 0.015, 4)
        tts_usd = round(minutes * 0.025, 4)
        transport_usd = round(minutes * 0.015, 4)
        total_usd = round(vapi_usd + llm_usd + stt_usd + tts_usd + transport_usd, 4)

    return {
        "total_usd": round(total_usd, 4),
        "total_cents": int(round(total_usd * 100)),
        "vapi_usd": round(vapi_usd, 4),
        "llm_usd": round(llm_usd, 4),
        "stt_usd": round(stt_usd, 4),
        "tts_usd": round(tts_usd, 4),
        "transport_usd": round(transport_usd, 4),
    }


def list_workspace_call_reports(tenant_id: str, limit: int = 50) -> list[dict]:
    """List workspace-scoped call logs from local DB without requiring HMAC storage key."""
    init_db()
    rows_out: list[dict] = []
    seen_ids: set[str] = set()

    key = os.getenv("OMNI_VAPI_REPORT_STORAGE_KEY", "").encode()
    if len(key) >= 32:
        for row in list_verified_call_reports(tenant_id, limit):
            structured = _safe_json_loads(row.get("structured_data"), {})
            if not isinstance(structured, dict):
                structured = {}
            row["structured_data"] = structured
            row["action_items"] = _safe_json_loads(row.get("action_items"), [])
            row["cost_breakdown"] = _compute_call_cost_breakdown(
                int(row.get("duration_seconds") or 0), structured
            )
            row["source"] = "verified_store"
            rows_out.append(row)
            seen_ids.add(str(row.get("call_id") or ""))

    with DBConnectionContext() as db:
        db.execute(
            """SELECT * FROM call_logs WHERE tenant_id = ?
               ORDER BY created_at DESC, call_id DESC LIMIT ?""",
            (tenant_id, limit),
        )
        raw_rows = db.fetchall()

    for row in raw_rows:
        db_call_id = str(row.get("call_id") or "")
        if db_call_id.startswith("care-v1-"):
            # Verified rows are already handled above when key is configured
            continue
        structured = _safe_json_loads(row.get("structured_data"), {})
        if not isinstance(structured, dict):
            structured = {}
        call_id = str(structured.get("_vapi_raw_call_id") or db_call_id)
        if call_id in seen_ids or db_call_id in seen_ids:
            continue
        item = dict(row)
        item["call_id"] = call_id
        item["structured_data"] = structured
        item["action_items"] = _safe_json_loads(row.get("action_items"), [])
        item["cost_breakdown"] = _compute_call_cost_breakdown(
            int(row.get("duration_seconds") or 0), structured
        )
        for field in (
            "assistant_id",
            "agent_name",
            "assigned_agent",
            "assigned_teammate",
            "appointment_time",
            "appointment_end_time",
            "appointment_status",
        ):
            if not item.get(field):
                val = str(structured.get(field) or "").strip()
                if val:
                    item[field] = val
        item["source"] = str(structured.get("source") or "local_store")
        rows_out.append(item)
        seen_ids.add(call_id)
        seen_ids.add(db_call_id)

    rows_out.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)
    return rows_out[:limit]


def summarize_workspace_call_costs(
    tenant_id: str,
    calls: list[dict] | None = None,
) -> dict:
    """Aggregate per-call, per-provider, and workspace-total cost metrics."""
    records = calls if calls is not None else list_workspace_call_reports(tenant_id, limit=200)
    total_calls = len(records)
    total_duration = 0
    provider_totals = {
        "vapi": 0.0,
        "llm": 0.0,
        "stt": 0.0,
        "tts": 0.0,
        "transport": 0.0,
    }
    per_call_costs: list[dict] = []
    daily_buckets: dict[str, dict] = {}

    for rec in records:
        dur = int(rec.get("duration_seconds") or 0)
        total_duration += dur
        structured = rec.get("structured_data")
        if not isinstance(structured, dict):
            structured = _safe_json_loads(structured, {})
        cb = rec.get("cost_breakdown")
        if not isinstance(cb, dict):
            cb = _compute_call_cost_breakdown(dur, structured if isinstance(structured, dict) else {})

        provider_totals["vapi"] += float(cb.get("vapi_usd", 0) or 0)
        provider_totals["llm"] += float(cb.get("llm_usd", 0) or 0)
        provider_totals["stt"] += float(cb.get("stt_usd", 0) or 0)
        provider_totals["tts"] += float(cb.get("tts_usd", 0) or 0)
        provider_totals["transport"] += float(cb.get("transport_usd", 0) or 0)

        call_total_usd = float(cb.get("total_usd", 0) or 0)
        created_at = str(rec.get("created_at") or "")
        day_label = created_at[:10] if len(created_at) >= 10 else "Recent"
        bucket = daily_buckets.setdefault(day_label, {"label": day_label, "calls": 0, "cost_usd": 0.0, "minutes": 0.0})
        bucket["calls"] += 1
        bucket["cost_usd"] = round(bucket["cost_usd"] + call_total_usd, 4)
        bucket["minutes"] = round(bucket["minutes"] + dur / 60.0, 2)

        per_call_costs.append(
            {
                "call_id": rec.get("call_id") or "",
                "caller_name": rec.get("caller_name") or "Guest",
                "created_at": created_at,
                "duration_seconds": dur,
                "outcome": rec.get("call_outcome") or "unknown",
                "sentiment": rec.get("sentiment") or "neutral",
                "total_cost_usd": round(call_total_usd, 4),
                "total_cost_cents": int(round(call_total_usd * 100)),
                "provider_breakdown": cb,
                "source": rec.get("source") or "local_store",
            }
        )

    total_cost_usd = round(sum(provider_totals.values()), 4)
    avg_cost_usd = round(total_cost_usd / total_calls, 4) if total_calls else 0.0
    by_provider = [
        {"provider": "OmniVoice Engine", "key": "vapi", "cost_usd": round(provider_totals["vapi"], 4)},
        {"provider": "LLM Reasoning Engine", "key": "llm", "cost_usd": round(provider_totals["llm"], 4)},
        {"provider": "Neural Speech HD", "key": "stt", "cost_usd": round(provider_totals["stt"], 4)},
        {"provider": "HD Voice Synthesis", "key": "tts", "cost_usd": round(provider_totals["tts"], 4)},
        {"provider": "Cloud Telephony", "key": "transport", "cost_usd": round(provider_totals["transport"], 4)},
    ]
    trends = sorted(daily_buckets.values(), key=lambda b: b["label"])[-14:]

    return {
        "tenant_id": tenant_id,
        "totals": {
            "total_calls": total_calls,
            "total_duration_seconds": total_duration,
            "total_minutes": round(total_duration / 60.0, 2),
            "total_cost_usd": total_cost_usd,
            "total_cost_cents": int(round(total_cost_usd * 100)),
            "avg_cost_per_call_usd": avg_cost_usd,
        },
        "by_provider": by_provider,
        "per_call_costs": per_call_costs,
        "trends": trends,
    }
