"""Workspace provisioning routes for Website Builder, Payments, Domains, Telnyx, and Vapi Squads."""

from __future__ import annotations

import asyncio
import html
import json
import os
import re
import uuid
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel, Field

from backend.database import DBConnectionContext, get_tenant_integrations, init_db, save_tenant_integrations
from backend.routers.workspace_suite import WorkspaceTenant, _effective_ws_tenant
from backend.tenant_provider_keys import (
    resolve_tenant_telnyx_credentials,
    resolve_tenant_vapi_credentials,
)

router = APIRouter(prefix="/api/provisioning", tags=["Workspace Provisioning"])


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _slugify(value: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", (value or "").lower()).strip("-")
    return cleaned[:120] or f"site-{uuid.uuid4().hex[:8]}"


def _safe_json_loads(raw: Any, default: Any) -> Any:
    if isinstance(raw, (list, dict)):
        return raw
    if not isinstance(raw, str) or not raw.strip():
        return default
    try:
        return json.loads(raw)
    except Exception:
        return default


def _render_website_html(
    business_name: str,
    tagline: str,
    hero_headline: str,
    services: list[Any],
    primary_color: str,
    slug: str = "",
) -> str:
    """Render a clean, interactive landing page HTML from workspace website config."""
    try:
        from core.mcp_tools import _render_owner_site_html

        return _render_owner_site_html(
            slug=slug or _slugify(business_name or "site"),
            business_name=business_name,
            tagline=tagline,
            hero_headline=hero_headline,
            primary_color=primary_color,
            services=services,
        )
    except Exception:
        pass
    safe_name = html.escape(business_name or "My Business")
    safe_tagline = html.escape(tagline or "AI-powered reception & instant booking")
    safe_hero = html.escape(hero_headline or f"Welcome to {business_name or 'Our Studio'}")
    safe_color = primary_color if re.match(r"^#[0-9a-fA-F]{3,8}$", primary_color or "") else "#7c3aed"

    service_cards = []
    for svc in services:
        if isinstance(svc, dict):
            s_name = html.escape(str(svc.get("name", "Service")))
            s_price = html.escape(str(svc.get("price", "")))
            s_desc = html.escape(str(svc.get("description", "")))
            price_html = f"<span class='price'>{s_price}</span>" if s_price else ""
            desc_html = f"<p>{s_desc}</p>" if s_desc else ""
            service_cards.append(f"<div class='card'><h3>{s_name} {price_html}</h3>{desc_html}</div>")
        else:
            service_cards.append(f"<div class='card'><h3>{html.escape(str(svc))}</h3></div>")

    services_html = "\n".join(service_cards) or "<div class='card'><h3>24/7 AI Concierge</h3></div>"
    return (
        "<!doctype html><html lang='en'><head><meta charset='utf-8'/>"
        f"<meta name='viewport' content='width=device-width,initial-scale=1'/><title>{safe_name}</title>"
        "<style>body{font-family:system-ui,-apple-system,sans-serif;margin:0;background:#0f172a;color:#f8fafc;}"
        f".hero{{padding:4rem 2rem;text-align:center;background:linear-gradient(135deg,{safe_color},#1e293b);}}"
        ".wrap{max-width:960px;margin:0 auto;padding:2rem;}.grid{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));}"
        ".card{background:#1e293b;border:1px solid #334155;border-radius:12px;padding:1.25rem;}"
        f".price{{color:{safe_color};font-weight:700;float:right;}}</style></head><body>"
        f"<header class='hero'><h1>{safe_hero}</h1><p>{safe_tagline}</p><strong>{safe_name}</strong></header>"
        f"<main class='wrap'><h2>Services</h2><div class='grid'>{services_html}</div></main>"
        "</body></html>"
    )


# --- Pydantic Schemas ---


class WebsiteUpsertPayload(BaseModel):
    business_name: str = Field(min_length=1, max_length=160)
    slug: str = Field(default="", max_length=160)
    tagline: str = Field(default="", max_length=300)
    hero_headline: str = Field(default="", max_length=300)
    services: list[Any] = Field(default_factory=list)
    primary_color: str = Field(default="#7c3aed", max_length=32)
    html_content: str = Field(default="", max_length=200000)
    status: str = Field(default="published", max_length=32)


class PaymentMethodCreatePayload(BaseModel):
    """Tokenized/masked payment method payload. Raw PAN and CVV are never accepted or stored."""

    brand: str = Field(min_length=1, max_length=32)
    last4: str = Field(pattern=r"^\d{4}$")
    exp_month: int = Field(ge=1, le=12)
    exp_year: int = Field(ge=2024, le=2099)
    billing_email: str = Field(default="", max_length=200)
    cardholder_name: str = Field(default="", max_length=160)
    provider_token: str = Field(default="", max_length=200)
    is_default: bool = True


class DomainPurchasePayload(BaseModel):
    domain_name: str = Field(min_length=3, max_length=255)
    payment_method_id: str = Field(min_length=1, max_length=128)
    price_usd: float = Field(default=12.98, ge=0.0)
    configure_dns: bool = True


class TelnyxPurchasePayload(BaseModel):
    phone_number: str = Field(min_length=5, max_length=64)
    country: str = Field(default="US", max_length=16)
    area_code: str = Field(default="", max_length=16)
    monthly_cost_usd: float = Field(default=1.0, ge=0.0)


class NumberPurchasePayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=128)
    phone_number: str = Field(min_length=5, max_length=64)
    region: str = Field(default="US", max_length=32)
    country: str = Field(default="", max_length=32)
    area_code: str = Field(default="", max_length=16)
    monthly_cost_usd: float = Field(default=1.0, ge=0.0)


class NumberConnectPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=128)
    phone_number: str = Field(min_length=5, max_length=64)
    label: str = Field(default="Business Line", max_length=120)
    carrier: str = Field(default="", max_length=120)
    region: str = Field(default="US", max_length=32)
    country: str = Field(default="US", max_length=32)
    verification_method: str = Field(default="sms_otp", max_length=32)


class NumberUpdatePayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=128)
    status: str | None = Field(default=None, max_length=64)
    assigned_agent: str | None = Field(default=None, max_length=160)
    agent_id: str | None = Field(default=None, max_length=160)
    label: str | None = Field(default=None, max_length=120)


class SquadRefineInstructionsPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=128)
    agent_name: str = Field(default="Concierge Agent", max_length=120)
    agent_type: str = Field(default="receptionist", max_length=64)
    role: str | None = Field(default=None, max_length=64)
    business_name: str = Field(default="Our Business", max_length=160)
    tone: str = Field(default="warm, concise, and helpful", max_length=120)
    instructions: str = Field(min_length=1, max_length=4000)


class SquadAgentInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    agent_type: str = Field(default="receptionist", max_length=64)
    instructions: str = Field(default="", max_length=4000)
    voice: str = Field(default="jennifer", max_length=64)
    telnyx_number: str = Field(default="", max_length=64)
    website_url: str = Field(default="", max_length=500)


class SquadAssemblePayload(BaseModel):
    squad_name: str = Field(min_length=1, max_length=160)
    agent_count: int = Field(default=1, ge=1, le=15)
    agents: list[SquadAgentInput] = Field(min_length=1, max_length=15)
    telnyx_number: str = Field(default="", max_length=64)
    website_url: str = Field(default="", max_length=500)


class ProjectUpsertPayload(BaseModel):
    project_id: str = Field(default="", max_length=128)
    project_name: str = Field(min_length=1, max_length=160)
    slug: str = Field(default="", max_length=160)
    source_type: str = Field(default="template", max_length=32)  # template | github
    github_repo_url: str = Field(default="", max_length=500)
    github_branch: str = Field(default="main", max_length=120)
    framework: str = Field(default="auto", max_length=64)
    root_directory: str = Field(default=".", max_length=200)
    build_command: str = Field(default="", max_length=300)
    domain_mode: str = Field(default="subdomain", max_length=32)  # subdomain | custom
    custom_domain: str = Field(default="", max_length=255)
    ai_provider: str = Field(default="claude", max_length=32)  # claude | codex | antigravity | gemini
    business_name: str = Field(default="", max_length=160)
    tagline: str = Field(default="", max_length=300)
    hero_headline: str = Field(default="", max_length=300)
    primary_color: str = Field(default="#7c3aed", max_length=32)
    services: list[Any] = Field(default_factory=list)
    html_content: str = Field(default="", max_length=200000)
    status: str = Field(default="published", max_length=32)


class ProjectDomainBindPayload(BaseModel):
    domain_mode: str = Field(default="subdomain", max_length=32)  # subdomain | custom
    slug: str = Field(default="", max_length=160)
    custom_domain: str = Field(default="", max_length=255)


class WebsiteSuggestPayload(BaseModel):
    business_name: str = Field(default="", max_length=160)
    business_goal: str = Field(default="", max_length=1000)
    industry: str = Field(default="", max_length=160)
    slug: str = Field(default="", max_length=160)
    ai_provider: str = Field(default="claude", max_length=32)
    prompt: str = Field(default="", max_length=2000)
    current_headline: str = Field(default="", max_length=300)
    current_tagline: str = Field(default="", max_length=300)


# --- Serialization Helpers ---


def _website_row_to_dict(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "tenant_id": row["tenant_id"],
        "slug": row["slug"],
        "business_name": row["business_name"],
        "tagline": row.get("tagline", ""),
        "hero_headline": row.get("hero_headline", ""),
        "services": _safe_json_loads(row.get("services_json"), []),
        "primary_color": row.get("primary_color", "#7c3aed"),
        "published_url": row.get("published_url", ""),
        "html_content": row.get("html_content", ""),
        "status": row.get("status", "draft"),
        "updated_at": row.get("updated_at", ""),
    }


def _ensure_projects_table(db: Any) -> None:
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS workspace_projects (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            project_name TEXT NOT NULL DEFAULT '',
            slug TEXT UNIQUE NOT NULL,
            source_type TEXT NOT NULL DEFAULT 'template',
            github_repo_url TEXT DEFAULT '',
            github_branch TEXT DEFAULT 'main',
            framework TEXT DEFAULT 'auto',
            root_directory TEXT DEFAULT '.',
            build_command TEXT DEFAULT '',
            domain_mode TEXT NOT NULL DEFAULT 'subdomain',
            custom_domain TEXT DEFAULT '',
            domain_verified INTEGER NOT NULL DEFAULT 0,
            dns_target TEXT DEFAULT 'cname.omnivoice.chat',
            ai_provider TEXT DEFAULT 'claude',
            business_name TEXT DEFAULT '',
            tagline TEXT DEFAULT '',
            hero_headline TEXT DEFAULT '',
            primary_color TEXT DEFAULT '#7c3aed',
            services_json TEXT DEFAULT '[]',
            html_content TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'published',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )


