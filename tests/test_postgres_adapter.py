"""
Unit Tests for Neon PostgreSQL / Universal Database Adapter.
Verifies:
- URL parsing and normalization (postgres:// -> postgresql://)
- is_postgres() logic
- DBConnectionContext abstraction
- Safe file paths on serverless (Vercel / Lambda)
"""

import os
import sys
from pathlib import Path
import pytest

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

from backend.database import (
    get_database_url,
    is_postgres,
    get_sqlite_path,
    get_excel_path,
    DBConnectionContext,
    init_db,
    create_tenant,
    get_tenant,
    check_slots_availability,
    book_new_appointment,
    lookup_by_phone,
    list_all_appointments
)


def test_postgres_detection_and_url_normalization(monkeypatch):
    monkeypatch.setenv("SALON_DB_PATH", "salon_bookings.db")
    monkeypatch.delenv("NEON_POSTGRES_CONNECTION_URL", raising=False)
    monkeypatch.setenv("DATABASE_URL", "postgres://user:pass@ep-demo.us-east-2.aws.neon.tech/neondb")
    assert is_postgres() is True
    normalized = get_database_url()
    assert normalized.startswith("postgresql://")
    assert "ep-demo.us-east-2.aws.neon.tech" in normalized

    # Neon custom URL key
    monkeypatch.delenv("DATABASE_URL")
    monkeypatch.setenv("NEON_DATABASE_URL", "postgresql://neondb_owner:secret@ep-dummy.aws.neon.tech/neondb?sslmode=require")
    assert is_postgres() is True
    assert "ep-dummy.aws.neon.tech" in get_database_url()


def test_sqlite_fallback_and_serverless_safe_path(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("NEON_DATABASE_URL", raising=False)
    monkeypatch.delenv("POSTGRES_URL", raising=False)
    monkeypatch.delenv("SALON_DB_PATH", raising=False)
    monkeypatch.delenv("SALON_EXCEL_PATH", raising=False)

    # Local mode
    monkeypatch.delenv("VERCEL", raising=False)
    assert get_sqlite_path() == "salon_bookings.db"
    assert get_excel_path() == "salon_appointments.xlsx"

    # Serverless Vercel mode
    monkeypatch.setenv("VERCEL", "1")
    assert get_sqlite_path() == "/tmp/salon_bookings.db"
    assert get_excel_path() == "/tmp/salon_appointments.xlsx"


def test_universal_db_lifecycle(tmp_path, monkeypatch):
    # Test full lifecycle on clean DB
    test_db = str(tmp_path / "test_lifecycle.db")
    monkeypatch.setenv("SALON_DB_PATH", test_db)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("NEON_DATABASE_URL", raising=False)
    monkeypatch.delenv("POSTGRES_URL", raising=False)

    init_db()

    # Create tenant
    t = create_tenant(
        tenant_id="neon_test_tenant",
        name="Neon Test Medical Spa",
        phone="+15554443322",
        address="100 Neon Blvd",
        services=[("Hydrafacial", 60, 150)],
        stylists=["Dr. Chloe"]
    )
    assert t["id"] == "neon_test_tenant"

    # Verify lookup
    retrieved = get_tenant("neon_test_tenant")
    assert retrieved["name"] == "Neon Test Medical Spa"

    # Check slots
    slots = check_slots_availability("2026-11-20", "Hydrafacial", "Dr. Chloe", tenant_id="neon_test_tenant")
    assert len(slots) > 0

    # Book appointment
    booking = book_new_appointment(
        caller_name="Alice Wonder",
        caller_phone="+15554443322",
        service_name="Hydrafacial",
        appointment_datetime="2026-11-20T10:00:00",
        stylist_name="Dr. Chloe",
        tenant_id="neon_test_tenant"
    )
    assert "booking_id" in booking

    # Lookup
    found = lookup_by_phone("+15554443322", tenant_id="neon_test_tenant")
    assert found is not None
    assert found["caller_name"] == "Alice Wonder"

    # List
    all_appts = list_all_appointments(tenant_id="neon_test_tenant")
    assert len(all_appts) == 1


def test_agent_brain_mcp_and_owner_phone_schema_parity(tmp_path, monkeypatch):
    """Verify the 5 Agent Brain, Shared Memory, MCP, and Owner Phone tables have identical columns in SQLite and PostgreSQL."""
    import re
    from backend.database import _init_postgres_schema

    test_db = str(tmp_path / "test_schema_parity.db")
    monkeypatch.setenv("SALON_DB_PATH", test_db)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("NEON_DATABASE_URL", raising=False)
    monkeypatch.delenv("POSTGRES_URL", raising=False)

    init_db()

    expected_tables = {
        "agent_brain_sources": [
            "id",
            "tenant_id",
            "source_type",
            "title",
            "content_summary",
            "metadata_json",
            "created_at",
        ],
        "tenant_shared_memory": [
            "id",
            "tenant_id",
            "scope",
            "entity_key",
            "content",
            "updated_by_agent",
            "updated_at",
        ],
        "tenant_ai_connections": [
            "id",
            "tenant_id",
            "provider",
            "account_email",
            "status",
            "mcp_token_id",
            "memory_sync_enabled",
            "created_at",
        ],
        "tenant_mcp_tokens": [
            "id",
            "tenant_id",
            "label",
            "token_prefix",
            "token_hash",
            "scopes_json",
            "last_used_at",
            "revoked_at",
            "created_at",
        ],
        "tenant_owner_phones": [
            "id",
            "tenant_id",
            "owner_phone_e164",
            "owner_name",
            "personal_agent_provider",
            "active",
            "created_at",
        ],
    }

    with DBConnectionContext() as db:
        for table_name, expected_cols in expected_tables.items():
            db.execute(f"PRAGMA table_info({table_name})")
            sqlite_cols = [row["name"] for row in db.fetchall()]
            assert sqlite_cols == expected_cols, f"SQLite columns mismatch for {table_name}: {sqlite_cols}"
            assert "tenant_id" in sqlite_cols

    # Capture PostgreSQL DDL statements and verify identical column definitions
    executed_queries = []

    class _RecordingPgDb:
        def execute(self, query: str, params: tuple = ()):
            executed_queries.append(query)

        def fetchone(self):
            return {"count": 1}

        def fetchall(self):
            return []

    _init_postgres_schema(_RecordingPgDb())

    for table_name, expected_cols in expected_tables.items():
        matching = [
            q for q in executed_queries
            if f"CREATE TABLE IF NOT EXISTS {table_name}" in q
        ]
        assert len(matching) == 1, f"Missing PostgreSQL CREATE TABLE for {table_name}"
        ddl_body = matching[0].split("(", 1)[1].rsplit(")", 1)[0]
        pg_cols = []
        for raw_line in ddl_body.splitlines():
            line = raw_line.strip().rstrip(",")
            if not line or line.upper().startswith(("UNIQUE", "PRIMARY", "FOREIGN", "CONSTRAINT")):
                continue
            col_name = re.split(r"\s+", line)[0].strip('"')
            pg_cols.append(col_name)
        assert pg_cols == expected_cols, f"PostgreSQL columns mismatch for {table_name}: {pg_cols}"


