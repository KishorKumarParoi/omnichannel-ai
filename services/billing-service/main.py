"""Standalone FastAPI microservice for Standard/Advanced plan entitlements,
20% Vapi commission top-up ledger, and salon customer payment-link/invoice creation.
"""

from __future__ import annotations

import hmac
import os
import threading
import uuid
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Query, status
from pydantic import BaseModel, Field

VAPI_COMMISSION_RATE = 0.20

PLAN_CATALOG: dict[str, dict[str, Any]] = {
    "standard": {
        "plan": "standard",
        "monthly_price_usd": 99.0,
        "included_vapi_minutes": 300,
        "vapi_commission_rate": VAPI_COMMISSION_RATE,
        "features": {
            "voice_receptionist": True,
            "whatsapp_sms": True,
            "google_calendar": True,
            "payment_links": True,
            "custom_brand_voice": False,
            "clickhouse_analytics": False,
            "erp_inventory": False,
            "multi_staff_rbac": False,
            "ai_executive_assistant": False,
        },
    },
    "advanced": {
        "plan": "advanced",
        "monthly_price_usd": 249.0,
        "included_vapi_minutes": 1500,
        "vapi_commission_rate": VAPI_COMMISSION_RATE,
        "features": {
            "voice_receptionist": True,
            "whatsapp_sms": True,
            "google_calendar": True,
            "payment_links": True,
            "custom_brand_voice": True,
            "clickhouse_analytics": True,
            "erp_inventory": True,
            "multi_staff_rbac": True,
            "ai_executive_assistant": True,
        },
    },
}


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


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


class EntitlementUpdateIn(BaseModel):
    plan: Literal["standard", "advanced"]
    feature_overrides: dict[str, bool] = Field(default_factory=dict)


class VapiTopupIn(BaseModel):
    tenant_id: str = Field(..., min_length=1, max_length=128)
    amount_usd: float = Field(..., gt=0.0, le=100000.0)
    payment_reference: str | None = Field(default=None, max_length=128)
    initiated_by: str | None = Field(default=None, max_length=128)
    notes: str | None = Field(default=None, max_length=500)


class PaymentLinkIn(BaseModel):
    tenant_id: str = Field(..., min_length=1, max_length=128)
    customer_name: str = Field(..., min_length=1, max_length=128)
    customer_email: str | None = Field(default=None, max_length=254)
    service_name: str = Field(..., min_length=1, max_length=200)
    amount_usd: float = Field(..., gt=0.0, le=100000.0)
    currency: str = Field(default="USD", min_length=3, max_length=3)
    appointment_id: str | None = Field(default=None, max_length=128)
    due_date: str | None = Field(default=None, max_length=32)
    notes: str | None = Field(default=None, max_length=500)


