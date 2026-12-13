"""Tests for social publishing readiness and sandbox/live post dispatch in backend/social_connections.py."""

import pytest
from fastapi import HTTPException

from backend.social_connections import (
    disconnect_social_connection,
    get_social_publishing_readiness,
    publish_social_post,
    upsert_social_connection,
)


def test_social_publishing_readiness_and_sandbox_publish(tmp_path, monkeypatch):
    monkeypatch.setenv("SALON_DB_PATH", str(tmp_path / "test_social_studio.db"))
    monkeypatch.setattr("backend.social_connections._resolve_provider_credentials", lambda _provider: ("", "", ""))
    tenant_id = "tenant_studio_test"

    # Initially disconnected across all 4 publishing platforms
    readiness = get_social_publishing_readiness(tenant_id)
    assert [r["provider"] for r in readiness] == ["facebook", "linkedin", "instagram", "x"]
    assert all(r["connected"] is False for r in readiness)
    assert all(r["mode"] == "disconnected" for r in readiness)

    # Preview publish when disconnected returns simulated preview
    preview_res = publish_social_post(
        tenant_id=tenant_id,
        platform="linkedin",
        content="Zero missed calls with 24/7 AI reception.",
        title="Launch Post",
        campaign_name="Q4 Growth",
    )
    assert preview_res["status"] == "simulated"
    assert preview_res["mode"] == "preview"
    assert preview_res["provider"] == "linkedin"

    # Connect sandbox Instagram & X tokens
    upsert_social_connection(
        tenant_id=tenant_id,
        provider="instagram",
        access_token="tok_instagram_sandbox123",
        account_id="ig_999",
        account_name="@luxestudio",
    )
    upsert_social_connection(
        tenant_id=tenant_id,
        provider="x",
        access_token="tok_x_sandbox123",
        account_id="x_888",
        account_name="@luxestudio_x",
    )

    readiness_after = {r["provider"]: r for r in get_social_publishing_readiness(tenant_id)}
    assert readiness_after["instagram"]["connected"] is True
    assert readiness_after["instagram"]["mode"] == "sandbox"
    assert readiness_after["x"]["account_name"] == "@luxestudio_x"

    # Publishing to connected sandbox channel marks published in sandbox mode
    pub_res = publish_social_post(
        tenant_id=tenant_id,
        platform="instagram",
        content="Book in 12 seconds via DM!",
        media_url="data:image/png;base64,iVBORw0KGgo=",
    )
    assert pub_res["status"] == "published"
    assert pub_res["mode"] == "sandbox"
    assert pub_res["has_media"] is True

    # Disconnect cleans up
    disconnect_social_connection(tenant_id, "instagram")
    readiness_final = {r["provider"]: r for r in get_social_publishing_readiness(tenant_id)}
    assert readiness_final["instagram"]["connected"] is False


def test_publish_social_post_validation(tmp_path, monkeypatch):
    monkeypatch.setenv("SALON_DB_PATH", str(tmp_path / "test_social_studio_val.db"))

    with pytest.raises(HTTPException) as exc_empty:
        publish_social_post("tenant_1", "facebook", "   ")
    assert exc_empty.value.status_code == 400

    with pytest.raises(HTTPException) as exc_wa:
        publish_social_post("tenant_1", "whatsapp", "Hello")
    assert exc_wa.value.status_code == 400