def _normalize_github_repo(raw: str) -> str:
    val = (raw or "").strip().rstrip("/")
    if not val:
        return ""
    if re.match(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", val):
        return f"https://github.com/{val}"
    if val.startswith("github.com/"):
        return f"https://{val}"
    return val


_TWO_PART_TLDS = frozenset({
    "co.uk", "org.uk", "me.uk", "ac.uk", "gov.uk",
    "com.au", "net.au", "org.au", "edu.au",
    "co.nz", "co.jp", "ne.jp", "or.jp",
    "com.br", "com.mx", "co.in", "org.in",
    "com.sg", "com.hk", "co.za", "com.bd",
})
_ACCEPTED_CNAME_TARGETS = frozenset({
    "cname.omnivoice.chat",
    "cname.vercel-dns.com",
    "omnivoice.chat",
})
_OMNIVOICE_APEX_IPS = frozenset({"76.76.21.21"})


def _normalize_custom_domain(raw: str) -> str:
    val = (raw or "").strip().lower()
    val = re.sub(r"^https?://", "", val)
    return val.split("/")[0].split(":")[0].strip().rstrip(".")


def _split_domain_for_namecheap(domain: str) -> tuple[str, str, str]:
    """Return (sld, tld, host_label) suitable for Namecheap Advanced DNS."""
    clean = _normalize_custom_domain(domain)
    parts = [p for p in clean.split(".") if p]
    if len(parts) < 2:
        return clean, "", "@"
    last_two = f"{parts[-2]}.{parts[-1]}"
    if len(parts) >= 3 and last_two in _TWO_PART_TLDS:
        tld = last_two
        sld = parts[-3]
        sub_parts = parts[:-3]
    else:
        tld = parts[-1]
        sld = parts[-2]
        sub_parts = parts[:-2]
    host_label = ".".join(sub_parts) if sub_parts else "@"
    return sld, tld, host_label


def _project_dns_records(domain: str, slug: str) -> list[dict[str, str]]:
    clean = _normalize_custom_domain(domain)
    if not clean or "." not in clean:
        return []
    sld, tld, host_label = _split_domain_for_namecheap(clean)
    root_domain = f"{sld}.{tld}" if tld else clean
    if host_label == "@":
        return [
            {
                "type": "A",
                "host": "@",
                "fqdn": root_domain,
                "value": "76.76.21.21",
                "ttl": "Automatic",
            },
            {
                "type": "CNAME",
                "host": "www",
                "fqdn": f"www.{root_domain}",
                "value": "cname.omnivoice.chat",
                "ttl": "Automatic",
            },
            {
                "type": "TXT",
                "host": "_omnivoice-verify",
                "fqdn": f"_omnivoice-verify.{root_domain}",
                "value": f"ov-site={slug}",
                "ttl": "Automatic",
            },
        ]
    txt_host = "_omnivoice-verify" if host_label == "www" else f"_omnivoice-verify.{host_label}"
    return [
        {
            "type": "CNAME",
            "host": host_label,
            "fqdn": clean,
            "value": "cname.omnivoice.chat",
            "ttl": "Automatic",
        },
        {
            "type": "TXT",
            "host": txt_host,
            "fqdn": f"{txt_host}.{root_domain}",
            "value": f"ov-site={slug}",
            "ttl": "Automatic",
        },
    ]


def _extract_doh_answers(payload: dict[str, Any], rtype: str) -> list[str]:
    type_codes = {"A": 1, "CNAME": 5, "TXT": 16}
    expected_code = type_codes.get(rtype.upper())
    values: list[str] = []
    for ans in payload.get("Answer") or []:
        if expected_code and ans.get("type") != expected_code:
            continue
        raw = str(ans.get("data") or "").strip()
        if not raw:
            continue
        if rtype.upper() == "TXT":
            raw = raw.strip('"').replace('" "', "")
        elif rtype.upper() == "CNAME":
            raw = raw.rstrip(".").lower()
        values.append(raw)
    return values


async def _doh_query_records(fqdn: str, rtype: str) -> tuple[list[str], str | None]:
    """Query public DNS-over-HTTPS (Cloudflare with Google DNS fallback)."""
    providers = [
        ("https://cloudflare-dns.com/dns-query", {"Accept": "application/dns-json"}),
        ("https://dns.google/resolve", {"Accept": "application/json"}),
    ]
    last_err: str | None = None
    async with httpx.AsyncClient(timeout=6.0) as client:
        for url, headers in providers:
            try:
                resp = await client.get(
                    url,
                    params={"name": fqdn, "type": rtype.upper()},
                    headers=headers,
                )
                if resp.status_code < 400:
                    data = resp.json()
                    return _extract_doh_answers(data, rtype), None
                last_err = f"HTTP {resp.status_code}"
            except Exception as exc:
                last_err = str(exc)
    return [], last_err


async def _verify_domain_dns_records(domain: str, slug: str) -> dict[str, Any]:
    """Verify live DNS records for a custom domain against OmniVoice's required records."""
    required = _project_dns_records(domain, slug)
    if not required:
        return {
            "verified": False,
            "all_verified": False,
            "routing_verified": False,
            "txt_verified": False,
            "records": [],
        }

    lookups = await asyncio.gather(
        *[_doh_query_records(rec["fqdn"], rec["type"]) for rec in required]
    )

    evaluated: list[dict[str, Any]] = []
    routing_ok = False
    txt_ok = False
    for rec, (observed, lookup_err) in zip(required, lookups):
        rtype = rec["type"].upper()
        expected = rec["value"]
        if lookup_err and not observed:
            status = "error"
            msg = f"DNS lookup failed: {lookup_err}"
        elif rtype == "A":
            if any(v in _OMNIVOICE_APEX_IPS for v in observed):
                status = "verified"
                msg = f"A record points to {expected}."
                routing_ok = True
            elif observed:
                status = "mismatch"
                msg = f"Found A {', '.join(observed)}; expected {expected}."
            else:
                status = "missing"
                msg = f"No A record found at {rec['fqdn']}."
        elif rtype == "CNAME":
            if any(v in _ACCEPTED_CNAME_TARGETS for v in observed):
                status = "verified"
                msg = f"CNAME resolves to {observed[0]}."
                routing_ok = True
            elif observed:
                status = "mismatch"
                msg = f"Found CNAME {', '.join(observed)}; expected {expected}."
            else:
                status = "missing"
                msg = f"No CNAME record found at {rec['fqdn']}."
        else:  # TXT
            if any(expected in v for v in observed):
                status = "verified"
                msg = "Ownership TXT record verified."
                txt_ok = True
            elif observed:
                status = "mismatch"
                msg = f"Found TXT without {expected}."
            else:
                status = "missing"
                msg = f"No TXT record found at {rec['fqdn']}."

        evaluated.append(
            {
                **rec,
                "status": status,
                "observed_values": observed,
                "message": msg,
            }
        )

    return {
        "verified": routing_ok,
        "routing_verified": routing_ok,
        "txt_verified": txt_ok,
        "all_verified": routing_ok and txt_ok,
        "records": evaluated,
    }


def _check_domain_dns_live(domain: str) -> bool:
    """Synchronous routing check used on project save/bind: verifies real CNAME or A target."""
    clean = _normalize_custom_domain(domain)
    if not clean or "." not in clean:
        return False
    _, _, host_label = _split_domain_for_namecheap(clean)
    checks = [("A", clean), ("CNAME", f"www.{clean}")] if host_label == "@" else [("CNAME", clean)]
    try:
        with httpx.Client(timeout=4.0) as client:
            for rtype, fqdn in checks:
                resp = client.get(
                    "https://cloudflare-dns.com/dns-query",
                    params={"name": fqdn, "type": rtype},
                    headers={"Accept": "application/dns-json"},
                )
                if resp.status_code >= 400:
                    continue
                vals = _extract_doh_answers(resp.json(), rtype)
                if rtype == "A" and any(v in _OMNIVOICE_APEX_IPS for v in vals):
                    return True
                if rtype == "CNAME" and any(v in _ACCEPTED_CNAME_TARGETS for v in vals):
                    return True
    except Exception:
        return False
    return False


def _project_row_to_dict(row: dict[str, Any]) -> dict[str, Any]:
    slug = row["slug"]
    domain_mode = row.get("domain_mode") or "subdomain"
    custom_domain = row.get("custom_domain") or ""
    subdomain_url = f"https://{slug}.omnivoice.chat"
    live_url = f"https://{custom_domain}" if domain_mode == "custom" and custom_domain else subdomain_url
    return {
        "id": row["id"],
        "tenant_id": row["tenant_id"],
        "project_name": row.get("project_name") or row.get("business_name") or slug,
        "slug": slug,
        "source_type": row.get("source_type") or "template",
        "github_repo_url": row.get("github_repo_url") or "",
        "github_branch": row.get("github_branch") or "main",
        "framework": row.get("framework") or "auto",
        "root_directory": row.get("root_directory") or ".",
        "build_command": row.get("build_command") or "",
        "domain_mode": domain_mode,
        "custom_domain": custom_domain,
        "domain_verified": bool(row.get("domain_verified", 0)),
        "dns_target": row.get("dns_target") or "cname.omnivoice.chat",
        "dns_records": _project_dns_records(custom_domain, slug),
        "subdomain_url": subdomain_url,
        "live_url": live_url,
        "published_url": f"/sites/{slug}",
        "ai_provider": row.get("ai_provider") or "claude",
        "business_name": row.get("business_name") or row.get("project_name") or "",
        "tagline": row.get("tagline") or "",
        "hero_headline": row.get("hero_headline") or "",
        "primary_color": row.get("primary_color") or "#7c3aed",
        "services": _safe_json_loads(row.get("services_json"), []),
        "html_content": row.get("html_content") or "",
        "status": row.get("status") or "published",
        "created_at": row.get("created_at") or "",
        "updated_at": row.get("updated_at") or "",
    }


def _slug_is_available(db: Any, slug: str, tenant: str, project_id: str = "") -> bool:
    clean = _slugify(slug)
    db.execute("SELECT tenant_id FROM workspace_websites WHERE LOWER(slug) = ? LIMIT 1", (clean,))
    w_row = db.fetchone()
    if w_row and w_row["tenant_id"] != tenant:
        return False
    _ensure_projects_table(db)
    db.execute("SELECT id, tenant_id FROM workspace_projects WHERE LOWER(slug) = ? LIMIT 1", (clean,))
    p_row = db.fetchone()
    if p_row and p_row["id"] != project_id:
        return False
    return True


def _resolve_unique_slug(db: Any, base_slug: str, tenant: str, project_id: str = "") -> str:
    clean = _slugify(base_slug)
    if _slug_is_available(db, clean, tenant, project_id):
        return clean
    return f"{clean[:100]}-{uuid.uuid4().hex[:6]}"


def _sync_tenant_primary_website(
    db: Any,
    tenant: str,
    slug: str,
    business_name: str,
    tagline: str,
    hero_headline: str,
    services_json: str,
    primary_color: str,
    html_body: str,
    status: str,
    now: str,
) -> None:
    published_url = f"/sites/{slug}"
    db.execute("SELECT tenant_id FROM workspace_websites WHERE tenant_id = ? LIMIT 1", (tenant,))
    existing = db.fetchone()
    if existing:
        db.execute(
            """
            UPDATE workspace_websites
            SET slug = ?, business_name = ?, tagline = ?, hero_headline = ?,
                services_json = ?, primary_color = ?, published_url = ?,
                html_content = ?, status = ?, updated_at = ?
            WHERE tenant_id = ?
            """,
            (
                slug,
                business_name,
                tagline,
                hero_headline,
                services_json,
                primary_color,
                published_url,
                html_body,
                status,
                now,
                tenant,
            ),
        )
    else:
        db.execute(
            """
            INSERT INTO workspace_websites (
                tenant_id, slug, business_name, tagline, hero_headline,
                services_json, primary_color, published_url, html_content, status, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                tenant,
                slug,
                business_name,
                tagline,
                hero_headline,
                services_json,
                primary_color,
                published_url,
                html_body,
                status,
                now,
            ),
        )


def _list_tenant_projects_seeded(db: Any, tenant: str) -> list[dict[str, Any]]:
    _ensure_projects_table(db)
    db.execute(
        "SELECT * FROM workspace_projects WHERE tenant_id = ? ORDER BY updated_at DESC",
        (tenant,),
    )
    rows = db.fetchall()
    if rows:
        return [_project_row_to_dict(r) for r in rows]

    db.execute("SELECT * FROM workspace_websites WHERE tenant_id = ? LIMIT 1", (tenant,))
    site_row = db.fetchone()
    if not site_row:
        return []

    now = site_row.get("updated_at") or _now_iso()
    pid = f"prj_{uuid.uuid4().hex[:10]}"
    db.execute(
        """
        INSERT INTO workspace_projects (
            id, tenant_id, project_name, slug, source_type, github_repo_url, github_branch,
            framework, root_directory, build_command, domain_mode, custom_domain, domain_verified,
            dns_target, ai_provider, business_name, tagline, hero_headline, primary_color,
            services_json, html_content, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'template', '', 'main', 'auto', '.', '', 'subdomain', '', 0,
                  'cname.omnivoice.chat', 'claude', ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            pid,
            tenant,
            site_row.get("business_name") or site_row["slug"],
            site_row["slug"],
            site_row.get("business_name") or "",
            site_row.get("tagline") or "",
            site_row.get("hero_headline") or "",
            site_row.get("primary_color") or "#7c3aed",
            site_row.get("services_json") or "[]",
            site_row.get("html_content") or "",
            site_row.get("status") or "published",
            now,
            now,
        ),
    )
    db.execute("SELECT * FROM workspace_projects WHERE id = ? LIMIT 1", (pid,))
    seeded = db.fetchone()
    return [_project_row_to_dict(seeded)] if seeded else []


def _payment_row_to_dict(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "tenant_id": row["tenant_id"],
        "brand": row["brand"],
        "last4": row["last4"],
        "exp_month": row["exp_month"],
        "exp_year": row["exp_year"],
        "billing_email": row.get("billing_email", ""),
        "cardholder_name": row.get("cardholder_name", ""),
        "provider_token": row.get("provider_token", ""),
        "is_default": bool(row.get("is_default", 0)),
        "created_at": row.get("created_at", ""),
    }


def _domain_row_to_dict(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "tenant_id": row["tenant_id"],
        "domain_name": row["domain_name"],
        "registrar": row.get("registrar", "namecheap"),
        "price_usd": row.get("price_usd", 0.0),
        "payment_method_id": row.get("payment_method_id", ""),
        "status": row.get("status", "sandbox_ordered"),
        "dns_configured": bool(row.get("dns_configured", 0)),
        "created_at": row.get("created_at", ""),
    }


def _telnyx_row_to_dict(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "tenant_id": row["tenant_id"],
        "phone_number": row["phone_number"],
        "telnyx_number_id": row.get("telnyx_number_id", ""),
        "country": row.get("country", "US"),
        "area_code": row.get("area_code", ""),
        "monthly_cost_usd": row.get("monthly_cost_usd", 1.0),
        "status": row.get("status", "sandbox_active"),
        "created_at": row.get("created_at", ""),
    }


def _whitelabel_number_row(row: dict[str, Any]) -> dict[str, Any]:
    raw_status = str(row.get("status", "active"))
    ext_id = str(row.get("telnyx_number_id", ""))
    conn_type = "existing_connected" if raw_status == "connected_existing" or ext_id.startswith("ext_") else "purchased"
    return {
        "id": row["id"],
        "tenant_id": row["tenant_id"],
        "phone_number": row["phone_number"],
        "provider_number_id": ext_id,
        "country": row.get("country", "US"),
        "region": row.get("country", "US"),
        "area_code": row.get("area_code", ""),
        "monthly_cost_usd": 0.0 if conn_type == "existing_connected" else row.get("monthly_cost_usd", 1.0),
        "connection_type": conn_type,
        "assigned_agent": row.get("assigned_agent") or "",
        "label": row.get("label") or "",
        "owner_email": row.get("owner_email") or "",
        "vapi_phone_number_id": row.get("vapi_phone_number_id") or "",
        "vapi_assistant_id": row.get("vapi_assistant_id") or "",
        "vapi_squad_id": row.get("vapi_squad_id") or "",
        "messaging_profile_id": row.get("messaging_profile_id") or "",
        "status": "connected" if raw_status == "connected_existing" else raw_status,
        "created_at": row.get("created_at", ""),
    }


def _ensure_number_extra_columns(db: Any) -> None:
    for col_def in (
        "assigned_agent TEXT DEFAULT ''",
        "label TEXT DEFAULT ''",
        "owner_email TEXT DEFAULT ''",
        "vapi_phone_number_id TEXT DEFAULT ''",
        "vapi_assistant_id TEXT DEFAULT ''",
        "vapi_squad_id TEXT DEFAULT ''",
        "messaging_profile_id TEXT DEFAULT ''",
    ):
        try:
            db.execute(f"ALTER TABLE workspace_telnyx_numbers ADD COLUMN {col_def}")
        except Exception:
            conn = getattr(db, "conn", None)
            if conn is not None:
                try:
                    conn.rollback()
                except Exception:
                    pass


_UI_VOICE_TO_PROVIDER_MAP = {
    "studio warm (hd)": "nova",
    "studio warm": "nova",
    "executive clear (hd)": "onyx",
    "executive clear": "onyx",
    "friendly concierge (hd)": "shimmer",
    "friendly concierge": "shimmer",
    "professional calm (hd)": "alloy",
    "professional calm": "alloy",
    "velvet warm": "nova",
    "clear breeze": "shimmer",
    "crisp narrator": "onyx",
    "alloy": "alloy",
    "echo": "echo",
    "fable": "fable",
    "onyx": "onyx",
    "nova": "nova",
    "shimmer": "shimmer",
    "jennifer": "nova",
    "paige": "shimmer",
}


def _map_voice_id(voice_label: str) -> str:
    clean = (voice_label or "").strip().lower()
    if clean in _UI_VOICE_TO_PROVIDER_MAP:
        return _UI_VOICE_TO_PROVIDER_MAP[clean]
    if "warm" in clean:
        return "nova"
    if "exec" in clean or "deep" in clean:
        return "onyx"
    if "friendly" in clean or "bright" in clean:
        return "shimmer"
    return "alloy"


def _squad_row_to_dict(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "tenant_id": row["tenant_id"],
        "squad_name": row["squad_name"],
        "agent_count": row.get("agent_count", 1),
        "agents": _safe_json_loads(row.get("agents_json"), []),
        "telnyx_number": row.get("telnyx_number", ""),
        "website_url": row.get("website_url", ""),
        "vapi_squad_id": row.get("vapi_squad_id", ""),
        "vapi_member_ids": _safe_json_loads(row.get("vapi_member_ids_json"), []),
        "status": row.get("status", "sandbox_assembled"),
        "created_at": row.get("created_at", ""),
    }


# --- 1. Website Builder Endpoints ---


@router.get("/website")
def get_workspace_website(tenant: WorkspaceTenant):
    init_db()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM workspace_websites WHERE tenant_id = ? LIMIT 1", (tenant,))
        row = db.fetchone()
    return {"status": "success", "website": _website_row_to_dict(row) if row else None}


@router.post("/website")
def upsert_workspace_website(payload: WebsiteUpsertPayload, tenant: WorkspaceTenant):
    init_db()
    now = _now_iso()
    base_slug = _slugify(payload.slug or payload.business_name)
    services_json = json.dumps(payload.services)

    with DBConnectionContext() as db:
        db.execute("SELECT tenant_id FROM workspace_websites WHERE slug = ? LIMIT 1", (base_slug,))
        conflict = db.fetchone()
        slug = f"{base_slug}-{uuid.uuid4().hex[:6]}" if conflict and conflict["tenant_id"] != tenant else base_slug
        html_body = payload.html_content.strip() or _render_website_html(
            payload.business_name,
            payload.tagline,
            payload.hero_headline,
            payload.services,
            payload.primary_color,
            slug=slug,
        )
        published_url = f"/sites/{slug}"

        db.execute("SELECT tenant_id FROM workspace_websites WHERE tenant_id = ? LIMIT 1", (tenant,))
        existing = db.fetchone()
        if existing:
            db.execute(
                """
                UPDATE workspace_websites
                SET slug = ?, business_name = ?, tagline = ?, hero_headline = ?,
                    services_json = ?, primary_color = ?, published_url = ?,
                    html_content = ?, status = ?, updated_at = ?
                WHERE tenant_id = ?
                """,
                (
                    slug,
                    payload.business_name,
                    payload.tagline,
                    payload.hero_headline,
                    services_json,
                    payload.primary_color,
                    published_url,
                    html_body,
                    payload.status,
                    now,
                    tenant,
                ),
            )
        else:
            db.execute(
                """
                INSERT INTO workspace_websites (
                    tenant_id, slug, business_name, tagline, hero_headline,
                    services_json, primary_color, published_url, html_content, status, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    tenant,
                    slug,
                    payload.business_name,
                    payload.tagline,
                    payload.hero_headline,
                    services_json,
                    payload.primary_color,
                    published_url,
                    html_body,
                    payload.status,
                    now,
                ),
            )
        db.execute("SELECT * FROM workspace_websites WHERE tenant_id = ? LIMIT 1", (tenant,))
        saved = db.fetchone()

    return {
        "status": "success",
        "published_url": published_url,
        "website": _website_row_to_dict(saved),
    }


@router.get("/projects")
def list_workspace_projects(tenant: WorkspaceTenant):
    init_db()
    with DBConnectionContext() as db:
        projects = _list_tenant_projects_seeded(db, tenant)
    return {"status": "success", "projects": projects}


@router.post("/projects")
def upsert_workspace_project(payload: ProjectUpsertPayload, tenant: WorkspaceTenant):
    init_db()
    now = _now_iso()
    source_type = "github" if (payload.source_type or "").strip().lower() == "github" else "template"
    github_repo = _normalize_github_repo(payload.github_repo_url)
    if source_type == "github" and not github_repo:
        raise HTTPException(status_code=400, detail="GitHub repository URL or owner/repo is required.")

    ai_provider = (payload.ai_provider or "claude").strip().lower()
    if ai_provider not in ("claude", "codex", "antigravity", "gemini"):
        ai_provider = "claude"

    business_name = (payload.business_name or payload.project_name).strip()
    tagline = (
        payload.tagline.strip()
        or (f"Imported from {github_repo} ({payload.github_branch or 'main'})" if source_type == "github" else "24/7 AI Concierge & Booking")
    )
    hero_headline = (
        payload.hero_headline.strip()
        or f"{payload.project_name.strip()} — Instant AI Voice & Web Experience"
    )
    services_list = payload.services or (
        [{"name": f"{payload.framework or 'Web'} App", "price": "Live", "description": f"Synced from {github_repo}"}]
        if source_type == "github"
        else []
    )
    services_json = json.dumps(services_list)
    domain_mode = "custom" if payload.domain_mode == "custom" and payload.custom_domain.strip() else "subdomain"
    custom_domain = _normalize_custom_domain(payload.custom_domain)
    pid = (payload.project_id or "").strip() or f"prj_{uuid.uuid4().hex[:10]}"

    with DBConnectionContext() as db:
        _ensure_projects_table(db)
        slug = _resolve_unique_slug(db, payload.slug or payload.project_name or business_name, tenant, pid)
        html_body = payload.html_content.strip() or _render_website_html(
            business_name,
            tagline,
            hero_headline,
            services_list,
            payload.primary_color,
            slug=slug,
        )
        db.execute(
            "SELECT id, created_at FROM workspace_projects WHERE id = ? AND tenant_id = ? LIMIT 1",
            (pid, tenant),
        )
        existing = db.fetchone()
        verified = 1 if (domain_mode == "custom" and custom_domain and _check_domain_dns_live(custom_domain)) else 0
        if existing:
            db.execute(
                """
                UPDATE workspace_projects
                SET project_name = ?, slug = ?, source_type = ?, github_repo_url = ?, github_branch = ?,
                    framework = ?, root_directory = ?, build_command = ?, domain_mode = ?, custom_domain = ?,
                    domain_verified = ?, ai_provider = ?, business_name = ?, tagline = ?, hero_headline = ?,
                    primary_color = ?, services_json = ?, html_content = ?, status = ?, updated_at = ?
                WHERE id = ? AND tenant_id = ?
                """,
                (
                    payload.project_name.strip(),
                    slug,
                    source_type,
                    github_repo,
                    (payload.github_branch or "main").strip(),
                    (payload.framework or "auto").strip(),
                    (payload.root_directory or ".").strip(),
                    (payload.build_command or "").strip(),
                    domain_mode,
                    custom_domain,
                    verified,
                    ai_provider,
                    business_name,
                    tagline,
                    hero_headline,
                    payload.primary_color,
                    services_json,
                    html_body,
                    payload.status,
                    now,
                    pid,
                    tenant,
                ),
            )
        else:
            db.execute(
                """
                INSERT INTO workspace_projects (
                    id, tenant_id, project_name, slug, source_type, github_repo_url, github_branch,
                    framework, root_directory, build_command, domain_mode, custom_domain, domain_verified,
                    dns_target, ai_provider, business_name, tagline, hero_headline, primary_color,
                    services_json, html_content, status, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'cname.omnivoice.chat', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    pid,
                    tenant,
                    payload.project_name.strip(),
                    slug,
                    source_type,
                    github_repo,
                    (payload.github_branch or "main").strip(),
                    (payload.framework or "auto").strip(),
                    (payload.root_directory or ".").strip(),
                    (payload.build_command or "").strip(),
                    domain_mode,
                    custom_domain,
                    verified,
                    ai_provider,
                    business_name,
                    tagline,
                    hero_headline,
                    payload.primary_color,
                    services_json,
                    html_body,
                    payload.status,
                    now,
                    now,
                ),
            )

        _sync_tenant_primary_website(
            db,
            tenant,
            slug,
            business_name,
            tagline,
            hero_headline,
            services_json,
            payload.primary_color,
            html_body,
            payload.status,
            now,
        )
        db.execute("SELECT * FROM workspace_projects WHERE id = ? AND tenant_id = ? LIMIT 1", (pid, tenant))
        saved = db.fetchone()

    project_dict = _project_row_to_dict(saved)
    return {"status": "success", "project": project_dict, "live_url": project_dict["live_url"]}


@router.post("/projects/{project_id}/domain")
def bind_project_domain(project_id: str, payload: ProjectDomainBindPayload, tenant: WorkspaceTenant):
    init_db()
    now = _now_iso()
    mode = "custom" if payload.domain_mode == "custom" else "subdomain"
    custom_domain = _normalize_custom_domain(payload.custom_domain)
    if mode == "custom" and (not custom_domain or "." not in custom_domain):
        raise HTTPException(status_code=400, detail="Enter a valid custom domain such as book.yourbrand.com")

    with DBConnectionContext() as db:
        _ensure_projects_table(db)
        db.execute(
            "SELECT * FROM workspace_projects WHERE id = ? AND tenant_id = ? LIMIT 1",
            (project_id, tenant),
        )
        row = db.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Project not found")

        slug = row["slug"]
        if payload.slug.strip():
            requested = _slugify(payload.slug)
            if not _slug_is_available(db, requested, tenant, project_id):
                raise HTTPException(status_code=409, detail=f"Subdomain {requested}.omnivoice.chat is already taken.")
            slug = requested

        verified = 1 if (mode == "custom" and _check_domain_dns_live(custom_domain)) else (1 if mode == "subdomain" else 0)
        db.execute(
            """
            UPDATE workspace_projects
            SET slug = ?, domain_mode = ?, custom_domain = ?, domain_verified = ?, updated_at = ?
            WHERE id = ? AND tenant_id = ?
            """,
            (slug, mode, custom_domain if mode == "custom" else "", verified, now, project_id, tenant),
        )
        db.execute(
            "UPDATE workspace_websites SET slug = ?, published_url = ?, updated_at = ? WHERE tenant_id = ?",
            (slug, f"/sites/{slug}", now, tenant),
        )
        db.execute("SELECT * FROM workspace_projects WHERE id = ? AND tenant_id = ? LIMIT 1", (project_id, tenant))
        updated = db.fetchone()

    project_dict = _project_row_to_dict(updated)
    return {"status": "success", "project": project_dict, "dns_records": project_dict["dns_records"]}


class VerifyProjectDnsPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=128)
    custom_domain: str = Field(default="", max_length=255)


