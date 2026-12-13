import json
import sqlite3
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from backend import database as db_mod
from backend.app import app
from backend.database import (
    create_user_database_record,
    delete_user_database_record,
    get_backup_database_url,
    get_user_database_record,
    init_db,
    list_user_database_records,
    update_user_database_record,
)
from core import db_backup_sync
from core.db_backup_sync import (
    _ensure_backup_schema,
    _sync_via_psycopg2,
    _topological_table_order,
    normalize_postgres_url,
    redact_url,
    sync_primary_to_backup,
    validate_sync_urls,
)
from scripts import sync_backup_db as sync_cli


@pytest.fixture()
def isolated_sqlite_db(tmp_path, monkeypatch):
    db_file = tmp_path / "test_user_database_unit.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    for var in (
        "DATABASE_URL",
        "NEON_POSTGRES_CONNECTION_URL",
        "NEON_DATABASE_URL",
        "POSTGRES_URL",
        "POSTGRESQL_URL",
    ):
        monkeypatch.delenv(var, raising=False)
    init_db(force=True)
    return db_file


def test_user_database_table_and_crud(isolated_sqlite_db):
    conn = sqlite3.connect(isolated_sqlite_db)
    tables = {
        row[0]
        for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }
    conn.close()
    assert "User_database" in tables

    created = create_user_database_record(
        first_name="Alice",
        last_name="Rahman",
        phone_number="+15551234567",
        gmail="alice.rahman@gmail.com",
        credentials_options={"auth_method": "google_oauth", "calendar_sync": True},
        tenant_id="tenant_alpha",
    )
    assert created["id"].startswith("udb_")
    assert created["first_name"] == "Alice"
    assert created["last_name"] == "Rahman"
    assert created["phone_number"] == "+15551234567"
    assert created["gmail"] == "alice.rahman@gmail.com"
    assert created["credentials_options"] == {"auth_method": "google_oauth", "calendar_sync": True}

    fetched = get_user_database_record(created["id"], tenant_id="tenant_alpha")
    assert fetched is not None
    assert fetched["gmail"] == "alice.rahman@gmail.com"
    assert fetched["credentials_options"]["calendar_sync"] is True

    # Tenant isolation check
    assert get_user_database_record(created["id"], tenant_id="tenant_beta") is None

    updated = update_user_database_record(
        created["id"],
        {
            "phone_number": "+15559990000",
            "credentials_options": {"auth_method": "sms_otp", "calendar_sync": False},
        },
        tenant_id="tenant_alpha",
    )
    assert updated is not None
    assert updated["phone_number"] == "+15559990000"
    assert updated["credentials_options"] == {"auth_method": "sms_otp", "calendar_sync": False}

    rows = list_user_database_records(tenant_id="tenant_alpha")
    assert len(rows) == 1
    assert rows[0]["id"] == created["id"]

    assert delete_user_database_record(created["id"], tenant_id="tenant_alpha") is True
    assert list_user_database_records(tenant_id="tenant_alpha") == []


def test_user_database_postgres_placeholder_translation(monkeypatch):
    executed = []

    class FakePgCursor:
        def __init__(self):
            self.rowcount = 1
            self._rows = []

        def execute(self, query, params=()):
            executed.append((query, params))
            if query.strip().upper().startswith("SELECT"):
                self._rows = [
                    {
                        "id": "udb_pg_1",
                        "tenant_id": "salon_pg",
                        "first_name": "Nadia",
                        "last_name": "Karim",
                        "phone_number": "+15558887777",
                        "gmail": "nadia@gmail.com",
                        "credentials_options": '{"oauth": true}',
                        "created_at": "2026-12-09T00:00:00",
                        "updated_at": "2026-12-09T00:00:00",
                    }
                ]

        def fetchone(self):
            return self._rows[0] if self._rows else None

        def fetchall(self):
            return list(self._rows)

        def close(self):
            pass

    class FakePgConn:
        def __init__(self):
            self.cur = FakePgCursor()

        def cursor(self):
            return self.cur

        def commit(self):
            pass

        def rollback(self):
            pass

        def close(self):
            pass

    fake_psycopg2 = SimpleNamespace(connect=lambda *_a, **_kw: FakePgConn())
    monkeypatch.setattr(db_mod, "psycopg2", fake_psycopg2)
    monkeypatch.setattr(db_mod, "PSYCOPG2_AVAILABLE", True)
    monkeypatch.setattr(db_mod, "_pg_initialized", True)
    monkeypatch.setenv("SALON_DB_PATH", "salon_pg_mock.db")
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@ep-test.neon.tech/neondb?sslmode=require")

    created = create_user_database_record(
        first_name="Nadia",
        last_name="Karim",
        phone_number="+15558887777",
        gmail="nadia@gmail.com",
        credentials_options={"oauth": True},
        tenant_id="salon_pg",
    )
    assert created["credentials_options"] == {"oauth": True}
    assert any('INSERT INTO "User_database"' in q and "%s" in q and "?" not in q for q, _ in executed)
    assert any('SELECT * FROM "User_database" WHERE id = %s' in q for q, _ in executed)


