"""
FastAPI Router for Tenant Agent Brain, Knowledge Ingestion, Source Sync & Shared Memory.
Allows any business tenant to upload PDFs, sync Call Logs / Marketing / Social Messages,
manage persistent agent memory & skills, and train Voice + Claude / Codex / Antigravity agents.
"""

from __future__ import annotations

import io
import json
import logging
import os
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, File, Form, Header, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field
from pypdf import PdfReader

from backend.database import DBConnectionContext, init_db
from backend.routers.auth import resolve_authenticated_workspace_tenant
from core.engine.qdrant_rag import qdrant_engine
from core.neon_storage import (
    ensure_user_folder,
    generate_presigned_get_url,
    is_neon_s3_configured,
    sanitize_clerk_user_id,
    upload_user_bytes,
)
from core.shared_memory import (
    clear_shared_memory_cache,
    delete_shared_memory,
    list_shared_memory,
    normalize_tenant_id,
    query_shared_memory,
    upsert_shared_memory,
)

logger = logging.getLogger("KnowledgeRouter")
router = APIRouter(prefix="/api/knowledge", tags=["Agent Brain & Knowledge RAG"])


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _resolve_brain_tenant(
    explicit_tenant_id: Optional[str] = None,
    authorization: Optional[str] = None,
    x_workspace_id: Optional[str] = None,
    x_tenant_id: Optional[str] = None,
    query_tenant_id: Optional[str] = None,
) -> str:
    return normalize_tenant_id(
        resolve_authenticated_workspace_tenant(
            authorization=authorization,
            x_workspace_id=x_workspace_id,
            x_tenant_id=x_tenant_id,
            query_tenant_id=query_tenant_id,
            explicit_tenant_id=explicit_tenant_id,
            default_tenant="salon",
        )
    )


