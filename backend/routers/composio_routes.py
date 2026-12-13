"""FastAPI routes for tenant-scoped Composio v3.1 app connections & tool execution."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from backend.routers.workspace_suite import WorkspaceTenant
from core.composio_service import (
    DEFAULT_TOOLKITS,
    composio_user_id_for_tenant,
    create_connect_link,
    disconnect_connected_account,
    execute_session_tool,
    is_composio_configured,
    list_session_toolkits,
    search_available_toolkits,
    search_session_tools,
)

router = APIRouter(prefix="/api/composio", tags=["Composio Integrations"])


class ComposioConnectPayload(BaseModel):
    toolkit: str = Field(min_length=1, max_length=64)
    callback_url: str = Field(default="", max_length=500)
    alias: str = Field(default="", max_length=64)


class ComposioSearchPayload(BaseModel):
    use_case: str = Field(min_length=2, max_length=1024)


class ComposioExecutePayload(BaseModel):
    tool_slug: str = Field(min_length=2, max_length=128)
    arguments: Dict[str, Any] = Field(default_factory=dict)


@router.get("/toolkits")
def search_composio_toolkits_route(
    tenant: WorkspaceTenant,
    q: str = Query(default=""),
    limit: int = Query(default=24, ge=1, le=50),
):
    if not is_composio_configured():
        return {"status": "unconfigured", "configured": False, "tenant_id": tenant, "toolkits": []}
    try:
        items = search_available_toolkits(query=q, limit=limit)
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"status": "success", "configured": True, "tenant_id": tenant, "toolkits": items}


@router.get("/status")
def get_composio_status(
    tenant: WorkspaceTenant,
    toolkits: Optional[str] = Query(default=None),
):
    requested: Optional[List[str]] = (
        [t.strip().lower() for t in toolkits.split(",") if t.strip()]
        if toolkits
        else list(DEFAULT_TOOLKITS)
    )
    configured = is_composio_configured()
    composio_uid = composio_user_id_for_tenant(tenant)

    if not configured:
        return {
            "status": "unconfigured",
            "configured": False,
            "tenant_id": tenant,
            "composio_user_id": composio_uid,
            "session_id": "",
            "toolkits": [
                {"slug": slug, "name": slug, "is_connected": False, "status": "UNCONFIGURED"}
                for slug in (requested or [])
            ],
            "message": "Set COMPOSIO_API_KEY in backend environment to enable in-app Composio OAuth & execution.",
        }

    try:
        res = list_session_toolkits(tenant, requested)
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Composio session error: {exc}") from exc

    return {
        "status": "success",
        "configured": True,
        "tenant_id": tenant,
        **res,
    }


@router.post("/connect")
def connect_composio_toolkit(payload: ComposioConnectPayload, tenant: WorkspaceTenant):
    if not is_composio_configured():
        raise HTTPException(status_code=503, detail="COMPOSIO_API_KEY is not configured.")
    try:
        res = create_connect_link(
            tenant_id=tenant,
            toolkit=payload.toolkit,
            callback_url=payload.callback_url,
            alias=payload.alias,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"status": "success", **res}


@router.delete("/accounts/{connected_account_id}")
def disconnect_composio_account(connected_account_id: str, tenant: WorkspaceTenant):
    if not is_composio_configured():
        raise HTTPException(status_code=503, detail="COMPOSIO_API_KEY is not configured.")
    try:
        res = disconnect_connected_account(tenant_id=tenant, connected_account_id=connected_account_id)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return res


@router.post("/search")
def search_composio_tools_route(payload: ComposioSearchPayload, tenant: WorkspaceTenant):
    if not is_composio_configured():
        raise HTTPException(status_code=503, detail="COMPOSIO_API_KEY is not configured.")
    try:
        res = search_session_tools(tenant_id=tenant, use_case=payload.use_case)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"status": "success", **res}


@router.delete("/accounts/{connected_account_id}")
def disconnect_composio_account(connected_account_id: str, tenant: WorkspaceTenant):
    if not is_composio_configured():
        raise HTTPException(status_code=503, detail="COMPOSIO_API_KEY is not configured.")
    try:
        res = disconnect_connected_account(tenant_id=tenant, connected_account_id=connected_account_id)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return res


@router.post("/execute")
def execute_composio_tool_route(payload: ComposioExecutePayload, tenant: WorkspaceTenant):
    if not is_composio_configured():
        raise HTTPException(status_code=503, detail="COMPOSIO_API_KEY is not configured.")
    try:
        res = execute_session_tool(
            tenant_id=tenant,
            tool_slug=payload.tool_slug,
            arguments=payload.arguments,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"status": "success", **res}


@router.delete("/accounts/{connected_account_id}")
def disconnect_composio_account(connected_account_id: str, tenant: WorkspaceTenant):
    if not is_composio_configured():
        raise HTTPException(status_code=503, detail="COMPOSIO_API_KEY is not configured.")
    try:
        res = disconnect_connected_account(tenant_id=tenant, connected_account_id=connected_account_id)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return res