class NamecheapDnsSyncPayload(BaseModel):
    tenant_id: str | None = Field(default=None, max_length=128)
    custom_domain: str = Field(default="", max_length=255)
    api_user: str = Field(default="", max_length=128)
    api_key: str = Field(default="", max_length=256)
    username: str = Field(default="", max_length=128)
    client_ip: str = Field(default="", max_length=64)


@router.post("/projects/{project_id}/domain/verify-dns")
async def verify_project_domain_dns(
    project_id: str,
    payload: VerifyProjectDnsPayload,
    tenant: WorkspaceTenant,
):
    init_db()
    now = _now_iso()
    with DBConnectionContext() as db:
        _ensure_projects_table(db)
        db.execute(
            "SELECT * FROM workspace_projects WHERE id = ? AND tenant_id = ? LIMIT 1",
            (project_id, tenant),
        )
        row = db.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Project not found")

    target_domain = _normalize_custom_domain(payload.custom_domain or row.get("custom_domain") or "")
    if not target_domain or "." not in target_domain:
        raise HTTPException(status_code=400, detail="Enter a valid custom domain before verifying DNS.")

    slug = row["slug"]
    result = await _verify_domain_dns_records(target_domain, slug)
    verified_flag = 1 if result["routing_verified"] else 0

    with DBConnectionContext() as db:
        db.execute(
            """
            UPDATE workspace_projects
            SET domain_mode = 'custom', custom_domain = ?, domain_verified = ?, updated_at = ?
            WHERE id = ? AND tenant_id = ?
            """,
            (target_domain, verified_flag, now, project_id, tenant),
        )
        try:
            db.execute(
                """
                UPDATE tenant_custom_domains
                SET status = ?, verified_at = ?
                WHERE domain = ? AND tenant_id = ?
                """,
                ("verified_active" if verified_flag else "pending_verification", now if verified_flag else None, target_domain, tenant),
            )
        except Exception:
            pass
        db.execute("SELECT * FROM workspace_projects WHERE id = ? AND tenant_id = ? LIMIT 1", (project_id, tenant))
        updated = db.fetchone()

    return {
        "status": "success",
        "domain": target_domain,
        "verified": result["verified"],
        "routing_verified": result["routing_verified"],
        "txt_verified": result["txt_verified"],
        "all_verified": result["all_verified"],
        "records": result["records"],
        "checked_at": now,
        "project": _project_row_to_dict(updated),
    }


