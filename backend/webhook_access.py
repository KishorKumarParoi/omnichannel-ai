"""Internal ingress authentication for the split deployment."""

import hmac
import os

from fastapi import Request
from fastapi.responses import JSONResponse


def split_ingress_enabled() -> bool:
    return os.getenv("OMNI_REQUIRE_INGRESS") == "1"


async def verify_ingress(request: Request, call_next):
    path = request.scope["path"].rstrip("/")
    protected = (
        path.startswith(("/webhook/", "/api/webhook/"))
        or path in ("/api/vapi-tools", "/vapi-end-of-call")
        or (path.startswith("/api/messaging/") and path.endswith("/webhook"))
    )
    if protected and split_ingress_enabled():
        expected = os.getenv("OMNI_INGRESS_KEY", "").encode()
        supplied = request.headers.get("x-omni-ingress", "").encode()
        if not expected or not hmac.compare_digest(expected, supplied):
            return JSONResponse({"detail": "Authenticated ingress required"}, status_code=401)
    return await call_next(request)