def _record_brain_source(
    tenant_id: str,
    source_type: str,
    title: str,
    content_summary: str,
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    init_db()
    clean_tenant = normalize_tenant_id(tenant_id)
    source_id = f"src_{uuid.uuid4().hex[:16]}"
    now = _now_iso()
    meta_json = json.dumps(metadata or {})
    summary_trimmed = (content_summary or "").strip()[:1000]
    clean_title = (title or source_type).strip()[:240]

    with DBConnectionContext() as db:
        db.execute(
            """
            INSERT INTO agent_brain_sources (
                id, tenant_id, source_type, title, content_summary, metadata_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (source_id, clean_tenant, source_type, clean_title, summary_trimmed, meta_json, now),
        )
    return {
        "id": source_id,
        "tenant_id": clean_tenant,
        "source_type": source_type,
        "title": clean_title,
        "content_summary": summary_trimmed,
        "metadata": metadata or {},
        "created_at": now,
    }


class IngestChunkRequest(BaseModel):
    tenant_id: Optional[str] = None
    text: str
    category: Optional[str] = "general"
    title: Optional[str] = "Manual Ingestion"
    metadata: Optional[Dict[str, Any]] = Field(default_factory=dict)


class KnowledgeQueryRequest(BaseModel):
    tenant_id: Optional[str] = None
    query: str
    top_k: Optional[int] = 3


class SyncSourcesRequest(BaseModel):
    tenant_id: Optional[str] = None
    source_types: Optional[List[str]] = None
    sources: Optional[List[str]] = None


class MemoryUpsertRequest(BaseModel):
    tenant_id: Optional[str] = None
    memory_id: Optional[str] = None
    scope: Optional[str] = "skill"
    category: Optional[str] = None
    entity_key: Optional[str] = ""
    title: Optional[str] = None
    content: Optional[str] = None
    text: Optional[str] = None
    skill: Optional[str] = None
    updated_by_agent: Optional[str] = "owner_brain"


class TrainAgentsRequest(BaseModel):
    tenant_id: Optional[str] = None
    targets: Optional[List[str]] = None
    custom_instructions: Optional[str] = None


@router.post("/ingest")
def ingest_tenant_document(
    payload: IngestChunkRequest,
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """
    Ingests text into the specified tenant's isolated vector partition and records provenance.
    """
    if not payload.text.strip():
        raise HTTPException(status_code=400, detail="Text payload cannot be empty")

    resolved_tenant = _resolve_brain_tenant(
        explicit_tenant_id=payload.tenant_id,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
    )
    meta = dict(payload.metadata or {})
    meta["title"] = payload.title

    result = qdrant_engine.ingest_document(
        tenant_id=resolved_tenant,
        text=payload.text.strip(),
        category=payload.category or "general",
        metadata=meta,
    )
    source = _record_brain_source(
        tenant_id=resolved_tenant,
        source_type="manual_document",
        title=payload.title or "Manual Knowledge Entry",
        content_summary=payload.text.strip()[:500],
        metadata={"category": payload.category or "general", "chunk_id": result.get("chunk_id")},
    )

    return {
        "status": "success",
        "message": f"Successfully indexed knowledge chunk into workspace Agent Brain ('{resolved_tenant}')",
        "details": result,
        "source": source,
    }


@router.post("/query")
def query_tenant_knowledge(
    payload: KnowledgeQueryRequest,
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """Performs semantic vector + shared memory search against a single tenant's partition."""
    resolved_tenant = _resolve_brain_tenant(
        explicit_tenant_id=payload.tenant_id,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
    )
    res = qdrant_engine.retrieve(
        tenant_id=resolved_tenant,
        query=payload.query,
        top_k=payload.top_k or 3,
    )
    shared = query_shared_memory(
        tenant_id=resolved_tenant,
        query=payload.query,
        limit=payload.top_k or 3,
    )
    res["shared_memory_entries"] = shared.get("entries", [])
    return res


@router.get("/stats")
def get_tenant_knowledge_stats(
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """Returns indexed knowledge chunks, sources, and shared memory stats for a tenant."""
    clean_tenant = _resolve_brain_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    ).lower()
    local_chunks = qdrant_engine._local_points.get(clean_tenant, [])

    sources_count = 0
    memories_count = 0
    try:
        init_db()
        with DBConnectionContext() as db:
            db.execute("SELECT COUNT(*) AS cnt FROM agent_brain_sources WHERE tenant_id = ?", (clean_tenant,))
            r1 = db.fetchone()
            sources_count = int((r1 or {}).get("cnt", 0))
            db.execute("SELECT COUNT(*) AS cnt FROM tenant_shared_memory WHERE tenant_id = ?", (clean_tenant,))
            r2 = db.fetchone()
            memories_count = int((r2 or {}).get("cnt", 0))
    except Exception:
        pass

    return {
        "tenant_id": clean_tenant,
        "indexed_chunks_count": len(local_chunks),
        "sources_count": sources_count,
        "shared_memories_count": memories_count,
        "knowledge_connected": True,
        "semantic_cache_entries": len(
            [k for k in qdrant_engine._semantic_cache if k.startswith(f"{clean_tenant}::")]
        ),
    }


MAX_PDF_SIZE_BYTES = 5 * 1024 * 1024  # 5 MB strict maximum


def _sanitize_pdf_filename(raw_name: str) -> str:
    base = os.path.basename((raw_name or "").strip())
    if not base.lower().endswith(".pdf"):
        base = f"{base or 'document'}.pdf"
    stem = base[:-4]
    clean_stem = re.sub(r"[^A-Za-z0-9._-]+", "_", stem).strip("._-") or "document"
    return f"{clean_stem[:96]}.pdf"


def _resolve_pdf_storage_user_id(explicit_user_id: Optional[str], fallback_tenant: str) -> str:
    raw = (explicit_user_id or "").strip()
    if raw:
        try:
            return sanitize_clerk_user_id(raw)
        except ValueError:
            pass
    cleaned_tenant = re.sub(r"[^A-Za-z0-9_-]+", "_", (fallback_tenant or "workspace").strip())[:128]
    return sanitize_clerk_user_id(cleaned_tenant or "workspace")


@router.post("/upload-pdf")
async def upload_business_pdf_document(
    file: UploadFile = File(...),
    tenant_id: Optional[str] = Form(default=None),
    category: str = Form("business_handbook"),
    clerk_user_id: Optional[str] = Form(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
    x_clerk_user_id: Optional[str] = Header(default=None, alias="X-Clerk-User-Id"),
):
    """
    Validates (<= 5 MB), uploads directly to Neon S3 `uploads/<user_id>/pdf/`,
    extracts text content, and indexes it into the tenant's isolated Agent Brain.
    """
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported.")

    contents = await file.read()
    if not contents:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(contents) > MAX_PDF_SIZE_BYTES:
        size_mb = len(contents) / (1024 * 1024)
        raise HTTPException(
            status_code=413,
            detail=f"PDF exceeds the 5 MB limit ({size_mb:.2f} MB uploaded).",
        )
    if not contents.lstrip().startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="File is not a valid PDF document.")

    resolved_tenant = _resolve_brain_tenant(
        explicit_tenant_id=tenant_id,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
    )
    storage_user_id = _resolve_pdf_storage_user_id(clerk_user_id or x_clerk_user_id, resolved_tenant)
    safe_filename = _sanitize_pdf_filename(file.filename or "document.pdf")
    relative_s3_key = f"pdf/{safe_filename}"

    storage_info: Dict[str, Any] = {
        "uploaded": False,
        "bucket": "uploads",
        "key": f"{storage_user_id}/{relative_s3_key}",
        "path": f"uploads/{storage_user_id}/{relative_s3_key}",
        "size_bytes": len(contents),
        "user_id": storage_user_id,
        "download_url": "",
    }
    if is_neon_s3_configured():
        try:
            ensure_user_folder(storage_user_id, tenant_id=resolved_tenant)
            s3_res = upload_user_bytes(
                storage_user_id,
                relative_s3_key,
                contents,
                content_type="application/pdf",
            )
            download_url = generate_presigned_get_url(
                storage_user_id,
                relative_s3_key,
                expires_in=3600,
            )
            storage_info.update(
                {
                    "uploaded": True,
                    "bucket": s3_res["bucket"],
                    "key": s3_res["key"],
                    "path": f"{s3_res['bucket']}/{s3_res['key']}",
                    "size_bytes": s3_res["size"],
                    "download_url": download_url,
                }
            )
        except Exception as s3_exc:
            logger.error(f"Neon S3 PDF upload failed for {storage_user_id}/{relative_s3_key}: {s3_exc}")
            raise HTTPException(
                status_code=502,
                detail=f"Failed saving PDF to Neon S3 ({storage_info['path']}): {str(s3_exc)[:160]}",
            )

    try:
        reader = PdfReader(io.BytesIO(contents))
        extracted_pages = []
        for idx, page in enumerate(reader.pages):
            text = (page.extract_text() or "").strip()
            if text:
                extracted_pages.append(f"[Page {idx + 1}]\n{text}")

        total_pages = len(reader.pages)
        full_text = "\n\n".join(extracted_pages)
        if not full_text:
            full_text = (
                f"Uploaded PDF '{safe_filename}' ({total_pages} pages, "
                f"{max(1, round(len(contents) / 1024))} KB) in category '{category}' "
                f"stored at {storage_info['path']}."
            )

        result = qdrant_engine.ingest_document(
            tenant_id=resolved_tenant.lower(),
            text=full_text,
            category=category,
            metadata={
                "filename": safe_filename,
                "total_pages": total_pages,
                "size_bytes": len(contents),
                "s3_bucket": storage_info["bucket"],
                "s3_key": storage_info["key"],
                "s3_path": storage_info["path"],
                "source": "agent_brain_pdf_upload",
            },
        )
        source_record = _record_brain_source(
            tenant_id=resolved_tenant,
            source_type="pdf",
            title=safe_filename,
            content_summary=full_text[:600],
            metadata={
                "filename": safe_filename,
                "total_pages": total_pages,
                "size_bytes": len(contents),
                "category": category,
                "s3_bucket": storage_info["bucket"],
                "s3_key": storage_info["key"],
                "s3_path": storage_info["path"],
                "storage_user_id": storage_user_id,
                "chunk_id": result.get("chunk_id"),
            },
        )
        upsert_shared_memory(
            tenant_id=resolved_tenant,
            scope="knowledge",
            entity_key=f"pdf:{safe_filename}",
            content=(
                f"Uploaded PDF '{safe_filename}' ({total_pages} pages, {category}) "
                f"stored at {storage_info['path']}: {full_text[:400]}"
            ),
            updated_by_agent="agent_brain_pdf",
            dedupe_by_entity=True,
        )
        return {
            "status": "success",
            "message": (
                f"Uploaded {safe_filename} ({total_pages} pages, {max(1, round(len(contents) / 1024))} KB) "
                f"to {storage_info['path']} and indexed into Agent Brain."
            ),
            "storage": storage_info,
            "pages": total_pages,
            "category": category,
            "details": result,
            "source": source_record,
            "snippet": full_text[:300] + ("..." if len(full_text) > 300 else ""),
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error parsing PDF: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to process PDF: {str(e)}")


@router.get("/sources")
def list_agent_brain_sources(
    tenant_id: Optional[str] = Query(default=None),
    source_type: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """List ingested PDFs, synced call logs, marketing data, and social inbox sources in Agent Brain."""
    resolved_tenant = _resolve_brain_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    init_db()
    params: List[Any] = [resolved_tenant]
    where = "tenant_id = ?"
    if source_type:
        where += " AND source_type = ?"
        params.append(source_type.strip())
    params.append(limit)

    with DBConnectionContext() as db:
        db.execute(
            f"""
            SELECT id, tenant_id, source_type, title, content_summary, metadata_json, created_at
            FROM agent_brain_sources
            WHERE {where}
            ORDER BY created_at DESC
            LIMIT ?
            """,
            tuple(params),
        )
        raw_rows = db.fetchall()

    sources = []
    by_type: Dict[str, int] = {}
    for row in raw_rows:
        st = row.get("source_type") or "general"
        by_type[st] = by_type.get(st, 0) + 1
        try:
            meta = json.loads(row.get("metadata_json") or "{}")
        except Exception:
            meta = {}
        sources.append(
            {
                "id": row["id"],
                "tenant_id": row["tenant_id"],
                "source_type": st,
                "title": row.get("title", ""),
                "content_summary": row.get("content_summary", ""),
                "metadata": meta,
                "created_at": row.get("created_at", ""),
            }
        )

    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "sources": sources,
        "count": len(sources),
        "by_type": by_type,
    }


@router.post("/sync-sources")
def sync_workspace_sources_into_brain(
    payload: Optional[SyncSourcesRequest] = Body(default=None),
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """
    Syncs Call Logs, Marketing campaigns, and Social Inbox messages into the tenant's Agent Brain
    and real-time shared memory so Voice + Claude/Codex/Antigravity agents recall live operations.
    """
    resolved_tenant = _resolve_brain_tenant(
        explicit_tenant_id=payload.tenant_id if payload else None,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    requested_types = (payload.source_types or payload.sources if payload else None) or [
        "call_logs",
        "marketing",
        "social_messages",
    ]
    normalized_types = {t.strip().lower() for t in requested_types if t and t.strip()}

    init_db()
    breakdown: Dict[str, int] = {}
    sources_created: List[Dict[str, Any]] = []

    with DBConnectionContext() as db:
        # 1. Call Logs & Appointment Outcomes
        if "call_logs" in normalized_types or "calls" in normalized_types:
            calls_rows: List[Dict[str, Any]] = []
            appts_rows: List[Dict[str, Any]] = []
            try:
                db.execute(
                    """
                    SELECT caller_name, caller_phone, summary, transcript, sentiment, call_outcome, created_at
                    FROM call_logs
                    WHERE tenant_id = ?
                    ORDER BY created_at DESC
                    LIMIT 25
                    """,
                    (resolved_tenant,),
                )
                calls_rows = db.fetchall()
            except Exception:
                calls_rows = []

            try:
                db.execute(
                    """
                    SELECT caller_name, service_name, stylist_name, start_time, status
                    FROM appointments
                    WHERE tenant_id = ?
                    ORDER BY start_time DESC
                    LIMIT 25
                    """,
                    (resolved_tenant,),
                )
                appts_rows = db.fetchall()
            except Exception:
                appts_rows = []

            call_lines = []
            for c in calls_rows[:15]:
                summary = (c.get("summary") or c.get("transcript") or "Voice interaction").strip()[:160]
                outcome = c.get("call_outcome") or "handled"
                sentiment = c.get("sentiment") or "neutral"
                call_lines.append(f"Call ({outcome}, {sentiment}): {summary}")
            for a in appts_rows[:10]:
                call_lines.append(
                    f"Booking: {a.get('caller_name', 'Client')} booked {a.get('service_name', 'Service')} "
                    f"({a.get('status', 'CONFIRMED')}) at {a.get('start_time', '')}"
                )

            count_calls = len(calls_rows) + len(appts_rows)
            breakdown["call_logs"] = count_calls
            call_digest = (
                "\n".join(call_lines)
                if call_lines
                else "Call & booking channel connected and ready for real-time voice learning."
            )
            qdrant_engine.ingest_document(
                tenant_id=resolved_tenant.lower(),
                text=call_digest,
                category="synced_call_logs",
                metadata={"source_type": "call_logs", "records": count_calls},
            )
            sources_created.append(
                _record_brain_source(
                    tenant_id=resolved_tenant,
                    source_type="call_logs",
                    title=f"Call Logs & Booking Outcomes ({count_calls} records)",
                    content_summary=call_digest[:600],
                    metadata={"records_synced": count_calls, "calls": len(calls_rows), "bookings": len(appts_rows)},
                )
            )
            upsert_shared_memory(
                tenant_id=resolved_tenant,
                scope="knowledge",
                entity_key="sync:call_logs",
                content=f"Synced Call & Booking Insights ({count_calls} records): {call_digest[:450]}",
                updated_by_agent="agent_brain_sync",
                dedupe_by_entity=True,
            )

        # 2. Marketing Campaigns & Scheduled Social Posts
        if "marketing" in normalized_types:
            posts_rows: List[Dict[str, Any]] = []
            email_rows: List[Dict[str, Any]] = []
            try:
                db.execute(
                    """
                    SELECT platform, content, campaign_name, status, scheduled_for
                    FROM workspace_scheduled_posts
                    WHERE tenant_id = ?
                    ORDER BY created_at DESC
                    LIMIT 20
                    """,
                    (resolved_tenant,),
                )
                posts_rows = db.fetchall()
            except Exception:
                posts_rows = []

            try:
                db.execute(
                    """
                    SELECT campaign_name, target_segment, subject_line, offer_summary
                    FROM workspace_cold_email_campaigns
                    WHERE tenant_id = ?
                    ORDER BY created_at DESC
                    LIMIT 10
                    """,
                    (resolved_tenant,),
                )
                email_rows = db.fetchall()
            except Exception:
                email_rows = []

            mkt_lines = []
            for p in posts_rows[:12]:
                mkt_lines.append(
                    f"[{p.get('platform', 'social')}] {p.get('campaign_name') or 'Campaign'}: "
                    f"{str(p.get('content', ''))[:140]}"
                )
            for em in email_rows[:8]:
                mkt_lines.append(
                    f"[Email Campaign] {em.get('campaign_name', '')} ({em.get('target_segment', '')}): "
                    f"{em.get('subject_line', '')} - {em.get('offer_summary', '')}"
                )

            count_mkt = len(posts_rows) + len(email_rows)
            breakdown["marketing"] = count_mkt
            mkt_digest = (
                "\n".join(mkt_lines)
                if mkt_lines
                else "Marketing hub synced; active promotions and brand messaging linked to Agent Brain."
            )
            qdrant_engine.ingest_document(
                tenant_id=resolved_tenant.lower(),
                text=mkt_digest,
                category="synced_marketing",
                metadata={"source_type": "marketing", "records": count_mkt},
            )
            sources_created.append(
                _record_brain_source(
                    tenant_id=resolved_tenant,
                    source_type="marketing",
                    title=f"Marketing Campaigns & Promotions ({count_mkt} items)",
                    content_summary=mkt_digest[:600],
                    metadata={"records_synced": count_mkt},
                )
            )
            upsert_shared_memory(
                tenant_id=resolved_tenant,
                scope="knowledge",
                entity_key="sync:marketing",
                content=f"Synced Marketing Promotions ({count_mkt} items): {mkt_digest[:450]}",
                updated_by_agent="agent_brain_sync",
                dedupe_by_entity=True,
            )

        # 3. Unified Social Inbox Messages
        if "social_messages" in normalized_types or "social" in normalized_types:
            msg_rows: List[Dict[str, Any]] = []
            try:
                db.execute(
                    """
                    SELECT channel, direction, sender_name, body, created_at
                    FROM workspace_inbox_messages
                    WHERE tenant_id = ?
                    ORDER BY created_at DESC
                    LIMIT 25
                    """,
                    (resolved_tenant,),
                )
                msg_rows = db.fetchall()
            except Exception:
                msg_rows = []

            social_lines = [
                f"[{m.get('channel', 'social')}] {m.get('sender_name') or m.get('direction', 'msg')}: "
                f"{str(m.get('body', ''))[:140]}"
                for m in msg_rows[:15]
            ]
            count_social = len(msg_rows)
            breakdown["social_messages"] = count_social
            social_digest = (
                "\n".join(social_lines)
                if social_lines
                else "Omnichannel social inbox connected to shared memory for unified customer context."
            )
            qdrant_engine.ingest_document(
                tenant_id=resolved_tenant.lower(),
                text=social_digest,
                category="synced_social_messages",
                metadata={"source_type": "social_messages", "records": count_social},
            )
            sources_created.append(
                _record_brain_source(
                    tenant_id=resolved_tenant,
                    source_type="social_messages",
                    title=f"Omnichannel Social Inbox ({count_social} messages)",
                    content_summary=social_digest[:600],
                    metadata={"records_synced": count_social},
                )
            )
            upsert_shared_memory(
                tenant_id=resolved_tenant,
                scope="knowledge",
                entity_key="sync:social_messages",
                content=f"Synced Social Conversations ({count_social} messages): {social_digest[:450]}",
                updated_by_agent="agent_brain_sync",
                dedupe_by_entity=True,
            )

    total_synced = sum(breakdown.values())
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "synced_count": total_synced,
        "breakdown": breakdown,
        "sources_created": sources_created,
        "synced_sources": sources_created,
        "message": "Workspace Call Logs, Marketing, and Social Inbox data synchronized into Agent Brain.",
    }


@router.get("/memory")
def get_agent_brain_memories(
    tenant_id: Optional[str] = Query(default=None),
    scope: Optional[str] = Query(default=None),
    entity_key: Optional[str] = Query(default=None),
    query: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """List or search persistent Agent Brain memories & trained skills for the active tenant."""
    resolved_tenant = _resolve_brain_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    if query and query.strip():
        res = query_shared_memory(
            tenant_id=resolved_tenant,
            query=query.strip(),
            scope=scope,
            entity_key=entity_key,
            limit=limit,
        )
        entries = res.get("entries", [])
        return {
            "status": "success",
            "tenant_id": resolved_tenant,
            "memories": entries,
            "entries": entries,
            "count": len(entries),
            "latency_ms": res.get("latency_ms", 0.0),
        }

    entries = list_shared_memory(
        tenant_id=resolved_tenant,
        scope=scope,
        entity_key=entity_key,
        limit=limit,
    )
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "memories": entries,
        "entries": entries,
        "count": len(entries),
    }


@router.post("/memory")
def upsert_agent_brain_memory(
    payload: MemoryUpsertRequest,
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """Create or update a persistent Agent Brain memory, business policy, or skill."""
    resolved_tenant = _resolve_brain_tenant(
        explicit_tenant_id=payload.tenant_id,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
    )
    raw_body = (payload.content or payload.text or payload.skill or "").strip()
    if not raw_body:
        raise HTTPException(status_code=400, detail="Memory content cannot be empty")

    if payload.title and payload.title.strip() and not raw_body.startswith(payload.title.strip()):
        final_content = f"{payload.title.strip()}: {raw_body}"
    else:
        final_content = raw_body

    resolved_scope = (payload.scope or payload.category or "skill").strip() or "skill"
    resolved_entity = (payload.entity_key or payload.title or "").strip()

    record = upsert_shared_memory(
        tenant_id=resolved_tenant,
        content=final_content,
        scope=resolved_scope,
        entity_key=resolved_entity,
        updated_by_agent=payload.updated_by_agent or "owner_brain",
        memory_id=payload.memory_id,
    )
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "memory": record,
        "entry": record,
        "message": "Persistent Agent Brain memory saved and live across all connected agents.",
    }


@router.delete("/memory/{memory_id}")
def remove_agent_brain_memory(
    memory_id: str,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """Delete a persistent Agent Brain memory record strictly scoped to the owning tenant."""
    resolved_tenant = _resolve_brain_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    deleted = delete_shared_memory(tenant_id=resolved_tenant, memory_id=memory_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Memory entry not found")
    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "deleted_id": memory_id,
    }


@router.post("/train-agents")
def train_voice_and_connected_ai_agents(
    payload: Optional[TrainAgentsRequest] = Body(default=None),
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    """
    Compiles all uploaded PDFs, synced operational sources, and persistent skills into
    one synchronized memory partition across Voice Agents, Claude, Codex, Antigravity,
    and the owner's Jarvis Personal Agent.
    """
    resolved_tenant = _resolve_brain_tenant(
        explicit_tenant_id=payload.tenant_id if payload else None,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
    )
    init_db()

    with DBConnectionContext() as db:
        db.execute(
            "SELECT id, source_type, title, content_summary FROM agent_brain_sources WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50",
            (resolved_tenant,),
        )
        sources = db.fetchall()

        db.execute(
            "SELECT id, scope, entity_key, content FROM tenant_shared_memory WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 100",
            (resolved_tenant,),
        )
        memories = db.fetchall()

        db.execute(
            "SELECT provider, account_email, status FROM tenant_ai_connections WHERE tenant_id = ? AND memory_sync_enabled = 1",
            (resolved_tenant,),
        )
        ai_connections = db.fetchall()

        db.execute(
            "SELECT id, squad_name, agent_count FROM workspace_voice_squads WHERE tenant_id = ?",
            (resolved_tenant,),
        )
        voice_squads = db.fetchall()

    if payload and payload.custom_instructions and payload.custom_instructions.strip():
        upsert_shared_memory(
            tenant_id=resolved_tenant,
            scope="agent_skill",
            entity_key="custom_training_directive",
            content=payload.custom_instructions.strip(),
            updated_by_agent="agent_brain_trainer",
            dedupe_by_entity=True,
        )
        memories = list_shared_memory(tenant_id=resolved_tenant, limit=100)

    # Ensure every source & skill is indexed in the in-memory vector RAG partition
    indexed_count = 0
    for src in sources:
        summary = (src.get("content_summary") or "").strip()
        if summary:
            qdrant_engine.ingest_document(
                tenant_id=resolved_tenant.lower(),
                text=f"[{src.get('source_type', 'source')}] {src.get('title', '')}: {summary}",
                category=f"brain_source:{src.get('source_type', 'general')}",
            )
            indexed_count += 1

    for mem in memories:
        content = (mem.get("content") or "").strip()
        if content and mem.get("scope") in (
            "skill",
            "agent_skill",
            "business_policy",
            "general",
            "business_skill",
            "pricing_policy",
            "customer_recall",
            "voice_persona",
        ):
            qdrant_engine.ingest_document(
                tenant_id=resolved_tenant.lower(),
                text=content,
                category=f"brain_skill:{mem.get('scope')}",
            )
            indexed_count += 1

    connected_agents = [
        {"provider": c["provider"], "account_email": c["account_email"], "status": c["status"]}
        for c in ai_connections
    ]
    targets = (
        payload.targets
        if payload and payload.targets
        else ["voice_agents", "claude", "codex", "antigravity", "personal_agent"]
    )
    trained_at = _now_iso()
    clear_shared_memory_cache(resolved_tenant)

    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "trained_at": trained_at,
        "sources_indexed": len(sources),
        "memories_synced": len(memories),
        "vector_chunks_refreshed": indexed_count,
        "voice_squads_updated": len(voice_squads),
        "connected_ai_agents_synced": connected_agents,
        "targets": targets,
        "message": (
            f"Synchronized {len(sources)} knowledge sources and {len(memories)} shared memory entries "
            f"across Voice Agents and connected workspace AI agents."
        ),
    }