def _parse_namecheap_errors(root: ET.Element) -> str:
    errors: list[str] = []
    for elem in root.iter():
        if elem.tag.endswith("Error") and (elem.text or "").strip():
            errors.append(elem.text.strip())
    return "; ".join(errors) or "Namecheap API returned an error status"


@router.post("/projects/{project_id}/domain/namecheap-sync")
async def sync_project_namecheap_dns(
    project_id: str,
    payload: NamecheapDnsSyncPayload,
    tenant: WorkspaceTenant,
):
    init_db()
    now = _now_iso()
    with DBConnectionContext() as db:
        _ensure_projects_table(db)
        db.execute(
            "SELECT * FROM workspace_projects WHERE id = ? AND tenant_id = ? LIMIT 1",
            (project_id, tenant),
        )
        row = db.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Project not found")

    target_domain = _normalize_custom_domain(payload.custom_domain or row.get("custom_domain") or "")
    if not target_domain or "." not in target_domain:
        raise HTTPException(status_code=400, detail="Enter a valid custom domain first.")

    api_user = (payload.api_user or os.getenv("NAMECHEAP_API_USER", "")).strip()
    api_key = (payload.api_key or os.getenv("NAMECHEAP_API_KEY", "")).strip()
    username = (payload.username or os.getenv("NAMECHEAP_USERNAME", "") or api_user).strip()
    client_ip = (payload.client_ip or os.getenv("NAMECHEAP_CLIENT_IP", "")).strip()

    if not api_user or not api_key:
        raise HTTPException(
            status_code=400,
            detail=(
                "Namecheap API User and API Key are required for automated DNS push. "
                "Add the records below in Namecheap -> Domain List -> Manage -> Advanced DNS and click Verify Live DNS."
            ),
        )
    if not client_ip:
        raise HTTPException(
            status_code=400,
            detail="Whitelisted Client IP is required by Namecheap API (Profile -> Tools -> Namecheap API).",
        )

    sld, tld, _ = _split_domain_for_namecheap(target_domain)
    if not sld or not tld:
        raise HTTPException(status_code=400, detail="Could not parse domain SLD/TLD for Namecheap API.")

    slug = row["slug"]
    required_records = _project_dns_records(target_domain, slug)
    endpoint = _namecheap_endpoint()

    async with httpx.AsyncClient(timeout=15.0) as client:
        # 1. Fetch existing hosts so MX, email, and unrelated TXT records are preserved.
        get_resp = await client.get(
            endpoint,
            params={
                "ApiUser": api_user,
                "ApiKey": api_key,
                "UserName": username,
                "ClientIp": client_ip,
                "Command": "namecheap.domains.dns.getHosts",
                "SLD": sld,
                "TLD": tld,
            },
        )
        if get_resp.status_code >= 400:
            raise HTTPException(status_code=502, detail=f"Namecheap getHosts failed: HTTP {get_resp.status_code}")
        get_root = ET.fromstring(get_resp.text)
        if get_root.attrib.get("Status") != "OK":
            raise HTTPException(status_code=502, detail=_parse_namecheap_errors(get_root))

        existing_hosts: list[dict[str, str]] = []
        for elem in get_root.iter():
            if elem.tag.endswith("host"):
                existing_hosts.append(
                    {
                        "HostName": elem.attrib.get("Name", "@"),
                        "RecordType": elem.attrib.get("Type", "A").upper(),
                        "Address": elem.attrib.get("Address", ""),
                        "MXPref": elem.attrib.get("MXPref", "10"),
                        "TTL": elem.attrib.get("TTL", "1800"),
                    }
                )

        # Remove conflicting records for the exact host+type we are managing, keep everything else.
        managed_keys = {(r["host"].lower(), r["type"].upper()) for r in required_records}
        merged_hosts = [
            h
            for h in existing_hosts
            if (h["HostName"].lower(), h["RecordType"].upper()) not in managed_keys
        ]
        for rec in required_records:
            merged_hosts.append(
                {
                    "HostName": rec["host"],
                    "RecordType": rec["type"].upper(),
                    "Address": rec["value"],
                    "MXPref": "10",
                    "TTL": "300",
                }
            )

        set_params: dict[str, str] = {
            "ApiUser": api_user,
            "ApiKey": api_key,
            "UserName": username,
            "ClientIp": client_ip,
            "Command": "namecheap.domains.dns.setHosts",
            "SLD": sld,
            "TLD": tld,
        }
        for idx, host in enumerate(merged_hosts, start=1):
            set_params[f"HostName{idx}"] = host["HostName"]
            set_params[f"RecordType{idx}"] = host["RecordType"]
            set_params[f"Address{idx}"] = host["Address"]
            set_params[f"TTL{idx}"] = host["TTL"]
            if host["RecordType"] == "MX":
                set_params[f"MXPref{idx}"] = host["MXPref"]

        set_resp = await client.post(endpoint, data=set_params)
        if set_resp.status_code >= 400:
            raise HTTPException(status_code=502, detail=f"Namecheap setHosts failed: HTTP {set_resp.status_code}")
        set_root = ET.fromstring(set_resp.text)
        if set_root.attrib.get("Status") != "OK":
            raise HTTPException(status_code=502, detail=_parse_namecheap_errors(set_root))

    dns_check = await _verify_domain_dns_records(target_domain, slug)
    verified_flag = 1 if dns_check["routing_verified"] else 0

    with DBConnectionContext() as db:
        db.execute(
            """
            UPDATE workspace_projects
            SET domain_mode = 'custom', custom_domain = ?, domain_verified = ?, updated_at = ?
            WHERE id = ? AND tenant_id = ?
            """,
            (target_domain, verified_flag, now, project_id, tenant),
        )
        db.execute("SELECT * FROM workspace_projects WHERE id = ? AND tenant_id = ? LIMIT 1", (project_id, tenant))
        updated = db.fetchone()

    return {
        "status": "success",
        "domain": target_domain,
        "synced_count": len(required_records),
        "preserved_count": max(0, len(merged_hosts) - len(required_records)),
        "verified": dns_check["verified"],
        "routing_verified": dns_check["routing_verified"],
        "txt_verified": dns_check["txt_verified"],
        "all_verified": dns_check["all_verified"],
        "records": dns_check["records"],
        "checked_at": now,
        "project": _project_row_to_dict(updated),
    }


@router.post("/website/suggest")
def suggest_website_with_agent_brain(payload: WebsiteSuggestPayload, tenant: WorkspaceTenant):
    init_db()
    provider = (payload.ai_provider or "claude").strip().lower()
    if provider not in ("claude", "codex", "antigravity", "gemini"):
        provider = "claude"

    provider_labels = {
        "claude": "Claude",
        "codex": "Codex",
        "antigravity": "Antigravity",
        "gemini": "Gemini",
    }
    connected_providers = {
        p: {"connected": False, "status": "available", "account_email": ""}
        for p in ("claude", "codex", "antigravity", "gemini")
    }
    memories_count = 0
    docs_count = 0
    snippets: list[str] = []

    with DBConnectionContext() as db:
        requested_slug = _slugify(payload.slug or payload.business_name or "my-business")
        subdomain_available = _slug_is_available(db, requested_slug, tenant)

        try:
            db.execute(
                "SELECT provider, account_email, status FROM tenant_ai_connections WHERE tenant_id = ?",
                (tenant,),
            )
            for c_row in db.fetchall() or []:
                p_key = str(c_row.get("provider") or "").strip().lower()
                if p_key in connected_providers:
                    connected_providers[p_key] = {
                        "connected": str(c_row.get("status") or "").lower() != "revoked",
                        "status": str(c_row.get("status") or "connected"),
                        "account_email": str(c_row.get("account_email") or ""),
                    }
        except Exception:
            pass

        try:
            db.execute(
                """
                SELECT p.provider, p.status AS partition_status, c.status AS central_status
                FROM tenant_ai_partitions p
                JOIN platform_central_ai_accounts c ON LOWER(c.provider) = LOWER(p.provider)
                WHERE p.tenant_id = ? AND c.status = 'active' AND p.status = 'active'
                """,
                (tenant,),
            )
            for p_row in db.fetchall() or []:
                p_key = str(p_row.get("provider") or "").strip().lower()
                if p_key in connected_providers and not connected_providers[p_key]["connected"]:
                    connected_providers[p_key] = {
                        "connected": True,
                        "status": "central_partition",
                        "account_email": "central-managed",
                    }
        except Exception:
            pass

        try:
            db.execute(
                "SELECT scope, content FROM tenant_shared_memory WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 8",
                (tenant,),
            )
            mem_rows = db.fetchall() or []
            memories_count = len(mem_rows)
            for m in mem_rows[:4]:
                text = str(m.get("content") or "").strip()
                if text:
                    snippets.append(text[:140])
        except Exception:
            pass

        try:
            db.execute("SELECT COUNT(*) AS cnt FROM agent_brain_documents WHERE tenant_id = ?", (tenant,))
            cnt_row = db.fetchone()
            docs_count = int((cnt_row or {}).get("cnt") or 0)
        except Exception:
            docs_count = 0

    biz = (payload.business_name or "Your Business").strip()
    goal_or_prompt = (payload.prompt or payload.business_goal or payload.industry or "24/7 AI concierge & instant booking").strip()
    industry_lower = (payload.industry or goal_or_prompt).lower()

    if any(k in industry_lower for k in ("dental", "clinic", "med", "health", "spa")):
        accent = "#0ea5e9"
        suggested_services = [
            {"name": "New Patient Consultation", "price": "$49", "description": "Instant online slot + voice intake"},
            {"name": "Priority Checkup & Care Plan", "price": "$129", "description": "Deposit-backed confirmed booking"},
            {"name": "VIP Wellness Package", "price": "$249", "description": "Follow-up reminders & concierge support"},
        ]
    elif any(k in industry_lower for k in ("legal", "law", "consult", "agency", "real estate")):
        accent = "#6366f1"
        suggested_services = [
            {"name": "Discovery Call (15 min)", "price": "Free", "description": "Qualified by AI receptionist"},
            {"name": "Strategy & Audit Session", "price": "$150", "description": "Advance card hold + calendar sync"},
            {"name": "Retainer Onboarding", "price": "$499", "description": "Dedicated client portal & updates"},
        ]
    else:
        accent = "#8b5cf6"
        suggested_services = [
            {"name": "Express Booking Session", "price": "$65", "description": "Instant confirmation + reminder"},
            {"name": "Signature Experience", "price": "$135", "description": "Full concierge intake + personalized recall"},
            {"name": "VIP Priority Membership", "price": "$220", "description": "24/7 priority voice & chat access"},
        ]

    suggested_headline = payload.current_headline.strip() or f"{biz} — Instant AI Concierge & 1-Click Booking"
    suggested_tagline = payload.current_tagline.strip() or f"{goal_or_prompt[:96]} • Recall visitors by name"
    brain_note = (
        f"Grounded in {memories_count} shared memory record(s) and {docs_count} Agent Brain doc(s)."
        if (memories_count or docs_count)
        else "Ready to sync live with Agent Brain docs & call history once uploaded."
    )
    recommendations = [
        f"[{provider_labels[provider]}] Headline tailored for conversion: \"{suggested_headline}\".",
        f"[{provider_labels[provider]}] Subdomain `{requested_slug}.omnivoice.chat` is "
        + ("available for instant activation." if subdomain_available else "in use — pick another slug or custom domain."),
        f"[Agent Brain] {brain_note}",
    ]
    if snippets:
        recommendations.append(f"[Memory Match] Incorporating latest context: \"{snippets[0][:90]}\"")

    return {
        "status": "success",
        "ai_provider": provider,
        "provider_label": provider_labels[provider],
        "connected_providers": connected_providers,
        "brain_context_used": {
            "documents": docs_count,
            "memories": memories_count,
            "snippets": snippets,
        },
        "suggested_slug": requested_slug,
        "subdomain_url": f"https://{requested_slug}.omnivoice.chat",
        "subdomain_available": subdomain_available,
        "suggested_headline": suggested_headline,
        "suggested_tagline": suggested_tagline,
        "suggested_primary_color": accent,
        "suggested_services": suggested_services,
        "ai_recommendations": recommendations,
    }


