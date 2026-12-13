"""Zero-touch multi-tenant phone number auto-assignment & OmniVoice Number Pool.

Sourcing priority:
1. Atomic claim from pre-purchased `platform_number_pool` inventory (instant, zero double-assign).
2. Live carrier fallback when pool is empty:
   - Telnyx Numbers API (`TELNYX_API_KEY`)
   - Twilio IncomingPhoneNumbers API (`TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN`)
3. Honest `pool_empty` status when pool is empty and no live carrier credentials exist
   (never fabricates fake phone numbers or blocks customer signup).

Zero-touch wiring on assignment:
- Persists row in `workspace_telnyx_numbers`
- Creates or binds the workspace's default AI Receptionist in `workspace_ai_agents`
- Attaches primary number in `tenant_integrations.telephony_number`
- Imports & links the number in the Voice Engine with tenant webhook URLs when configured
"""

from __future__ import annotations

import logging
import os
import re
import uuid
from datetime import datetime, timezone
from typing import Any

import httpx

from backend.database import (
    DBConnectionContext,
    get_tenant_integrations,
    init_db,
    save_tenant_integrations,
)
from backend.tenant_provider_keys import (
    resolve_tenant_telnyx_credentials,
    resolve_tenant_vapi_credentials,
)
from backend.workspace_suite import (
    create_workspace_agent,
    init_workspace_suite_tables,
    list_workspace_agents,
)

logger = logging.getLogger("PhoneAutoAssign")

_E164_RE = re.compile(r"^\+[1-9]\d{6,14}$")


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _public_base_url() -> str:
    return (
        os.getenv("PUBLIC_BASE_URL")
        or os.getenv("OMNIVOICE_BASE_URL")
        or "https://omnivoice.chat"
    ).rstrip("/")


def normalize_e164(raw: str) -> str:
    """Normalize a phone string to strict E.164 format (+14155550199) or empty string if invalid."""
    cleaned = re.sub(r"[\s\-().]+", "", (raw or "").strip())
    if not cleaned:
        return ""
    if cleaned.startswith("00"):
        cleaned = "+" + cleaned[2:]
    elif not cleaned.startswith("+") and cleaned.isdigit():
        if len(cleaned) == 10:
            cleaned = "+1" + cleaned
        elif len(cleaned) == 11 and cleaned.startswith("1"):
            cleaned = "+" + cleaned
        else:
            cleaned = "+" + cleaned
    return cleaned if _E164_RE.match(cleaned) else ""


def extract_area_code(phone_e164: str) -> str:
    digits = re.sub(r"\D", "", phone_e164 or "")
    if len(digits) == 11 and digits.startswith("1"):
        return digits[1:4]
    if len(digits) >= 6:
        return digits[2:5]
    return ""


