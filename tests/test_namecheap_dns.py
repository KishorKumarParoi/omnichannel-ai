from __future__ import annotations

from unittest.mock import AsyncMock, patch

import httpx
from fastapi.testclient import TestClient

from backend.app import app
from backend.routers.provisioning import (
    _project_dns_records,
    _split_domain_for_namecheap,
)


def _headers(tenant_id: str = "org_dns_test") -> dict[str, str]:
    return {"X-Workspace-ID": tenant_id}


def test_split_and_project_dns_records_for_apex_subdomain_and_cctld():
    assert _split_domain_for_namecheap("mybrand.com") == ("mybrand", "com", "@")
    assert _split_domain_for_namecheap("https://book.mybrand.com/path") == ("mybrand", "com", "book")
    assert _split_domain_for_namecheap("salon.co.uk") == ("salon", "co.uk", "@")
    assert _split_domain_for_namecheap("book.salon.co.uk") == ("salon", "co.uk", "book")

    apex = _project_dns_records("mybrand.com", "luxe-salon")
    assert [(r["type"], r["host"], r["value"]) for r in apex] == [
        ("A", "@", "76.76.21.21"),
        ("CNAME", "www", "cname.omnivoice.chat"),
        ("TXT", "_omnivoice-verify", "ov-site=luxe-salon"),
    ]

    sub = _project_dns_records("book.mybrand.com", "luxe-salon")
    assert [(r["type"], r["host"], r["value"]) for r in sub] == [
        ("CNAME", "book", "cname.omnivoice.chat"),
        ("TXT", "_omnivoice-verify.book", "ov-site=luxe-salon"),
    ]


def test_verify_project_domain_dns_and_custom_host_routing():
    client = TestClient(app)
    tenant = "org_dns_verify_test"

    # Create project
    create_resp = client.post(
        "/api/provisioning/projects",
        headers=_headers(tenant),
        json={
            "tenant_id": tenant,
            "project_name": "Luxe DNS Salon",
            "slug": "luxe-dns-salon",
            "source_type": "template",
            "domain_mode": "custom",
            "custom_domain": "book.luxedns.test",
            "ai_provider": "claude",
            "business_name": "Luxe DNS Salon",
        },
    )
    assert create_resp.status_code == 200
    project_id = create_resp.json()["project"]["id"]

    # 1) Mismatch (parking page) must NOT mark domain_verified=True
    async def mock_doh_mismatch(fqdn: str, rtype: str):
        if rtype == "CNAME":
            return ["parkingpage.namecheap.com"], None
        return [], None

    with patch("backend.routers.provisioning._doh_query_records", side_effect=mock_doh_mismatch):
        res_bad = client.post(
            f"/api/provisioning/projects/{project_id}/domain/verify-dns",
            headers=_headers(tenant),
            json={"custom_domain": "book.luxedns.test"},
        )
    assert res_bad.status_code == 200
    body_bad = res_bad.json()
    assert body_bad["verified"] is False
    assert body_bad["routing_verified"] is False
    assert body_bad["project"]["domain_verified"] is False
    assert body_bad["records"][0]["status"] == "mismatch"

    # 2) Valid CNAME + TXT marks verified=True & all_verified=True
    async def mock_doh_ok(fqdn: str, rtype: str):
        if rtype == "CNAME":
            return ["cname.omnivoice.chat"], None
        if rtype == "TXT":
            return ["ov-site=luxe-dns-salon"], None
        return [], None

    with patch("backend.routers.provisioning._doh_query_records", side_effect=mock_doh_ok):
        res_ok = client.post(
            f"/api/provisioning/projects/{project_id}/domain/verify-dns",
            headers=_headers(tenant),
            json={"custom_domain": "book.luxedns.test"},
        )
    assert res_ok.status_code == 200
    body_ok = res_ok.json()
    assert body_ok["verified"] is True
    assert body_ok["all_verified"] is True
    assert body_ok["project"]["domain_verified"] is True

    # 3) Custom domain Host header serves the customer's published website
    site_resp = client.get("/", headers={"Host": "book.luxedns.test"})
    assert site_resp.status_code == 200
    assert site_resp.headers.get("x-omnivoice-site-slug") == "luxe-dns-salon"
    assert "Luxe DNS Salon" in site_resp.text


def test_namecheap_api_sync_requires_creds_and_preserves_existing_mx():
    client = TestClient(app)
    tenant = "org_nc_sync_test"

    create_resp = client.post(
        "/api/provisioning/projects",
        headers=_headers(tenant),
        json={
            "tenant_id": tenant,
            "project_name": "Sync Test Salon",
            "slug": "sync-test-salon",
            "source_type": "template",
            "domain_mode": "custom",
            "custom_domain": "syncsalon.test",
            "ai_provider": "claude",
            "business_name": "Sync Test Salon",
        },
    )
    assert create_resp.status_code == 200
    project_id = create_resp.json()["project"]["id"]

    # Missing credentials returns 400 (never fakes success)
    no_creds = client.post(
        f"/api/provisioning/projects/{project_id}/domain/namecheap-sync",
        headers=_headers(tenant),
        json={"custom_domain": "syncsalon.test"},
    )
    assert no_creds.status_code == 400

    # With credentials: mocks getHosts + setHosts and ensures MX is preserved
    get_xml = """<?xml version="1.0" encoding="utf-8"?>
    <ApiResponse Status="OK" xmlns="http://api.namecheap.com/xml.response">
      <CommandResponse Type="namecheap.domains.dns.getHosts">
        <DomainDNSGetHostsResult Domain="syncsalon.test">
          <host HostId="1" Name="@" Type="MX" Address="mx1.privateemail.com." MXPref="10" TTL="1800" />
          <host HostId="2" Name="@" Type="A" Address="198.51.100.1" MXPref="10" TTL="1800" />
        </DomainDNSGetHostsResult>
      </CommandResponse>
    </ApiResponse>"""

    set_xml = """<?xml version="1.0" encoding="utf-8"?>
    <ApiResponse Status="OK" xmlns="http://api.namecheap.com/xml.response">
      <CommandResponse Type="namecheap.domains.dns.setHosts">
        <DomainDNSSetHostsResult Domain="syncsalon.test" IsSuccess="true" />
      </CommandResponse>
    </ApiResponse>"""

    captured_set_data: dict = {}

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, url, params=None, headers=None):
            return httpx.Response(200, text=get_xml)

        async def post(self, url, data=None):
            captured_set_data.update(data or {})
            return httpx.Response(200, text=set_xml)

    with (
        patch("backend.routers.provisioning.httpx.AsyncClient", FakeAsyncClient),
        patch(
            "backend.routers.provisioning._doh_query_records",
            new=AsyncMock(return_value=(["76.76.21.21"], None)),
        ),
    ):
        sync_resp = client.post(
            f"/api/provisioning/projects/{project_id}/domain/namecheap-sync",
            headers=_headers(tenant),
            json={
                "custom_domain": "syncsalon.test",
                "api_user": "demo_user",
                "api_key": "demo_key",
                "client_ip": "203.0.113.10",
            },
        )

    assert sync_resp.status_code == 200
    body = sync_resp.json()
    assert body["synced_count"] == 3
    assert body["preserved_count"] == 1
    assert captured_set_data["Command"] == "namecheap.domains.dns.setHosts"
    # Existing MX preserved + 3 OmniVoice records merged
    all_types = [v for k, v in captured_set_data.items() if k.startswith("RecordType")]
    assert "MX" in all_types
    assert "A" in all_types
    assert "CNAME" in all_types
    assert "TXT" in all_types