# --- 2. Payment Methods Endpoints ---


@router.get("/payment-methods")
def list_payment_methods(tenant: WorkspaceTenant):
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_payment_methods WHERE tenant_id = ? ORDER BY is_default DESC, created_at DESC",
            (tenant,),
        )
        rows = db.fetchall()
    return {"status": "success", "payment_methods": [_payment_row_to_dict(r) for r in rows]}


@router.post("/payment-methods")
def create_payment_method(payload: PaymentMethodCreatePayload, tenant: WorkspaceTenant):
    init_db()
    pm_id = f"pm_{uuid.uuid4().hex[:14]}"
    now = _now_iso()
    token = payload.provider_token.strip() or f"tok_masked_{uuid.uuid4().hex[:12]}"

    with DBConnectionContext() as db:
        db.execute("SELECT COUNT(*) as cnt FROM workspace_payment_methods WHERE tenant_id = ?", (tenant,))
        cnt_row = db.fetchone()
        make_default = 1 if (payload.is_default or (cnt_row and cnt_row.get("cnt", 0) == 0)) else 0
        if make_default:
            db.execute("UPDATE workspace_payment_methods SET is_default = 0 WHERE tenant_id = ?", (tenant,))

        db.execute(
            """
            INSERT INTO workspace_payment_methods (
                id, tenant_id, brand, last4, exp_month, exp_year,
                billing_email, cardholder_name, provider_token, is_default, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                pm_id,
                tenant,
                payload.brand.strip().lower(),
                payload.last4,
                payload.exp_month,
                payload.exp_year,
                payload.billing_email.strip(),
                payload.cardholder_name.strip(),
                token,
                make_default,
                now,
            ),
        )
        db.execute("SELECT * FROM workspace_payment_methods WHERE id = ? LIMIT 1", (pm_id,))
        saved = db.fetchone()

    return {"status": "success", "payment_method": _payment_row_to_dict(saved)}


# --- 3. Namecheap Domain Search & Purchase Endpoints ---


def _namecheap_endpoint() -> str:
    if os.getenv("NAMECHEAP_SANDBOX", "") == "1":
        return "https://api.sandbox.namecheap.com/xml.response"
    return "https://api.namecheap.com/xml.response"


def _build_candidate_domains(query: str) -> list[str]:
    clean = re.sub(r"[^a-z0-9.\-]", "", (query or "").lower()).strip(".-")
    if not clean:
        clean = "mybusiness"
    if "." in clean:
        return [clean]
    return [f"{clean}.com", f"{clean}.ai", f"{clean}.co", f"{clean}.io"]


@router.get("/domains/search")
async def search_domains(
    tenant: WorkspaceTenant,
    query: str = Query(min_length=1, max_length=120),
):
    candidates = _build_candidate_domains(query)
    api_user = os.getenv("NAMECHEAP_API_USER", "").strip()
    api_key = os.getenv("NAMECHEAP_API_KEY", "").strip()
    client_ip = os.getenv("NAMECHEAP_CLIENT_IP", "127.0.0.1").strip()

    if api_user and api_key:
        params = {
            "ApiUser": api_user,
            "ApiKey": api_key,
            "UserName": os.getenv("NAMECHEAP_USERNAME", api_user),
            "ClientIp": client_ip,
            "Command": "namecheap.domains.check",
            "DomainList": ",".join(candidates),
        }
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(_namecheap_endpoint(), params=params)
        if resp.status_code >= 400:
            raise HTTPException(502, f"Namecheap API error: HTTP {resp.status_code}")
        root = ET.fromstring(resp.text)
        results = []
        for elem in root.iter():
            if elem.tag.endswith("DomainCheckResult"):
                dom = elem.attrib.get("Domain", "")
                avail = elem.attrib.get("Available", "false").lower() == "true"
                is_premium = elem.attrib.get("IsPremiumName", "false").lower() == "true"
                price = float(elem.attrib.get("PremiumRegistrationPrice") or 12.98)
                results.append(
                    {
                        "domain_name": dom,
                        "available": avail,
                        "is_premium": is_premium,
                        "price_usd": price,
                        "registrar": "namecheap",
                    }
                )
        return {"status": "success", "mode": "live", "tenant_id": tenant, "results": results}

    sandbox_prices = {".com": 12.98, ".ai": 69.98, ".co": 24.98, ".io": 39.98}
    results = []
    for dom in candidates:
        tld = "." + dom.rsplit(".", 1)[-1] if "." in dom else ".com"
        results.append(
            {
                "domain_name": dom,
                "available": True,
                "is_premium": False,
                "price_usd": sandbox_prices.get(tld, 14.98),
                "registrar": "namecheap",
            }
        )
    return {"status": "success", "mode": "sandbox", "tenant_id": tenant, "results": results}


@router.post("/domains/purchase")
async def purchase_domain(payload: DomainPurchasePayload, tenant: WorkspaceTenant):
    init_db()
    domain = payload.domain_name.strip().lower()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_payment_methods WHERE id = ? AND tenant_id = ? LIMIT 1",
            (payload.payment_method_id, tenant),
        )
        pm = db.fetchone()
    if not pm:
        raise HTTPException(404, "Saved payment method not found for this workspace")

    api_user = os.getenv("NAMECHEAP_API_USER", "").strip()
    api_key = os.getenv("NAMECHEAP_API_KEY", "").strip()
    client_ip = os.getenv("NAMECHEAP_CLIENT_IP", "127.0.0.1").strip()

    if api_user and api_key:
        params = {
            "ApiUser": api_user,
            "ApiKey": api_key,
            "UserName": os.getenv("NAMECHEAP_USERNAME", api_user),
            "ClientIp": client_ip,
            "Command": "namecheap.domains.create",
            "DomainName": domain,
            "Years": "1",
        }
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(_namecheap_endpoint(), data=params)
        if resp.status_code >= 400:
            raise HTTPException(502, f"Namecheap domain purchase failed: HTTP {resp.status_code}")
        root = ET.fromstring(resp.text)
        if root.attrib.get("Status") != "OK":
            raise HTTPException(502, "Namecheap domain purchase returned non-OK status")
        order_status = "registered"
        mode = "live"
    else:
        order_status = "sandbox_ordered"
        mode = "sandbox"

    order_id = f"dom_{uuid.uuid4().hex[:14]}"
    now = _now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """
            INSERT INTO workspace_domain_orders (
                id, tenant_id, domain_name, registrar, price_usd,
                payment_method_id, status, dns_configured, created_at
            ) VALUES (?, ?, ?, 'namecheap', ?, ?, ?, ?, ?)
            """,
            (
                order_id,
                tenant,
                domain,
                payload.price_usd,
                payload.payment_method_id,
                order_status,
                1 if payload.configure_dns else 0,
                now,
            ),
        )
        db.execute("SELECT * FROM workspace_domain_orders WHERE id = ? LIMIT 1", (order_id,))
        saved = db.fetchone()

    return {"status": "success", "mode": mode, "order": _domain_row_to_dict(saved)}


# --- 4. Telnyx Number Search & Purchase Endpoints ---


@router.get("/telnyx/search")
async def search_telnyx_numbers(
    tenant: WorkspaceTenant,
    country: str = Query(default="US", max_length=8),
    area_code: str = Query(default="", max_length=16),
    limit: int = Query(default=5, ge=1, le=20),
):
    telnyx_key = resolve_tenant_telnyx_credentials(tenant).get("api_key", "")
    country_code = country.strip().upper() or "US"
    clean_area = re.sub(r"\D", "", area_code)[:6]

    if telnyx_key:
        params: dict[str, Any] = {
            "filter[country_code]": country_code,
            "filter[limit]": limit,
        }
        if clean_area:
            params["filter[national_destination_code]"] = clean_area
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                "https://api.telnyx.com/v2/available_phone_numbers",
                headers={"Authorization": f"Bearer {telnyx_key}"},
                params=params,
            )
        if resp.status_code >= 400:
            raise HTTPException(502, f"Phone number search failed: HTTP {resp.status_code}")
        data = resp.json().get("data", [])
        numbers = []
        for item in data:
            cost_info = item.get("cost_information") or {}
            numbers.append(
                {
                    "phone_number": item.get("phone_number", ""),
                    "country": country_code,
                    "area_code": clean_area,
                    "monthly_cost_usd": float(cost_info.get("monthly_cost") or 1.0),
                    "features": [f.get("name") for f in item.get("features", []) if isinstance(f, dict)],
                }
            )
        return {"status": "success", "mode": "live", "tenant_id": tenant, "numbers": numbers}

    prefix = clean_area or "415"
    sandbox_numbers = [
        {
            "phone_number": f"+1{prefix}55501{10 + idx}",
            "country": country_code,
            "area_code": prefix,
            "monthly_cost_usd": 1.0,
            "features": ["voice", "sms"],
        }
        for idx in range(limit)
    ]
    return {"status": "success", "mode": "sandbox", "tenant_id": tenant, "numbers": sandbox_numbers}


@router.post("/telnyx/purchase")
async def purchase_telnyx_number(payload: TelnyxPurchasePayload, tenant: WorkspaceTenant):
    init_db()
    telnyx_key = resolve_tenant_telnyx_credentials(tenant).get("api_key", "")

    if telnyx_key:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                "https://api.telnyx.com/v2/number_orders",
                headers={
                    "Authorization": f"Bearer {telnyx_key}",
                    "Content-Type": "application/json",
                },
                json={"phone_numbers": [{"phone_number": payload.phone_number}]},
            )
        if resp.status_code >= 400:
            raise HTTPException(502, f"Phone number provisioning failed: HTTP {resp.status_code}")
        body = resp.json().get("data") or {}
        telnyx_id = str(body.get("id") or f"tnx_{uuid.uuid4().hex[:12]}")
        status_str = str(body.get("status") or "active")
        mode = "live"
    else:
        telnyx_id = f"tnx_sbx_{uuid.uuid4().hex[:12]}"
        status_str = "sandbox_active"
        mode = "sandbox"

    rec_id = f"num_{uuid.uuid4().hex[:14]}"
    now = _now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """
            INSERT INTO workspace_telnyx_numbers (
                id, tenant_id, phone_number, telnyx_number_id,
                country, area_code, monthly_cost_usd, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                rec_id,
                tenant,
                payload.phone_number.strip(),
                telnyx_id,
                payload.country.strip().upper(),
                payload.area_code.strip(),
                payload.monthly_cost_usd,
                status_str,
                now,
            ),
        )
        db.execute("SELECT * FROM workspace_telnyx_numbers WHERE id = ? LIMIT 1", (rec_id,))
        saved = db.fetchone()

    return {"status": "success", "mode": mode, "number": _telnyx_row_to_dict(saved)}