def init_number_pool_table() -> None:
    """Create `platform_number_pool` idempotently in SQLite and PostgreSQL."""
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS platform_number_pool (
                id TEXT PRIMARY KEY,
                phone_number TEXT NOT NULL UNIQUE,
                country TEXT NOT NULL DEFAULT 'US',
                area_code TEXT NOT NULL DEFAULT '',
                carrier TEXT NOT NULL DEFAULT 'managed_pool',
                carrier_number_id TEXT NOT NULL DEFAULT '',
                voice_engine_number_id TEXT NOT NULL DEFAULT '',
                monthly_cost_usd REAL NOT NULL DEFAULT 1.50,
                status TEXT NOT NULL DEFAULT 'available',
                assigned_tenant_id TEXT NOT NULL DEFAULT '',
                assigned_at TEXT NOT NULL DEFAULT '',
                notes TEXT NOT NULL DEFAULT '',
                created_by TEXT NOT NULL DEFAULT 'founder',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )"""
        )


def get_carrier_readiness() -> dict[str, Any]:
    """Report which live carrier & voice-engine connectors are configured (never leaks secrets)."""
    telnyx_ready = bool((os.getenv("TELNYX_API_KEY") or "").strip())
    twilio_ready = bool(
        (os.getenv("TWILIO_ACCOUNT_SID") or "").strip()
        and (os.getenv("TWILIO_AUTH_TOKEN") or "").strip()
    )
    voice_engine_ready = bool(
        (os.getenv("VAPI_API_KEY") or os.getenv("VAPI_PRIVATE_API_KEY") or "").strip()
    )
    return {
        "primary_carrier_ready": telnyx_ready,
        "secondary_carrier_ready": twilio_ready,
        "any_carrier_ready": telnyx_ready or twilio_ready,
        "voice_engine_ready": voice_engine_ready,
        "offline_mode": os.getenv("OFFLINE_AI_ONLY") == "1",
    }


def add_numbers_to_pool(
    items: list[dict[str, Any]],
    *,
    actor: str = "founder",
) -> dict[str, Any]:
    """Add one or more pre-purchased E.164 numbers to `platform_number_pool`."""
    init_number_pool_table()
    now = _utc_now_iso()
    added: list[dict[str, Any]] = []
    skipped: list[dict[str, str]] = []

    with DBConnectionContext() as db:
        for item in items:
            raw_num = str(item.get("phone_number") or item.get("number") or "").strip()
            e164 = normalize_e164(raw_num)
            if not e164:
                skipped.append({"phone_number": raw_num, "reason": "invalid_e164"})
                continue

            existing = db.execute(
                "SELECT id, status, assigned_tenant_id FROM platform_number_pool WHERE phone_number = ? LIMIT 1",
                (e164,),
            ).fetchone()
            if existing:
                skipped.append({"phone_number": e164, "reason": "already_in_pool"})
                continue

            rec_id = f"pool_{uuid.uuid4().hex[:12]}"
            country = str(item.get("country") or "US").strip().upper()[:8] or "US"
            area_code = str(item.get("area_code") or "").strip() or extract_area_code(e164)
            carrier = str(item.get("carrier") or "managed_pool").strip().lower() or "managed_pool"
            carrier_number_id = str(item.get("carrier_number_id") or "").strip()
            monthly_cost = float(item.get("monthly_cost_usd") or 1.50)
            notes = str(item.get("notes") or "").strip()[:240]

            db.execute(
                """INSERT INTO platform_number_pool (
                    id, phone_number, country, area_code, carrier, carrier_number_id,
                    voice_engine_number_id, monthly_cost_usd, status, assigned_tenant_id,
                    assigned_at, notes, created_by, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, '', ?, 'available', '', '', ?, ?, ?, ?)""",
                (
                    rec_id,
                    e164,
                    country,
                    area_code,
                    carrier,
                    carrier_number_id,
                    monthly_cost,
                    notes,
                    actor,
                    now,
                    now,
                ),
            )
            added.append(
                {
                    "id": rec_id,
                    "phone_number": e164,
                    "country": country,
                    "area_code": area_code,
                    "monthly_cost_usd": monthly_cost,
                    "status": "available",
                }
            )

    summary = list_pool_numbers()
    return {
        "status": "success",
        "added_count": len(added),
        "skipped_count": len(skipped),
        "added": added,
        "skipped": skipped,
        "summary": summary["summary"],
    }


def list_pool_numbers(status_filter: str = "") -> dict[str, Any]:
    """List pool numbers with white-labeled metadata and live inventory counts."""
    init_number_pool_table()
    clean_filter = (status_filter or "").strip().lower()
    with DBConnectionContext() as db:
        if clean_filter:
            db.execute(
                "SELECT * FROM platform_number_pool WHERE status = ? ORDER BY created_at DESC",
                (clean_filter,),
            )
        else:
            db.execute("SELECT * FROM platform_number_pool ORDER BY status ASC, created_at DESC")
        rows = [dict(r) for r in db.fetchall()]

        db.execute("SELECT status, COUNT(*) AS cnt FROM platform_number_pool GROUP BY status")
        counts_raw = db.fetchall()

    counts = {str(r["status"]): int(r["cnt"]) for r in counts_raw}
    available_cnt = counts.get("available", 0)
    assigned_cnt = counts.get("assigned", 0)
    released_cnt = counts.get("released", 0)
    total_cnt = sum(counts.values())

    sanitized_rows = [
        {
            "id": r["id"],
            "phone_number": r["phone_number"],
            "country": r["country"],
            "area_code": r["area_code"],
            "source_type": "Managed Pool" if r.get("carrier") == "managed_pool" else "Carrier Auto-Provisioned",
            "voice_engine_linked": bool(r.get("voice_engine_number_id")),
            "monthly_cost_usd": float(r.get("monthly_cost_usd") or 1.50),
            "status": r["status"],
            "assigned_tenant_id": r.get("assigned_tenant_id") or "",
            "assigned_at": r.get("assigned_at") or "",
            "notes": r.get("notes") or "",
            "created_at": r.get("created_at") or "",
        }
        for r in rows
    ]

    return {
        "status": "success",
        "numbers": sanitized_rows,
        "summary": {
            "total": total_cnt,
            "available": available_cnt,
            "assigned": assigned_cnt,
            "released": released_cnt,
            **get_carrier_readiness(),
        },
    }


def release_pool_number(pool_id: str) -> dict[str, Any]:
    """Release an assigned pool number back to `available` and detach it from its previous tenant."""
    init_number_pool_table()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        row = db.execute(
            "SELECT * FROM platform_number_pool WHERE id = ? LIMIT 1",
            (pool_id,),
        ).fetchone()
        if not row:
            return {"released": False, "reason": "not_found"}
        rec = dict(row)
        prev_tenant = str(rec.get("assigned_tenant_id") or "")
        phone_number = str(rec.get("phone_number") or "")
        db.execute(
            """UPDATE platform_number_pool
               SET status = 'available', assigned_tenant_id = '', assigned_at = '', updated_at = ?
               WHERE id = ?""",
            (now, pool_id),
        )
        if prev_tenant and phone_number:
            try:
                db.execute(
                    "DELETE FROM workspace_telnyx_numbers WHERE tenant_id = ? AND phone_number = ?",
                    (prev_tenant, phone_number),
                )
            except Exception:
                pass
    return {
        "released": True,
        "id": pool_id,
        "phone_number": phone_number,
        "previous_tenant_id": prev_tenant,
    }


def delete_pool_number(pool_id: str) -> dict[str, Any]:
    """Delete an unassigned number from `platform_number_pool`."""
    init_number_pool_table()
    with DBConnectionContext() as db:
        row = db.execute(
            "SELECT id, status, phone_number FROM platform_number_pool WHERE id = ? LIMIT 1",
            (pool_id,),
        ).fetchone()
        if not row:
            return {"deleted": False, "reason": "not_found"}
        if str(row["status"]) == "assigned":
            return {"deleted": False, "reason": "currently_assigned"}
        db.execute("DELETE FROM platform_number_pool WHERE id = ?", (pool_id,))
    return {"deleted": True, "id": pool_id, "phone_number": row["phone_number"]}


def _claim_available_pool_number(
    tenant_id: str,
    *,
    country: str = "US",
    area_code: str = "",
) -> dict[str, Any] | None:
    """Atomically claim one `available` number from `platform_number_pool`."""
    init_number_pool_table()
    clean_country = (country or "US").strip().upper() or "US"
    clean_area = (area_code or "").strip()
    now = _utc_now_iso()

    search_queries: list[tuple[str, tuple[Any, ...]]] = []
    if clean_area:
        search_queries.append(
            (
                "SELECT * FROM platform_number_pool WHERE status = 'available' AND country = ? AND area_code = ? ORDER BY created_at ASC LIMIT 5",
                (clean_country, clean_area),
            )
        )
    search_queries.append(
        (
            "SELECT * FROM platform_number_pool WHERE status = 'available' AND country = ? ORDER BY created_at ASC LIMIT 5",
            (clean_country,),
        )
    )
    search_queries.append(
        (
            "SELECT * FROM platform_number_pool WHERE status = 'available' ORDER BY created_at ASC LIMIT 5",
            (),
        )
    )

    with DBConnectionContext() as db:
        for sql, params in search_queries:
            candidates = [dict(r) for r in db.execute(sql, params).fetchall()]
            for cand in candidates:
                db.execute(
                    """UPDATE platform_number_pool
                       SET status = 'assigned', assigned_tenant_id = ?, assigned_at = ?, updated_at = ?
                       WHERE id = ? AND status = 'available'""",
                    (tenant_id, now, now, cand["id"]),
                )
                rowcount = getattr(db.cursor, "rowcount", 0)
                if rowcount == 1:
                    cand["status"] = "assigned"
                    cand["assigned_tenant_id"] = tenant_id
                    cand["assigned_at"] = now
                    return cand
    return None


def _live_purchase_from_telnyx(
    country: str = "US",
    area_code: str = "",
    tenant_id: str = "",
) -> dict[str, Any] | None:
    """Search & buy one phone number via Telnyx API when pool is empty."""
    telnyx_creds = resolve_tenant_telnyx_credentials(tenant_id)
    api_key = (telnyx_creds.get("api_key") or "").strip()
    if not api_key or os.getenv("OFFLINE_AI_ONLY") == "1" or os.getenv("PYTEST_CURRENT_TEST"):
        return None
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    params: dict[str, Any] = {
        "filter[country_code]": (country or "US").upper(),
        "filter[limit]": 3,
    }
    if area_code:
        params["filter[national_destination_code]"] = area_code
    try:
        with httpx.Client(timeout=12.0) as client:
            search_res = client.get(
                "https://api.telnyx.com/v2/available_phone_numbers",
                headers=headers,
                params=params,
            )
            if search_res.status_code >= 400:
                logger.warning("Telnyx number search HTTP %s", search_res.status_code)
                return None
            items = (search_res.json().get("data") or [])
            if not items:
                return None
            chosen = items[0]
            phone_num = normalize_e164(str(chosen.get("phone_number") or ""))
            if not phone_num:
                return None

            order_payload: dict[str, Any] = {"phone_numbers": [{"phone_number": phone_num}]}
            conn_id = (telnyx_creds.get("connection_id") or "").strip()
            msg_profile_id = (telnyx_creds.get("messaging_profile_id") or "").strip()
            if conn_id:
                order_payload["connection_id"] = conn_id
            if msg_profile_id:
                order_payload["messaging_profile_id"] = msg_profile_id

            order_res = client.post(
                "https://api.telnyx.com/v2/number_orders",
                headers=headers,
                json=order_payload,
            )
            if order_res.status_code >= 400:
                logger.warning("Telnyx number order HTTP %s", order_res.status_code)
                return None
            order_data = order_res.json().get("data") or {}
            return {
                "phone_number": phone_num,
                "country": (country or "US").upper(),
                "area_code": extract_area_code(phone_num),
                "carrier": "telnyx",
                "carrier_number_id": str(order_data.get("id") or ""),
                "monthly_cost_usd": 1.50,
            }
    except Exception as exc:
        logger.warning("Telnyx auto-purchase failed: %s", exc)
        return None


def _live_purchase_from_twilio(country: str = "US", area_code: str = "") -> dict[str, Any] | None:
    """Search & buy one phone number via Twilio API when pool & Telnyx are unavailable."""
    sid = (os.getenv("TWILIO_ACCOUNT_SID") or "").strip()
    token = (os.getenv("TWILIO_AUTH_TOKEN") or "").strip()
    if not (sid and token) or os.getenv("OFFLINE_AI_ONLY") == "1" or os.getenv("PYTEST_CURRENT_TEST"):
        return None
    base_url = _public_base_url()
    iso_country = (country or "US").upper()
    params: dict[str, Any] = {"PageSize": 3, "VoiceEnabled": "true", "SmsEnabled": "true"}
    if area_code:
        params["AreaCode"] = area_code
    try:
        with httpx.Client(timeout=12.0, auth=(sid, token)) as client:
            search_res = client.get(
                f"https://api.twilio.com/2010-04-01/Accounts/{sid}/AvailablePhoneNumbers/{iso_country}/Local.json",
                params=params,
            )
            if search_res.status_code >= 400:
                logger.warning("Twilio number search HTTP %s", search_res.status_code)
                return None
            avail = search_res.json().get("available_phone_numbers") or []
            if not avail:
                return None
            phone_num = normalize_e164(str(avail[0].get("phone_number") or ""))
            if not phone_num:
                return None

            buy_res = client.post(
                f"https://api.twilio.com/2010-04-01/Accounts/{sid}/IncomingPhoneNumbers.json",
                data={
                    "PhoneNumber": phone_num,
                    "FriendlyName": "OmniVoice Auto-Assigned",
                    "VoiceUrl": f"{base_url}/webhook/vapi-tools",
                    "SmsUrl": f"{base_url}/api/messaging/sms",
                },
            )
            if buy_res.status_code >= 400:
                logger.warning("Twilio number purchase HTTP %s", buy_res.status_code)
                return None
            buy_data = buy_res.json() or {}
            return {
                "phone_number": phone_num,
                "country": iso_country,
                "area_code": extract_area_code(phone_num),
                "carrier": "twilio",
                "carrier_number_id": str(buy_data.get("sid") or ""),
                "monthly_cost_usd": 1.50,
            }
    except Exception as exc:
        logger.warning("Twilio auto-purchase failed: %s", exc)
        return None


def _link_number_to_voice_engine(
    *,
    tenant_id: str,
    phone_number: str,
    carrier: str,
    business_name: str,
) -> dict[str, Any]:
    """Import/register the assigned number in Voice Engine & bind inbound webhook URL."""
    vapi_creds = resolve_tenant_vapi_credentials(tenant_id)
    api_key = (vapi_creds.get("api_key") or "").strip()
    if not api_key or os.getenv("OFFLINE_AI_ONLY") == "1" or os.getenv("PYTEST_CURRENT_TEST"):
        return {"linked": False, "voice_engine_number_id": "", "mode": "deferred"}

    base_url = _public_base_url()
    assistant_id = (vapi_creds.get("assistant_id") or "").strip()
    payload: dict[str, Any] = {
        "number": phone_number,
        "name": f"{business_name or tenant_id} Receptionist Line"[:40],
        "serverUrl": f"{base_url}/webhook/vapi-tools",
    }
    if assistant_id:
        payload["assistantId"] = assistant_id

    twilio_sid = (os.getenv("TWILIO_ACCOUNT_SID") or "").strip()
    twilio_token = (os.getenv("TWILIO_AUTH_TOKEN") or "").strip()
    if carrier == "twilio" and twilio_sid and twilio_token:
        payload["provider"] = "twilio"
        payload["twilioAccountSid"] = twilio_sid
        payload["twilioAuthToken"] = twilio_token
    else:
        payload["provider"] = "byo-phone-number"

    try:
        with httpx.Client(timeout=10.0) as client:
            resp = client.post(
                "https://api.vapi.ai/phone-number",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
            if 200 <= resp.status_code < 300:
                body = resp.json() or {}
                return {
                    "linked": True,
                    "voice_engine_number_id": str(body.get("id") or ""),
                    "mode": "live",
                }
            logger.warning("Voice engine phone import HTTP %s", resp.status_code)
            return {"linked": False, "voice_engine_number_id": "", "mode": f"http_{resp.status_code}"}
    except Exception as exc:
        logger.warning("Voice engine phone import failed: %s", exc)
        return {"linked": False, "voice_engine_number_id": "", "mode": "network_error"}


def _ensure_default_receptionist_agent(
    tenant_id: str,
    *,
    business_name: str,
    phone_number: str,
) -> dict[str, Any]:
    """Ensure the tenant has at least one active AI Receptionist bound to the assigned number."""
    init_workspace_suite_tables()
    agents = list_workspace_agents(tenant_id)
    if agents:
        primary = agents[0]
        try:
            with DBConnectionContext() as db:
                db.execute(
                    "UPDATE workspace_ai_agents SET assigned_number = ?, updated_at = ? WHERE id = ? AND tenant_id = ?",
                    (phone_number, _utc_now_iso(), primary["id"], tenant_id),
                )
        except Exception:
            pass
        return {
            "id": str(primary["id"]),
            "name": str(primary.get("name") or "AI Receptionist"),
            "created": False,
        }

    clean_biz = (business_name or "Your Business").strip() or "Your Business"
    created = create_workspace_agent(
        tenant_id,
        name=f"{clean_biz} AI Receptionist",
        role_title="24/7 Front Desk & Booking Concierge",
        agent_type="receptionist",
        assigned_number=phone_number,
        channels=["Voice", "WhatsApp", "Web"],
        greeting_script=f"Thank you for calling {clean_biz}! How can I help you book or manage an appointment today?",
        instructions=(
            f"You are the 24/7 AI Receptionist for {clean_biz}. Answer warmly, check availability, "
            "book or reschedule appointments, collect caller details, and escalate urgent issues to staff."
        ),
    )
    return {
        "id": str(created["id"]),
        "name": str(created["name"]),
        "created": True,
    }


def _ensure_workspace_number_columns(db: Any) -> None:
    """Postgres-safe extra columns check for `workspace_telnyx_numbers`."""
    cols_to_add = [
        ("assigned_agent", "TEXT NOT NULL DEFAULT ''"),
        ("label", "TEXT NOT NULL DEFAULT ''"),
        ("routing_mode", "TEXT NOT NULL DEFAULT 'inbound_ai'"),
    ]
    if getattr(db, "is_pg", False):
        for col, ddl in cols_to_add:
            db.execute(f"ALTER TABLE workspace_telnyx_numbers ADD COLUMN IF NOT EXISTS {col} {ddl}")
        return
    existing = {r["name"] for r in db.execute("PRAGMA table_info(workspace_telnyx_numbers)").fetchall()}
    for col, ddl in cols_to_add:
        if col not in existing:
            db.execute(f"ALTER TABLE workspace_telnyx_numbers ADD COLUMN {col} {ddl}")


def auto_assign_number_to_tenant(
    tenant_id: str,
    *,
    business_name: str = "",
    country: str = "US",
    area_code: str = "",
    actor: str = "auto_signup",
    force_new: bool = False,
) -> dict[str, Any]:
    """Idempotently auto-assign a phone number + default AI Receptionist + webhook routing to a customer tenant."""
    clean_tid = (tenant_id or "").strip()
    if not clean_tid:
        return {"assigned": False, "status": "invalid_tenant"}

    init_db()
    init_number_pool_table()
    now = _utc_now_iso()

    # 1. Idempotency check: if tenant already owns an active number, return it without consuming pool/carrier!
    if not force_new:
        with DBConnectionContext() as db:
            _ensure_workspace_number_columns(db)
            existing = db.execute(
                """SELECT * FROM workspace_telnyx_numbers
                   WHERE tenant_id = ? AND LOWER(COALESCE(status, 'active')) != 'disconnected'
                   ORDER BY created_at DESC LIMIT 1""",
                (clean_tid,),
            ).fetchone()
        if existing:
            ex = dict(existing)
            return {
                "assigned": True,
                "already_assigned": True,
                "status": "already_assigned",
                "source": "existing",
                "tenant_id": clean_tid,
                "phone_number": ex["phone_number"],
                "country": ex.get("country") or "US",
                "area_code": ex.get("area_code") or extract_area_code(ex["phone_number"]),
                "assigned_agent": ex.get("assigned_agent") or "",
                "number_id": ex["id"],
            }

    # 2. Source Step A: Atomic claim from pre-purchased OmniVoice Number Pool
    claimed = _claim_available_pool_number(clean_tid, country=country, area_code=area_code)
    source = "pool"
    pool_id = ""

    if claimed:
        pool_id = str(claimed["id"])
    else:
        # 3. Source Step B: Live carrier purchase fallback (Telnyx -> Twilio)
        live_bought = _live_purchase_from_telnyx(country=country, area_code=area_code, tenant_id=clean_tid)
        if live_bought:
            source = "carrier_primary"
        else:
            live_bought = _live_purchase_from_twilio(country=country, area_code=area_code)
            if live_bought:
                source = "carrier_secondary"

        if live_bought:
            pool_id = f"pool_{uuid.uuid4().hex[:12]}"
            claimed = {
                "id": pool_id,
                **live_bought,
                "status": "assigned",
                "assigned_tenant_id": clean_tid,
                "assigned_at": now,
            }
            with DBConnectionContext() as db:
                db.execute(
                    """INSERT INTO platform_number_pool (
                        id, phone_number, country, area_code, carrier, carrier_number_id,
                        voice_engine_number_id, monthly_cost_usd, status, assigned_tenant_id,
                        assigned_at, notes, created_by, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, '', ?, 'assigned', ?, ?, ?, ?, ?, ?)""",
                    (
                        pool_id,
                        claimed["phone_number"],
                        claimed["country"],
                        claimed["area_code"],
                        claimed["carrier"],
                        claimed["carrier_number_id"],
                        claimed["monthly_cost_usd"],
                        clean_tid,
                        now,
                        f"Auto-purchased via {source} for {clean_tid}",
                        actor,
                        now,
                        now,
                    ),
                )

    if not claimed:
        return {
            "assigned": False,
            "already_assigned": False,
            "status": "pool_empty",
            "source": "none",
            "tenant_id": clean_tid,
            "phone_number": "",
            "reason": (
                "No available numbers in OmniVoice Number Pool and no live carrier credentials configured. "
                "Add numbers in Founder Console -> Number Pool or configure carrier API keys."
            ),
            "carrier_readiness": get_carrier_readiness(),
        }

    phone_number = str(claimed["phone_number"])
    carrier = str(claimed.get("carrier") or "managed_pool")

    # 4. Zero-touch wiring: ensure default AI Receptionist agent exists and is bound to this number
    agent_info = _ensure_default_receptionist_agent(
        clean_tid,
        business_name=business_name,
        phone_number=phone_number,
    )

    # 5. Link number into Voice Engine + configure webhooks when live Voice Engine credentials exist
    voice_link = _link_number_to_voice_engine(
        tenant_id=clean_tid,
        phone_number=phone_number,
        carrier=carrier,
        business_name=business_name,
    )
    if voice_link.get("voice_engine_number_id") and pool_id:
        try:
            with DBConnectionContext() as db:
                db.execute(
                    "UPDATE platform_number_pool SET voice_engine_number_id = ?, updated_at = ? WHERE id = ?",
                    (voice_link["voice_engine_number_id"], _utc_now_iso(), pool_id),
                )
        except Exception:
            pass

    # 6. Persist in workspace_telnyx_numbers so Phone Numbers, Call Logs, Messaging, and MCP tools see it immediately
    ws_num_id = f"num_{uuid.uuid4().hex[:14]}"
    ext_ref = (
        voice_link.get("voice_engine_number_id")
        or str(claimed.get("carrier_number_id") or "")
        or pool_id
    )
    with DBConnectionContext() as db:
        _ensure_workspace_number_columns(db)
        db.execute(
            """INSERT INTO workspace_telnyx_numbers (
                id, tenant_id, phone_number, telnyx_number_id,
                country, area_code, monthly_cost_usd, status,
                assigned_agent, label, routing_mode, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, 'inbound_ai', ?)""",
            (
                ws_num_id,
                clean_tid,
                phone_number,
                ext_ref,
                str(claimed.get("country") or "US"),
                str(claimed.get("area_code") or extract_area_code(phone_number)),
                float(claimed.get("monthly_cost_usd") or 1.50),
                agent_info["name"],
                "Auto-Assigned Primary Line",
                now,
            ),
        )

    # 7. Attach primary telephony number to tenant_integrations for inbound call & SMS routing
    try:
        existing_int = get_tenant_integrations(clean_tid) or {}
        existing_num = str(existing_int.get("telephony_number") or "").strip()
        if not existing_num or existing_num in {"+18005550199", "+15550000000", "Unassigned"}:
            save_tenant_integrations(tenant_id=clean_tid, telephony_number=phone_number)
    except Exception:
        pass

    base_url = _public_base_url()
    return {
        "assigned": True,
        "already_assigned": False,
        "status": "assigned",
        "source": source,
        "tenant_id": clean_tid,
        "number_id": ws_num_id,
        "pool_id": pool_id,
        "phone_number": phone_number,
        "country": str(claimed.get("country") or "US"),
        "area_code": str(claimed.get("area_code") or extract_area_code(phone_number)),
        "assigned_agent_id": agent_info["id"],
        "assigned_agent": agent_info["name"],
        "agent_auto_created": agent_info["created"],
        "voice_engine_linked": voice_link["linked"],
        "webhooks": {
            "voice_tools_url": f"{base_url}/webhook/vapi-tools",
            "sms_inbound_url": f"{base_url}/api/messaging/sms",
            "whatsapp_inbound_url": f"{base_url}/api/messaging/whatsapp",
        },
    }
