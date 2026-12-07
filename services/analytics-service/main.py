"""Standalone FastAPI microservice for Vapi call-minute tracking, ClickHouse ingestion,
automated daily/monthly audit reports, and lead-scoring metrics.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import threading
import uuid
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Literal

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Query, status
from pydantic import BaseModel, Field


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _utc_iso() -> str:
    return _utc_now().isoformat()


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _require_internal_ingress(
    x_omni_ingress_key: str | None = Header(default=None, alias="X-Omni-Ingress-Key"),
) -> None:
    if not _env_bool("OMNI_REQUIRE_INGRESS", default=False):
        return
    expected = os.getenv("OMNI_INGRESS_KEY", "").strip()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="OMNI_INGRESS_KEY is not configured",
        )
    if not x_omni_ingress_key or not hmac.compare_digest(x_omni_ingress_key, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-Omni-Ingress-Key",
        )


def _lead_tier(score: float) -> Literal["hot", "warm", "cold"]:
    if score >= 75.0:
        return "hot"
    if score >= 45.0:
        return "warm"
    return "cold"


def _compute_lead_score(
    explicit_score: float | None,
    event_type: str,
    duration_seconds: float,
    metadata: dict[str, Any],
) -> float:
    if explicit_score is not None:
        return round(max(0.0, min(100.0, explicit_score)), 2)

    base = 35.0
    lowered = event_type.lower()
    if any(token in lowered for token in ("booked", "appointment", "payment", "confirmed")):
        base += 45.0
    elif any(token in lowered for token in ("reschedule", "quote", "inquiry", "call_completed")):
        base += 25.0
    elif any(token in lowered for token in ("missed", "hangup", "opt_out")):
        base -= 15.0

    if duration_seconds >= 120:
        base += 15.0
    elif duration_seconds >= 45:
        base += 8.0

    if metadata.get("repeat_caller"):
        base += 10.0
    if metadata.get("booked"):
        base += 20.0

    return round(max(0.0, min(100.0, base)), 2)


class AnalyticsEventIn(BaseModel):
    tenant_id: str = Field(..., min_length=1, max_length=128)
    event_type: str = Field(..., min_length=1, max_length=128)
    channel: str = Field(default="voice", min_length=1, max_length=64)
    call_id: str | None = Field(default=None, max_length=128)
    lead_id: str | None = Field(default=None, max_length=128)
    duration_seconds: float = Field(default=0.0, ge=0.0)
    lead_score: float | None = Field(default=None, ge=0.0, le=100.0)
    sentiment: Literal["positive", "neutral", "negative"] = "neutral"
    occurred_at: datetime | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class CallMinutesIn(BaseModel):
    tenant_id: str = Field(..., min_length=1, max_length=128)
    call_id: str = Field(..., min_length=1, max_length=128)
    duration_seconds: float = Field(..., ge=0.0)
    assistant_id: str | None = Field(default=None, max_length=128)
    call_status: Literal["completed", "failed", "no_answer", "transferred"] = "completed"
    cost_usd: float = Field(default=0.0, ge=0.0)
    recorded_at: datetime | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class AuditReportRequest(BaseModel):
    tenant_id: str = Field(..., min_length=1, max_length=128)
    period: Literal["daily", "monthly"] = "daily"
    period_key: str | None = Field(
        default=None,
        description="Optional YYYY-MM-DD (daily) or YYYY-MM (monthly) filter",
        max_length=32,
    )
    include_events: bool = False


class AnalyticsStore:
    """Thread-safe in-memory store with optional ClickHouse HTTP sink."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._events: list[dict[str, Any]] = []
        self._call_records: list[dict[str, Any]] = []
        self._reports: dict[str, dict[str, Any]] = {}

    def _clickhouse_config(self) -> tuple[str, str, str, str, str] | None:
        url = os.getenv("CLICKHOUSE_URL", "").strip().rstrip("/")
        if not url:
            return None
        database = os.getenv("CLICKHOUSE_DATABASE", "omnivoice").strip()
        table = os.getenv("CLICKHOUSE_TABLE", "analytics_events").strip()
        user = os.getenv("CLICKHOUSE_USER", "default").strip()
        password = os.getenv("CLICKHOUSE_PASSWORD", "").strip()
        return url, database, table, user, password

    async def _push_to_clickhouse(self, row: dict[str, Any]) -> tuple[bool, str | None]:
        cfg = self._clickhouse_config()
        if not cfg:
            return False, "CLICKHOUSE_URL not configured; buffered locally"

        url, database, table, user, password = cfg
        query = f"INSERT INTO {database}.{table} FORMAT JSONEachRow"
        payload = json.dumps(
            {
                "event_id": row["event_id"],
                "tenant_id": row["tenant_id"],
                "event_type": row["event_type"],
                "channel": row["channel"],
                "call_id": row.get("call_id") or "",
                "lead_id": row.get("lead_id") or "",
                "duration_seconds": row["duration_seconds"],
                "lead_score": row["lead_score"],
                "lead_tier": row["lead_tier"],
                "sentiment": row["sentiment"],
                "occurred_at": row["occurred_at"],
                "metadata_json": json.dumps(row.get("metadata", {})),
            }
        )
        headers = {"Content-Type": "application/x-ndjson"}
        auth = (user, password) if password else None
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                resp = await client.post(
                    url,
                    params={"query": query},
                    content=payload,
                    headers=headers,
                    auth=auth,
                )
                if 200 <= resp.status_code < 300:
                    return True, None
                return False, f"ClickHouse HTTP {resp.status_code}"
        except httpx.HTTPError as exc:
            return False, f"ClickHouse unreachable: {exc.__class__.__name__}"

    async def ingest_event(self, payload: AnalyticsEventIn) -> dict[str, Any]:
        occurred_at = (payload.occurred_at or _utc_now()).astimezone(timezone.utc).isoformat()
        score = _compute_lead_score(
            payload.lead_score,
            payload.event_type,
            payload.duration_seconds,
            payload.metadata,
        )
        record = {
            "event_id": f"evt_{uuid.uuid4().hex[:16]}",
            "tenant_id": payload.tenant_id,
            "event_type": payload.event_type,
            "channel": payload.channel,
            "call_id": payload.call_id,
            "lead_id": payload.lead_id,
            "duration_seconds": round(payload.duration_seconds, 2),
            "lead_score": score,
            "lead_tier": _lead_tier(score),
            "sentiment": payload.sentiment,
            "occurred_at": occurred_at,
            "metadata": payload.metadata,
        }
        synced, sync_note = await self._push_to_clickhouse(record)
        record["clickhouse_synced"] = synced
        if sync_note:
            record["clickhouse_note"] = sync_note

        with self._lock:
            self._events.append(record)
        return record

    def list_events(
        self,
        tenant_id: str | None = None,
        event_type: str | None = None,
        channel: str | None = None,
        limit: int = 50,
    ) -> list[dict[str, Any]]:
        with self._lock:
            items = list(self._events)
        if tenant_id:
            items = [e for e in items if e["tenant_id"] == tenant_id]
        if event_type:
            items = [e for e in items if e["event_type"] == event_type]
        if channel:
            items = [e for e in items if e["channel"] == channel]
        return items[-limit:][::-1]

    async def record_call_minutes(self, payload: CallMinutesIn) -> dict[str, Any]:
        recorded_at = (payload.recorded_at or _utc_now()).astimezone(timezone.utc).isoformat()
        minutes = round(payload.duration_seconds / 60.0, 4)
        record = {
            "record_id": f"call_{uuid.uuid4().hex[:16]}",
            "tenant_id": payload.tenant_id,
            "call_id": payload.call_id,
            "assistant_id": payload.assistant_id,
            "call_status": payload.call_status,
            "duration_seconds": round(payload.duration_seconds, 2),
            "billable_minutes": minutes,
            "cost_usd": round(payload.cost_usd, 4),
            "recorded_at": recorded_at,
            "metadata": payload.metadata,
        }
        with self._lock:
            self._call_records.append(record)

        await self.ingest_event(
            AnalyticsEventIn(
                tenant_id=payload.tenant_id,
                event_type=f"vapi_call_{payload.call_status}",
                channel="voice",
                call_id=payload.call_id,
                duration_seconds=payload.duration_seconds,
                metadata={
                    **payload.metadata,
                    "billable_minutes": minutes,
                    "cost_usd": record["cost_usd"],
                    "assistant_id": payload.assistant_id,
                },
            )
        )
        return record

    def get_call_minutes_summary(self, tenant_id: str | None = None) -> dict[str, Any]:
        with self._lock:
            records = list(self._call_records)
        if tenant_id:
            records = [r for r in records if r["tenant_id"] == tenant_id]

        total_calls = len(records)
        total_seconds = round(sum(r["duration_seconds"] for r in records), 2)
        total_minutes = round(sum(r["billable_minutes"] for r in records), 4)
        total_cost = round(sum(r["cost_usd"] for r in records), 4)
        avg_seconds = round(total_seconds / total_calls, 2) if total_calls else 0.0

        by_tenant: dict[str, dict[str, Any]] = defaultdict(
            lambda: {"calls": 0, "minutes": 0.0, "cost_usd": 0.0}
        )
        for rec in records:
            bucket = by_tenant[rec["tenant_id"]]
            bucket["calls"] += 1
            bucket["minutes"] = round(bucket["minutes"] + rec["billable_minutes"], 4)
            bucket["cost_usd"] = round(bucket["cost_usd"] + rec["cost_usd"], 4)

        return {
            "tenant_id": tenant_id or "all",
            "total_calls": total_calls,
            "total_seconds": total_seconds,
            "total_minutes": total_minutes,
            "average_call_seconds": avg_seconds,
            "total_cost_usd": total_cost,
            "by_tenant": dict(by_tenant),
            "recent_calls": records[-20:][::-1],
        }

    def generate_report(self, req: AuditReportRequest) -> dict[str, Any]:
        now = _utc_now()
        period_key = req.period_key or (
            now.strftime("%Y-%m-%d") if req.period == "daily" else now.strftime("%Y-%m")
        )

        with self._lock:
            events = [
                e
                for e in self._events
                if e["tenant_id"] == req.tenant_id and e["occurred_at"].startswith(period_key)
            ]
            calls = [
                c
                for c in self._call_records
                if c["tenant_id"] == req.tenant_id and c["recorded_at"].startswith(period_key)
            ]

        channel_counts: dict[str, int] = defaultdict(int)
        tier_counts = {"hot": 0, "warm": 0, "cold": 0}
        scores: list[float] = []
        booked_count = 0
        for ev in events:
            channel_counts[ev["channel"]] += 1
            tier_counts[ev["lead_tier"]] += 1
            scores.append(ev["lead_score"])
            if "booked" in ev["event_type"].lower() or ev["metadata"].get("booked"):
                booked_count += 1

        total_minutes = round(sum(c["billable_minutes"] for c in calls), 4)
        total_cost = round(sum(c["cost_usd"] for c in calls), 4)
        avg_lead_score = round(sum(scores) / len(scores), 2) if scores else 0.0
        conversion_rate = round((booked_count / len(events)) * 100.0, 2) if events else 0.0

        findings: list[str] = []
        if not calls and not events:
            findings.append("No recorded Vapi calls or events for the selected period.")
        if calls and any(c["call_status"] == "failed" for c in calls):
            failed_calls = sum(1 for c in calls if c["call_status"] == "failed")
            findings.append(f"Detected {failed_calls} failed Vapi call(s); verify webhook/SIP health.")
        if tier_counts["hot"] > 0:
            findings.append(f"{tier_counts['hot']} hot lead(s) scored >= 75 ready for immediate follow-up.")

        digest_src = f"{req.tenant_id}:{req.period}:{period_key}:{len(events)}:{total_minutes}"
        report = {
            "report_id": f"rep_{uuid.uuid4().hex[:14]}",
            "tenant_id": req.tenant_id,
            "period": req.period,
            "period_key": period_key,
            "generated_at": now.isoformat(),
            "audit_checksum": hashlib.sha256(digest_src.encode()).hexdigest()[:16],
            "summary": {
                "total_events": len(events),
                "channels": dict(channel_counts),
                "booked_events": booked_count,
                "conversion_rate_pct": conversion_rate,
            },
            "call_minutes": {
                "total_calls": len(calls),
                "total_minutes": total_minutes,
                "total_cost_usd": total_cost,
            },
            "lead_scoring": {
                "average_score": avg_lead_score,
                "tiers": tier_counts,
            },
            "audit_findings": findings,
        }
        if req.include_events:
            report["events"] = events[-100:]

        with self._lock:
            self._reports[report["report_id"]] = report
        return report

    def stats(self) -> dict[str, Any]:
        with self._lock:
            return {
                "events_buffered": len(self._events),
                "call_records": len(self._call_records),
                "reports_generated": len(self._reports),
                "clickhouse_configured": self._clickhouse_config() is not None,
            }