# --- 4b. White-Label Phone Numbers (#3 / #6) ---


_REGION_SPECS: dict[str, dict[str, str]] = {
    "US": {"region": "US", "country_code": "US", "dial_prefix": "+1", "default_area": "415", "label": "United States"},
    "UK": {"region": "UK", "country_code": "GB", "dial_prefix": "+44", "default_area": "20", "label": "United Kingdom"},
    "AU": {"region": "AU", "country_code": "AU", "dial_prefix": "+61", "default_area": "2", "label": "Australia"},
    "EU": {"region": "EU", "country_code": "DE", "dial_prefix": "+49", "default_area": "30", "label": "Europe"},
    "CA": {"region": "CA", "country_code": "CA", "dial_prefix": "+1", "default_area": "416", "label": "Canada"},
    "OTHER": {"region": "Other", "country_code": "SG", "dial_prefix": "+65", "default_area": "6", "label": "Global / Other"},
}

_REGION_ALIASES = {
    "us": "US",
    "usa": "US",
    "united states": "US",
    "uk": "UK",
    "gb": "UK",
    "united kingdom": "UK",
    "au": "AU",
    "aus": "AU",
    "australia": "AU",
    "eu": "EU",
    "europe": "EU",
    "de": "EU",
    "fr": "EU",
    "ca": "CA",
    "can": "CA",
    "canada": "CA",
    "other": "OTHER",
    "others": "OTHER",
    "global": "OTHER",
}


def _resolve_region_spec(region_or_country: str) -> dict[str, str]:
    key = _REGION_ALIASES.get((region_or_country or "US").strip().lower(), "OTHER")
    return _REGION_SPECS.get(key, _REGION_SPECS["OTHER"])


def _attach_tenant_telephony_number(tenant_id: str, phone_number: str) -> None:
    """Persist tenant's primary telephony number in tenant_integrations if unset."""
    try:
        existing = get_tenant_integrations(tenant_id)
        if not (existing.get("telephony_number") or "").strip():
            save_tenant_integrations(tenant_id=tenant_id, telephony_number=phone_number)
    except Exception:
        pass


def _ensure_active_plan_or_credits(tenant_id: str) -> dict[str, Any]:
    """Enforce active subscription plan or positive prepaid credit balance before purchasing a number."""
    from backend.platform_ops import get_billing_and_unit_economics, init_platform_ops_tables

    init_platform_ops_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM tenant_entitlements WHERE tenant_id = ?",
            (tenant_id,),
        )
        ent = db.fetchone()
    billing = get_billing_and_unit_economics(tenant_id)
    has_plan = bool(ent and str(ent.get("plan_tier") or "").lower() in {"standard", "advanced", "premium"})
    has_credits = int(billing.get("vapi_prepaid_cents") or 0) > 0
    if not has_plan and not has_credits:
        raise HTTPException(
            status_code=402,
            detail="An active plan or positive credit balance is required before purchasing a phone number.",
        )
    return {"has_plan": has_plan, "plan_tier": billing.get("plan_tier"), "credit_balance_cents": billing.get("vapi_prepaid_cents", 0)}


@router.get("/numbers")
def list_workspace_numbers(tenant: WorkspaceTenant):
    init_db()
    with DBConnectionContext() as db:
        _ensure_number_extra_columns(db)
        db.execute(
            "SELECT * FROM workspace_telnyx_numbers WHERE tenant_id = ? ORDER BY created_at DESC",
            (tenant,),
        )
        rows = db.fetchall()
    return {
        "status": "success",
        "tenant_id": tenant,
        "numbers": [_whitelabel_number_row(r) for r in rows],
    }


@router.patch("/numbers/{number_id}")
def update_workspace_number(
    number_id: str,
    payload: NumberUpdatePayload,
    tenant: WorkspaceTenant,
    authorization: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: str | None = Header(default=None, alias="X-Tenant-ID"),
    tenant_id: str | None = Query(default=None),
):
    init_db()
    effective_tenant = _effective_ws_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    with DBConnectionContext() as db:
        _ensure_number_extra_columns(db)
        db.execute(
            "SELECT * FROM workspace_telnyx_numbers WHERE id = ? AND tenant_id = ? LIMIT 1",
            (number_id, effective_tenant),
        )
        existing = db.fetchone()
        if not existing:
            raise HTTPException(404, "Phone number not found for tenant")
        cur = dict(existing)
        next_status = (payload.status.strip() if payload.status is not None else cur.get("status", "active"))
        next_agent = (
            (payload.assigned_agent if payload.assigned_agent is not None else payload.agent_id).strip()
            if (payload.assigned_agent is not None or payload.agent_id is not None)
            else str(cur.get("assigned_agent") or "")
        )
        next_label = payload.label.strip() if payload.label is not None else str(cur.get("label") or "")
        db.execute(
            """UPDATE workspace_telnyx_numbers
               SET status = ?, assigned_agent = ?, label = ?
               WHERE id = ? AND tenant_id = ?""",
            (next_status, next_agent, next_label, number_id, effective_tenant),
        )
        db.execute(
            "SELECT * FROM workspace_telnyx_numbers WHERE id = ? AND tenant_id = ? LIMIT 1",
            (number_id, effective_tenant),
        )
        saved = db.fetchone()
    return {"status": "success", "tenant_id": effective_tenant, "number": _whitelabel_number_row(saved)}


@router.get("/numbers/search")
async def search_whitelabel_numbers(
    tenant: WorkspaceTenant,
    region: str = Query(default="US", max_length=32),
    country: str | None = Query(default=None, max_length=32),
    area_code: str = Query(default="", max_length=16),
    limit: int = Query(default=4, ge=1, le=10),
):
    spec = _resolve_region_spec(country or region)
    clean_area = re.sub(r"\D", "", area_code)[:6] or spec["default_area"]
    carrier_key = resolve_tenant_telnyx_credentials(tenant).get("api_key", "")

    if carrier_key and os.getenv("OFFLINE_AI_ONLY") != "1":
        params: dict[str, Any] = {
            "filter[country_code]": spec["country_code"],
            "filter[limit]": limit,
        }
        if area_code.strip():
            params["filter[national_destination_code]"] = clean_area
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.get(
                    "https://api.telnyx.com/v2/available_phone_numbers",
                    headers={"Authorization": f"Bearer {carrier_key}"},
                    params=params,
                )
            if resp.status_code < 400:
                data = resp.json().get("data", [])
                numbers = [
                    {
                        "phone_number": item.get("phone_number", ""),
                        "region": spec["region"],
                        "region_label": spec["label"],
                        "country": spec["country_code"],
                        "area_code": clean_area,
                        "monthly_cost_usd": float((item.get("cost_information") or {}).get("monthly_cost") or 1.0),
                        "capabilities": ["Voice", "SMS"],
                        "features": ["voice", "sms"],
                    }
                    for item in data[:limit]
                ]
                if numbers:
                    return {
                        "status": "success",
                        "mode": "live",
                        "tenant_id": tenant,
                        "region": spec["region"],
                        "numbers": numbers,
                    }
        except Exception:
            pass

    sandbox_numbers = [
        {
            "phone_number": f"{spec['dial_prefix']}{clean_area}55501{10 + idx}",
            "region": spec["region"],
            "region_label": spec["label"],
            "country": spec["country_code"],
            "area_code": clean_area,
            "monthly_cost_usd": 1.0 if spec["region"] in ("US", "CA") else 2.0,
            "capabilities": ["Voice", "SMS"],
            "features": ["voice", "sms"],
        }
        for idx in range(limit)
    ]
    return {
        "status": "success",
        "mode": "sandbox",
        "tenant_id": tenant,
        "region": spec["region"],
        "numbers": sandbox_numbers,
    }


