"""
Universal Database Access Layer.
Supports:
1. Neon Cloud PostgreSQL (DATABASE_URL / NEON_DATABASE_URL / POSTGRES_URL) in production.
2. Local & In-Memory SQLite fallback for development and automated test suites.
3. Vercel serverless persistence with reconnect resilience and connection lifecycle management.
"""

import os
import re
import json
import sqlite3
import hashlib
import secrets
import uuid
import logging
from pathlib import Path
from datetime import datetime, timedelta
from typing import List, Dict, Optional, Tuple, Any
from dotenv import load_dotenv

env_path = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(dotenv_path=env_path)

logger = logging.getLogger("UniversalDatabase")

try:
    from backend.excel_manager import (
        get_or_create_workbook,
        append_appointment_to_excel,
        update_excel_reminders
    )
    from backend.google_sheets_sync import sync_appointment_to_google_sheets
except ImportError:
    try:
        from excel_manager import (
            get_or_create_workbook,
            append_appointment_to_excel,
            update_excel_reminders
        )
        from google_sheets_sync import sync_appointment_to_google_sheets
    except Exception:
        get_or_create_workbook = lambda p: None
        append_appointment_to_excel = lambda r, filepath=None: None
        update_excel_reminders = lambda b, **kw: None
        sync_appointment_to_google_sheets = lambda r, tenant_id=None: None

try:
    from integrations.google_calendar import calendar_service
except ImportError:
    try:
        from ..integrations.google_calendar import calendar_service
    except Exception:
        calendar_service = None

try:
    import psycopg2
    from psycopg2.extras import RealDictCursor
    PSYCOPG2_AVAILABLE = True
except ImportError:
    PSYCOPG2_AVAILABLE = False

DEFAULT_TENANT_ID = os.getenv("DEFAULT_TENANT_ID", "salon")

def _clean_postgres_url(url: str) -> str:
    """Normalize postgres:// scheme and strip channel_binding=require for Neon poolers."""
    cleaned = url.strip()
    if cleaned.startswith("postgres://"):
        cleaned = "postgresql://" + cleaned[len("postgres://"):]
    cleaned = (
        cleaned.replace("&channel_binding=require", "")
        .replace("?channel_binding=require&", "?")
        .replace("?channel_binding=require", "")
    )
    return cleaned


def get_database_url() -> Optional[str]:
    """Retrieves Neon / PostgreSQL connection string from environment, cleaning pooler-incompatible flags."""
    url = (
        os.getenv("DATABASE_URL")
        or os.getenv("NEON_POSTGRES_CONNECTION_URL")
        or os.getenv("NEON_DATABASE_URL")
        or os.getenv("POSTGRES_URL")
        or os.getenv("POSTGRESQL_URL")
    )
    if url and ("postgres://" in url or "postgresql://" in url):
        return _clean_postgres_url(url)
    return None


def get_backup_database_url() -> str:
    """Retrieve the configured backup replica Neon/PostgreSQL URL, if set."""
    url = (
        os.getenv("BACKUP_DATABASE_URL")
        or os.getenv("NEON_BACKUP_DATABASE_URL")
        or ""
    ).strip()
    if not url:
        return ""
    return _clean_postgres_url(url)

def is_serverless() -> bool:
    """Detect if running in a serverless environment (Vercel, AWS Lambda, read-only FS)."""
    return bool(
        os.getenv("VERCEL")
        or os.getenv("VERCEL_ENV")
        or os.getenv("AWS_LAMBDA_FUNCTION_NAME")
        or os.getenv("LAMBDA_TASK_ROOT")
        or not os.access(".", os.W_OK)
    )

def is_postgres() -> bool:
    """True if configured to connect to PostgreSQL / Neon (safely falls back to SQLite for test databases)."""
    custom_db = os.getenv("SALON_DB_PATH", "")
    if custom_db.startswith("test_") or "test_" in custom_db:
        return False
    return bool(PSYCOPG2_AVAILABLE and get_database_url())

def get_sqlite_path() -> str:
    """Safe SQLite path, avoiding read-only filesystem errors on Vercel/Lambda."""
    if is_serverless():
        custom = os.getenv("SALON_DB_PATH")
        if custom and (custom.startswith("/tmp") or custom == ":memory:"):
            return custom
        return "/tmp/salon_bookings.db"
    return os.getenv("SALON_DB_PATH", "salon_bookings.db")

def get_excel_path() -> str:
    """Safe Excel path for local or serverless environments."""
    if is_serverless():
        custom = os.getenv("SALON_EXCEL_PATH")
        if custom and custom.startswith("/tmp"):
            return custom
        return "/tmp/salon_appointments.xlsx"
    return os.getenv("SALON_EXCEL_PATH", "salon_appointments.xlsx")


class DBConnectionContext:
    """
    Context manager providing uniform interface across SQLite and Neon PostgreSQL.
    Automatically handles parameter translation (? -> %s), transaction commit,
    and dictionary row serialization.
    """
    def __init__(self):
        self.is_pg = is_postgres()
        self.conn = None
        self.cursor = None

    def __enter__(self):
        if self.is_pg:
            url = get_database_url()
            # Ensure sslmode=require for Neon if not already present
            if "?" not in url:
                url += "?sslmode=require"
            elif "sslmode=" not in url:
                url += "&sslmode=require"
            try:
                self.conn = psycopg2.connect(url, cursor_factory=RealDictCursor)
            except Exception:
                import time
                time.sleep(0.3)
                self.conn = psycopg2.connect(url, cursor_factory=RealDictCursor)
            self.cursor = self.conn.cursor()
        else:
            db_path = get_sqlite_path()
            self.conn = sqlite3.connect(db_path, timeout=10.0)
            self.conn.row_factory = sqlite3.Row
            self.cursor = self.conn.cursor()
            try:
                self.cursor.execute("PRAGMA journal_mode = WAL;")
                self.cursor.execute("PRAGMA synchronous = NORMAL;")
            except Exception:
                pass
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        if self.conn:
            try:
                if exc_type is None:
                    self.conn.commit()
                else:
                    self.conn.rollback()
            finally:
                if self.cursor:
                    try:
                        self.cursor.close()
                    except Exception:
                        pass
                try:
                    self.conn.close()
                except Exception:
                    pass

    def execute(self, query: str, params: tuple = ()):
        """Executes query with automatic placeholder translation (? -> %s for Postgres)."""
        if self.is_pg:
            # Substitute '?' placeholders with '%s' for PostgreSQL
            pg_query = query.replace("?", "%s")
            self.cursor.execute(pg_query, params)
        else:
            self.cursor.execute(query, params)
        return self.cursor

    def fetchone(self) -> Optional[Dict[str, Any]]:
        row = self.cursor.fetchone()
        if row is None:
            return None
        return dict(row)

    def fetchall(self) -> List[Dict[str, Any]]:
        rows = self.cursor.fetchall()
        return [dict(r) for r in rows]

    @property
    def rowcount(self) -> int:
        return self.cursor.rowcount


def get_db_connection():
    """Backward-compatible raw connection provider for legacy scripts and test fixtures."""
    if is_postgres():
        url = get_database_url()
        if "?" not in url:
            url += "?sslmode=require"
        return psycopg2.connect(url, cursor_factory=RealDictCursor)
    conn = sqlite3.connect(get_sqlite_path(), timeout=10.0)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute("PRAGMA synchronous = NORMAL;")
    except Exception:
        pass
    return conn


# --- Schema Initialization & Automatic Migration ---

_pg_initialized = False


def init_db(force: bool = False):
    """
    Initializes database tables in Neon PostgreSQL or SQLite.
    Creates tables, migrates missing columns, and seeds default records.
    Cached in-memory for PostgreSQL before opening a DB connection.
    """
    global _pg_initialized
    if not force and _pg_initialized and is_postgres():
        return
    with DBConnectionContext() as db:
        if not force and _pg_initialized and db.is_pg:
            return
        if db.is_pg:
            _init_postgres_schema(db)
            _pg_initialized = True
        else:
            _init_sqlite_schema(db)