store = AnalyticsStore()
app = FastAPI(
    title="OmniVoice Analytics Service",
    version="1.0.0",
    description="Standalone microservice for Vapi call minutes, ClickHouse events, audit reports, and lead scoring.",
)


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "analytics-service",
        "timestamp": _utc_iso(),
        **store.stats(),
    }


@app.post("/v1/analytics/events", status_code=status.HTTP_202_ACCEPTED, dependencies=[Depends(_require_internal_ingress)])
async def ingest_event(payload: AnalyticsEventIn) -> dict[str, Any]:
    record = await store.ingest_event(payload)
    return {"accepted": True, "event": record}


@app.get("/v1/analytics/events", dependencies=[Depends(_require_internal_ingress)])
async def list_events(
    tenant_id: str | None = Query(default=None),
    event_type: str | None = Query(default=None),
    channel: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=500),
) -> dict[str, Any]:
    events = store.list_events(
        tenant_id=tenant_id,
        event_type=event_type,
        channel=channel,
        limit=limit,
    )
    return {"count": len(events), "events": events}


@app.post("/v1/analytics/call-minutes", status_code=status.HTTP_201_CREATED, dependencies=[Depends(_require_internal_ingress)])
async def record_call_minutes(payload: CallMinutesIn) -> dict[str, Any]:
    record = await store.record_call_minutes(payload)
    return {"recorded": True, "call_record": record}


@app.get("/v1/analytics/call-minutes", dependencies=[Depends(_require_internal_ingress)])
async def get_call_minutes(tenant_id: str | None = Query(default=None)) -> dict[str, Any]:
    return store.get_call_minutes_summary(tenant_id=tenant_id)


@app.post("/v1/analytics/reports/generate", dependencies=[Depends(_require_internal_ingress)])
async def generate_audit_report(payload: AuditReportRequest) -> dict[str, Any]:
    return store.generate_report(payload)