@router.post("/numbers/purchase")
async def purchase_whitelabel_number(
    payload: NumberPurchasePayload,
    tenant: WorkspaceTenant,
    authorization: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: str | None = Header(default=None, alias="X-Tenant-ID"),
    tenant_id: str | None = Query(default=None),
):
    init_db()
    effective_tenant = _effective_ws_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    _ensure_active_plan_or_credits(effective_tenant)

    spec = _resolve_region_spec(payload.country or payload.region)
    carrier_key = resolve_tenant_telnyx_credentials(effective_tenant).get("api_key", "")
    if carrier_key and os.getenv("OFFLINE_AI_ONLY") != "1":
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                "https://api.telnyx.com/v2/number_orders",
                headers={
                    "Authorization": f"Bearer {carrier_key}",
                    "Content-Type": "application/json",
                },
                json={"phone_numbers": [{"phone_number": payload.phone_number}]},
            )
        if resp.status_code >= 400:
            raise HTTPException(502, f"Carrier number order failed: HTTP {resp.status_code}")
        body = resp.json().get("data") or {}
        ext_id = str(body.get("id") or f"num_{uuid.uuid4().hex[:12]}")
        status_str = str(body.get("status") or "active")
        mode = "live"
    else:
        ext_id = f"ov_num_{uuid.uuid4().hex[:12]}"
        status_str = "active_sandbox"
        mode = "sandbox"

    rec_id = f"num_{uuid.uuid4().hex[:14]}"
    now = _now_iso()
    clean_phone = payload.phone_number.strip()
    with DBConnectionContext() as db:
        db.execute(
            """
            INSERT INTO workspace_telnyx_numbers (
                id, tenant_id, phone_number, telnyx_number_id,
                country, area_code, monthly_cost_usd, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                rec_id,
                effective_tenant,
                clean_phone,
                ext_id,
                spec["region"],
                payload.area_code.strip() or spec["default_area"],
                payload.monthly_cost_usd,
                status_str,
                now,
            ),
        )
        db.execute("SELECT * FROM workspace_telnyx_numbers WHERE id = ? LIMIT 1", (rec_id,))
        saved = db.fetchone()

    _attach_tenant_telephony_number(effective_tenant, clean_phone)
    return {"status": "success", "mode": mode, "number": _whitelabel_number_row(saved)}


class CentralNumberAssignPayload(BaseModel):
    customer_email: str = Field(min_length=3, max_length=255)
    phone_number: str = Field(min_length=5, max_length=64)
    tenant_id: str | None = Field(default=None, max_length=128)
    vapi_assistant_id: str = Field(default="", max_length=128)
    vapi_squad_id: str = Field(default="", max_length=128)
    label: str = Field(default="", max_length=120)
    purchase_if_unowned: bool = False
    country: str = Field(default="US", max_length=32)
    area_code: str = Field(default="", max_length=16)


def _resolve_tenant_by_customer_email(db: Any, customer_email: str, fallback_tenant: str) -> str:
    clean_email = (customer_email or "").strip().lower()
    if not clean_email:
        return fallback_tenant
    try:
        db.execute("SELECT tenant_id FROM users WHERE LOWER(email) = ? LIMIT 1", (clean_email,))
        row = db.fetchone()
        if row and row.get("tenant_id"):
            return str(row["tenant_id"])
    except Exception:
        pass
    try:
        db.execute(
            "SELECT tenant_id FROM workspace_telnyx_numbers WHERE LOWER(owner_email) = ? LIMIT 1",
            (clean_email,),
        )
        row = db.fetchone()
        if row and row.get("tenant_id"):
            return str(row["tenant_id"])
    except Exception:
        pass
    try:
        db.execute(
            "SELECT tenant_id FROM tenant_ai_connections WHERE LOWER(account_email) = ? LIMIT 1",
            (clean_email,),
        )
        row = db.fetchone()
        if row and row.get("tenant_id"):
            return str(row["tenant_id"])
    except Exception:
        pass
    return fallback_tenant


async def _ensure_telnyx_messaging_profile(
    client: httpx.AsyncClient,
    telnyx_key: str,
    telnyx_number_id: str,
) -> str:
    profile_id = os.getenv("TELNYX_MESSAGING_PROFILE_ID", "").strip()
    headers = {"Authorization": f"Bearer {telnyx_key}", "Content-Type": "application/json"}
    if not profile_id:
        try:
            rm = await client.get(
                "https://api.telnyx.com/v2/messaging_profiles",
                headers=headers,
                params={"page[size]": 5},
            )
            if rm.status_code < 400:
                profs = rm.json().get("data") or []
                if profs:
                    profile_id = str(profs[0].get("id") or "")
        except Exception:
            profile_id = ""
    if profile_id and telnyx_number_id and not telnyx_number_id.startswith(("tnx_sbx_", "ov_num_")):
        try:
            await client.patch(
                f"https://api.telnyx.com/v2/phone_numbers/{telnyx_number_id}/messaging",
                headers=headers,
                json={"messaging_profile_id": profile_id},
            )
        except Exception:
            pass
    return profile_id


async def _bind_telnyx_number_in_vapi(
    client: httpx.AsyncClient,
    vapi_key: str,
    phone_number: str,
    customer_email: str,
    assistant_id: str,
    squad_id: str,
    label: str,
) -> tuple[str, str, str, str]:
    headers = {"Authorization": f"Bearer {vapi_key}", "Content-Type": "application/json"}
    existing_id = ""
    discovered_cred_id = os.getenv("VAPI_TELNYX_CREDENTIAL_ID", "").strip()

    list_resp = await client.get("https://api.vapi.ai/phone-number", headers=headers)
    if list_resp.status_code < 400 and isinstance(list_resp.json(), list):
        for item in list_resp.json():
            if not discovered_cred_id and item.get("provider") == "telnyx" and item.get("credentialId"):
                discovered_cred_id = str(item["credentialId"])
            if str(item.get("number") or "").strip() == phone_number:
                existing_id = str(item.get("id") or "")

    vapi_name = (f"{label or 'OmniVoice'} ({customer_email})")[:40]
    body: dict[str, Any] = {"name": vapi_name}
    if assistant_id:
        body["assistantId"] = assistant_id
    elif squad_id:
        body["squadId"] = squad_id

    if existing_id:
        resp = await client.patch(
            f"https://api.vapi.ai/phone-number/{existing_id}",
            headers=headers,
            json=body,
        )
    else:
        create_body: dict[str, Any] = {
            "provider": "telnyx",
            "number": phone_number,
            **body,
        }
        if discovered_cred_id:
            create_body["credentialId"] = discovered_cred_id
        resp = await client.post(
            "https://api.vapi.ai/phone-number",
            headers=headers,
            json=create_body,
        )

    if resp.status_code >= 400:
        raise HTTPException(
            502,
            detail=f"Vapi phone-number binding failed (HTTP {resp.status_code}): {resp.text[:200]}",
        )
    data = resp.json() if resp.text else {}
    return (
        str(data.get("id") or existing_id),
        str(data.get("assistantId") or assistant_id or ""),
        str(data.get("squadId") or squad_id or ""),
        "bound",
    )


@router.post("/numbers/assign-central")
async def assign_central_telnyx_number_to_customer(
    payload: CentralNumberAssignPayload,
    tenant: WorkspaceTenant,
):
    """
    Centrally assign a Telnyx phone number (owned or newly ordered) to a customer's
    email-partitioned workspace, attach the central Telnyx SMS Messaging Profile,
    and bind it to their Vapi Assistant or Squad.
    """
    init_db()
    clean_email = payload.customer_email.strip().lower()
    if "@" not in clean_email:
        raise HTTPException(400, "Enter a valid customer email address.")
    clean_phone = re.sub(r"[^\d+]", "", payload.phone_number.strip())
    if not clean_phone.startswith("+"):
        clean_phone = f"+{clean_phone}"
    if len(clean_phone) < 8:
        raise HTTPException(400, "Enter a valid E.164 phone number (e.g. +16172718180).")

    with DBConnectionContext() as db:
        _ensure_number_extra_columns(db)
        target_tenant = (
            payload.tenant_id.strip()
            if payload.tenant_id and payload.tenant_id.strip()
            else _resolve_tenant_by_customer_email(db, clean_email, tenant)
        )

    telnyx_key = os.getenv("TELNYX_API_KEY", "").strip()
    vapi_key = (
        os.getenv("VAPI_PRIVATE_API_KEY")
        or os.getenv("VAPI_PRIVATE_KEY")
        or os.getenv("VAPI_API_KEY")
        or ""
    ).strip()

    telnyx_number_id = f"tnx_central_{uuid.uuid4().hex[:10]}"
    messaging_profile_id = os.getenv("TELNYX_MESSAGING_PROFILE_ID", "").strip()
    vapi_phone_id = ""
    bound_assistant = payload.vapi_assistant_id.strip()
    bound_squad = payload.vapi_squad_id.strip()
    mode = "sandbox"

    if telnyx_key and os.getenv("OFFLINE_AI_ONLY") != "1":
        mode = "live"
        async with httpx.AsyncClient(timeout=15.0) as client:
            t_headers = {"Authorization": f"Bearer {telnyx_key}", "Content-Type": "application/json"}
            lookup = await client.get(
                "https://api.telnyx.com/v2/phone_numbers",
                headers=t_headers,
                params={"filter[phone_number]": clean_phone},
            )
            if lookup.status_code >= 400:
                raise HTTPException(502, f"Telnyx lookup failed: HTTP {lookup.status_code}")
            owned = lookup.json().get("data") or []
            if owned:
                telnyx_number_id = str(owned[0].get("id") or telnyx_number_id)
                messaging_profile_id = str(owned[0].get("messaging_profile_id") or messaging_profile_id)
            elif payload.purchase_if_unowned:
                order = await client.post(
                    "https://api.telnyx.com/v2/number_orders",
                    headers=t_headers,
                    json={"phone_numbers": [{"phone_number": clean_phone}]},
                )
                if order.status_code >= 400:
                    raise HTTPException(502, f"Telnyx number order failed: HTTP {order.status_code}")
                o_data = order.json().get("data") or {}
                o_nums = o_data.get("phone_numbers") or []
                telnyx_number_id = str((o_nums[0].get("id") if o_nums else None) or o_data.get("id") or telnyx_number_id)
            else:
                raise HTTPException(
                    404,
                    f"Number {clean_phone} is not owned on your Telnyx account. Enable purchase_if_unowned=true to buy it.",
                )

            if not messaging_profile_id:
                messaging_profile_id = await _ensure_telnyx_messaging_profile(client, telnyx_key, telnyx_number_id)

            if vapi_key:
                if not bound_assistant and not bound_squad:
                    ti = get_tenant_integrations(target_tenant)
                    bound_assistant = str(ti.get("vapi_assistant_id") or "").strip()
                    if not bound_assistant:
                        bound_squad = os.getenv("VAPI_SQUAD_ID", "").strip()
                vapi_phone_id, bound_assistant, bound_squad, _ = await _bind_telnyx_number_in_vapi(
                    client,
                    vapi_key,
                    clean_phone,
                    clean_email,
                    bound_assistant,
                    bound_squad,
                    payload.label.strip(),
                )
    elif vapi_key and os.getenv("OFFLINE_AI_ONLY") != "1":
        async with httpx.AsyncClient(timeout=15.0) as client:
            vapi_phone_id, bound_assistant, bound_squad, _ = await _bind_telnyx_number_in_vapi(
                client,
                vapi_key,
                clean_phone,
                clean_email,
                bound_assistant,
                bound_squad,
                payload.label.strip(),
            )

    now = _now_iso()
    assigned_agent = bound_assistant or bound_squad
    label = payload.label.strip() or f"{clean_email} Line"

    with DBConnectionContext() as db:
        _ensure_number_extra_columns(db)
        db.execute(
            "SELECT id FROM workspace_telnyx_numbers WHERE tenant_id = ? AND phone_number = ? LIMIT 1",
            (target_tenant, clean_phone),
        )
        existing_row = db.fetchone()
        if existing_row:
            rec_id = str(existing_row["id"])
            db.execute(
                """
                UPDATE workspace_telnyx_numbers
                SET telnyx_number_id = ?, assigned_agent = ?, label = ?, owner_email = ?,
                    vapi_phone_number_id = ?, vapi_assistant_id = ?, vapi_squad_id = ?,
                    messaging_profile_id = ?, status = 'active'
                WHERE id = ? AND tenant_id = ?
                """,
                (
                    telnyx_number_id,
                    assigned_agent,
                    label,
                    clean_email,
                    vapi_phone_id,
                    bound_assistant,
                    bound_squad,
                    messaging_profile_id,
                    rec_id,
                    target_tenant,
                ),
            )
        else:
            rec_id = f"num_{uuid.uuid4().hex[:14]}"
            db.execute(
                """
                INSERT INTO workspace_telnyx_numbers (
                    id, tenant_id, phone_number, telnyx_number_id,
                    country, area_code, monthly_cost_usd, status, created_at,
                    assigned_agent, label, owner_email, vapi_phone_number_id,
                    vapi_assistant_id, vapi_squad_id, messaging_profile_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    rec_id,
                    target_tenant,
                    clean_phone,
                    telnyx_number_id,
                    payload.country.strip().upper() or "US",
                    payload.area_code.strip(),
                    1.0,
                    now,
                    assigned_agent,
                    label,
                    clean_email,
                    vapi_phone_id,
                    bound_assistant,
                    bound_squad,
                    messaging_profile_id,
                ),
            )
        db.execute("SELECT * FROM workspace_telnyx_numbers WHERE id = ? LIMIT 1", (rec_id,))
        saved = db.fetchone()

    try:
        save_tenant_integrations(
            tenant_id=target_tenant,
            telephony_number=clean_phone,
            vapi_assistant_id=bound_assistant or None,
        )
    except Exception:
        pass

    return {
        "status": "success",
        "mode": mode,
        "tenant_id": target_tenant,
        "customer_email": clean_email,
        "phone_number": clean_phone,
        "telnyx_number_id": telnyx_number_id,
        "messaging_profile_id": messaging_profile_id,
        "vapi_phone_number_id": vapi_phone_id,
        "vapi_assistant_id": bound_assistant,
        "vapi_squad_id": bound_squad,
        "number": _whitelabel_number_row(saved),
    }


@router.post("/numbers/connect")
def connect_existing_business_number(
    payload: NumberConnectPayload,
    tenant: WorkspaceTenant,
    authorization: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: str | None = Header(default=None, alias="X-Tenant-ID"),
    tenant_id: str | None = Query(default=None),
):
    init_db()
    effective_tenant = _effective_ws_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    digits = re.sub(r"\D", "", payload.phone_number)
    if len(digits) < 7:
        raise HTTPException(422, "Provide a valid business phone number with at least 7 digits")
    normalized_phone = payload.phone_number.strip() if payload.phone_number.strip().startswith("+") else f"+{digits}"
    spec = _resolve_region_spec(payload.country or payload.region)

    rec_id = f"num_{uuid.uuid4().hex[:14]}"
    ext_id = f"ext_{uuid.uuid4().hex[:12]}"
    now = _now_iso()
    effective_label = payload.label.strip() or "Business Line"
    if payload.carrier.strip() and effective_label == "Business Line":
        effective_label = f"{payload.carrier.strip()} ({effective_label})"
    with DBConnectionContext() as db:
        _ensure_number_extra_columns(db)
        db.execute(
            """
            INSERT INTO workspace_telnyx_numbers (
                id, tenant_id, phone_number, telnyx_number_id,
                country, area_code, monthly_cost_usd, status, label, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                rec_id,
                effective_tenant,
                normalized_phone,
                ext_id,
                spec["region"],
                digits[:3],
                0.0,
                "connected_existing",
                effective_label,
                now,
            ),
        )
        db.execute("SELECT * FROM workspace_telnyx_numbers WHERE id = ? LIMIT 1", (rec_id,))
        saved = db.fetchone()

    _attach_tenant_telephony_number(effective_tenant, normalized_phone)
    return {
        "status": "success",
        "verification_method": payload.verification_method,
        "label": effective_label,
        "number": _whitelabel_number_row(saved),
    }


# --- 5. Vapi Multi-Agent Squad Assembly Endpoints ---


@router.get("/squads")
def list_voice_squads(tenant: WorkspaceTenant):
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_voice_squads WHERE tenant_id = ? ORDER BY created_at DESC",
            (tenant,),
        )
        rows = db.fetchall()
    return {"status": "success", "squads": [_squad_row_to_dict(r) for r in rows]}


@router.post("/squads/assemble")
async def assemble_voice_squad(payload: SquadAssemblePayload, tenant: WorkspaceTenant):
    init_db()
    vapi_key = resolve_tenant_vapi_credentials(tenant).get("api_key", "")
    squad_telnyx = payload.telnyx_number.strip() or next(
        (a.telnyx_number.strip() for a in payload.agents if a.telnyx_number.strip()),
        "",
    )
    squad_website = payload.website_url.strip() or next(
        (a.website_url.strip() for a in payload.agents if a.website_url.strip()),
        "",
    )

    agents_serialized = [a.model_dump() for a in payload.agents]
    vapi_member_ids: list[str] = []

    if vapi_key:
        headers = {"Authorization": f"Bearer {vapi_key}", "Content-Type": "application/json"}
        async with httpx.AsyncClient(timeout=20.0) as client:
            for agent in payload.agents:
                context_parts = [
                    f"Role: {agent.agent_type}.",
                    agent.instructions.strip() or f"Act as a helpful {agent.agent_type} agent.",
                ]
                if agent.website_url or squad_website:
                    context_parts.append(f"Business Website: {agent.website_url or squad_website}")
                if agent.telnyx_number or squad_telnyx:
                    context_parts.append(f"Inbound Number: {agent.telnyx_number or squad_telnyx}")
                asst_resp = await client.post(
                    "https://api.vapi.ai/assistant",
                    headers=headers,
                    json={
                        "name": agent.name,
                        "model": {
                            "provider": "openai",
                            "model": "gpt-4o-mini",
                            "messages": [{"role": "system", "content": " ".join(context_parts)}],
                        },
                        "voice": {"provider": "openai", "voiceId": _map_voice_id(agent.voice)},
                    },
                )
                if asst_resp.status_code >= 400:
                    raise HTTPException(502, f"Voice agent creation failed: HTTP {asst_resp.status_code}")
                vapi_member_ids.append(str(asst_resp.json().get("id", "")))

            squad_resp = await client.post(
                "https://api.vapi.ai/squad",
                headers=headers,
                json={
                    "name": payload.squad_name,
                    "members": [{"assistantId": aid} for aid in vapi_member_ids if aid],
                },
            )
            if squad_resp.status_code >= 400:
                raise HTTPException(502, f"Voice squad assembly failed: HTTP {squad_resp.status_code}")
            vapi_squad_id = str(squad_resp.json().get("id", ""))
        status_str = "active"
        mode = "live"
    else:
        vapi_member_ids = [f"asst_sbx_{uuid.uuid4().hex[:10]}" for _ in payload.agents]
        vapi_squad_id = f"sq_sbx_{uuid.uuid4().hex[:12]}"
        status_str = "sandbox_assembled"
        mode = "sandbox"

    squad_id = f"squad_{uuid.uuid4().hex[:14]}"
    now = _now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """
            INSERT INTO workspace_voice_squads (
                id, tenant_id, squad_name, agent_count, agents_json,
                telnyx_number, website_url, vapi_squad_id, vapi_member_ids_json,
                status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                squad_id,
                tenant,
                payload.squad_name.strip(),
                len(payload.agents),
                json.dumps(agents_serialized),
                squad_telnyx,
                squad_website,
                vapi_squad_id,
                json.dumps(vapi_member_ids),
                status_str,
                now,
            ),
        )
        db.execute("SELECT * FROM workspace_voice_squads WHERE id = ? LIMIT 1", (squad_id,))
        saved = db.fetchone()

    try:
        from core.shared_memory import upsert_shared_memory

        upsert_shared_memory(
            tenant_id=tenant,
            scope="launch_manifest",
            entity_key=squad_id,
            content=json.dumps(
                {
                    "squad_id": squad_id,
                    "squad_name": payload.squad_name.strip(),
                    "website_url": squad_website,
                    "phone_number": squad_telnyx,
                    "agent_count": len(payload.agents),
                    "status": status_str,
                    "launched_at": now,
                }
            ),
            updated_by_agent="launch_builder",
        )
    except Exception:
        pass

    return {"status": "success", "mode": mode, "squad": _squad_row_to_dict(saved)}


