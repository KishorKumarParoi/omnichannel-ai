#!/usr/bin/env python3
"""Synchronize the primary Neon PostgreSQL database into the backup replica.

Environment variables:
    PRIMARY_DATABASE_URL (or DATABASE_URL / NEON_DATABASE_URL)
    BACKUP_DATABASE_URL  (or NEON_BACKUP_DATABASE_URL)
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from core.db_backup_sync import sync_primary_to_backup


def main() -> int:
    primary_url = (
        os.getenv("PRIMARY_DATABASE_URL")
        or os.getenv("DATABASE_URL")
        or os.getenv("NEON_DATABASE_URL")
        or ""
    ).strip()
    backup_url = (
        os.getenv("BACKUP_DATABASE_URL")
        or os.getenv("NEON_BACKUP_DATABASE_URL")
        or ""
    ).strip()

    prefer_pg_dump = os.getenv("PREFER_PG_DUMP", "1").strip().lower() not in ("0", "false", "no")

    try:
        summary = sync_primary_to_backup(
            primary_url=primary_url,
            backup_url=backup_url,
            prefer_pg_dump=prefer_pg_dump,
        )
        # Emit concise output without printing raw secrets
        compact_summary = {
            "status": summary["status"],
            "method": summary["method"],
            "primary": summary["primary"],
            "backup": summary["backup"],
            "tables_synced": summary["tables_synced"],
            "total_rows_synced": summary["total_rows_synced"],
            "duration_ms": summary["duration_ms"],
            "synced_at": summary["synced_at"],
        }
        print(json.dumps(compact_summary, indent=2))
        return 0
    except Exception as exc:
        print(json.dumps({"status": "error", "error": str(exc)}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