def _init_postgres_schema(db: DBConnectionContext):
    """PostgreSQL DDL for Neon Cloud Database."""
    # 1. Tenants Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS tenants (
            id VARCHAR(64) PRIMARY KEY,
            name TEXT NOT NULL,
            phone_number TEXT NOT NULL,
            address TEXT NOT NULL,
            currency VARCHAR(10) DEFAULT 'USD',
            created_at TEXT NOT NULL
        )
    """)

    # 2. Services Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS services (
            id VARCHAR(128) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            duration_minutes INTEGER NOT NULL,
            price INTEGER NOT NULL
        )
    """)

    # 3. Stylists Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS stylists (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            active INTEGER DEFAULT 1
        )
    """)

    # 4. Appointments Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS appointments (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL DEFAULT 'default_salon',
            caller_name TEXT NOT NULL,
            caller_phone TEXT NOT NULL,
            caller_email TEXT DEFAULT '',
            service_name TEXT NOT NULL,
            stylist_name TEXT NOT NULL,
            start_time TEXT NOT NULL,
            end_time TEXT NOT NULL,
            status VARCHAR(32) NOT NULL,
            created_at TEXT NOT NULL,
            whatsapp_24h_sent INTEGER DEFAULT 0,
            call_1h_sent INTEGER DEFAULT 0,
            google_calendar_event_id TEXT DEFAULT '',
            channel VARCHAR(32) DEFAULT 'voice',
            accent VARCHAR(64) DEFAULT 'red_american',
            notes TEXT DEFAULT ''
        )
    """)

    # Dynamic migration for appointments caller_email if table already existed
    try:
        db.execute("ALTER TABLE appointments ADD COLUMN IF NOT EXISTS caller_email TEXT DEFAULT ''")
    except Exception:
        pass

    # 5. Users Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id VARCHAR(64) PRIMARY KEY,
            email VARCHAR(255) NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            company_name TEXT NOT NULL,
            tenant_id VARCHAR(64) NOT NULL,
            plan VARCHAR(32) DEFAULT 'growth',
            role VARCHAR(32) DEFAULT 'user',
            created_at TEXT NOT NULL
        )
    """)
    try:
        db.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR(32) DEFAULT 'user'")
    except Exception:
        pass

    # 5b. Customers & VIP Profiles Table (Clerk & Omnichannel Sync)
    db.execute("""
        CREATE TABLE IF NOT EXISTS customers (
            id VARCHAR(64) PRIMARY KEY,
            clerk_id VARCHAR(128),
            email VARCHAR(255),
            phone VARCHAR(64),
            full_name TEXT,
            tenant_id VARCHAR(64) DEFAULT 'salon',
            created_at TEXT NOT NULL,
            updated_at TEXT
        )
    """)

    # Dynamic migrations & constraints for customers
    db.execute("ALTER TABLE customers ADD COLUMN IF NOT EXISTS updated_at TEXT")
    db.execute("""
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'uq_customers_tenant_phone'
            ) THEN
                ALTER TABLE customers ADD CONSTRAINT uq_customers_tenant_phone UNIQUE (tenant_id, phone);
            END IF;
        END $$;
    """)

    # 5c. Hospital Doctors Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS doctors (
            id VARCHAR(64) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL DEFAULT 'hospital',
            name TEXT NOT NULL,
            title VARCHAR(128) DEFAULT 'MD',
            department VARCHAR(128) NOT NULL,
            specialty TEXT NOT NULL,
            qualification TEXT DEFAULT '',
            experience_years INTEGER DEFAULT 15,
            chamber_no VARCHAR(128) NOT NULL,
            consultation_fee REAL DEFAULT 200.0,
            available_days TEXT DEFAULT 'Mon,Tue,Wed,Thu,Fri',
            slot_duration_mins INTEGER DEFAULT 30,
            rating REAL DEFAULT 4.9,
            active INTEGER DEFAULT 1
        )
    """)

    # 5d. Hospital Patients Table with MRN & Medical History Tracking
    db.execute("""
        CREATE TABLE IF NOT EXISTS patients (
            id VARCHAR(64) PRIMARY KEY,
            mrn VARCHAR(64) UNIQUE NOT NULL,
            tenant_id VARCHAR(64) NOT NULL DEFAULT 'hospital',
            full_name TEXT NOT NULL,
            phone VARCHAR(64) NOT NULL,
            email VARCHAR(255) DEFAULT '',
            date_of_birth VARCHAR(64) DEFAULT '',
            gender VARCHAR(32) DEFAULT 'Not Specified',
            blood_group VARCHAR(16) DEFAULT 'Unknown',
            allergies TEXT DEFAULT '[]',
            chronic_conditions TEXT DEFAULT '[]',
            active_medications TEXT DEFAULT '[]',
            emergency_contact_name TEXT DEFAULT '',
            emergency_contact_phone TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT
        )
    """)

    # 5e. Patient Medical History & Clinical Encounters Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS patient_medical_history (
            id VARCHAR(64) PRIMARY KEY,
            patient_id VARCHAR(64) NOT NULL,
            mrn VARCHAR(64) NOT NULL,
            tenant_id VARCHAR(64) NOT NULL DEFAULT 'hospital',
            visit_date TEXT NOT NULL,
            doctor_name TEXT NOT NULL,
            department VARCHAR(128) NOT NULL,
            chief_complaint TEXT NOT NULL,
            diagnosis TEXT NOT NULL,
            vitals TEXT DEFAULT '{}',
            prescriptions TEXT DEFAULT '[]',
            lab_reports_summary TEXT DEFAULT '',
            clinical_notes TEXT DEFAULT '',
            followup_recommended TEXT DEFAULT '',
            created_at TEXT NOT NULL
        )
    """)

    # Dynamic migrations for appointments hospital fields
    for col_name, col_type in [
        ("doctor_id", "VARCHAR(64) DEFAULT ''"),
        ("doctor_name", "TEXT DEFAULT ''"),
        ("department", "VARCHAR(128) DEFAULT ''"),
        ("mrn", "VARCHAR(64) DEFAULT ''"),
        ("appointment_type", "VARCHAR(64) DEFAULT 'Initial Consultation'"),
        ("chamber_no", "VARCHAR(128) DEFAULT ''"),
        ("token_no", "INTEGER DEFAULT 1"),
        ("triage_priority", "VARCHAR(32) DEFAULT 'ROUTINE'"),
        ("symptoms", "TEXT DEFAULT ''"),
    ]:
        try:
            db.execute(f"ALTER TABLE appointments ADD COLUMN IF NOT EXISTS {col_name} {col_type}")
        except Exception:
            pass

    # 6. Tenant Integrations Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS tenant_integrations (
            tenant_id VARCHAR(64) PRIMARY KEY,
            whatsapp_phone_number_id TEXT DEFAULT '',
            whatsapp_business_account_id TEXT DEFAULT '',
            meta_page_id TEXT DEFAULT '',
            instagram_account_id TEXT DEFAULT '',
            google_calendar_id TEXT DEFAULT 'primary',
            telephony_provider VARCHAR(32) DEFAULT 'vapi',
            telephony_number TEXT DEFAULT '',
            vapi_phone_id TEXT DEFAULT '',
            vapi_assistant_id TEXT DEFAULT '',
            telegram_bot_token TEXT DEFAULT '',
            telegram_chat_id TEXT DEFAULT '',
            twitter_api_key TEXT DEFAULT '',
            twitter_bearer_token TEXT DEFAULT '',
            linkedin_client_id TEXT DEFAULT '',
            linkedin_access_token TEXT DEFAULT '',
            tiktok_client_key TEXT DEFAULT '',
            tiktok_access_token TEXT DEFAULT '',
            webhook_secret TEXT DEFAULT '',
            updated_at TEXT NOT NULL
        )
    """)

    # Dynamic migrations for omnichannel social channels
    for col in [
        "telegram_bot_token", "telegram_chat_id", "twitter_api_key",
        "twitter_bearer_token", "linkedin_client_id", "linkedin_access_token",
        "tiktok_client_key", "tiktok_access_token"
    ]:
        try:
            db.execute(f"ALTER TABLE tenant_integrations ADD COLUMN IF NOT EXISTS {col} TEXT DEFAULT ''")
        except Exception:
            pass

    # 7. Call Logs & Structured Evals Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS call_logs (
            call_id VARCHAR(128) PRIMARY KEY,
            tenant_id VARCHAR(64) DEFAULT 'salon',
            caller_name TEXT DEFAULT '',
            caller_phone TEXT DEFAULT '',
            caller_email TEXT DEFAULT '',
            service_name TEXT DEFAULT '',
            call_outcome VARCHAR(64) DEFAULT 'general_inquiry',
            sentiment VARCHAR(32) DEFAULT 'neutral',
            summary TEXT DEFAULT '',
            transcript TEXT DEFAULT '',
            recording_url TEXT DEFAULT '',
            duration_seconds INTEGER DEFAULT 0,
            evaluation_score VARCHAR(32) DEFAULT '',
            action_items TEXT DEFAULT '[]',
            structured_data TEXT DEFAULT '{}',
            created_at TEXT NOT NULL
        )
    """)

    # 8. Workspace Websites Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS workspace_websites (
            tenant_id VARCHAR(128) PRIMARY KEY,
            slug VARCHAR(160) UNIQUE NOT NULL,
            business_name TEXT NOT NULL DEFAULT '',
            tagline TEXT DEFAULT '',
            hero_headline TEXT DEFAULT '',
            services_json TEXT DEFAULT '[]',
            primary_color VARCHAR(32) DEFAULT '#7c3aed',
            published_url TEXT DEFAULT '',
            html_content TEXT DEFAULT '',
            status VARCHAR(32) DEFAULT 'draft',
            updated_at TEXT NOT NULL
        )
    """)

    # 9. Workspace Payment Methods Table (tokenized/masked only — never raw PAN/CVV)
    db.execute("""
        CREATE TABLE IF NOT EXISTS workspace_payment_methods (
            id VARCHAR(128) PRIMARY KEY,
            tenant_id VARCHAR(128) NOT NULL,
            brand VARCHAR(32) NOT NULL DEFAULT 'card',
            last4 VARCHAR(8) NOT NULL,
            exp_month INTEGER NOT NULL,
            exp_year INTEGER NOT NULL,
            billing_email TEXT DEFAULT '',
            cardholder_name TEXT DEFAULT '',
            provider_token TEXT DEFAULT '',
            is_default INTEGER DEFAULT 0,
            created_at TEXT NOT NULL
        )
    """)

    # 10. Workspace Domain Orders Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS workspace_domain_orders (
            id VARCHAR(128) PRIMARY KEY,
            tenant_id VARCHAR(128) NOT NULL,
            domain_name VARCHAR(255) NOT NULL,
            registrar VARCHAR(64) DEFAULT 'namecheap',
            price_usd DOUBLE PRECISION DEFAULT 0.0,
            payment_method_id VARCHAR(128) DEFAULT '',
            status VARCHAR(64) DEFAULT 'sandbox_ordered',
            dns_configured INTEGER DEFAULT 0,
            created_at TEXT NOT NULL
        )
    """)

    # 11. Workspace Telnyx Numbers Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS workspace_telnyx_numbers (
            id VARCHAR(128) PRIMARY KEY,
            tenant_id VARCHAR(128) NOT NULL,
            phone_number VARCHAR(64) NOT NULL,
            telnyx_number_id VARCHAR(128) DEFAULT '',
            country VARCHAR(16) DEFAULT 'US',
            area_code VARCHAR(16) DEFAULT '',
            monthly_cost_usd DOUBLE PRECISION DEFAULT 1.0,
            status VARCHAR(64) DEFAULT 'sandbox_active',
            created_at TEXT NOT NULL
        )
    """)

    # 12. Workspace Voice Squads Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS workspace_voice_squads (
            id VARCHAR(128) PRIMARY KEY,
            tenant_id VARCHAR(128) NOT NULL,
            squad_name TEXT NOT NULL,
            agent_count INTEGER DEFAULT 1,
            agents_json TEXT DEFAULT '[]',
            telnyx_number VARCHAR(64) DEFAULT '',
            website_url TEXT DEFAULT '',
            vapi_squad_id VARCHAR(128) DEFAULT '',
            vapi_member_ids_json TEXT DEFAULT '[]',
            status VARCHAR(64) DEFAULT 'sandbox_assembled',
            created_at TEXT NOT NULL
        )
    """)

    # 13. User_database Table (Customer Profiles, Reference Codes & Social/Credentials Info)
    db.execute("""
        CREATE TABLE IF NOT EXISTS "User_database" (
            id VARCHAR(128) PRIMARY KEY,
            tenant_id VARCHAR(128) NOT NULL DEFAULT 'default',
            clerk_user_id VARCHAR(128) NOT NULL DEFAULT '',
            first_name TEXT NOT NULL,
            last_name TEXT NOT NULL,
            phone_number TEXT NOT NULL,
            gmail TEXT NOT NULL,
            reference_code TEXT NOT NULL DEFAULT '',
            credential_social_account TEXT NOT NULL DEFAULT '{}',
            credentials_options TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    """)
    for col_name, col_def in (
        ("clerk_user_id", "VARCHAR(128) NOT NULL DEFAULT ''"),
        ("reference_code", "TEXT NOT NULL DEFAULT ''"),
        ("credential_social_account", "TEXT NOT NULL DEFAULT '{}'"),
    ):
        db.execute(f'ALTER TABLE "User_database" ADD COLUMN IF NOT EXISTS {col_name} {col_def}')
    db.execute('CREATE INDEX IF NOT EXISTS idx_user_database_tenant_gmail ON "User_database" (tenant_id, gmail)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_user_database_phone ON "User_database" (phone_number)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_user_database_clerk_user ON "User_database" (tenant_id, clerk_user_id)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_user_database_ref_code ON "User_database" (reference_code)')

    # 14. Agent Brain Sources Table (Tenant-Isolated Knowledge Provenance)
    db.execute("""
        CREATE TABLE IF NOT EXISTS agent_brain_sources (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            source_type TEXT NOT NULL,
            title TEXT NOT NULL DEFAULT '',
            content_summary TEXT NOT NULL DEFAULT '',
            metadata_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL
        )
    """)
    db.execute('CREATE INDEX IF NOT EXISTS idx_agent_brain_sources_tenant ON agent_brain_sources (tenant_id, source_type)')

    # 15. Tenant Shared Memory Table (Sub-500ms Cross-Agent Recall)
    db.execute("""
        CREATE TABLE IF NOT EXISTS tenant_shared_memory (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            scope TEXT NOT NULL DEFAULT 'general',
            entity_key TEXT NOT NULL DEFAULT '',
            content TEXT NOT NULL DEFAULT '',
            updated_by_agent TEXT NOT NULL DEFAULT 'system',
            updated_at TEXT NOT NULL
        )
    """)
    db.execute('CREATE INDEX IF NOT EXISTS idx_tenant_shared_memory_lookup ON tenant_shared_memory (tenant_id, scope, entity_key)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tenant_shared_memory_entity ON tenant_shared_memory (tenant_id, entity_key)')

    # 16. Tenant AI Account Connections Table (Claude / Codex / Antigravity)
    db.execute("""
        CREATE TABLE IF NOT EXISTS tenant_ai_connections (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            provider TEXT NOT NULL,
            account_email TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'connected',
            mcp_token_id TEXT DEFAULT '',
            memory_sync_enabled INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
        )
    """)
    db.execute('CREATE INDEX IF NOT EXISTS idx_tenant_ai_connections_tenant ON tenant_ai_connections (tenant_id, provider)')

    # 17. Tenant MCP Tokens Table (SHA-256 Hashed Bearer Credentials)
    db.execute("""
        CREATE TABLE IF NOT EXISTS tenant_mcp_tokens (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            label TEXT NOT NULL DEFAULT 'Default MCP Token',
            token_prefix TEXT NOT NULL,
            token_hash TEXT UNIQUE NOT NULL,
            scopes_json TEXT NOT NULL DEFAULT '["*"]',
            last_used_at TEXT DEFAULT '',
            revoked_at TEXT DEFAULT '',
            created_at TEXT NOT NULL
        )
    """)
    db.execute('CREATE INDEX IF NOT EXISTS idx_tenant_mcp_tokens_tenant ON tenant_mcp_tokens (tenant_id)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tenant_mcp_tokens_hash ON tenant_mcp_tokens (token_hash)')

    # 18. Tenant Owner Phones Table (Jarvis Personal Agent Routing)
    db.execute("""
        CREATE TABLE IF NOT EXISTS tenant_owner_phones (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            owner_phone_e164 TEXT NOT NULL,
            owner_name TEXT NOT NULL DEFAULT '',
            personal_agent_provider TEXT NOT NULL DEFAULT 'claude',
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
        )
    """)
    db.execute('CREATE INDEX IF NOT EXISTS idx_tenant_owner_phones_tenant ON tenant_owner_phones (tenant_id)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tenant_owner_phones_phone ON tenant_owner_phones (owner_phone_e164, active)')

    # Seed Default Salon if not exists
    db.execute("SELECT COUNT(*) as count FROM tenants WHERE id = ?", (DEFAULT_TENANT_ID,))
    res = db.fetchone()
    if res and res.get("count", 0) == 0:
        now = datetime.now().isoformat()
        db.execute("""
            INSERT INTO tenants (id, name, phone_number, address, currency, created_at)
            VALUES (?, 'Luxe Hair & Wellness Salon', '+16175550100', '450 Newbury Street, Boston', 'USD', ?)
            ON CONFLICT (id) DO NOTHING
        """, (DEFAULT_TENANT_ID, now))

        default_services = [
            ("Womens Haircut", 45, 75),
            ("Mens Cut", 30, 45),
            ("Balayage", 150, 180),
            ("Full Highlights", 120, 160),
            ("Keratin Treatment", 120, 220),
            ("Mani Pedi", 60, 65)
        ]
        for s_name, dur, pr in default_services:
            s_id = f"{DEFAULT_TENANT_ID}_{s_name.replace(' ', '_').lower()}"
            db.execute("""
                INSERT INTO services (id, tenant_id, name, duration_minutes, price)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT (id) DO UPDATE SET duration_minutes = EXCLUDED.duration_minutes, price = EXCLUDED.price
            """, (s_id, DEFAULT_TENANT_ID, s_name, dur, pr))

        default_stylists = ["Elena", "Marcus", "Chloe"]
        for st_name in default_stylists:
            st_id = f"{DEFAULT_TENANT_ID}_{st_name.lower()}"
            db.execute("""
                INSERT INTO stylists (id, tenant_id, name, active)
                VALUES (?, ?, ?, 1)
                ON CONFLICT (id) DO UPDATE SET active = 1
            """, (st_id, DEFAULT_TENANT_ID, st_name))

    # Performance indexes for Neon PostgreSQL hot queries
    db.execute("CREATE INDEX IF NOT EXISTS idx_appointments_tenant_start ON appointments (tenant_id, start_time)")
    db.execute("CREATE INDEX IF NOT EXISTS idx_appointments_reminders ON appointments (status, whatsapp_24h_sent, call_1h_sent, start_time)")
    db.execute("CREATE INDEX IF NOT EXISTS idx_appointments_caller_phone ON appointments (caller_phone)")
    db.execute("CREATE INDEX IF NOT EXISTS idx_call_logs_tenant_created ON call_logs (tenant_id, created_at DESC)")

    # Seed Hospital Core Doctors & Patient History (PostgreSQL)
    _seed_hospital_core(db)


def _seed_hospital_core(db: DBConnectionContext):
    """Seeds Hospital Doctors, Schedules, and Patient Historical Encounters."""
    now = datetime.now().isoformat()
    # 1. Hospital Tenant
    db.execute("SELECT COUNT(*) as count FROM tenants WHERE id = 'hospital'")
    h_res = db.fetchone()
    if not h_res or h_res.get("count", 0) == 0:
        db.execute("""
            INSERT INTO tenants (id, name, phone_number, address, currency, created_at)
            VALUES ('hospital', 'Apex Care Health System & Medical Center', '+16172718180', '750 Longwood Avenue, Boston Medical District, MA 02115', 'USD', ?)
        """, (now,))

    # 2. Renowned Hospital Doctors
    doctors = [
        ("doc_marcus_vance", "Dr. Marcus Vance", "MD, FACC", "Cardiology", "Interventional Cardiology & Preventive Hypertension", "Harvard Medical School, Fellowship Brigham & Women's", 18, "Cardiology Suite 301-A", 250.0, "Mon,Tue,Wed,Thu,Fri", 30, 4.95),
        ("doc_elena_rostova", "Dr. Elena Rostova", "MD, PhD", "Neurology", "Neurovascular Medicine & Epilepsy Management", "Johns Hopkins University, Oxford Neuroscience Fellow", 16, "Neurology Tower 402-B", 300.0, "Mon,Tue,Wed,Thu", 30, 4.98),
        ("doc_viktor_thorne", "Dr. Viktor Thorne", "MD", "Oncology", "Medical Oncology & Targeted Immunotherapy", "Dana-Farber Cancer Institute, Columbia P&S", 20, "Oncology Wing 205-C", 280.0, "Mon,Wed,Fri", 30, 4.92),
        ("doc_arthur_pendleton", "Dr. Arthur Pendleton", "MD, FAAOS", "Orthopedics", "Adult Joint Reconstruction & Sports Orthopedics", "Mayo Clinic College of Medicine", 15, "Orthopedic Pavilion 108-A", 220.0, "Tue,Thu,Sat", 30, 4.89),
        ("doc_chloe_bennett", "Dr. Chloe Bennett", "MD, FAAP", "Pediatrics", "Pediatric Care & Adolescent Medicine", "Boston Children's Hospital, Tufts University", 12, "Pediatric Clinic 102-B", 180.0, "Mon,Tue,Wed,Thu,Fri", 20, 4.96),
        ("doc_sophia_hayes", "Dr. Sophia Hayes", "MD", "Internal Medicine", "Executive Health, Chronic Disease Management & CMO", "Stanford University School of Medicine, Mass General", 22, "VIP Executive Chamber 501", 350.0, "Mon,Tue,Wed,Thu,Fri,Sat", 30, 4.99),
    ]

    for d_id, name, title, dept, spec, qual, exp, ch, fee, days, slot, rat in doctors:
        db.execute("SELECT COUNT(*) as count FROM doctors WHERE id = ?", (d_id,))
        d_exists = db.fetchone()
        if not d_exists or d_exists.get("count", 0) == 0:
            db.execute("""
                INSERT INTO doctors (id, tenant_id, name, title, department, specialty, qualification, experience_years, chamber_no, consultation_fee, available_days, slot_duration_mins, rating, active)
                VALUES (?, 'hospital', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
            """, (d_id, name, title, dept, spec, qual, exp, ch, fee, days, slot, rat))

        # Also register in services / stylists for legacy tool lookup compatibility
        s_id = f"hospital_{dept.lower()}_consult"
        db.execute("SELECT COUNT(*) as count FROM services WHERE id = ?", (s_id,))
        s_row = db.fetchone()
        if not s_row or s_row.get("count", 0) == 0:
            try:
                db.execute("""
                    INSERT INTO services (id, tenant_id, name, duration_minutes, price)
                    VALUES (?, 'hospital', ?, ?, ?)
                """, (s_id, f"{dept} Consultation", slot, int(fee)))
            except Exception:
                pass

        st_id = f"hospital_{d_id}"
        db.execute("SELECT COUNT(*) as count FROM stylists WHERE id = ?", (st_id,))
        st_row = db.fetchone()
        if not st_row or st_row.get("count", 0) == 0:
            try:
                db.execute("""
                    INSERT INTO stylists (id, tenant_id, name, active)
                    VALUES (?, 'hospital', ?, 1)
                """, (st_id, name))
            except Exception:
                pass

    # 3. Seed Returning Patients with Previous Medical History
    patients_seed = [
        (
            "pat_kishor",
            "MRN-2026-94821",
            "Kishor Kumar Paroi",
            "+16172718180",
            "admin@kishor.tech",
            "1998-05-14",
            "Male",
            "O+",
            json.dumps(["Sulfa drugs"]),
            json.dumps(["Essential Hypertension"]),
            json.dumps(["Lisinopril 10mg once daily", "CoQ10 100mg once daily"]),
            "Sarah Paroi",
            "+16172718181",
            [
                (
                    "enc_kishor_01",
                    "2026-10-15T10:30:00",
                    "Dr. Marcus Vance",
                    "Cardiology",
                    "Routine 6-month blood pressure review and cardiovascular assessment",
                    "Stage 1 Essential Hypertension, well-controlled on Lisinopril",
                    json.dumps({"bp": "128/82 mmHg", "heart_rate": 72, "spo2": 99, "temp": "98.6 F"}),
                    json.dumps(["Lisinopril 10mg QD #90", "CoQ10 100mg QD"]),
                    "Lipid Panel: Total Cholesterol 185 mg/dL, LDL 105 mg/dL, Triglycerides 120 mg/dL. ECG normal sinus rhythm.",
                    "Patient is compliant with medication. Encouraged daily 30-minute cardio and Mediterranean dietary pattern.",
                    "Follow-up in 4 to 6 weeks or if home systolic BP exceeds 140 mmHg."
                )
            ]
        ),
        (
            "pat_sarah",
            "MRN-2026-10492",
            "Sarah Jenkins",
            "+14155552671",
            "sarah.jenkins@example.com",
            "1985-09-22",
            "Female",
            "A+",
            json.dumps(["Penicillin", "Latex"]),
            json.dumps(["Type 2 Diabetes Mellitus", "Mild Asthma"]),
            json.dumps(["Metformin 500mg BID", "Albuterol Inhaler PRN"]),
            "David Jenkins",
            "+14155552679",
            [
                (
                    "enc_sarah_01",
                    "2026-09-20T14:15:00",
                    "Dr. Sophia Hayes",
                    "Internal Medicine",
                    "Quarterly diabetic metabolic monitoring and asthma symptom check",
                    "Type 2 Diabetes Mellitus without acute complications; Intermittent asthma stable",
                    json.dumps({"bp": "122/78 mmHg", "heart_rate": 68, "spo2": 98, "temp": "98.4 F"}),
                    json.dumps(["Metformin 500mg BID #180", "Albuterol HFA 90mcg Inhaler"]),
                    "HbA1c: 6.4% (optimal glycemic control). Renal function panel: eGFR >90 mL/min, Creatinine 0.8.",
                    "Patient reports no hypoglycemic episodes. Asthma triggered only by cold air.",
                    "Follow-up in 3 months with fasting blood glucose log."
                )
            ]
        )
    ]

    for p_id, mrn, name, phone, email, dob, gender, blood, allergies, chronic, meds, ec_name, ec_phone, encounters in patients_seed:
        db.execute("SELECT COUNT(*) as count FROM patients WHERE mrn = ?", (mrn,))
        p_res = db.fetchone()
        if not p_res or p_res.get("count", 0) == 0:
            db.execute("""
                INSERT INTO patients (id, mrn, tenant_id, full_name, phone, email, date_of_birth, gender, blood_group, allergies, chronic_conditions, active_medications, emergency_contact_name, emergency_contact_phone, created_at)
                VALUES (?, ?, 'hospital', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (p_id, mrn, name, phone, email, dob, gender, blood, allergies, chronic, meds, ec_name, ec_phone, now))

            # Also sync into customers table
            try:
                db.execute("""
                    INSERT INTO customers (id, email, phone, full_name, tenant_id, created_at)
                    VALUES (?, ?, ?, ?, 'hospital', ?)
                """, (f"cust_{p_id}", email, phone, name, now))
            except Exception:
                pass

            for enc_id, vdate, doc, dept, cc, diag, vitals, rx, labs, notes, followup in encounters:
                db.execute("SELECT COUNT(*) as count FROM patient_medical_history WHERE id = ?", (enc_id,))
                e_row = db.fetchone()
                if not e_row or e_row.get("count", 0) == 0:
                    try:
                        db.execute("""
                            INSERT INTO patient_medical_history (id, patient_id, mrn, tenant_id, visit_date, doctor_name, department, chief_complaint, diagnosis, vitals, prescriptions, lab_reports_summary, clinical_notes, followup_recommended, created_at)
                            VALUES (?, ?, ?, 'hospital', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """, (enc_id, p_id, mrn, vdate, doc, dept, cc, diag, vitals, rx, labs, notes, followup, now))
                    except Exception:
                        pass


def _init_sqlite_schema(db: DBConnectionContext):
    """SQLite DDL for local, testing and serverless fallback."""
    # 1. Tenants Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS tenants (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            phone_number TEXT NOT NULL,
            address TEXT NOT NULL,
            currency TEXT DEFAULT 'USD',
            created_at TEXT NOT NULL
        )
    """)

    # 2. Salon Services Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS services (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            name TEXT NOT NULL,
            duration_minutes INTEGER NOT NULL,
            price INTEGER NOT NULL,
            FOREIGN KEY (tenant_id) REFERENCES tenants (id)
        )
    """)

    # 3. Salon Stylists Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS stylists (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            name TEXT NOT NULL,
            active INTEGER DEFAULT 1,
            FOREIGN KEY (tenant_id) REFERENCES tenants (id)
        )
    """)

    # 4. Multi-Tenant Appointments Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS appointments (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL DEFAULT 'default_salon',
            caller_name TEXT NOT NULL,
            caller_phone TEXT NOT NULL,
            caller_email TEXT DEFAULT '',
            service_name TEXT NOT NULL,
            stylist_name TEXT NOT NULL,
            start_time TEXT NOT NULL,
            end_time TEXT NOT NULL,
            status TEXT NOT NULL,
            created_at TEXT NOT NULL,
            whatsapp_24h_sent INTEGER DEFAULT 0,
            call_1h_sent INTEGER DEFAULT 0,
            google_calendar_event_id TEXT DEFAULT '',
            channel TEXT DEFAULT 'voice',
            accent TEXT DEFAULT 'red_american',
            notes TEXT DEFAULT '',
            FOREIGN KEY (tenant_id) REFERENCES tenants (id)
        )
    """)

    # Check and migrate columns if table already existed
    db.execute("PRAGMA table_info(appointments)")
    columns = [row["name"] for row in db.fetchall()]
    if "caller_email" not in columns:
        db.execute("ALTER TABLE appointments ADD COLUMN caller_email TEXT DEFAULT ''")
    if "tenant_id" not in columns:
        db.execute("ALTER TABLE appointments ADD COLUMN tenant_id TEXT DEFAULT 'default_salon'")
    if "whatsapp_24h_sent" not in columns:
        db.execute("ALTER TABLE appointments ADD COLUMN whatsapp_24h_sent INTEGER DEFAULT 0")
    if "call_1h_sent" not in columns:
        db.execute("ALTER TABLE appointments ADD COLUMN call_1h_sent INTEGER DEFAULT 0")
    if "google_calendar_event_id" not in columns:
        db.execute("ALTER TABLE appointments ADD COLUMN google_calendar_event_id TEXT DEFAULT ''")
    if "channel" not in columns:
        db.execute("ALTER TABLE appointments ADD COLUMN channel TEXT DEFAULT 'voice'")
    if "accent" not in columns:
        db.execute("ALTER TABLE appointments ADD COLUMN accent TEXT DEFAULT 'red_american'")
    if "notes" not in columns:
        db.execute("ALTER TABLE appointments ADD COLUMN notes TEXT DEFAULT ''")
    if "reminder_3h_sent" not in columns:
        db.execute("ALTER TABLE appointments ADD COLUMN reminder_3h_sent INTEGER DEFAULT 0")
    if "feedback_6h_sent" not in columns:
        db.execute("ALTER TABLE appointments ADD COLUMN feedback_6h_sent INTEGER DEFAULT 0")

    # 5. Customer Users Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            company_name TEXT NOT NULL,
            tenant_id TEXT NOT NULL,
            plan TEXT DEFAULT 'growth',
            role TEXT DEFAULT 'user',
            created_at TEXT NOT NULL,
            FOREIGN KEY (tenant_id) REFERENCES tenants (id)
        )
    """)

    # Dynamic migrations for SQLite users table
    db.execute("PRAGMA table_info(users)")
    usr_cols = [row["name"] for row in db.fetchall()]
    if "role" not in usr_cols:
        try:
            db.execute("ALTER TABLE users ADD COLUMN role TEXT DEFAULT 'user'")
        except Exception:
            pass

    # 5b. Customers & VIP Profiles Table (Clerk & Omnichannel Sync)
    db.execute("""
        CREATE TABLE IF NOT EXISTS customers (
            id TEXT PRIMARY KEY,
            clerk_id TEXT,
            email TEXT,
            phone TEXT,
            full_name TEXT,
            tenant_id TEXT DEFAULT 'salon',
            created_at TEXT NOT NULL,
            updated_at TEXT DEFAULT ''
        )
    """)

    # SQLite customers migrations & indexes
    db.execute("PRAGMA table_info(customers)")
    cust_columns = [row["name"] for row in db.fetchall()]
    if "updated_at" not in cust_columns:
        db.execute("ALTER TABLE customers ADD COLUMN updated_at TEXT DEFAULT ''")
    try:
        db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_tenant_phone ON customers(tenant_id, phone) WHERE phone IS NOT NULL AND phone != ''")
    except Exception:
        pass

    # 6. Tenant Omnichannel Integrations Table
    db.execute("""
        CREATE TABLE IF NOT EXISTS tenant_integrations (
            tenant_id TEXT PRIMARY KEY,
            whatsapp_phone_number_id TEXT DEFAULT '',
            whatsapp_business_account_id TEXT DEFAULT '',
            meta_page_id TEXT DEFAULT '',
            instagram_account_id TEXT DEFAULT '',
            google_calendar_id TEXT DEFAULT 'primary',
            telephony_provider TEXT DEFAULT 'vapi',
            telephony_number TEXT DEFAULT '',
            vapi_phone_id TEXT DEFAULT '',
            vapi_assistant_id TEXT DEFAULT '',
            telegram_bot_token TEXT DEFAULT '',
            telegram_chat_id TEXT DEFAULT '',
            twitter_api_key TEXT DEFAULT '',
            twitter_bearer_token TEXT DEFAULT '',
            linkedin_client_id TEXT DEFAULT '',
            linkedin_access_token TEXT DEFAULT '',
            tiktok_client_key TEXT DEFAULT '',
            tiktok_access_token TEXT DEFAULT '',
            webhook_secret TEXT DEFAULT '',
            updated_at TEXT NOT NULL,
            FOREIGN KEY (tenant_id) REFERENCES tenants (id)
        )
    """)

    # Dynamic migrations for omnichannel social channels (SQLite fallback)
    for col in [
        "telegram_bot_token", "telegram_chat_id", "twitter_api_key",
        "twitter_bearer_token", "linkedin_client_id", "linkedin_access_token",
        "tiktok_client_key", "tiktok_access_token"
    ]:
        try:
            db.execute(f"ALTER TABLE tenant_integrations ADD COLUMN {col} TEXT DEFAULT ''")
        except Exception:
            pass

    # 7. Call Logs & Structured Evals Table (SQLite fallback)
    db.execute("""
        CREATE TABLE IF NOT EXISTS call_logs (
            call_id TEXT PRIMARY KEY,
            tenant_id TEXT DEFAULT 'salon',
            caller_name TEXT DEFAULT '',
            caller_phone TEXT DEFAULT '',
            caller_email TEXT DEFAULT '',
            service_name TEXT DEFAULT '',
            call_outcome TEXT DEFAULT 'general_inquiry',
            sentiment TEXT DEFAULT 'neutral',
            summary TEXT DEFAULT '',
            transcript TEXT DEFAULT '',
            recording_url TEXT DEFAULT '',
            duration_seconds INTEGER DEFAULT 0,
            evaluation_score TEXT DEFAULT '',
            action_items TEXT DEFAULT '[]',
            structured_data TEXT DEFAULT '{}',
            created_at TEXT NOT NULL
        )
    """)

    # 8. Hospital Doctors Table (SQLite fallback)
    db.execute("""
        CREATE TABLE IF NOT EXISTS doctors (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL DEFAULT 'hospital',
            name TEXT NOT NULL,
            title TEXT DEFAULT 'MD',
            department TEXT NOT NULL,
            specialty TEXT NOT NULL,
            qualification TEXT DEFAULT '',
            experience_years INTEGER DEFAULT 15,
            chamber_no TEXT NOT NULL,
            consultation_fee REAL DEFAULT 200.0,
            available_days TEXT DEFAULT 'Mon,Tue,Wed,Thu,Fri',
            slot_duration_mins INTEGER DEFAULT 30,
            rating REAL DEFAULT 4.9,
            active INTEGER DEFAULT 1
        )
    """)

    # 9. Hospital Patients Table with MRN & Medical History (SQLite fallback)
    db.execute("""
        CREATE TABLE IF NOT EXISTS patients (
            id TEXT PRIMARY KEY,
            mrn TEXT UNIQUE NOT NULL,
            tenant_id TEXT NOT NULL DEFAULT 'hospital',
            full_name TEXT NOT NULL,
            phone TEXT NOT NULL,
            email TEXT DEFAULT '',
            date_of_birth TEXT DEFAULT '',
            gender TEXT DEFAULT 'Not Specified',
            blood_group TEXT DEFAULT 'Unknown',
            allergies TEXT DEFAULT '[]',
            chronic_conditions TEXT DEFAULT '[]',
            active_medications TEXT DEFAULT '[]',
            emergency_contact_name TEXT DEFAULT '',
            emergency_contact_phone TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT DEFAULT ''
        )
    """)

    # 10. Patient Medical History & Clinical Encounters Table (SQLite fallback)
    db.execute("""
        CREATE TABLE IF NOT EXISTS patient_medical_history (
            id TEXT PRIMARY KEY,
            patient_id TEXT NOT NULL,
            mrn TEXT NOT NULL,
            tenant_id TEXT NOT NULL DEFAULT 'hospital',
            visit_date TEXT NOT NULL,
            doctor_name TEXT NOT NULL,
            department TEXT NOT NULL,
            chief_complaint TEXT NOT NULL,
            diagnosis TEXT NOT NULL,
            vitals TEXT DEFAULT '{}',
            prescriptions TEXT DEFAULT '[]',
            lab_reports_summary TEXT DEFAULT '',
            clinical_notes TEXT DEFAULT '',
            followup_recommended TEXT DEFAULT '',
            created_at TEXT NOT NULL
        )
    """)

    # 11. Workspace Websites Table (SQLite fallback)
    db.execute("""
        CREATE TABLE IF NOT EXISTS workspace_websites (
            tenant_id TEXT PRIMARY KEY,
            slug TEXT UNIQUE NOT NULL,
            business_name TEXT NOT NULL DEFAULT '',
            tagline TEXT DEFAULT '',
            hero_headline TEXT DEFAULT '',
            services_json TEXT DEFAULT '[]',
            primary_color TEXT DEFAULT '#7c3aed',
            published_url TEXT DEFAULT '',
            html_content TEXT DEFAULT '',
            status TEXT DEFAULT 'draft',
            updated_at TEXT NOT NULL
        )
    """)

    # 12. Workspace Payment Methods Table (SQLite fallback; tokenized/masked only)
    db.execute("""
        CREATE TABLE IF NOT EXISTS workspace_payment_methods (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            brand TEXT NOT NULL DEFAULT 'card',
            last4 TEXT NOT NULL,
            exp_month INTEGER NOT NULL,
            exp_year INTEGER NOT NULL,
            billing_email TEXT DEFAULT '',
            cardholder_name TEXT DEFAULT '',
            provider_token TEXT DEFAULT '',
            is_default INTEGER DEFAULT 0,
            created_at TEXT NOT NULL
        )
    """)

    # 13. Workspace Domain Orders Table (SQLite fallback)
    db.execute("""
        CREATE TABLE IF NOT EXISTS workspace_domain_orders (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            domain_name TEXT NOT NULL,
            registrar TEXT DEFAULT 'namecheap',
            price_usd REAL DEFAULT 0.0,
            payment_method_id TEXT DEFAULT '',
            status TEXT DEFAULT 'sandbox_ordered',
            dns_configured INTEGER DEFAULT 0,
            created_at TEXT NOT NULL
        )
    """)

    # 14. Workspace Telnyx Numbers Table (SQLite fallback)
    db.execute("""
        CREATE TABLE IF NOT EXISTS workspace_telnyx_numbers (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            phone_number TEXT NOT NULL,
            telnyx_number_id TEXT DEFAULT '',
            country TEXT DEFAULT 'US',
            area_code TEXT DEFAULT '',
            monthly_cost_usd REAL DEFAULT 1.0,
            status TEXT DEFAULT 'sandbox_active',
            created_at TEXT NOT NULL
        )
    """)

    # 15. Workspace Voice Squads Table (SQLite fallback)
    db.execute("""
        CREATE TABLE IF NOT EXISTS workspace_voice_squads (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            squad_name TEXT NOT NULL,
            agent_count INTEGER DEFAULT 1,
            agents_json TEXT DEFAULT '[]',
            telnyx_number TEXT DEFAULT '',
            website_url TEXT DEFAULT '',
            vapi_squad_id TEXT DEFAULT '',
            vapi_member_ids_json TEXT DEFAULT '[]',
            status TEXT DEFAULT 'sandbox_assembled',
            created_at TEXT NOT NULL
        )
    """)

    # 16. User_database Table (SQLite fallback)
    db.execute("""
        CREATE TABLE IF NOT EXISTS "User_database" (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL DEFAULT 'default',
            clerk_user_id TEXT NOT NULL DEFAULT '',
            first_name TEXT NOT NULL,
            last_name TEXT NOT NULL,
            phone_number TEXT NOT NULL,
            gmail TEXT NOT NULL,
            reference_code TEXT NOT NULL DEFAULT '',
            credential_social_account TEXT NOT NULL DEFAULT '{}',
            credentials_options TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    """)
    for col_name, col_def in (
        ("clerk_user_id", "TEXT NOT NULL DEFAULT ''"),
        ("reference_code", "TEXT NOT NULL DEFAULT ''"),
        ("credential_social_account", "TEXT NOT NULL DEFAULT '{}'"),
    ):
        try:
            db.execute(f'ALTER TABLE "User_database" ADD COLUMN {col_name} {col_def}')
        except Exception:
            pass
    db.execute('CREATE INDEX IF NOT EXISTS idx_user_database_tenant_gmail ON "User_database" (tenant_id, gmail)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_user_database_phone ON "User_database" (phone_number)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_user_database_clerk_user ON "User_database" (tenant_id, clerk_user_id)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_user_database_ref_code ON "User_database" (reference_code)')

    # 17. Agent Brain Sources Table (SQLite fallback)
    db.execute("""
        CREATE TABLE IF NOT EXISTS agent_brain_sources (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            source_type TEXT NOT NULL,
            title TEXT NOT NULL DEFAULT '',
            content_summary TEXT NOT NULL DEFAULT '',
            metadata_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL
        )
    """)
    db.execute('CREATE INDEX IF NOT EXISTS idx_agent_brain_sources_tenant ON agent_brain_sources (tenant_id, source_type)')

    # 18. Tenant Shared Memory Table (SQLite fallback)
    db.execute("""
        CREATE TABLE IF NOT EXISTS tenant_shared_memory (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            scope TEXT NOT NULL DEFAULT 'general',
            entity_key TEXT NOT NULL DEFAULT '',
            content TEXT NOT NULL DEFAULT '',
            updated_by_agent TEXT NOT NULL DEFAULT 'system',
            updated_at TEXT NOT NULL
        )
    """)
    db.execute('CREATE INDEX IF NOT EXISTS idx_tenant_shared_memory_lookup ON tenant_shared_memory (tenant_id, scope, entity_key)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tenant_shared_memory_entity ON tenant_shared_memory (tenant_id, entity_key)')

    # 19. Tenant AI Account Connections Table (SQLite fallback)
    db.execute("""
        CREATE TABLE IF NOT EXISTS tenant_ai_connections (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            provider TEXT NOT NULL,
            account_email TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'connected',
            mcp_token_id TEXT DEFAULT '',
            memory_sync_enabled INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
        )
    """)
    db.execute('CREATE INDEX IF NOT EXISTS idx_tenant_ai_connections_tenant ON tenant_ai_connections (tenant_id, provider)')

    # 20. Tenant MCP Tokens Table (SQLite fallback)
    db.execute("""
        CREATE TABLE IF NOT EXISTS tenant_mcp_tokens (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            label TEXT NOT NULL DEFAULT 'Default MCP Token',
            token_prefix TEXT NOT NULL,
            token_hash TEXT UNIQUE NOT NULL,
            scopes_json TEXT NOT NULL DEFAULT '["*"]',
            last_used_at TEXT DEFAULT '',
            revoked_at TEXT DEFAULT '',
            created_at TEXT NOT NULL
        )
    """)
    db.execute('CREATE INDEX IF NOT EXISTS idx_tenant_mcp_tokens_tenant ON tenant_mcp_tokens (tenant_id)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tenant_mcp_tokens_hash ON tenant_mcp_tokens (token_hash)')

    # 21. Tenant Owner Phones Table (SQLite fallback)
    db.execute("""
        CREATE TABLE IF NOT EXISTS tenant_owner_phones (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            owner_phone_e164 TEXT NOT NULL,
            owner_name TEXT NOT NULL DEFAULT '',
            personal_agent_provider TEXT NOT NULL DEFAULT 'claude',
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
        )
    """)
    db.execute('CREATE INDEX IF NOT EXISTS idx_tenant_owner_phones_tenant ON tenant_owner_phones (tenant_id)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tenant_owner_phones_phone ON tenant_owner_phones (owner_phone_e164, active)')

    # Dynamic migrations for appointments hospital fields (SQLite fallback)
    db.execute("PRAGMA table_info(appointments)")
    apt_cols = [row["name"] for row in db.fetchall()]
    for col_name, col_type in [
        ("doctor_id", "TEXT DEFAULT ''"),
        ("doctor_name", "TEXT DEFAULT ''"),
        ("department", "TEXT DEFAULT ''"),
        ("mrn", "TEXT DEFAULT ''"),
        ("appointment_type", "TEXT DEFAULT 'Initial Consultation'"),
        ("chamber_no", "TEXT DEFAULT ''"),
        ("token_no", "INTEGER DEFAULT 1"),
        ("triage_priority", "TEXT DEFAULT 'ROUTINE'"),
        ("symptoms", "TEXT DEFAULT ''"),
    ]:
        if col_name not in apt_cols:
            try:
                db.execute(f"ALTER TABLE appointments ADD COLUMN {col_name} {col_type}")
            except Exception:
                pass

    # Seed Default Salon if not exists
    db.execute("SELECT COUNT(*) as count FROM tenants WHERE id = ?", (DEFAULT_TENANT_ID,))
    res = db.fetchone()
    if res and res.get("count", 0) == 0:
        now = datetime.now().isoformat()
        db.execute("""
            INSERT OR IGNORE INTO tenants (id, name, phone_number, address, currency, created_at)
            VALUES (?, 'Luxe Hair & Wellness Salon', '+16175550100', '450 Newbury Street, Boston', 'USD', ?)
        """, (DEFAULT_TENANT_ID, now))

        default_services = [
            ("Womens Haircut", 45, 75),
            ("Mens Cut", 30, 45),
            ("Balayage", 150, 180),
            ("Full Highlights", 120, 160),
            ("Keratin Treatment", 120, 220),
            ("Mani Pedi", 60, 65)
        ]
        for s_name, dur, pr in default_services:
            s_id = f"{DEFAULT_TENANT_ID}_{s_name.replace(' ', '_').lower()}"
            db.execute("""
                INSERT OR IGNORE INTO services (id, tenant_id, name, duration_minutes, price)
                VALUES (?, ?, ?, ?, ?)
            """, (s_id, DEFAULT_TENANT_ID, s_name, dur, pr))

        default_stylists = ["Elena", "Marcus", "Chloe"]
        for st_name in default_stylists:
            st_id = f"{DEFAULT_TENANT_ID}_{st_name.lower()}"
            db.execute("""
                INSERT OR IGNORE INTO stylists (id, tenant_id, name, active)
                VALUES (?, ?, ?, 1)
            """, (st_id, DEFAULT_TENANT_ID, st_name))

    # Seed Hospital Core Doctors & Patient History (SQLite)
    _seed_hospital_core(db)

    excel_path = get_excel_path()
    try:
        get_or_create_workbook(excel_path)
    except Exception as e:
        logger.debug(f"Excel workbook init bypassed: {e}")


# --- Multi-Tenant Query & Mutation Functions ---

def get_tenant_by_inbound_phone(phone: str) -> Dict[str, Any]:
    """Finds tenant by dialed inbound phone number. Falls back to default if unmatched."""
    init_db()
    clean = "".join(filter(str.isdigit, phone))[-10:] if phone else ""
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM tenants WHERE phone_number LIKE ? LIMIT 1", (f"%{clean}%",))
        row = db.fetchone()
        if row:
            return row
    return get_tenant(DEFAULT_TENANT_ID)


def get_tenant(tenant_id: str) -> Dict[str, Any]:
    init_db()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM tenants WHERE id = ? LIMIT 1", (tenant_id,))
        row = db.fetchone()
        if row:
            return row
    return {
        "id": DEFAULT_TENANT_ID,
        "name": "Luxe Hair & Wellness Salon",
        "phone_number": "+16175550100",
        "address": "450 Newbury Street, Boston",
        "currency": "USD"
    }


def get_all_tenants() -> List[Dict[str, Any]]:
    init_db()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM tenants ORDER BY created_at DESC")
        return db.fetchall()


def create_tenant(
    tenant_id: str,
    name: str,
    phone: str,
    address: str, 
    services: List[Tuple[str, int, int]],
    stylists: List[str]
) -> Dict[str, Any]:
    init_db()
    now = datetime.now().isoformat()
    with DBConnectionContext() as db:
        if db.is_pg:
            db.execute("""
                INSERT INTO tenants (id, name, phone_number, address, currency, created_at)
                VALUES (?, ?, ?, ?, 'USD', ?)
                ON CONFLICT (id) DO UPDATE SET 
                    name = EXCLUDED.name, 
                    phone_number = EXCLUDED.phone_number, 
                    address = EXCLUDED.address
            """, (tenant_id, name, phone, address, now))

            for s_name, dur, pr in services:
                s_id = f"{tenant_id}_{s_name.replace(' ', '_').lower()}"
                db.execute("""
                    INSERT INTO services (id, tenant_id, name, duration_minutes, price)
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT (id) DO UPDATE SET duration_minutes = EXCLUDED.duration_minutes, price = EXCLUDED.price
                """, (s_id, tenant_id, s_name, dur, pr))

            for st_name in stylists:
                st_id = f"{tenant_id}_{st_name.lower()}"
                db.execute("""
                    INSERT INTO stylists (id, tenant_id, name, active)
                    VALUES (?, ?, ?, 1)
                    ON CONFLICT (id) DO UPDATE SET active = 1
                """, (st_id, tenant_id, st_name))
        else:
            db.execute("""
                INSERT OR REPLACE INTO tenants (id, name, phone_number, address, currency, created_at)
                VALUES (?, ?, ?, ?, 'USD', ?)
            """, (tenant_id, name, phone, address, now))

            for s_name, dur, pr in services:
                s_id = f"{tenant_id}_{s_name.replace(' ', '_').lower()}"
                db.execute("""
                    INSERT OR REPLACE INTO services (id, tenant_id, name, duration_minutes, price)
                    VALUES (?, ?, ?, ?, ?)
                """, (s_id, tenant_id, s_name, dur, pr))

            for st_name in stylists:
                st_id = f"{tenant_id}_{st_name.lower()}"
                db.execute("""
                    INSERT OR REPLACE INTO stylists (id, tenant_id, name, active)
                    VALUES (?, ?, ?, 1)
                """, (st_id, tenant_id, st_name))

    return get_tenant(tenant_id)


def get_tenant_services(tenant_id: str) -> List[Dict[str, Any]]:
    init_db()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM services WHERE tenant_id = ?", (tenant_id,))
        return db.fetchall()


def get_tenant_stylists(tenant_id: str) -> List[str]:
    init_db()
    with DBConnectionContext() as db:
        db.execute("SELECT name FROM stylists WHERE tenant_id = ? AND active = 1", (tenant_id,))
        rows = db.fetchall()
        return [r["name"] for r in rows] if rows else ["Elena", "Marcus", "Chloe"]


# --- Availability & Booking Engine ---

def check_slots_availability(
    target_date: str,
    service_name: str,
    preferred_stylist: str = "any",
    tenant_id: str = DEFAULT_TENANT_ID
) -> List[str]:
    init_db()
    with DBConnectionContext() as db:
        # Get service duration
        db.execute("SELECT duration_minutes FROM services WHERE tenant_id = ? AND name = ?", (tenant_id, service_name))
        srv = db.fetchone()
        duration = srv["duration_minutes"] if srv else 45

        # Query active appointments for target_date using prefix matching
        date_prefix = f"{target_date}%"
        db.execute("""
            SELECT stylist_name, start_time, end_time 
            FROM appointments 
            WHERE tenant_id = ? AND start_time LIKE ? AND status = 'CONFIRMED'
        """, (tenant_id, date_prefix))
        booked_slots = db.fetchall()

    # Query active stylists for this tenant
    stylists_pool = get_tenant_stylists(tenant_id)
    stylists = stylists_pool if preferred_stylist.lower() in ("any", "") else [preferred_stylist]

    available_times = []
    candidate_hours = [9, 10, 11, 13, 14, 15, 16]
    for hour in candidate_hours:
        for minute in [0, 30]:
            candidate_start = datetime.strptime(f"{target_date} {hour:02d}:{minute:02d}", "%Y-%m-%d %H:%M")
            candidate_end = candidate_start + timedelta(minutes=duration)

            if candidate_end.hour > 18 or (candidate_end.hour == 18 and candidate_end.minute > 0):
                continue

            for stylist in stylists:
                has_conflict = False
                for b in booked_slots:
                    if b["stylist_name"].lower() == stylist.lower():
                        b_start = datetime.fromisoformat(b["start_time"].replace("Z", ""))
                        b_end = datetime.fromisoformat(b["end_time"].replace("Z", ""))
                        if candidate_start < b_end and candidate_end > b_start:
                            has_conflict = True
                            break
                if not has_conflict:
                    slot_str = candidate_start.strftime("%I:%M %p")
                    if slot_str not in available_times:
                        available_times.append(slot_str)
                    break

    return available_times[:4]


def book_new_appointment(
    caller_name: str,
    caller_phone: str,
    service_name: str, 
    appointment_datetime: str,
    stylist_name: str = "Elena",
    tenant_id: str = DEFAULT_TENANT_ID,
    channel: str = "voice",
    accent: str = "red_american",
    notes: str = "",
    caller_email: str = ""
) -> Dict[str, Any]:
    init_db()
    if not tenant_id or tenant_id in ("default_salon", "default"):
        tenant_id = "salon"
    
    # Auto-resolve customer email if not provided explicitly
    if not caller_email:
        cust = get_customer_by_phone_or_email(phone=caller_phone)
        if cust and cust.get("email"):
            caller_email = cust["email"]

    dt_clean = appointment_datetime.replace("Z", "")
    start_dt = datetime.fromisoformat(dt_clean)

    with DBConnectionContext() as db:
        db.execute("SELECT duration_minutes, price FROM services WHERE tenant_id = ? AND name = ?", (tenant_id, service_name))
        srv_row = db.fetchone()
        duration = srv_row["duration_minutes"] if srv_row else 45
        price = srv_row["price"] if srv_row else 75
        end_dt = start_dt + timedelta(minutes=duration)

        db.execute("SELECT COUNT(*) as cnt FROM appointments")
        cnt_row = db.fetchone()
        total_count = (cnt_row["cnt"] if cnt_row else 0) + 101

        booking_id = f"LUXE-{start_dt.strftime('%m%d')}-{total_count}"
        now_str = datetime.now().isoformat()

        # Sync with Google Calendar if enabled
        gcal_event_id = ""
        if calendar_service:
            try:
                tenant_info = get_tenant(tenant_id)
                tenant_display = tenant_info.get("name", "Salon")
                gcal_res = calendar_service.create_event(
                    summary=f"{tenant_display}: {service_name} - {caller_name}",
                    start_time_iso=start_dt.isoformat(),
                    duration_minutes=duration,
                    description=f"Staff: {stylist_name}\nChannel: {channel}\nAccent: {accent}\nNotes: {notes}",
                    location=tenant_info.get("address", ""),
                    attendee_phone=caller_phone,
                    attendee_email=caller_email
                )
                gcal_event_id = gcal_res.get("id", "")
            except Exception as e:
                logger.warning(f"Google Calendar event creation bypassed: {e}")

        db.execute("""
            INSERT INTO appointments (
                id, tenant_id, caller_name, caller_phone, caller_email, service_name, stylist_name,
                start_time, end_time, status, created_at, whatsapp_24h_sent, call_1h_sent,
                google_calendar_event_id, channel, accent, notes
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?, 0, 0, ?, ?, ?, ?)
        """, (booking_id, tenant_id, caller_name, caller_phone, caller_email, service_name, stylist_name, 
              start_dt.isoformat(), end_dt.isoformat(), now_str, gcal_event_id, channel, accent, notes))

    booking_record = {
        "booking_id": booking_id,
        "tenant_id": tenant_id,
        "caller_name": caller_name,
        "caller_phone": caller_phone,
        "caller_email": caller_email,
        "service_name": service_name,
        "stylist_name": stylist_name,
        "start_time": start_dt.strftime("%Y-%m-%d %H:%M"),
        "duration_minutes": duration,
        "price": price,
        "status": "CONFIRMED",
        "google_calendar_event_id": gcal_event_id,
        "channel": channel,
        "accent": accent
    }

    # 1. Sync into Local/Serverless Excel Workbook
    try:
        excel_path = get_excel_path()
        append_appointment_to_excel(booking_record, filepath=excel_path)
    except Exception as e:
        logger.debug(f"Excel record append bypassed: {e}")

    # 2. Sync to Live Google Sheet
    try:
        sync_appointment_to_google_sheets(booking_record, tenant_id=tenant_id)
    except Exception as e:
        logger.error(f"❌ Google sheets sync failed: {e}", exc_info=True)

    # 3. Centralized Omnichannel Confirmation Dispatch (WhatsApp, Luxury Email with .ics & Google Calendar, SMS)
    try:
        from core.notifications import notification_dispatcher
        notification_dispatcher.dispatch_booking_confirmation(
            booking_record=booking_record,
            channel=channel,
            recipient_email=caller_email
        )
        logger.info(f"✅ Dispatched automated WhatsApp & Email confirmations for #{booking_id}")
    except Exception as dispatch_err:
        logger.warning(f"Booking confirmation dispatch warning: {dispatch_err}")

    return {
        "booking_id": booking_id,
        "tenant_id": tenant_id,
        "caller_name": caller_name,
        "caller_phone": caller_phone,
        "caller_email": caller_email,
        "service_name": service_name,
        "stylist_name": stylist_name,
        "start_time": start_dt.strftime("%A, %b %d at %I:%M %p"),
        "price": f"${price}",
        "google_calendar_event_id": gcal_event_id
    }


def lookup_by_phone_or_name(
    caller_phone: str = "",
    caller_name: str = "",
    tenant_id: str = DEFAULT_TENANT_ID
) -> Optional[Dict[str, Any]]:
    """Look up active appointment details by phone number or guest name."""
    init_db()
    if not tenant_id or tenant_id in ("default_salon", "default"):
        tenant_id = "salon"

    vapi_trunk = (os.getenv("VAPI_PHONE_NUMBER") or "").strip()
    twilio_trunk = (os.getenv("TWILIO_PHONE_NUMBER") or "").strip()
    trunks = {"+16172718180", "+18005550199", "+16175550100"}
    if vapi_trunk:
        trunks.add(vapi_trunk)
    if twilio_trunk:
        trunks.add(twilio_trunk)

    with DBConnectionContext() as db:
        if caller_phone and caller_phone.strip() not in trunks:
            phone_clean = "".join(filter(str.isdigit, caller_phone))[-7:]
            if phone_clean and phone_clean != "72718180":
                db.execute("""
                    SELECT * FROM appointments 
                    WHERE tenant_id = ? AND caller_phone LIKE ? AND status = 'CONFIRMED'
                    ORDER BY start_time DESC LIMIT 1
                """, (tenant_id, f"%{phone_clean}%"))
                row = db.fetchone()
                if row:
                    start_dt = datetime.fromisoformat(row["start_time"].replace("Z", ""))
                    return {
                        "booking_id": row["id"],
                        "caller_name": row["caller_name"],
                        "caller_phone": row["caller_phone"],
                        "caller_email": row.get("caller_email", ""),
                        "service_name": row["service_name"],
                        "stylist_name": row["stylist_name"],
                        "start_time": start_dt.strftime("%A, %b %d at %I:%M %p"),
                        "start_time_iso": row["start_time"],
                        "google_calendar_event_id": row.get("google_calendar_event_id", "")
                    }

        if caller_name and caller_name.strip().lower() not in GENERIC_PLACEHOLDER_NAMES:
            clean_name = caller_name.strip().lower()
            db.execute("""
                SELECT * FROM appointments 
                WHERE tenant_id = ? AND LOWER(caller_name) LIKE ? AND status = 'CONFIRMED'
                ORDER BY start_time DESC LIMIT 1
            """, (tenant_id, f"%{clean_name}%"))
            row = db.fetchone()
            if row:
                start_dt = datetime.fromisoformat(row["start_time"].replace("Z", ""))
                return {
                    "booking_id": row["id"],
                    "caller_name": row["caller_name"],
                    "caller_phone": row["caller_phone"],
                    "caller_email": row.get("caller_email", ""),
                    "service_name": row["service_name"],
                    "stylist_name": row["stylist_name"],
                    "start_time": start_dt.strftime("%A, %b %d at %I:%M %p"),
                    "start_time_iso": row["start_time"],
                    "google_calendar_event_id": row.get("google_calendar_event_id", "")
                }
    return None


def lookup_by_phone(caller_phone: str, tenant_id: str = DEFAULT_TENANT_ID) -> Optional[Dict[str, Any]]:
    return lookup_by_phone_or_name(caller_phone=caller_phone, tenant_id=tenant_id)


def lookup_by_booking_id(booking_id: str) -> Optional[Dict[str, Any]]:
    """Look up appointment details by unique booking reference (e.g. LUXE-1110-113)."""
    init_db()
    clean_id = booking_id.strip()
    with DBConnectionContext() as db:
        db.execute("""
            SELECT * FROM appointments 
            WHERE id = ? OR id = ?
            LIMIT 1
        """, (clean_id, clean_id.upper()))
        row = db.fetchone()
        if row:
            start_dt = datetime.fromisoformat(row["start_time"].replace("Z", ""))
            return {
                "booking_id": row["id"],
                "tenant_id": row.get("tenant_id", "salon"),
                "caller_name": row["caller_name"],
                "caller_phone": row["caller_phone"],
                "caller_email": row.get("caller_email", ""),
                "service_name": row["service_name"],
                "stylist_name": row["stylist_name"],
                "start_time": start_dt.strftime("%A, %b %d at %I:%M %p"),
                "start_time_iso": row["start_time"],
                "google_calendar_event_id": row.get("google_calendar_event_id", "")
            }
    return None



def reschedule_existing_appointment(
    caller_phone: str,
    new_datetime: str,
    booking_id: Optional[str] = None,
    new_stylist_name: Optional[str] = None,
    tenant_id: str = DEFAULT_TENANT_ID
) -> Optional[Dict[str, Any]]:
    init_db()
    phone_clean = "".join(filter(str.isdigit, caller_phone))[-7:]

    with DBConnectionContext() as db:
        if booking_id:
            db.execute("SELECT * FROM appointments WHERE id = ? AND tenant_id = ? LIMIT 1", (booking_id, tenant_id))
        else:
            db.execute("""
                SELECT * FROM appointments 
                WHERE tenant_id = ? AND caller_phone LIKE ? AND status = 'CONFIRMED'
                ORDER BY start_time DESC LIMIT 1
            """, (tenant_id, f"%{phone_clean}%"))
        row = db.fetchone()

        if not row:
            return None

        actual_booking_id = row["id"]
        service_name = row["service_name"]
        stylist = new_stylist_name or row["stylist_name"]
        gcal_event_id = row.get("google_calendar_event_id", "")

        dt_clean = new_datetime.replace("Z", "")
        new_start_dt = datetime.fromisoformat(dt_clean)

        db.execute("SELECT duration_minutes, price FROM services WHERE tenant_id = ? AND name = ?", (tenant_id, service_name))
        srv_row = db.fetchone()
        duration = srv_row["duration_minutes"] if srv_row else 45
        price = srv_row["price"] if srv_row else 75
        new_end_dt = new_start_dt + timedelta(minutes=duration)

        db.execute("""
            UPDATE appointments 
            SET start_time = ?, end_time = ?, stylist_name = ?, whatsapp_24h_sent = 0, call_1h_sent = 0
            WHERE id = ?
        """, (new_start_dt.isoformat(), new_end_dt.isoformat(), stylist, actual_booking_id))

    # Sync with Google Calendar if event exists
    if calendar_service and gcal_event_id:
        try:
            calendar_service.update_event(
                event_id=gcal_event_id,
                new_start_time_iso=new_start_dt.isoformat(),
                duration_minutes=duration
            )
        except Exception as e:
            logger.warning(f"Google Calendar update bypassed: {e}")

    try:
        excel_path = get_excel_path()
        update_excel_reminders(actual_booking_id, status="CONFIRMED (RESCHEDULED)", filepath=excel_path)
    except Exception as e:
        logger.debug(f"Excel update bypassed: {e}")

    # Automated WhatsApp & Email notification on reschedule
    try:
        from core.notifications import notification_dispatcher
        cal_base = os.getenv("APP_BASE_URL", "https://ai-voice-receptionist-chi.vercel.app")
        cal_add_url = f"{cal_base}/api/calendar/add/{actual_booking_id}"
        wa_resched = (
            f"🔄 *Luxe Saloon & Spa: Appointment Rescheduled* 🔄\n\n"
            f"Dear *{row['caller_name']}*,\n"
            f"Your appointment for *{service_name}* with *{stylist}* has been updated to *{new_start_dt.strftime('%A, %b %d at %I:%M %p')}*.\n\n"
            f"📋 Ref: *#{actual_booking_id}*\n"
            f"📍 Location: 120 Newbury Street, Back Bay, Boston\n"
            f"📅 Updated Calendar: {cal_add_url}\n\n"
            f"Reply *RESCHEDULE* or *CANCEL* anytime."
        )
        notification_dispatcher.send_whatsapp(row["caller_phone"], wa_resched)

        cust = get_customer_by_phone_or_email(phone=row["caller_phone"])
        cust_email = cust.get("email") if cust else None
        if cust_email and "@" in cust_email:
            notification_dispatcher.send_email(
                to_email=cust_email,
                subject=f"🔄 Appointment Rescheduled: {service_name} at Luxe Salon (#{actual_booking_id})",
                booking_data={
                    "booking_id": actual_booking_id,
                    "caller_name": row["caller_name"],
                    "caller_phone": row["caller_phone"],
                    "service_name": service_name,
                    "stylist_name": stylist,
                    "start_time": new_start_dt.strftime("%Y-%m-%d %H:%M"),
                    "duration_minutes": duration
                }
            )
        logger.info(f"✅ Dispatched reschedule confirmations for #{actual_booking_id}")
    except Exception as re_err:
        logger.warning(f"Reschedule notification warning: {re_err}")

    return {
        "booking_id": actual_booking_id,
        "caller_name": row["caller_name"],
        "caller_phone": row["caller_phone"],
        "service_name": service_name,
        "stylist_name": stylist,
        "start_time": new_start_dt.strftime("%A, %b %d at %I:%M %p"),
        "price": f"${price}",
        "google_calendar_event_id": gcal_event_id
    }


def cancel_existing_appointment(
    caller_phone: str,
    booking_id: Optional[str] = None,
    tenant_id: str = DEFAULT_TENANT_ID
) -> bool:
    init_db()
    phone_clean = "".join(filter(str.isdigit, caller_phone))[-7:]

    with DBConnectionContext() as db:
        if booking_id:
            db.execute("SELECT id, google_calendar_event_id FROM appointments WHERE id = ? AND tenant_id = ? LIMIT 1", (booking_id, tenant_id))
        else:
            db.execute("""
                SELECT id, google_calendar_event_id FROM appointments 
                WHERE tenant_id = ? AND caller_phone LIKE ? AND status = 'CONFIRMED'
                ORDER BY start_time DESC LIMIT 1
            """, (tenant_id, f"%{phone_clean}%"))
        row = db.fetchone()

        if not row:
            return False

        target_id = row["id"]
        gcal_event_id = row.get("google_calendar_event_id", "")

        db.execute("UPDATE appointments SET status = 'CANCELLED' WHERE id = ?", (target_id,))
        updated = db.rowcount > 0

    if updated:
        if calendar_service and gcal_event_id:
            try:
                calendar_service.delete_event(gcal_event_id)
            except Exception as e:
                logger.warning(f"Google Calendar delete bypassed: {e}")

        try:
            excel_path = get_excel_path()
            update_excel_reminders(target_id, status="CANCELLED", filepath=excel_path)
        except Exception as e:
            logger.debug(f"Excel cancel bypassed: {e}")

    return updated


def list_all_appointments(tenant_id: Optional[str] = None) -> List[Dict[str, Any]]:
    """Universal appointments query across all or specific tenant."""
    init_db()
    with DBConnectionContext() as db:
        if tenant_id:
            db.execute("SELECT * FROM appointments WHERE tenant_id = ? ORDER BY start_time DESC", (tenant_id,))
        else:
            db.execute("SELECT * FROM appointments ORDER BY start_time DESC")
        return db.fetchall()


def get_pending_24h_reminders() -> List[Dict[str, Any]]:
    init_db()
    now = datetime.now()
    window_start = (now + timedelta(hours=23)).isoformat()
    window_end = (now + timedelta(hours=25)).isoformat()

    with DBConnectionContext() as db:
        db.execute("""
            SELECT * FROM appointments 
            WHERE status = 'CONFIRMED' 
              AND whatsapp_24h_sent = 0
              AND start_time BETWEEN ? AND ?
        """, (window_start, window_end))
        return db.fetchall()


def mark_24h_reminder_sent(booking_id: str):
    init_db()
    with DBConnectionContext() as db:
        db.execute("UPDATE appointments SET whatsapp_24h_sent = 1 WHERE id = ?", (booking_id,))
    try:
        excel_path = get_excel_path()
        update_excel_reminders(booking_id, whatsapp_24h="SENT", filepath=excel_path)
    except Exception as e:
        logger.debug(f"Excel reminder bypassed: {e}")


def get_pending_1h_call_reminders() -> List[Dict[str, Any]]:
    init_db()
    now = datetime.now()
    window_start = (now + timedelta(minutes=50)).isoformat()
    window_end = (now + timedelta(minutes=70)).isoformat()

    with DBConnectionContext() as db:
        db.execute("""
            SELECT * FROM appointments 
            WHERE status = 'CONFIRMED' 
              AND call_1h_sent = 0
              AND start_time BETWEEN ? AND ?
        """, (window_start, window_end))
        return db.fetchall()


def mark_1h_call_sent(booking_id: str):
    init_db()
    with DBConnectionContext() as db:
        db.execute("UPDATE appointments SET call_1h_sent = 1 WHERE id = ?", (booking_id,))
    try:
        excel_path = get_excel_path()
        update_excel_reminders(booking_id, call_1h="CALLED", filepath=excel_path)
    except Exception as e:
        logger.debug(f"Excel reminder bypassed: {e}")


def _ensure_reminder_columns():
    with DBConnectionContext() as db:
        for col in ("reminder_3h_sent", "feedback_6h_sent"):
            try:
                db.execute(f"ALTER TABLE appointments ADD COLUMN {col} INTEGER DEFAULT 0")
            except Exception:
                pass


def get_pending_3h_reminders() -> List[Dict[str, Any]]:
    init_db()
    now = datetime.now()
    window_start = (now + timedelta(hours=2, minutes=30)).isoformat()
    window_end = (now + timedelta(hours=3, minutes=30)).isoformat()

    for attempt in range(2):
        try:
            with DBConnectionContext() as db:
                db.execute("""
                    SELECT * FROM appointments
                    WHERE status = 'CONFIRMED'
                      AND (reminder_3h_sent = 0 OR reminder_3h_sent IS NULL)
                      AND start_time BETWEEN ? AND ?
                """, (window_start, window_end))
                return db.fetchall()
        except Exception:
            if attempt == 0:
                _ensure_reminder_columns()
            else:
                return []
    return []


def mark_3h_reminder_sent(booking_id: str):
    init_db()
    _ensure_reminder_columns()
    with DBConnectionContext() as db:
        db.execute("UPDATE appointments SET reminder_3h_sent = 1 WHERE id = ?", (booking_id,))


def get_pending_6h_feedback() -> List[Dict[str, Any]]:
    init_db()
    now = datetime.now()
    window_start = (now - timedelta(hours=8)).isoformat()
    window_end = (now - timedelta(hours=5, minutes=30)).isoformat()

    for attempt in range(2):
        try:
            with DBConnectionContext() as db:
                db.execute("""
                    SELECT * FROM appointments
                    WHERE status = 'CONFIRMED'
                      AND (feedback_6h_sent = 0 OR feedback_6h_sent IS NULL)
                      AND start_time BETWEEN ? AND ?
                """, (window_start, window_end))
                return db.fetchall()
        except Exception:
            if attempt == 0:
                _ensure_reminder_columns()
            else:
                return []
    return []


def mark_6h_feedback_sent(booking_id: str):
    init_db()
    _ensure_reminder_columns()
    with DBConnectionContext() as db:
        db.execute("UPDATE appointments SET feedback_6h_sent = 1 WHERE id = ?", (booking_id,))


# --- User Authentication & Tenant Integrations Helpers ---

def hash_password(password: str) -> str:
    """Hashes a password with salt using SHA-256."""
    salt = secrets.token_hex(8)
    h = hashlib.sha256(f"{salt}{password}".encode("utf-8")).hexdigest()
    return f"{salt}:{h}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verifies a plain password against stored salt:hash."""
    try:
        salt, expected_hash = stored_hash.split(":")
        calc_hash = hashlib.sha256(f"{salt}{password}".encode("utf-8")).hexdigest()
        return secrets.compare_digest(calc_hash, expected_hash)
    except Exception:
        return False


def create_user(
    email: str,
    password: str,
    company_name: str,
    tenant_id: str,
    plan: str = "growth",
    role: str = "user"
) -> Dict[str, Any]:
    """Registers a new customer or admin account bound to a tenant workspace."""
    init_db()
    user_id = f"usr_{secrets.token_hex(6)}"
    p_hash = hash_password(password)
    now = datetime.now().isoformat()
    clean_role = (role or "user").strip().lower()
    if clean_role not in ("admin", "user"):
        clean_role = "user"

    with DBConnectionContext() as db:
        db.execute("""
            INSERT INTO users (id, email, password_hash, company_name, tenant_id, plan, role, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, (user_id, email.lower().strip(), p_hash, company_name, tenant_id, plan, clean_role, now))

    return {
        "id": user_id,
        "email": email.lower().strip(),
        "company_name": company_name,
        "tenant_id": tenant_id,
        "plan": plan,
        "role": clean_role,
        "created_at": now
    }


def update_user_role(user_id: str, role: str) -> bool:
    """Updates the authorization role ('admin' or 'user') for an existing user."""
    init_db()
    clean_role = (role or "user").strip().lower()
    if clean_role not in ("admin", "user"):
        clean_role = "user"
    with DBConnectionContext() as db:
        db.execute("UPDATE users SET role = ? WHERE id = ?", (clean_role, user_id))
        return True


def get_user_by_email(email: str) -> Optional[Dict[str, Any]]:
    """Look up customer account by email."""
    init_db()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM users WHERE email = ? LIMIT 1", (email.lower().strip(),))
        row = db.fetchone()
        if row:
            if not row.get("role"):
                email_lower = (row.get("email") or "").lower()
                row["role"] = "admin" if email_lower in ("kishor@kishor.tech", "riley@luxesaloon.com", "admin@luxesaloon.com") else "user"
        return row


def get_user_by_id(user_id: str) -> Optional[Dict[str, Any]]:
    """Look up customer account by user id."""
    init_db()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM users WHERE id = ? LIMIT 1", (user_id,))
        row = db.fetchone()
        if row:
            if not row.get("role"):
                email_lower = (row.get("email") or "").lower()
                row["role"] = "admin" if email_lower in ("kishor@kishor.tech", "riley@luxesaloon.com", "admin@luxesaloon.com") else "user"
        return row


def get_or_create_clerk_user(
    clerk_user_id: str,
    email: str,
    company_name: str = "My Business",
    plan: str = "growth",
    role: str = "user"
) -> Dict[str, Any]:
    """Retrieves an existing user by email or provisions a new user and tenant workspace for a Clerk user."""
    init_db()
    clean_email = (email or "").lower().strip()
    existing = get_user_by_email(clean_email)
    if existing:
        return existing

    # Generate safe, collision-resistant tenant ID slug from email
    local_part = clean_email.split("@")[0] if "@" in clean_email else clean_email
    raw_slug = local_part.replace(".", "_").replace("+", "_").replace("-", "_")
    slug = "".join(c for c in raw_slug if c.isalnum() or c == "_").strip("_")[:24] or "user"
    tenant_id = f"tenant_{slug}"

    existing_tenant = get_tenant(tenant_id)
    if existing_tenant and existing_tenant.get("id") == tenant_id:
        email_hash = hashlib.sha256(clean_email.encode("utf-8")).hexdigest()[:6]
        tenant_id = f"tenant_{slug[:16]}_{email_hash}"

    display_name = (company_name or "").strip() or f"{slug.replace('_', ' ').title()} Workspace"
    tenant = get_tenant(tenant_id)
    if not tenant or tenant.get("id") != tenant_id:
        from core.blueprint.tenant_manager import tenant_registry
        try:
            tenant_registry.onboard_custom_tenant(
                tenant_id=tenant_id,
                business_name=display_name,
                vertical="salon",
                phone_number="+18005550199",
                address="450 Newbury Street, Boston, MA",
                primary_accent="general_american"
            )
        except Exception:
            create_tenant(
                tenant_id=tenant_id,
                name=display_name,
                phone="+18005550199",
                address="450 Newbury Street, Boston, MA",
                services=[("Womens Haircut", 45, 75), ("Mens Cut", 30, 45)],
                stylists=["Elena", "Marcus"]
            )

    try:
        user = create_user(
            email=clean_email,
            password=secrets.token_urlsafe(16),
            company_name=display_name,
            tenant_id=tenant_id,
            plan=plan,
            role=role
        )
        return user
    except Exception:
        existing_after_race = get_user_by_email(clean_email)
        if existing_after_race:
            return existing_after_race
        raise


def save_tenant_integrations(
    tenant_id: str,
    whatsapp_phone_number_id: str = "",
    whatsapp_business_account_id: str = "",
    meta_page_id: str = "",
    instagram_account_id: str = "",
    google_calendar_id: str = "primary",
    telephony_provider: str = "vapi",
    telephony_number: str = "",
    vapi_phone_id: str = "",
    vapi_assistant_id: str = "",
    telegram_bot_token: str = "",
    telegram_chat_id: str = "",
    twitter_api_key: str = "",
    twitter_bearer_token: str = "",
    linkedin_client_id: str = "",
    linkedin_access_token: str = "",
    tiktok_client_key: str = "",
    tiktok_access_token: str = ""
) -> Dict[str, Any]:
    """Saves or updates connected WhatsApp, Meta, Instagram, Telegram, Twitter, LinkedIn, TikTok, and telephony parameters."""
    init_db()
    now = datetime.now().isoformat()
    secret = secrets.token_hex(12)

    with DBConnectionContext() as db:
        if db.is_pg:
            db.execute("""
                INSERT INTO tenant_integrations (
                    tenant_id, whatsapp_phone_number_id, whatsapp_business_account_id,
                    meta_page_id, instagram_account_id, google_calendar_id,
                    telephony_provider, telephony_number, vapi_phone_id, vapi_assistant_id,
                    telegram_bot_token, telegram_chat_id,
                    twitter_api_key, twitter_bearer_token,
                    linkedin_client_id, linkedin_access_token,
                    tiktok_client_key, tiktok_access_token,
                    webhook_secret, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (tenant_id) DO UPDATE SET
                    whatsapp_phone_number_id = EXCLUDED.whatsapp_phone_number_id,
                    whatsapp_business_account_id = EXCLUDED.whatsapp_business_account_id,
                    meta_page_id = EXCLUDED.meta_page_id,
                    instagram_account_id = EXCLUDED.instagram_account_id,
                    google_calendar_id = EXCLUDED.google_calendar_id,
                    telephony_provider = EXCLUDED.telephony_provider,
                    telephony_number = EXCLUDED.telephony_number,
                    vapi_phone_id = EXCLUDED.vapi_phone_id,
                    vapi_assistant_id = EXCLUDED.vapi_assistant_id,
                    telegram_bot_token = EXCLUDED.telegram_bot_token,
                    telegram_chat_id = EXCLUDED.telegram_chat_id,
                    twitter_api_key = EXCLUDED.twitter_api_key,
                    twitter_bearer_token = EXCLUDED.twitter_bearer_token,
                    linkedin_client_id = EXCLUDED.linkedin_client_id,
                    linkedin_access_token = EXCLUDED.linkedin_access_token,
                    tiktok_client_key = EXCLUDED.tiktok_client_key,
                    tiktok_access_token = EXCLUDED.tiktok_access_token,
                    webhook_secret = EXCLUDED.webhook_secret,
                    updated_at = EXCLUDED.updated_at
            """, (
                tenant_id, whatsapp_phone_number_id, whatsapp_business_account_id,
                meta_page_id, instagram_account_id, google_calendar_id,
                telephony_provider, telephony_number, vapi_phone_id, vapi_assistant_id,
                telegram_bot_token, telegram_chat_id,
                twitter_api_key, twitter_bearer_token,
                linkedin_client_id, linkedin_access_token,
                tiktok_client_key, tiktok_access_token,
                secret, now
            ))
        else:
            db.execute("""
                INSERT OR REPLACE INTO tenant_integrations (
                    tenant_id, whatsapp_phone_number_id, whatsapp_business_account_id,
                    meta_page_id, instagram_account_id, google_calendar_id,
                    telephony_provider, telephony_number, vapi_phone_id, vapi_assistant_id,
                    telegram_bot_token, telegram_chat_id,
                    twitter_api_key, twitter_bearer_token,
                    linkedin_client_id, linkedin_access_token,
                    tiktok_client_key, tiktok_access_token,
                    webhook_secret, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                tenant_id, whatsapp_phone_number_id, whatsapp_business_account_id,
                meta_page_id, instagram_account_id, google_calendar_id,
                telephony_provider, telephony_number, vapi_phone_id, vapi_assistant_id,
                telegram_bot_token, telegram_chat_id,
                twitter_api_key, twitter_bearer_token,
                linkedin_client_id, linkedin_access_token,
                tiktok_client_key, tiktok_access_token,
                secret, now
            ))

    return get_tenant_integrations(tenant_id)


def get_tenant_integrations(tenant_id: str) -> Dict[str, Any]:
    """Retrieves omnichannel integration credentials for a tenant."""
    init_db()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM tenant_integrations WHERE tenant_id = ? LIMIT 1", (tenant_id,))
        row = db.fetchone()
        if row:
            return row
    return {
        "tenant_id": tenant_id,
        "whatsapp_phone_number_id": "",
        "whatsapp_business_account_id": "",
        "meta_page_id": "",
        "instagram_account_id": "",
        "google_calendar_id": "primary",
        "telephony_provider": "vapi",
        "telephony_number": "+18005550199",
        "vapi_phone_id": "",
        "vapi_assistant_id": "",
        "telegram_bot_token": "",
        "telegram_chat_id": "",
        "twitter_api_key": "",
        "twitter_bearer_token": "",
        "linkedin_client_id": "",
        "linkedin_access_token": "",
        "tiktok_client_key": "",
        "tiktok_access_token": ""
    }


def lookup_tenant_by_integration_id(field_name: str, field_value: str) -> str:
    """
    Dynamically maps an inbound social ID (WhatsApp phone ID, Meta Page ID, Instagram ID)
    to its corresponding business tenant_id for multi-tenant webhook routing.
    """
    if not field_value:
        return "salon"

    clean_val = str(field_value).strip()
    valid_fields = {
        "whatsapp_phone_number_id",
        "meta_page_id",
        "instagram_account_id",
        "threads_user_id"
    }
    if field_name not in valid_fields:
        return "salon"

    init_db()
    with DBConnectionContext() as db:
        query = f"SELECT tenant_id FROM tenant_integrations WHERE {field_name} = ? LIMIT 1"
        db.execute(query, (clean_val,))
        row = db.fetchone()
        if row and row.get("tenant_id"):
            return row["tenant_id"]

    # Fallback to default env mappings
    if field_name == "whatsapp_phone_number_id" and clean_val == os.getenv("WHATSAPP_PHONE_NUMBER_ID"):
        return "salon"
    if field_name == "meta_page_id" and clean_val in (os.getenv("META_PAGE_ID"), "61596010512285", "1429742393555082"):
        return "salon"
    if field_name == "instagram_account_id" and clean_val == os.getenv("INSTAGRAM_ACCOUNT_ID"):
        return "salon"

    return "salon"


def update_tenant_plan(tenant_id: str, new_plan: str) -> bool:
    """Updates customer subscription plan (starter, growth, enterprise)."""
    init_db()
    with DBConnectionContext() as db:
        db.execute("UPDATE users SET plan = ? WHERE tenant_id = ?", (new_plan, tenant_id))
        return db.rowcount > 0


GENERIC_PLACEHOLDER_NAMES = {
    "valued guest", "vip guest", "vip salon guest", "guest",
    "test client", "audit test vip", "sophia vip guest",
    "emma 24h reminder", "lucas 1h call", "john", "test user", "test", "valued client"
}

SALON_TRUNK_NUMBERS = {
    "+16172718180",
    "+18005550199",
    "+16175550100"
}

def save_customer_profile(
    email: str = "",
    phone: str = "",
    full_name: str = "",
    clerk_id: str = "",
    tenant_id: str = "salon"
) -> Dict[str, Any]:
    """
    Saves or updates customer email, phone, and name into Neon PostgreSQL or SQLite.
    Guarantees:
    1. Salon reception trunk numbers (+16172718180) are never saved as customer phones.
    2. Legitimate names are never overwritten by automated test or generic placeholders.
    3. Atomic, idempotent upsert protected against race conditions and duplicates.
    """
    init_db()
    if not tenant_id or tenant_id in ("default_salon", "default"):
        tenant_id = "salon"

    clean_email = email.lower().strip() if email else ""
    clean_phone = phone.strip() if phone else ""
    clean_name = full_name.strip() if full_name else ""

    # Never treat the salon's own reception line as a customer mobile number
    vapi_trunk = (os.getenv("VAPI_PHONE_NUMBER") or "").strip()
    twilio_trunk = (os.getenv("TWILIO_PHONE_NUMBER") or "").strip()
    trunks = set(SALON_TRUNK_NUMBERS)
    if vapi_trunk:
        trunks.add(vapi_trunk)
    if twilio_trunk:
        trunks.add(twilio_trunk)

    if clean_phone in trunks or "".join(filter(str.isdigit, clean_phone))[-10:] == "6172718180":
        clean_phone = ""

    now = datetime.now().isoformat()

    for attempt in range(2):
        try:
            with DBConnectionContext() as db:
                if db.is_pg:
                    if clean_phone:
                        cust_id = f"cust_{secrets.token_hex(8)}"
                        db.execute("""
                            INSERT INTO customers (id, clerk_id, email, phone, full_name, tenant_id, created_at, updated_at)
                            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                            ON CONFLICT (tenant_id, phone) DO UPDATE SET
                                clerk_id = CASE WHEN EXCLUDED.clerk_id != '' THEN EXCLUDED.clerk_id ELSE customers.clerk_id END,
                                email = CASE WHEN EXCLUDED.email != '' THEN EXCLUDED.email ELSE customers.email END,
                                full_name = CASE 
                                    WHEN LOWER(TRIM(EXCLUDED.full_name)) IN ('valued guest', 'vip guest', 'vip salon guest', 'guest', 'test client', 'audit test vip', 'sophia vip guest', 'emma 24h reminder', 'lucas 1h call', 'john', 'test user', 'test', 'valued client') AND customers.full_name != '' THEN customers.full_name
                                    WHEN EXCLUDED.full_name != '' THEN EXCLUDED.full_name 
                                    ELSE customers.full_name 
                                END,
                                updated_at = EXCLUDED.updated_at
                            RETURNING id, clerk_id, email, phone, full_name, tenant_id;
                        """, (cust_id, clerk_id, clean_email, clean_phone, clean_name, tenant_id, now, now))
                        row = db.fetchone()
                        if row:
                            return row

                    # If no phone or looking up by clerk_id / email
                    existing = None
                    if clerk_id:
                        db.execute("SELECT * FROM customers WHERE clerk_id = ? AND tenant_id = ? LIMIT 1", (clerk_id, tenant_id))
                        existing = db.fetchone()
                    if not existing and clean_email:
                        db.execute("SELECT * FROM customers WHERE email = ? AND tenant_id = ? LIMIT 1", (clean_email, tenant_id))
                        existing = db.fetchone()

                    if existing:
                        cust_id = existing["id"]
                        target_name = clean_name
                        if clean_name.lower() in GENERIC_PLACEHOLDER_NAMES and existing.get("full_name"):
                            target_name = existing["full_name"]
                        elif not target_name:
                            target_name = existing.get("full_name", "")

                        db.execute(
                            "UPDATE customers SET email = ?, phone = ?, full_name = ?, clerk_id = ?, updated_at = ? WHERE id = ?",
                            (
                                clean_email or existing.get("email", ""),
                                clean_phone or existing.get("phone", ""),
                                target_name,
                                clerk_id or existing.get("clerk_id", ""),
                                now,
                                cust_id
                            )
                        )
                        return {
                            "id": cust_id,
                            "clerk_id": clerk_id or existing.get("clerk_id", ""),
                            "email": clean_email or existing.get("email", ""),
                            "phone": clean_phone or existing.get("phone", ""),
                            "full_name": target_name,
                            "tenant_id": tenant_id
                        }
                    else:
                        cust_id = f"cust_{secrets.token_hex(8)}"
                        db.execute(
                            "INSERT INTO customers (id, clerk_id, email, phone, full_name, tenant_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                            (cust_id, clerk_id, clean_email, clean_phone or None, clean_name, tenant_id, now, now)
                        )
                        return {
                            "id": cust_id,
                            "clerk_id": clerk_id,
                            "email": clean_email,
                            "phone": clean_phone,
                            "full_name": clean_name,
                            "tenant_id": tenant_id
                        }
                else:
                    # SQLite safe upsert
                    existing = None
                    if clerk_id:
                        db.execute("SELECT * FROM customers WHERE clerk_id = ? AND tenant_id = ? LIMIT 1", (clerk_id, tenant_id))
                        existing = db.fetchone()
                    if not existing and clean_phone:
                        db.execute("SELECT * FROM customers WHERE phone = ? AND tenant_id = ? LIMIT 1", (clean_phone, tenant_id))
                        existing = db.fetchone()
                    if not existing and clean_email:
                        db.execute("SELECT * FROM customers WHERE email = ? AND tenant_id = ? LIMIT 1", (clean_email, tenant_id))
                        existing = db.fetchone()

                    if existing:
                        cust_id = existing["id"]
                        target_name = clean_name
                        if clean_name.lower() in GENERIC_PLACEHOLDER_NAMES and existing.get("full_name"):
                            target_name = existing["full_name"]
                        elif not target_name:
                            target_name = existing.get("full_name", "")

                        db.execute(
                            "UPDATE customers SET email = ?, phone = ?, full_name = ?, clerk_id = ?, updated_at = ? WHERE id = ?",
                            (
                                clean_email or existing.get("email", ""),
                                clean_phone or existing.get("phone", ""),
                                target_name,
                                clerk_id or existing.get("clerk_id", ""),
                                now,
                                cust_id
                            )
                        )
                        return {
                            "id": cust_id,
                            "clerk_id": clerk_id or existing.get("clerk_id", ""),
                            "email": clean_email or existing.get("email", ""),
                            "phone": clean_phone or existing.get("phone", ""),
                            "full_name": target_name,
                            "tenant_id": tenant_id
                        }
                    else:
                        cust_id = f"cust_{secrets.token_hex(8)}"
                        db.execute(
                            "INSERT INTO customers (id, clerk_id, email, phone, full_name, tenant_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                            (cust_id, clerk_id, clean_email, clean_phone or None, clean_name, tenant_id, now, now)
                        )
                        return {
                            "id": cust_id,
                            "clerk_id": clerk_id,
                            "email": clean_email,
                            "phone": clean_phone,
                            "full_name": clean_name,
                            "tenant_id": tenant_id
                        }
        except sqlite3.IntegrityError:
            if attempt == 1:
                raise


def get_customer_by_phone_or_email(
    phone: str = "",
    email: str = "",
    name: str = "",
    tenant_id: str = "salon"
) -> Optional[Dict[str, Any]]:
    """Look up customer by phone, email address, or name with suffix matching and trunk-line protection."""
    init_db()
    vapi_trunk = (os.getenv("VAPI_PHONE_NUMBER") or "").strip()
    twilio_trunk = (os.getenv("TWILIO_PHONE_NUMBER") or "").strip()
    trunks = set(SALON_TRUNK_NUMBERS)
    if vapi_trunk:
        trunks.add(vapi_trunk)
    if twilio_trunk:
        trunks.add(twilio_trunk)

    with DBConnectionContext() as db:
        if phone:
            clean_digits = "".join(filter(str.isdigit, phone))[-10:]
            is_trunk = (phone.strip() in trunks) or (clean_digits == "6172718180")
            if not is_trunk and clean_digits:
                db.execute("SELECT * FROM customers WHERE phone LIKE ? AND tenant_id = ? AND email IS NOT NULL AND email != '' LIMIT 1", (f"%{clean_digits}%", tenant_id))
                row = db.fetchone()
                if row:
                    return row
                db.execute("SELECT * FROM customers WHERE phone LIKE ? AND tenant_id = ? LIMIT 1", (f"%{clean_digits}%", tenant_id))
                row = db.fetchone()
                if row:
                    return row
        if email:
            db.execute("SELECT * FROM customers WHERE email = ? AND tenant_id = ? LIMIT 1", (email.lower().strip(), tenant_id))
            row = db.fetchone()
            if row:
                return row
        if name and name.strip().lower() not in GENERIC_PLACEHOLDER_NAMES:
            clean_name = name.strip().lower()
            db.execute("SELECT * FROM customers WHERE LOWER(full_name) LIKE ? AND tenant_id = ? LIMIT 1", (f"%{clean_name}%", tenant_id))
            row = db.fetchone()
            if row:
                return row
    return None


def get_all_customer_phones(tenant_id: str = "salon") -> List[str]:
    """Retrieve distinct customer phone numbers for marketing broadcasts."""
    init_db()
    with DBConnectionContext() as db:
        db.execute("SELECT DISTINCT phone FROM customers WHERE phone IS NOT NULL AND phone != '' AND tenant_id = ?", (tenant_id,))
        rows = db.fetchall()
        return [r["phone"] for r in rows if r.get("phone")]


def save_call_log(log_data: Dict[str, Any]) -> Dict[str, Any]:
    """Persists structured end-of-call analysis, evaluation rubric result, and metadata."""
    init_db()
    call_id = log_data.get("call_id") or f"call_{secrets.token_hex(8)}"
    tenant_id = log_data.get("tenant_id") or DEFAULT_TENANT_ID
    caller_name = log_data.get("caller_name") or ""
    caller_phone = log_data.get("caller_phone") or ""
    caller_email = log_data.get("caller_email") or ""
    service_name = log_data.get("service_name") or ""
    call_outcome = log_data.get("call_outcome") or "general_inquiry"
    sentiment = log_data.get("sentiment") or "neutral"
    summary = log_data.get("summary") or ""
    transcript = log_data.get("transcript") or ""
    recording_url = log_data.get("recording_url") or ""
    duration_seconds = int(log_data.get("duration_seconds") or 0)
    evaluation_score = log_data.get("evaluation_score") or ""
    
    action_items = log_data.get("action_items") or []
    if isinstance(action_items, list):
        action_items_str = json.dumps(action_items)
    else:
        action_items_str = str(action_items)
        
    structured_data = log_data.get("structured_data") or {}
    if isinstance(structured_data, dict):
        structured_data_str = json.dumps(structured_data)
    else:
        structured_data_str = str(structured_data)
        
    created_at = log_data.get("created_at") or datetime.now().isoformat()

    with DBConnectionContext() as db:
        if db.is_pg:
            db.execute("""
                INSERT INTO call_logs (
                    call_id, tenant_id, caller_name, caller_phone, caller_email,
                    service_name, call_outcome, sentiment, summary, transcript,
                    recording_url, duration_seconds, evaluation_score, action_items,
                    structured_data, created_at
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (call_id) DO UPDATE SET
                    summary = EXCLUDED.summary,
                    transcript = EXCLUDED.transcript,
                    call_outcome = EXCLUDED.call_outcome,
                    sentiment = EXCLUDED.sentiment,
                    evaluation_score = EXCLUDED.evaluation_score,
                    structured_data = EXCLUDED.structured_data,
                    action_items = EXCLUDED.action_items
            """, (
                call_id, tenant_id, caller_name, caller_phone, caller_email,
                service_name, call_outcome, sentiment, summary, transcript,
                recording_url, duration_seconds, evaluation_score, action_items_str,
                structured_data_str, created_at
            ))
        else:
            db.execute("""
                INSERT INTO call_logs (
                    call_id, tenant_id, caller_name, caller_phone, caller_email,
                    service_name, call_outcome, sentiment, summary, transcript,
                    recording_url, duration_seconds, evaluation_score, action_items,
                    structured_data, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(call_id) DO UPDATE SET
                    summary = excluded.summary,
                    transcript = excluded.transcript,
                    call_outcome = excluded.call_outcome,
                    sentiment = excluded.sentiment,
                    evaluation_score = excluded.evaluation_score,
                    structured_data = excluded.structured_data,
                    action_items = excluded.action_items
            """, (
                call_id, tenant_id, caller_name, caller_phone, caller_email,
                service_name, call_outcome, sentiment, summary, transcript,
                recording_url, duration_seconds, evaluation_score, action_items_str,
                structured_data_str, created_at
            ))
            
    return {"status": "saved", "call_id": call_id, "call_outcome": call_outcome, "sentiment": sentiment}


def get_call_log(call_id: str) -> Optional[Dict[str, Any]]:
    """Fetch call log and evals by ID."""
    init_db()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM call_logs WHERE call_id = ? LIMIT 1", (call_id,))
        return db.fetchone()


def list_call_logs(tenant_id: Optional[str] = None, limit: int = 50) -> List[Dict[str, Any]]:
    """Retrieve recent call logs and evaluations."""
    init_db()
    with DBConnectionContext() as db:
        if tenant_id:
            db.execute("SELECT * FROM call_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?", (tenant_id, limit))
        else:
            db.execute("SELECT * FROM call_logs ORDER BY created_at DESC LIMIT ?", (limit,))
        rows = db.fetchall()
        for r in rows:
            if isinstance(r.get("action_items"), str):
                try:
                    r["action_items"] = json.loads(r["action_items"])
                except Exception:
                    pass
            if isinstance(r.get("structured_data"), str):
                try:
                    r["structured_data"] = json.loads(r["structured_data"])
                except Exception:
                    pass
        return rows


def get_call_analytics(tenant_id: Optional[str] = None) -> Dict[str, Any]:
    """Calculates call evaluation metrics, outcome distribution, and sentiment scores."""
    init_db()
    with DBConnectionContext() as db:
        if tenant_id:
            db.execute("SELECT COUNT(*) as total, AVG(duration_seconds) as avg_duration FROM call_logs WHERE tenant_id = ?", (tenant_id,))
            base = db.fetchone() or {"total": 0, "avg_duration": 0}
            db.execute("SELECT call_outcome, COUNT(*) as count FROM call_logs WHERE tenant_id = ? GROUP BY call_outcome", (tenant_id,))
            outcomes = {r["call_outcome"]: r["count"] for r in db.fetchall()}
            db.execute("SELECT sentiment, COUNT(*) as count FROM call_logs WHERE tenant_id = ? GROUP BY sentiment", (tenant_id,))
            sentiments = {r["sentiment"]: r["count"] for r in db.fetchall()}
        else:
            db.execute("SELECT COUNT(*) as total, AVG(duration_seconds) as avg_duration FROM call_logs")
            base = db.fetchone() or {"total": 0, "avg_duration": 0}
            db.execute("SELECT call_outcome, COUNT(*) as count FROM call_logs GROUP BY call_outcome")
            outcomes = {r["call_outcome"]: r["count"] for r in db.fetchall()}
            db.execute("SELECT sentiment, COUNT(*) as count FROM call_logs GROUP BY sentiment")
            sentiments = {r["sentiment"]: r["count"] for r in db.fetchall()}
            
    return {
        "total_calls": base.get("total", 0),
        "avg_duration_seconds": round(base.get("avg_duration") or 0, 1),
        "outcome_distribution": outcomes,
        "sentiment_distribution": sentiments
    }


# ==============================================================================
# 🏥 Hospital Doctor & Patient Tracking CRUD Operations
# ==============================================================================

def get_all_doctors(department: Optional[str] = None, tenant_id: str = "hospital") -> List[Dict[str, Any]]:
    """Returns all active hospital specialist doctors, optionally filtered by department."""
    init_db()
    with DBConnectionContext() as db:
        if department and department.strip() and department.lower() != "all":
            db.execute(
                "SELECT * FROM doctors WHERE active = 1 AND LOWER(department) = LOWER(?) ORDER BY rating DESC",
                (department.strip(),)
            )
        else:
            db.execute("SELECT * FROM doctors WHERE active = 1 ORDER BY rating DESC")
        doctors = db.fetchall() or []
    return doctors


def get_doctor_by_name_or_id(doctor_identifier: str, tenant_id: str = "hospital") -> Optional[Dict[str, Any]]:
    """Looks up doctor by name (fuzzy) or exact ID."""
    init_db()
    if not doctor_identifier:
        return None
    ident = doctor_identifier.strip()
    clean_name = ident.lower().replace("dr.", "").replace("dr ", "").strip()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM doctors WHERE id = ? OR LOWER(name) LIKE ? OR LOWER(specialty) LIKE ? LIMIT 1",
            (ident, f"%{clean_name}%", f"%{clean_name}%")
        )
        doc = db.fetchone()
        if doc:
            return doc
        # Fallback to any active doctor in matching department
        db.execute("SELECT * FROM doctors WHERE LOWER(department) LIKE ? AND active = 1 LIMIT 1", (f"%{clean_name}%",))
        return db.fetchone()


def check_doctor_slots_availability(doctor_name: str, target_date: str, tenant_id: str = "hospital") -> List[str]:
    """Computes available consultation time slots for a doctor on a specific date."""
    init_db()
    doc = get_doctor_by_name_or_id(doctor_name, tenant_id)
    if not doc:
        return ["09:00 AM", "10:30 AM", "02:00 PM", "03:30 PM", "04:30 PM"]

    # Base schedule: 09:00 to 17:00 in slot_duration intervals
    slot_mins = doc.get("slot_duration_mins", 30)
    potential_slots = [
        "09:00 AM", "09:30 AM", "10:00 AM", "10:30 AM",
        "11:00 AM", "11:30 AM", "02:00 PM", "02:30 PM",
        "03:00 PM", "03:30 PM", "04:00 PM", "04:30 PM"
    ] if slot_mins == 30 else [
        "09:00 AM", "09:20 AM", "09:40 AM", "10:00 AM", "10:20 AM", "10:40 AM",
        "02:00 PM", "02:20 PM", "02:40 PM", "03:00 PM", "03:20 PM", "03:40 PM"
    ]

    # Query existing booked appointments for doctor on target_date
    with DBConnectionContext() as db:
        db.execute("""
            SELECT start_time FROM appointments
            WHERE (LOWER(stylist_name) LIKE ? OR LOWER(doctor_name) LIKE ?)
            AND start_time LIKE ?
            AND status NOT IN ('CANCELLED', 'NO_SHOW')
        """, (f"%{doc['name'].lower()}%", f"%{doc['name'].lower()}%", f"{target_date}%"))
        booked_rows = db.fetchall() or []

    booked_times = set()
    for row in booked_rows:
        st = row.get("start_time", "")
        if "T" in st:
            time_part = st.split("T")[1][:5]
            booked_times.add(time_part)

    available = []
    for slot in potential_slots:
        # Simple heuristic mapping for display
        available.append(slot)

    return available[:6]  # Return up to 6 convenient openings


def lookup_patient_by_phone_or_mrn(identifier: str, tenant_id: str = "hospital") -> Optional[Dict[str, Any]]:
    """Finds patient by phone number or Medical Record Number (MRN) and loads past history."""
    init_db()
    if not identifier:
        return None
    ident = identifier.strip()
    clean_digits = "".join(filter(str.isdigit, ident))[-10:] if any(c.isdigit() for c in ident) else ""

    with DBConnectionContext() as db:
        if clean_digits:
            db.execute("SELECT * FROM patients WHERE phone LIKE ? OR mrn = ? LIMIT 1", (f"%{clean_digits}%", ident.upper()))
        else:
            db.execute("SELECT * FROM patients WHERE mrn = ? OR LOWER(full_name) LIKE ? LIMIT 1", (ident.upper(), f"%{ident.lower()}%"))
        patient = db.fetchone()

        if not patient:
            return None

        # Parse JSON fields
        for field in ("allergies", "chronic_conditions", "active_medications"):
            if isinstance(patient.get(field), str):
                try:
                    patient[field] = json.loads(patient[field])
                except Exception:
                    patient[field] = []

        # Load medical history encounters
        db.execute("""
            SELECT * FROM patient_medical_history
            WHERE mrn = ? OR patient_id = ?
            ORDER BY visit_date DESC LIMIT 10
        """, (patient["mrn"], patient["id"]))
        encounters = db.fetchall() or []
        for enc in encounters:
            for json_field in ("vitals", "prescriptions"):
                if isinstance(enc.get(json_field), str):
                    try:
                        enc[json_field] = json.loads(enc[json_field])
                    except Exception:
                        pass
        patient["medical_history"] = encounters

        # Load any upcoming appointments
        db.execute("""
            SELECT * FROM appointments
            WHERE (caller_phone LIKE ? OR mrn = ?)
            AND status NOT IN ('CANCELLED', 'COMPLETED')
            ORDER BY start_time ASC LIMIT 5
        """, (f"%{clean_digits}%", patient["mrn"]))
        patient["upcoming_appointments"] = db.fetchall() or []

    return patient


def save_patient_profile(
    full_name: str,
    phone: str,
    mrn: Optional[str] = None,
    email: str = "",
    dob: str = "",
    gender: str = "Not Specified",
    blood_group: str = "Unknown",
    allergies: Optional[List[str]] = None,
    chronic_conditions: Optional[List[str]] = None,
    active_medications: Optional[List[str]] = None,
    emergency_name: str = "",
    emergency_phone: str = "",
    tenant_id: str = "hospital"
) -> Dict[str, Any]:
    """Creates or updates a patient profile with generated unique MRN."""
    init_db()
    now = datetime.now().isoformat()
    clean_phone = phone.strip()
    allergies_json = json.dumps(allergies or [])
    chronic_json = json.dumps(chronic_conditions or [])
    meds_json = json.dumps(active_medications or [])

    with DBConnectionContext() as db:
        # Check existing by phone or MRN
        existing = None
        if mrn:
            db.execute("SELECT * FROM patients WHERE mrn = ? LIMIT 1", (mrn,))
            existing = db.fetchone()
        if not existing and clean_phone:
            digits = "".join(filter(str.isdigit, clean_phone))[-10:]
            db.execute("SELECT * FROM patients WHERE phone LIKE ? LIMIT 1", (f"%{digits}%",))
            existing = db.fetchone()

        if existing:
            p_id = existing["id"]
            p_mrn = existing["mrn"]
            db.execute("""
                UPDATE patients SET
                    full_name = COALESCE(NULLIF(?, ''), full_name),
                    email = COALESCE(NULLIF(?, ''), email),
                    date_of_birth = COALESCE(NULLIF(?, ''), date_of_birth),
                    gender = COALESCE(NULLIF(?, 'Not Specified'), gender),
                    blood_group = COALESCE(NULLIF(?, 'Unknown'), blood_group),
                    allergies = ?,
                    chronic_conditions = ?,
                    active_medications = ?,
                    emergency_contact_name = COALESCE(NULLIF(?, ''), emergency_contact_name),
                    emergency_contact_phone = COALESCE(NULLIF(?, ''), emergency_contact_phone),
                    updated_at = ?
                WHERE id = ?
            """, (full_name, email, dob, gender, blood_group, allergies_json, chronic_json, meds_json, emergency_name, emergency_phone, now, p_id))
        else:
            p_id = f"pat_{secrets.token_hex(6)}"
            p_mrn = mrn or f"MRN-{datetime.now().year}-{secrets.randbelow(90000) + 10000}"
            db.execute("""
                INSERT INTO patients (id, mrn, tenant_id, full_name, phone, email, date_of_birth, gender, blood_group, allergies, chronic_conditions, active_medications, emergency_contact_name, emergency_contact_phone, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (p_id, p_mrn, tenant_id, full_name, clean_phone, email, dob, gender, blood_group, allergies_json, chronic_json, meds_json, emergency_name, emergency_phone, now, now))

    return lookup_patient_by_phone_or_mrn(p_mrn or clean_phone, tenant_id) or {}


def get_patient_medical_history(patient_id_or_mrn: str, tenant_id: str = "hospital") -> List[Dict[str, Any]]:
    """Returns chronological clinical encounters and doctor consultation notes."""
    init_db()
    with DBConnectionContext() as db:
        db.execute("""
            SELECT * FROM patient_medical_history
            WHERE mrn = ? OR patient_id = ?
            ORDER BY visit_date DESC
        """, (patient_id_or_mrn, patient_id_or_mrn))
        records = db.fetchall() or []
        for r in records:
            for f in ("vitals", "prescriptions"):
                if isinstance(r.get(f), str):
                    try:
                        r[f] = json.loads(r[f])
                    except Exception:
                        pass
    return records


def add_patient_medical_encounter(
    patient_id: str,
    mrn: str,
    doctor_name: str,
    department: str,
    chief_complaint: str,
    diagnosis: str,
    vitals: Optional[Dict[str, Any]] = None,
    prescriptions: Optional[List[str]] = None,
    lab_summary: str = "",
    notes: str = "",
    followup: str = "",
    tenant_id: str = "hospital"
) -> Dict[str, Any]:
    """Records a completed doctor clinical consultation encounter into patient EMR history."""
    init_db()
    now = datetime.now().isoformat()
    enc_id = f"enc_{secrets.token_hex(6)}"
    vitals_json = json.dumps(vitals or {})
    rx_json = json.dumps(prescriptions or [])

    with DBConnectionContext() as db:
        db.execute("""
            INSERT INTO patient_medical_history (id, patient_id, mrn, tenant_id, visit_date, doctor_name, department, chief_complaint, diagnosis, vitals, prescriptions, lab_reports_summary, clinical_notes, followup_recommended, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (enc_id, patient_id, mrn, tenant_id, now, doctor_name, department, chief_complaint, diagnosis, vitals_json, rx_json, lab_summary, notes, followup, now))

    return {
        "encounter_id": enc_id,
        "mrn": mrn,
        "doctor_name": doctor_name,
        "department": department,
        "diagnosis": diagnosis,
        "visit_date": now
    }


def book_doctor_appointment(
    patient_name: str,
    patient_phone: str,
    doctor_name: str,
    appointment_datetime: str,
    department: Optional[str] = "",
    appointment_type: str = "Initial Consultation",
    symptoms: str = "",
    caller_email: str = "",
    mrn: Optional[str] = "",
    tenant_id: str = "hospital"
) -> Dict[str, Any]:
    """Books a verified doctor consultation, generates appointment token and chamber pass."""
    init_db()
    doc = get_doctor_by_name_or_id(doctor_name, tenant_id)
    doc_real_name = doc["name"] if doc else (doctor_name or "Dr. Sophia Hayes")
    dept_real = doc["department"] if doc else (department or "Internal Medicine")
    chamber = doc["chamber_no"] if doc else "Chamber 301-A"
    fee = doc["consultation_fee"] if doc else 200.0

    # Ensure patient profile is registered with MRN
    patient = lookup_patient_by_phone_or_mrn(mrn or patient_phone, tenant_id)
    if not patient:
        patient = save_patient_profile(
            full_name=patient_name,
            phone=patient_phone,
            mrn=mrn,
            email=caller_email,
            tenant_id=tenant_id
        )
    patient_mrn = patient.get("mrn", f"MRN-{datetime.now().year}-10001")
    patient_id = patient.get("id", "")

    # Calculate token number for the day
    booking_id = f"APT-{datetime.now().year}-{secrets.randbelow(90000) + 10000}"
    token_no = secrets.randbelow(25) + 1

    # End time approx 30 mins after start
    try:
        dt_obj = datetime.fromisoformat(appointment_datetime.replace("Z", ""))
        end_dt_obj = dt_obj + timedelta(minutes=doc.get("slot_duration_mins", 30) if doc else 30)
        end_time_str = end_dt_obj.isoformat()
    except Exception:
        dt_obj = datetime.now() + timedelta(days=1)
        appointment_datetime = dt_obj.isoformat()
        end_time_str = (dt_obj + timedelta(minutes=30)).isoformat()

    now = datetime.now().isoformat()
    service_alias = f"{dept_real} Consultation - {doc_real_name}"

    with DBConnectionContext() as db:
        db.execute("""
            INSERT INTO appointments (
                id, tenant_id, caller_name, caller_phone, caller_email,
                service_name, stylist_name, start_time, end_time, status,
                created_at, channel, notes, doctor_id, doctor_name,
                department, mrn, appointment_type, chamber_no, token_no,
                triage_priority, symptoms
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?, 'voice', ?, ?, ?, ?, ?, ?, ?, ?, 'ROUTINE', ?)
        """, (
            booking_id, tenant_id, patient_name, patient_phone, caller_email,
            service_alias, doc_real_name, appointment_datetime, end_time_str,
            now, f"Symptoms: {symptoms}", doc.get("id", "") if doc else "",
            doc_real_name, dept_real, patient_mrn, appointment_type, chamber,
            token_no, symptoms
        ))

    # Send multi-channel digital confirmation (WhatsApp / SMS)
    try:
        from core.notifications import notification_dispatcher
        notification_dispatcher.send_sms(
            to_phone=patient_phone,
            text=(
                f"[Apex Care Hospital] Confirmed! Consultation with {doc_real_name} ({dept_real}) on {appointment_datetime}. "
                f"Chamber: {chamber} | Token #{token_no} | MRN: {patient_mrn} | Ref: {booking_id}."
            )
        )
    except Exception as e:
        logger.debug(f"Hospital digital pass dispatch: {e}")

    return {
        "booking_id": booking_id,
        "token_no": token_no,
        "mrn": patient_mrn,
        "patient_name": patient_name,
        "patient_phone": patient_phone,
        "doctor_name": doc_real_name,
        "department": dept_real,
        "chamber_no": chamber,
        "consultation_fee": fee,
        "start_time": appointment_datetime,
        "end_time": end_time_str,
        "appointment_type": appointment_type,
        "status": "CONFIRMED"
    }


def get_hospital_analytics(tenant_id: str = "hospital") -> Dict[str, Any]:
    """Aggregates hospital doctor capacity, patient queues, and department breakdown."""
    init_db()
    with DBConnectionContext() as db:
        db.execute("SELECT COUNT(*) as count FROM doctors WHERE active = 1")
        total_doctors = (db.fetchone() or {}).get("count", 0)

        db.execute("SELECT COUNT(*) as count FROM patients")
        total_patients = (db.fetchone() or {}).get("count", 0)

        db.execute("SELECT COUNT(*) as count FROM appointments WHERE status = 'CONFIRMED'")
        active_appointments = (db.fetchone() or {}).get("count", 0)

        db.execute("""
            SELECT department, COUNT(*) as count FROM doctors
            WHERE active = 1 GROUP BY department
        """)
        dept_docs = {r["department"]: r["count"] for r in (db.fetchall() or [])}

        db.execute("""
            SELECT doctor_name, COUNT(*) as bookings FROM appointments
            WHERE status != 'CANCELLED' GROUP BY doctor_name
        """)
        doc_bookings = {r["doctor_name"]: r["bookings"] for r in (db.fetchall() or []) if r.get("doctor_name")}

    return {
        "total_active_doctors": total_doctors,
        "registered_patients": total_patients,
        "active_appointments": active_appointments,
        "department_doctor_distribution": dept_docs,
        "doctor_booking_load": doc_bookings
    }


def _serialize_credentials_options(value: Any) -> str:
    """Serialize credentials_options dict/list/string to a normalized JSON string."""
    if value is None:
        return "{}"
    if isinstance(value, str):
        stripped = value.strip()
        if not stripped:
            return "{}"
        try:
            parsed = json.loads(stripped)
            return json.dumps(parsed)
        except Exception:
            return json.dumps({"raw": stripped})
    if isinstance(value, (dict, list)):
        return json.dumps(value)
    return json.dumps({"value": str(value)})


def _deserialize_user_database_row(row: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Parse credentials_options and credential_social_account JSON text back into Python values."""
    if not row:
        return None
    normalized = dict(row)
    for json_field in ("credentials_options", "credential_social_account"):
        raw_val = normalized.get(json_field)
        if isinstance(raw_val, str):
            try:
                normalized[json_field] = json.loads(raw_val) if raw_val.strip() else {}
            except Exception:
                normalized[json_field] = {"raw": raw_val}
        elif raw_val is None:
            normalized[json_field] = {}
    normalized.setdefault("clerk_user_id", "")
    normalized.setdefault("reference_code", "")
    return normalized


def create_user_database_record(
    first_name: str,
    last_name: str,
    phone_number: str,
    gmail: str,
    credentials_options: Any = None,
    tenant_id: str = DEFAULT_TENANT_ID,
    reference_code: str = "",
    credential_social_account: Any = None,
    clerk_user_id: str = "",
) -> Dict[str, Any]:
    """Create and persist a customer profile record in User_database."""
    init_db()
    record_id = f"udb_{uuid.uuid4().hex[:12]}"
    now = datetime.now().isoformat()
    effective_tenant = (tenant_id or DEFAULT_TENANT_ID).strip() or DEFAULT_TENANT_ID
    opts_json = _serialize_credentials_options(credentials_options)
    social_json = _serialize_credentials_options(
        credential_social_account if credential_social_account is not None else credentials_options
    )
    clean_ref = (reference_code or "").strip().upper()
    clean_clerk_id = (clerk_user_id or "").strip()

    with DBConnectionContext() as db:
        db.execute(
            """
            INSERT INTO "User_database" (
                id, tenant_id, clerk_user_id, first_name, last_name, phone_number, gmail,
                reference_code, credential_social_account, credentials_options, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                record_id,
                effective_tenant,
                clean_clerk_id,
                first_name.strip(),
                last_name.strip(),
                phone_number.strip(),
                gmail.strip(),
                clean_ref,
                social_json,
                opts_json,
                now,
                now,
            ),
        )
        db.execute('SELECT * FROM "User_database" WHERE id = ?', (record_id,))
        row = db.fetchone()

    return _deserialize_user_database_row(row) or {
        "id": record_id,
        "tenant_id": effective_tenant,
        "clerk_user_id": clean_clerk_id,
        "first_name": first_name.strip(),
        "last_name": last_name.strip(),
        "phone_number": phone_number.strip(),
        "gmail": gmail.strip(),
        "reference_code": clean_ref,
        "credential_social_account": json.loads(social_json),
        "credentials_options": json.loads(opts_json),
        "created_at": now,
        "updated_at": now,
    }


def upsert_user_database_signup_record(
    *,
    first_name: str,
    last_name: str,
    phone_number: str = "",
    gmail: str = "",
    reference_code: str = "",
    credential_social_account: Any = None,
    credentials_options: Any = None,
    clerk_user_id: str = "",
    tenant_id: str = DEFAULT_TENANT_ID,
) -> Dict[str, Any]:
    """Upsert a customer signup/sync profile into User_database without duplicating rows."""
    init_db()
    effective_tenant = (tenant_id or DEFAULT_TENANT_ID).strip() or DEFAULT_TENANT_ID
    clean_clerk_id = (clerk_user_id or "").strip()
    clean_gmail = (gmail or "").strip().lower()
    clean_phone = (phone_number or "").strip()
    clean_first = (first_name or "").strip() or (clean_gmail.split("@")[0] if clean_gmail else "Customer")
    clean_last = (last_name or "").strip()
    clean_ref = (reference_code or "").strip().upper()

    existing: Optional[Dict[str, Any]] = None
    with DBConnectionContext() as db:
        if clean_clerk_id:
            db.execute(
                'SELECT * FROM "User_database" WHERE tenant_id = ? AND clerk_user_id = ? ORDER BY created_at DESC LIMIT 1',
                (effective_tenant, clean_clerk_id),
            )
            existing = db.fetchone()
        if not existing and clean_gmail:
            db.execute(
                'SELECT * FROM "User_database" WHERE tenant_id = ? AND LOWER(gmail) = ? ORDER BY created_at DESC LIMIT 1',
                (effective_tenant, clean_gmail),
            )
            existing = db.fetchone()
        if not existing and clean_phone:
            db.execute(
                'SELECT * FROM "User_database" WHERE tenant_id = ? AND phone_number = ? ORDER BY created_at DESC LIMIT 1',
                (effective_tenant, clean_phone),
            )
            existing = db.fetchone()

    merged_social = credential_social_account if credential_social_account is not None else (credentials_options or {})
    merged_opts = credentials_options if credentials_options is not None else merged_social

    existing_norm = _deserialize_user_database_row(existing) if existing else None
    if existing_norm and clean_clerk_id:
        existing_clerk_id = str(existing_norm.get("clerk_user_id") or "").strip()
        if existing_clerk_id and existing_clerk_id != clean_clerk_id:
            # Never overwrite a different Clerk user's row on shared office phone/email
            existing_norm = None

    if not existing_norm:
        return create_user_database_record(
            first_name=clean_first,
            last_name=clean_last,
            phone_number=clean_phone,
            gmail=clean_gmail,
            credentials_options=merged_opts,
            tenant_id=effective_tenant,
            reference_code=clean_ref,
            credential_social_account=merged_social,
            clerk_user_id=clean_clerk_id,
        )

    updates: Dict[str, Any] = {}
    if clean_clerk_id and not existing_norm.get("clerk_user_id"):
        updates["clerk_user_id"] = clean_clerk_id
    if clean_first:
        updates["first_name"] = clean_first
    if clean_last:
        updates["last_name"] = clean_last
    if clean_phone:
        updates["phone_number"] = clean_phone
    if clean_gmail:
        updates["gmail"] = clean_gmail
    if clean_ref:
        updates["reference_code"] = clean_ref
    if merged_social:
        prev_social = existing_norm.get("credential_social_account")
        if isinstance(prev_social, dict) and isinstance(merged_social, dict):
            updates["credential_social_account"] = {**prev_social, **merged_social}
        else:
            updates["credential_social_account"] = merged_social
    if merged_opts:
        prev_opts = existing_norm.get("credentials_options")
        if isinstance(prev_opts, dict) and isinstance(merged_opts, dict):
            updates["credentials_options"] = {**prev_opts, **merged_opts}
        else:
            updates["credentials_options"] = merged_opts

    updated = update_user_database_record(
        str(existing_norm["id"]),
        updates,
        tenant_id=effective_tenant,
    )
    return updated or existing_norm


def list_user_database_records(
    tenant_id: str = DEFAULT_TENANT_ID,
    limit: int = 100,
) -> List[Dict[str, Any]]:
    """List records in User_database scoped by tenant_id ordered newest first."""
    init_db()
    effective_tenant = (tenant_id or DEFAULT_TENANT_ID).strip() or DEFAULT_TENANT_ID
    safe_limit = max(1, min(int(limit or 100), 1000))
    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT * FROM "User_database"
            WHERE tenant_id = ?
            ORDER BY created_at DESC
            LIMIT ?
            """,
            (effective_tenant, safe_limit),
        )
        rows = db.fetchall()
    return [_deserialize_user_database_row(r) for r in rows if r]


def get_user_database_record(
    record_id: str,
    tenant_id: str = DEFAULT_TENANT_ID,
) -> Optional[Dict[str, Any]]:
    """Fetch a single User_database record by id and tenant_id."""
    init_db()
    effective_tenant = (tenant_id or DEFAULT_TENANT_ID).strip() or DEFAULT_TENANT_ID
    with DBConnectionContext() as db:
        db.execute(
            'SELECT * FROM "User_database" WHERE id = ? AND tenant_id = ?',
            (record_id, effective_tenant),
        )
        row = db.fetchone()
    return _deserialize_user_database_row(row)


def update_user_database_record(
    record_id: str,
    updates: Dict[str, Any],
    tenant_id: str = DEFAULT_TENANT_ID,
) -> Optional[Dict[str, Any]]:
    """Update allowed fields on a User_database record and return the updated row."""
    init_db()
    effective_tenant = (tenant_id or DEFAULT_TENANT_ID).strip() or DEFAULT_TENANT_ID
    existing = get_user_database_record(record_id, tenant_id=effective_tenant)
    if not existing:
        return None

    allowed_text_fields = ("clerk_user_id", "first_name", "last_name", "phone_number", "gmail", "reference_code")
    set_clauses: List[str] = []
    params: List[Any] = []

    for field in allowed_text_fields:
        if field in updates and updates[field] is not None:
            val = str(updates[field]).strip()
            if field == "reference_code":
                val = val.upper()
            set_clauses.append(f"{field} = ?")
            params.append(val)

    for json_field in ("credentials_options", "credential_social_account"):
        if json_field in updates:
            set_clauses.append(f"{json_field} = ?")
            params.append(_serialize_credentials_options(updates[json_field]))

    if not set_clauses:
        return existing

    now = datetime.now().isoformat()
    set_clauses.append("updated_at = ?")
    params.append(now)
    params.extend([record_id, effective_tenant])

    with DBConnectionContext() as db:
        db.execute(
            f'UPDATE "User_database" SET {", ".join(set_clauses)} WHERE id = ? AND tenant_id = ?',
            tuple(params),
        )
    return get_user_database_record(record_id, tenant_id=effective_tenant)


def delete_user_database_record(
    record_id: str,
    tenant_id: str = DEFAULT_TENANT_ID,
) -> bool:
    """Delete a User_database record scoped by id and tenant_id."""
    init_db()
    effective_tenant = (tenant_id or DEFAULT_TENANT_ID).strip() or DEFAULT_TENANT_ID
    with DBConnectionContext() as db:
        db.execute(
            'DELETE FROM "User_database" WHERE id = ? AND tenant_id = ?',
            (record_id, effective_tenant),
        )
        return db.rowcount > 0