def test_user_database_api_auth_and_endpoints(isolated_sqlite_db, monkeypatch):
    client = TestClient(app)

    # Unauthenticated requests must be rejected
    unauth_get = client.get("/api/user-database")
    assert unauth_get.status_code == 401
    unauth_post = client.post(
        "/api/user-database",
        json={
            "first_name": "Kishor",
            "last_name": "Paroi",
            "phone_number": "+16175550199",
            "gmail": "kishor@gmail.com",
        },
    )
    assert unauth_post.status_code == 401

    monkeypatch.setenv("ADMIN_API_KEY", "test-admin-secret")
    headers = {"Authorization": "Bearer test-admin-secret", "X-Tenant-ID": "salon_test"}

    bad_resp = client.post(
        "/api/user-database",
        headers=headers,
        json={
            "first_name": "   ",
            "last_name": "Smith",
            "phone_number": "+15550001111",
            "gmail": "smith@gmail.com",
        },
    )
    assert bad_resp.status_code == 422

    post_resp = client.post(
        "/api/user-database",
        headers=headers,
        json={
            "first_name": "Kishor",
            "last_name": "Paroi",
            "phone_number": "+16175550199",
            "gmail": "kishor@gmail.com",
            "credentials_options": {"google_calendar": True, "vapi_voice": True},
        },
    )
    assert post_resp.status_code == 201
    body = post_resp.json()
    assert body["status"] == "success"
    assert body["record"]["tenant_id"] == "salon_test"
    assert body["record"]["gmail"] == "kishor@gmail.com"
    assert body["record"]["credentials_options"]["vapi_voice"] is True

    list_resp = client.get("/api/user-database", headers=headers)
    assert list_resp.status_code == 200
    list_data = list_resp.json()
    assert list_data["count"] == 1
    assert list_data["records"][0]["first_name"] == "Kishor"

    # Also verify Clerk session path resolves tenant via require_care_tenant
    with patch("backend.app.require_care_tenant", return_value="clerk_tenant_1"):
        clerk_resp = client.get(
            "/api/user-database",
            headers={"Authorization": "Bearer clerk.jwt.token"},
        )
        assert clerk_resp.status_code == 200
        assert clerk_resp.json()["count"] == 0


def test_backup_sync_url_guardrails_and_redaction(monkeypatch):
    monkeypatch.setenv(
        "BACKUP_DATABASE_URL",
        "postgres://user:secretpass@backup-host-pooler.neon.tech/neondb?sslmode=require&channel_binding=require",
    )
    assert get_backup_database_url() == "postgresql://user:secretpass@backup-host-pooler.neon.tech/neondb?sslmode=require"
    assert normalize_postgres_url("postgres://u:p@h.neon.tech/db?channel_binding=require") == "postgresql://u:p@h.neon.tech/db"

    redacted = redact_url("postgresql://neondb_owner:superSecret123@ep-test.neon.tech/neondb?sslmode=require")
    assert "superSecret123" not in redacted
    assert "neondb_owner:***@ep-test.neon.tech/neondb" in redacted
    assert redact_url("postgresql://u:p@host:badport/neondb") == "<invalid-url>"

    with pytest.raises(ValueError, match="Invalid PostgreSQL connection URL"):
        validate_sync_urls("postgresql://u:p@host:badport/neondb", "postgresql://u:p@backup.neon.tech/neondb")

    with pytest.raises(ValueError, match="Primary database URL is required"):
        validate_sync_urls("", "postgresql://u:p@backup.neon.tech/neondb")

    with pytest.raises(ValueError, match="Backup database URL is required"):
        validate_sync_urls("postgresql://u:p@primary.neon.tech/neondb", "")

    with pytest.raises(ValueError, match="sync database onto itself"):
        validate_sync_urls(
            "postgres://u:p1@ep-same-pooler.c-9.us-east-2.aws.neon.tech/neondb?sslmode=require",
            "postgresql://u:p2@ep-same.c-9.us-east-2.aws.neon.tech:5432/neondb",
        )


