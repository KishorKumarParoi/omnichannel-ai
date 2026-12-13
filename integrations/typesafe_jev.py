"""Bounded HTTP client for the official TypeSafe System One API."""

import asyncio
import json

import httpx

SYSTEM_ONE_URL = "https://api.typesafe.ai/v1/systemone"
MODEL = "jev-latest"
TIMEOUT_SECONDS = 2.0
MAX_RESPONSE_BYTES = 8192
MIN_CONFIDENCE = 0.65
MIN_PROBABILITY = 0.70

ROUTE_CRITERIA = {
    "guidance": "One straightforward product navigation or information question.",
    "complex": "Product workflow, comparison, or diagnosis spanning multiple steps or areas.",
    "clarify": "The product area, goal, or requested change is unclear.",
}


def trusted_route(payload: dict) -> str | None:
    """Treat missing, malformed, and low-confidence choices as abstentions."""
    try:
        answer = payload["answers"]["route"]
        route = answer["choice"]
        confidence = answer["confidence"]
        probability = answer["probabilities"][route]
        if (
            answer["type"] == "choice"
            and route in ROUTE_CRITERIA
            and type(confidence) in (float, int)
            and type(probability) in (float, int)
            and 0 <= confidence <= 1
            and 0 <= probability <= 1
        ):
            if confidence >= MIN_CONFIDENCE and probability >= MIN_PROBABILITY:
                return route
            return "uncertain"
    except (KeyError, TypeError):
        pass
    return None


async def classify(api_key: str, state: dict) -> str | None:
    request = {
        "model": MODEL,
        "state": state,
        "questions": {
            "route": {
                "type": "choice",
                "instructions": "Classify this product help request from the supplied signals.",
                "criteria": ROUTE_CRITERIA,
            },
        },
    }
    try:
        async with asyncio.timeout(TIMEOUT_SECONDS):
            async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS, trust_env=False) as client:
                async with client.stream(
                    "POST",
                    SYSTEM_ONE_URL,
                    headers={"Authorization": f"Bearer {api_key}", "Accept-Encoding": "identity"},
                    json=request,
                ) as response:
                    response.raise_for_status()
                    content = bytearray()
                    async for chunk in response.aiter_raw():
                        if len(content) + len(chunk) > MAX_RESPONSE_BYTES:
                            return None
                        content.extend(chunk)
            return trusted_route(json.loads(content))
    except (httpx.HTTPError, TimeoutError, ValueError):
        return None