@router.post("/squads/refine-instructions")
async def refine_squad_agent_instructions(payload: SquadRefineInstructionsPayload, tenant: WorkspaceTenant):
    """AI instruction refiner transforming rough owner notes into structured voice agent prompts."""
    raw = payload.instructions.strip()
    if not raw:
        raise HTTPException(422, "instructions cannot be empty")
    effective_type = (payload.role or payload.agent_type or "receptionist").strip()
    api_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    offline_only = os.getenv("OFFLINE_AI_ONLY", "").strip().lower() in {"1", "true", "yes"}
    if api_key and not offline_only and not os.getenv("PYTEST_CURRENT_TEST"):
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.post(
                    "https://api.anthropic.com/v1/messages",
                    headers={
                        "x-api-key": api_key,
                        "anthropic-version": "2023-06-01",
                        "content-type": "application/json",
                    },
                    json={
                        "model": os.getenv("ANTHROPIC_MODEL", "claude-3-5-sonnet-latest"),
                        "max_tokens": 500,
                        "messages": [
                            {
                                "role": "user",
                                "content": (
                                    f"Refine these voice receptionist instructions for {payload.agent_name} "
                                    f"({effective_type}) at {payload.business_name} in a {payload.tone} tone. "
                                    f"Never mention underlying telephony/voice vendors. Draft: {raw}"
                                ),
                            }
                        ],
                    },
                )
            if resp.status_code == 200:
                refined_text = resp.json().get("content", [{}])[0].get("text", "").strip()
                if refined_text:
                    return {
                        "status": "success",
                        "tenant_id": tenant,
                        "provider": "anthropic_claude",
                        "refined_instructions": refined_text,
                        "improvements": [
                            "Structured greeting and customer recall",
                            "Clear booking & qualification flow",
                            "Polite escalation & confirmation rules",
                        ],
                    }
        except Exception:
            pass

    refined = (
        f"You are {payload.agent_name}, the {effective_type} voice specialist for {payload.business_name}. "
        f"Speak in a {payload.tone} tone and address returning guests by name whenever recalled from memory.\n\n"
        f"Core Playbook:\n"
        f"1. Greeting: Welcome the caller warmly and ask how you can help today.\n"
        f"2. Execution: {raw}\n"
        f"3. Confirmation & Recall: Confirm key details (service, date, time, contact) clearly before closing, "
        f"and trigger an automated booking/confirmation follow-up.\n"
        f"4. Escalation: If the caller requests a manager or expresses frustration, empathetically escalate to the owner desk."
    )
    return {
        "status": "success",
        "tenant_id": tenant,
        "provider": "omnivoice_refiner",
        "refined_instructions": refined,
        "improvements": [
            "Added warm personalized greeting & customer recall cue",
            "Structured core playbook steps and confirmation check",
            "Added empathetic owner escalation guardrail",
        ],
    }


# --- 6. Combined Provisioning State Endpoint ---


@router.get("/state")
def get_provisioning_state(tenant: WorkspaceTenant):
    init_db()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM workspace_websites WHERE tenant_id = ? LIMIT 1", (tenant,))
        website_row = db.fetchone()
        db.execute(
            "SELECT * FROM workspace_payment_methods WHERE tenant_id = ? ORDER BY is_default DESC, created_at DESC",
            (tenant,),
        )
        pm_rows = db.fetchall()
        db.execute(
            "SELECT * FROM workspace_domain_orders WHERE tenant_id = ? ORDER BY created_at DESC",
            (tenant,),
        )
        domain_rows = db.fetchall()
        db.execute(
            "SELECT * FROM workspace_telnyx_numbers WHERE tenant_id = ? ORDER BY created_at DESC",
            (tenant,),
        )
        telnyx_rows = db.fetchall()
        db.execute(
            "SELECT * FROM workspace_voice_squads WHERE tenant_id = ? ORDER BY created_at DESC",
            (tenant,),
        )
        squad_rows = db.fetchall()
        projects = _list_tenant_projects_seeded(db, tenant)

    return {
        "status": "success",
        "tenant_id": tenant,
        "website": _website_row_to_dict(website_row) if website_row else None,
        "projects": projects,
        "payment_methods": [_payment_row_to_dict(r) for r in pm_rows],
        "domains": [_domain_row_to_dict(r) for r in domain_rows],
        "telnyx_numbers": [_telnyx_row_to_dict(r) for r in telnyx_rows],
        "phone_numbers": [_whitelabel_number_row(r) for r in telnyx_rows],
        "voice_squads": [_squad_row_to_dict(r) for r in squad_rows],
    }


# --- 7. Zero-Touch Phone Auto-Assignment & Founder OmniVoice Number Pool ---


class AutoAssignNumberPayload(BaseModel):
    tenant_id: str | None = None
    business_name: str = Field(default="", max_length=200)
    country: str = Field(default="US", max_length=16)
    area_code: str = Field(default="", max_length=12)
    force_new: bool = False


class PoolAddNumbersPayload(BaseModel):
    numbers: list[dict[str, Any]] = Field(default_factory=list)
    raw_numbers: str = Field(default="", max_length=20000)
    country: str = Field(default="US", max_length=16)
    monthly_cost_usd: float = Field(default=1.50, ge=0.0, le=500.0)
    notes: str = Field(default="", max_length=240)


class FounderAssignTenantNumberPayload(BaseModel):
    target_tenant_id: str = Field(min_length=1, max_length=128)
    business_name: str = Field(default="", max_length=200)
    country: str = Field(default="US", max_length=16)
    area_code: str = Field(default="", max_length=12)
    force_new: bool = False


@router.post("/numbers/auto-assign")
def api_auto_assign_workspace_number(
    payload: AutoAssignNumberPayload,
    tenant: WorkspaceTenant,
    authorization: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: str | None = Header(default=None, alias="X-Tenant-ID"),
    tenant_id: str | None = Query(default=None),
):
    """Idempotently auto-assign a phone number + default AI Receptionist + webhooks to a workspace."""
    from backend.phone_auto_assign import auto_assign_number_to_tenant

    effective_tenant = _effective_ws_tenant(
        tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    return auto_assign_number_to_tenant(
        effective_tenant,
        business_name=payload.business_name,
        country=payload.country,
        area_code=payload.area_code,
        actor="workspace_auto_assign",
        force_new=payload.force_new,
    )


@router.get("/pool/numbers")
def api_founder_list_number_pool(
    tenant: WorkspaceTenant,
    status: str = Query(default=""),
    authorization: str | None = Header(default=None),
    x_actor_email: str | None = Header(default=None, alias="X-Actor-Email"),
):
    """Founder-only: inspect OmniVoice Number Pool inventory and carrier readiness."""
    from backend.phone_auto_assign import list_pool_numbers
    from backend.routers.founder_support import _require_founder_super_admin

    _require_founder_super_admin(authorization, tenant, x_actor_email)
    return list_pool_numbers(status_filter=status)


@router.post("/pool/numbers")
def api_founder_add_pool_numbers(
    payload: PoolAddNumbersPayload,
    tenant: WorkspaceTenant,
    authorization: str | None = Header(default=None),
    x_actor_email: str | None = Header(default=None, alias="X-Actor-Email"),
):
    """Founder-only: add one or more pre-purchased E.164 numbers to the OmniVoice Number Pool."""
    from backend.phone_auto_assign import add_numbers_to_pool
    from backend.routers.founder_support import _require_founder_super_admin

    _, actor_email = _require_founder_super_admin(authorization, tenant, x_actor_email)
    items: list[dict[str, Any]] = list(payload.numbers)
    if payload.raw_numbers.strip():
        for tok in re.split(r"[\n,;]+", payload.raw_numbers):
            clean = tok.strip()
            if clean:
                items.append(
                    {
                        "phone_number": clean,
                        "country": payload.country,
                        "monthly_cost_usd": payload.monthly_cost_usd,
                        "notes": payload.notes,
                    }
                )
    if not items:
        raise HTTPException(400, "Provide at least one E.164 phone number (e.g. +14155550199).")
    return add_numbers_to_pool(items, actor=actor_email or "founder")


@router.post("/pool/numbers/{pool_id}/release")
def api_founder_release_pool_number(
    pool_id: str,
    tenant: WorkspaceTenant,
    authorization: str | None = Header(default=None),
    x_actor_email: str | None = Header(default=None, alias="X-Actor-Email"),
):
    """Founder-only: release an assigned number back to the available pool."""
    from backend.phone_auto_assign import release_pool_number
    from backend.routers.founder_support import _require_founder_super_admin

    _require_founder_super_admin(authorization, tenant, x_actor_email)
    res = release_pool_number(pool_id)
    if not res.get("released"):
        raise HTTPException(404, "Pool number not found")
    return {"status": "success", **res}


@router.delete("/pool/numbers/{pool_id}")
def api_founder_delete_pool_number(
    pool_id: str,
    tenant: WorkspaceTenant,
    authorization: str | None = Header(default=None),
    x_actor_email: str | None = Header(default=None, alias="X-Actor-Email"),
):
    """Founder-only: delete an unassigned number from the pool."""
    from backend.phone_auto_assign import delete_pool_number
    from backend.routers.founder_support import _require_founder_super_admin

    _require_founder_super_admin(authorization, tenant, x_actor_email)
    res = delete_pool_number(pool_id)
    if not res.get("deleted"):
        reason = res.get("reason")
        if reason == "currently_assigned":
            raise HTTPException(409, "Release the number before deleting it from the pool.")
        raise HTTPException(404, "Pool number not found")
    return {"status": "success", **res}


@router.post("/pool/auto-assign-tenant")
def api_founder_auto_assign_tenant_number(
    payload: FounderAssignTenantNumberPayload,
    tenant: WorkspaceTenant,
    authorization: str | None = Header(default=None),
    x_actor_email: str | None = Header(default=None, alias="X-Actor-Email"),
):
    """Founder-only: immediately auto-assign a phone number + AI Receptionist to any customer tenant."""
    from backend.phone_auto_assign import auto_assign_number_to_tenant
    from backend.routers.founder_support import _require_founder_super_admin

    _, actor_email = _require_founder_super_admin(authorization, tenant, x_actor_email)
    return auto_assign_number_to_tenant(
        payload.target_tenant_id.strip(),
        business_name=payload.business_name,
        country=payload.country,
        area_code=payload.area_code,
        actor=actor_email or "founder",
        force_new=payload.force_new,
    )