def test_topological_order_and_schema_parity_with_drift():
    src_cur = MagicMock()
    dst_cur = MagicMock()

    # Topological order: child table comes after parent table
    src_cur.fetchall.return_value = [("appointments", "tenants"), ("customers", "tenants")]
    ordered = _topological_table_order(src_cur, ["appointments", "customers", "tenants"])
    assert ordered.index("tenants") < ordered.index("appointments")
    assert ordered.index("tenants") < ordered.index("customers")

    # _ensure_backup_schema with 1 table that already exists on dst missing column `notes`
    src_cur.fetchall.side_effect = [
        [("tenants_seq", "bigint", 1, 1, 999999, 1, False)],  # pg_sequences
        [("tenants",)],  # BASE TABLEs
        [
            ("id", "character varying(64)", True, None),
            ("name", "text", True, None),
            ("notes", "text", False, "''::text"),
        ],  # _get_table_columns_metadata
        [("id",)],  # PK cols
        [("tenants", "uq_tenants_name", "u", "UNIQUE (name)")],  # src constraints ('u','c','f')
        [('CREATE INDEX idx_tenants_name ON public.tenants USING btree (name)',)],  # pg_indexes
    ]
    dst_cur.fetchall.side_effect = [
        [("id",), ("name",)],  # existing dst columns (missing `notes` -> triggers ALTER TABLE ADD COLUMN)
        [],  # existing dst constraints (empty -> adds uq_tenants_name)
    ]

    tables = _ensure_backup_schema(src_cur, dst_cur)
    assert tables == ["tenants"]

    dst_sqls = [str(call.args[0]) for call in dst_cur.execute.call_args_list]
    assert any("CREATE SEQUENCE IF NOT EXISTS" in s for s in dst_sqls)
    assert any("ADD COLUMN IF NOT EXISTS" in s for s in dst_sqls)
    assert any("ADD CONSTRAINT" in s and "UNIQUE (name)" in s for s in dst_sqls)
    assert any("CREATE INDEX IF NOT EXISTS" in s for s in dst_sqls)


def test_sync_via_psycopg2_commit_and_rollback_redaction(monkeypatch):
    src_cur = MagicMock()
    dst_cur = MagicMock()
    src_conn = MagicMock()
    dst_conn = MagicMock()
    src_conn.cursor.return_value.__enter__.return_value = src_cur
    dst_conn.cursor.return_value.__enter__.return_value = dst_cur

    monkeypatch.setattr(db_backup_sync, "PSYCOPG2_AVAILABLE", True)
    monkeypatch.setattr(db_backup_sync, "execute_values", MagicMock())
    monkeypatch.setattr(
        db_backup_sync,
        "sql",
        SimpleNamespace(
            SQL=lambda template: SimpleNamespace(
                format=lambda *args: SimpleNamespace(as_string=lambda _conn: template),
                join=lambda items: ", ".join(str(x) for x in items),
            ),
            Identifier=lambda name: f'"{name}"',
        ),
    )
    monkeypatch.setattr(
        db_backup_sync,
        "psycopg2",
        SimpleNamespace(connect=MagicMock(side_effect=[src_conn, dst_conn])),
    )
    monkeypatch.setattr(db_backup_sync, "_ensure_backup_schema", lambda *_a: ["User_database"])
    monkeypatch.setattr(db_backup_sync, "_topological_table_order", lambda _c, t: list(t))
    monkeypatch.setattr(db_backup_sync, "_collect_public_table_counts_with_cursor", lambda _c, _t: {"User_database": 1})

    src_cur.fetchall.side_effect = [
        [("id", "varchar"), ("credentials_options", "jsonb")],  # columns
        [("udb_1", {"oauth": True})],  # rows
        [("user_seq", 5)],  # pg_sequences
    ]

    res = _sync_via_psycopg2(
        "postgresql://u:secretA@primary.neon.tech/neondb",
        "postgresql://u:secretB@backup.neon.tech/neondb",
    )
    assert res["method"] == "psycopg2"
    assert res["primary_counts"] == {"User_database": 1}
    assert res["backup_counts"] == {"User_database": 1}
    src_conn.set_session.assert_called_once_with(isolation_level="REPEATABLE READ", readonly=True)
    dst_conn.commit.assert_called_once()
    dst_conn.rollback.assert_not_called()

    # Rollback + credential redaction on error inside sync_primary_to_backup
    src_conn2 = MagicMock()
    dst_conn2 = MagicMock()
    monkeypatch.setattr(
        db_backup_sync,
        "psycopg2",
        SimpleNamespace(connect=MagicMock(side_effect=[src_conn2, dst_conn2])),
    )
    monkeypatch.setattr(
        db_backup_sync,
        "_ensure_backup_schema",
        MagicMock(side_effect=RuntimeError("boom with secretA and secretB")),
    )
    with pytest.raises(RuntimeError) as exc_info:
        sync_primary_to_backup(
            "postgresql://u:secretA@primary.neon.tech/neondb",
            "postgresql://u:secretB@backup.neon.tech/neondb",
            prefer_pg_dump=False,
        )
    assert "secretA" not in str(exc_info.value)
    assert "secretB" not in str(exc_info.value)
    dst_conn2.rollback.assert_called_once()