class BillingStore:
    """Thread-safe in-memory store for tenant entitlements, Vapi top-up ledger, and payment links."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._tenant_plans: dict[str, dict[str, Any]] = {}
        self._topup_ledger: list[dict[str, Any]] = []
        self._vapi_balances: dict[str, float] = defaultdict(float)
        self._vapi_commissions: dict[str, float] = defaultdict(float)
        self._payment_links: list[dict[str, Any]] = []

    def get_entitlements(self, tenant_id: str) -> dict[str, Any]:
        with self._lock:
            cfg = self._tenant_plans.get(tenant_id, {"plan": "standard", "feature_overrides": {}})
            plan_name = cfg["plan"]
            base = PLAN_CATALOG[plan_name]
            features = {**base["features"], **cfg.get("feature_overrides", {})}
            return {
                "tenant_id": tenant_id,
                "plan": plan_name,
                "monthly_price_usd": base["monthly_price_usd"],
                "included_vapi_minutes": base["included_vapi_minutes"],
                "vapi_commission_rate": VAPI_COMMISSION_RATE,
                "vapi_credit_balance_usd": round(self._vapi_balances[tenant_id], 2),
                "total_vapi_commission_usd": round(self._vapi_commissions[tenant_id], 2),
                "features": features,
            }

    def set_entitlements(self, tenant_id: str, payload: EntitlementUpdateIn) -> dict[str, Any]:
        with self._lock:
            self._tenant_plans[tenant_id] = {
                "plan": payload.plan,
                "feature_overrides": dict(payload.feature_overrides),
                "updated_at": _utc_iso(),
            }
        return self.get_entitlements(tenant_id)

    def record_vapi_topup(self, payload: VapiTopupIn) -> dict[str, Any]:
        gross = round(payload.amount_usd, 2)
        commission = round(gross * VAPI_COMMISSION_RATE, 2)
        net_credit = round(gross - commission, 2)

        with self._lock:
            new_balance = round(self._vapi_balances[payload.tenant_id] + net_credit, 2)
            self._vapi_balances[payload.tenant_id] = new_balance
            self._vapi_commissions[payload.tenant_id] = round(
                self._vapi_commissions[payload.tenant_id] + commission, 2
            )
            entry = {
                "ledger_id": f"topup_{uuid.uuid4().hex[:16]}",
                "tenant_id": payload.tenant_id,
                "gross_amount_usd": gross,
                "commission_rate": VAPI_COMMISSION_RATE,
                "commission_usd": commission,
                "net_vapi_credit_usd": net_credit,
                "balance_after_usd": new_balance,
                "payment_reference": payload.payment_reference or f"ref_{uuid.uuid4().hex[:10]}",
                "initiated_by": payload.initiated_by,
                "notes": payload.notes,
                "created_at": _utc_iso(),
            }
            self._topup_ledger.append(entry)
        return entry

    def list_vapi_topups(self, tenant_id: str | None = None) -> dict[str, Any]:
        with self._lock:
            entries = list(self._topup_ledger)
            if tenant_id:
                entries = [e for e in entries if e["tenant_id"] == tenant_id]
                balance = round(self._vapi_balances[tenant_id], 2)
                commission_total = round(self._vapi_commissions[tenant_id], 2)
            else:
                balance = round(sum(self._vapi_balances.values()), 2)
                commission_total = round(sum(self._vapi_commissions.values()), 2)
        return {
            "tenant_id": tenant_id or "all",
            "vapi_credit_balance_usd": balance,
            "total_commission_usd": commission_total,
            "entries": entries[::-1],
        }

    def create_payment_link(self, payload: PaymentLinkIn) -> dict[str, Any]:
        base_url = os.getenv("PAYMENT_LINK_BASE_URL", "https://pay.omnivoice.chat/inv").rstrip("/")
        invoice_id = f"inv_{uuid.uuid4().hex[:12]}"
        payment_link_id = f"plink_{uuid.uuid4().hex[:14]}"
        amount = round(payload.amount_usd, 2)

        record = {
            "payment_link_id": payment_link_id,
            "invoice_id": invoice_id,
            "tenant_id": payload.tenant_id,
            "customer_name": payload.customer_name,
            "customer_email": payload.customer_email,
            "service_name": payload.service_name,
            "amount_usd": amount,
            "currency": payload.currency.upper(),
            "appointment_id": payload.appointment_id,
            "due_date": payload.due_date,
            "notes": payload.notes,
            "status": "pending",
            "payment_url": f"{base_url}/{invoice_id}",
            "created_at": _utc_iso(),
        }
        with self._lock:
            self._payment_links.append(record)
        return record

    def list_payment_links(
        self,
        tenant_id: str | None = None,
        link_status: str | None = None,
    ) -> list[dict[str, Any]]:
        with self._lock:
            items = list(self._payment_links)
        if tenant_id:
            items = [item for item in items if item["tenant_id"] == tenant_id]
        if link_status:
            items = [item for item in items if item["status"] == link_status]
        return items[::-1]

    def stats(self) -> dict[str, Any]:
        with self._lock:
            return {
                "tenants_configured": len(self._tenant_plans),
                "topup_entries": len(self._topup_ledger),
                "payment_links": len(self._payment_links),
            }


store = BillingStore()
app = FastAPI(
    title="OmniVoice Billing Service",
    version="1.0.0",
    description="Standalone microservice for plan entitlements, 20% Vapi commission top-ups, and salon payment links.",
)


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "billing-service",
        "timestamp": _utc_iso(),
        **store.stats(),
    }


@app.get("/v1/billing/entitlements/{tenant_id}", dependencies=[Depends(_require_internal_ingress)])
async def get_entitlements(tenant_id: str) -> dict[str, Any]:
    return store.get_entitlements(tenant_id)


@app.put("/v1/billing/entitlements/{tenant_id}", dependencies=[Depends(_require_internal_ingress)])
async def update_entitlements(tenant_id: str, payload: EntitlementUpdateIn) -> dict[str, Any]:
    return store.set_entitlements(tenant_id, payload)


@app.post("/v1/billing/vapi-topup", status_code=status.HTTP_201_CREATED, dependencies=[Depends(_require_internal_ingress)])
async def create_vapi_topup(payload: VapiTopupIn) -> dict[str, Any]:
    entry = store.record_vapi_topup(payload)
    return {"recorded": True, "ledger_entry": entry}


@app.get("/v1/billing/vapi-topup", dependencies=[Depends(_require_internal_ingress)])
async def get_vapi_topups(tenant_id: str | None = Query(default=None)) -> dict[str, Any]:
    return store.list_vapi_topups(tenant_id=tenant_id)


@app.post("/v1/billing/payment-links", status_code=status.HTTP_201_CREATED, dependencies=[Depends(_require_internal_ingress)])
async def create_payment_link(payload: PaymentLinkIn) -> dict[str, Any]:
    link = store.create_payment_link(payload)
    return {"created": True, "payment_link": link}


@app.get("/v1/billing/payment-links", dependencies=[Depends(_require_internal_ingress)])
async def list_payment_links(
    tenant_id: str | None = Query(default=None),
    link_status: str | None = Query(default=None, alias="status"),
) -> dict[str, Any]:
    links = store.list_payment_links(tenant_id=tenant_id, link_status=link_status)
    return {"count": len(links), "payment_links": links}
