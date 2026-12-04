"""
Unit tests for admin_key validation on /api/auth/signup, /api/auth/set-role, and /api/auth/clerk-sync.
Ensures admin privileges cannot be obtained when admin_key is omitted, None, empty, or invalid.
"""

import os
import sys
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

os.environ.setdefault("SALON_DB_PATH", "test_auth_admin_key_init.db")

from backend.app import app
from backend.database import init_db

client = TestClient(app)


@pytest.fixture(autouse=True)
def isolated_auth_env(tmp_path, monkeypatch):
    """Isolate SQLite DB, Excel path, and SALON_ADMIN_KEY for every test."""
    db_file = tmp_path / "test_auth_admin_key.db"
    excel_file = tmp_path / "test_auth_admin_key.xlsx"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    monkeypatch.setenv("SALON_EXCEL_PATH", str(excel_file))
    monkeypatch.setenv("SALON_ADMIN_KEY", "test-secret-admin-key")
    init_db()
    yield
    if os.path.exists("test_auth_admin_key_init.db"):
        try:
            os.remove("test_auth_admin_key_init.db")
        except OSError:
            pass


def _signup_payload(email: str, role: str = "admin", **extra) -> dict:
    payload = {
        "email": email,
        "password": "Password123!",
        "company_name": "Auth Test Salon",
        "vertical": "salon",
        "role": role,
    }
    payload.update(extra)
    return payload


@pytest.mark.parametrize(
    "extra_fields",
    [
        {},
        {"admin_key": None},
        {"admin_key": ""},
        {"admin_key": "   "},
        {"admin_key": "wrong-key"},
    ],
)
def test_signup_admin_rejects_missing_or_invalid_admin_key(extra_fields):
    res = client.post(
        "/api/auth/signup",
        json=_signup_payload("blocked_admin@example.com", role="admin", **extra_fields),
    )
    assert res.status_code == 403
    assert "Invalid Admin Security Passkey" in res.json()["detail"]


def test_signup_admin_rejects_when_expected_key_is_blank(monkeypatch):
    monkeypatch.setenv("SALON_ADMIN_KEY", "")
    res = client.post(
        "/api/auth/signup",
        json=_signup_payload("blank_env@example.com", role="admin", admin_key=""),
    )
    assert res.status_code == 403


def test_signup_admin_succeeds_with_valid_admin_key():
    res = client.post(
        "/api/auth/signup",
        json=_signup_payload(
            "valid_admin@example.com",
            role="admin",
            admin_key="test-secret-admin-key",
        ),
    )
    assert res.status_code == 200
    data = res.json()
    assert data["role"] == "admin"
    assert data["user"]["role"] == "admin"


def _create_standard_user_token(email: str = "regular_user@example.com") -> str:
    res = client.post(
        "/api/auth/signup",
        json=_signup_payload(email, role="user"),
    )
    assert res.status_code == 200
    return res.json()["token"]


@pytest.mark.parametrize(
    "extra_fields",
    [
        {},
        {"admin_key": None},
        {"admin_key": ""},
        {"admin_key": "   "},
        {"admin_key": "wrong-key"},
    ],
)
def test_set_role_admin_rejects_missing_or_invalid_admin_key(extra_fields):
    token = _create_standard_user_token()
    body = {"role": "admin", **extra_fields}
    res = client.post(
        "/api/auth/set-role",
        json=body,
        headers={"Authorization": f"Bearer {token}"},
    )
    assert res.status_code == 403
    assert "Invalid Admin Security Passkey" in res.json()["detail"]

    me_res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_res.status_code == 200
    assert me_res.json()["role"] == "user"


def test_set_role_admin_rejects_when_expected_key_is_blank(monkeypatch):
    monkeypatch.setenv("SALON_ADMIN_KEY", "")
    token = _create_standard_user_token("blank_set_role@example.com")
    res = client.post(
        "/api/auth/set-role",
        json={"role": "admin", "admin_key": ""},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert res.status_code == 403


def test_set_role_admin_succeeds_with_valid_admin_key():
    token = _create_standard_user_token("promoted_user@example.com")
    res = client.post(
        "/api/auth/set-role",
        json={"role": "admin", "admin_key": "test-secret-admin-key"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["user"]["role"] == "admin"


@pytest.mark.parametrize(
    "extra_fields",
    [
        {},
        {"admin_key": None},
        {"admin_key": ""},
        {"admin_key": "wrong-key"},
    ],
)
def test_clerk_sync_admin_downgrades_without_valid_admin_key(extra_fields):
    payload = {
        "clerk_user_id": "clerk_non_admin_test",
        "email": "clerk_guest@example.com",
        "name": "Clerk Guest",
        "role": "admin",
        **extra_fields,
    }
    res = client.post("/api/auth/clerk-sync", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert data["role"] == "user"
    assert data["is_admin"] is False


def test_clerk_sync_admin_succeeds_with_valid_admin_key():
    payload = {
        "clerk_user_id": "clerk_valid_admin_test",
        "email": "clerk_admin@example.com",
        "name": "Clerk Admin",
        "role": "admin",
        "admin_key": "test-secret-admin-key",
    }
    res = client.post("/api/auth/clerk-sync", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert data["role"] == "admin"
    assert data["is_admin"] is True