def test_sync_cli_exit_codes_and_redacted_stderr(monkeypatch, capsys):
    monkeypatch.setenv("PRIMARY_DATABASE_URL", "postgresql://u:p1@primary.neon.tech/neondb")
    monkeypatch.setenv("BACKUP_DATABASE_URL", "postgresql://u:p2@backup.neon.tech/neondb")
    with patch(
        "scripts.sync_backup_db.sync_primary_to_backup",
        return_value={
            "status": "success",
            "method": "psycopg2",
            "primary": "postgresql://u:***@primary.neon.tech/neondb",
            "backup": "postgresql://u:***@backup.neon.tech/neondb",
            "tables_synced": 53,
            "total_rows_synced": 220,
            "duration_ms": 100.0,
            "synced_at": "2026-12-09T07:00:00+00:00",
        },
    ):
        assert sync_cli.main() == 0
    out = json.loads(capsys.readouterr().out)
    assert out["tables_synced"] == 53

    with patch(
        "scripts.sync_backup_db.sync_primary_to_backup",
        side_effect=RuntimeError("connection failed"),
    ):
        assert sync_cli.main() == 1
    err = json.loads(capsys.readouterr().err)
    assert err["status"] == "error"


def test_cron_sync_backup_db_auth_and_execution(monkeypatch):
    client = TestClient(app)

    monkeypatch.delenv("CRON_SECRET", raising=False)
    r_unconfigured = client.get("/api/cron/sync-backup-db")
    assert r_unconfigured.status_code == 503

    monkeypatch.setenv("CRON_SECRET", "cron-secret-value")
    r_unauthorized = client.get(
        "/api/cron/sync-backup-db",
        headers={"Authorization": "Bearer wrong-token"},
    )
    assert r_unauthorized.status_code == 401

    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p1@primary.neon.tech/neondb")
    monkeypatch.setenv("BACKUP_DATABASE_URL", "postgresql://u:p2@backup.neon.tech/neondb")

    mock_summary = {
        "status": "success",
        "method": "psycopg2",
        "primary": "postgresql://u:***@primary.neon.tech/neondb",
        "backup": "postgresql://u:***@backup.neon.tech/neondb",
        "tables_synced": 53,
        "total_rows_synced": 220,
        "duration_ms": 450.2,
        "synced_at": "2026-12-09T07:00:00+00:00",
    }
    with patch("backend.app.sync_primary_to_backup", return_value=mock_summary) as mocked_sync:
        r_ok = client.post(
            "/api/cron/sync-backup-db",
            headers={"Authorization": "Bearer cron-secret-value"},
        )
        assert r_ok.status_code == 200
        assert r_ok.json()["tables_synced"] == 53
        mocked_sync.assert_called_once()


def test_sync_primary_to_backup_rejects_same_target_before_connecting():
    with pytest.raises(ValueError, match="sync database onto itself"):
        sync_primary_to_backup(
            "postgresql://u:p@ep-abc.neon.tech/neondb",
            "postgresql://u:p@ep-abc.neon.tech/neondb",
        )
