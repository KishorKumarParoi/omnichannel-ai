"""Run the account-assistant routing fixture with offline provider stubs."""

import asyncio
import csv
import json
from pathlib import Path
from unittest.mock import patch

from core import account_assistant as assistant

FIXTURE = Path(__file__).parent / "fixtures" / "jev_account_questions.csv"


async def stub_classify(_key, state):
    if len(state["areas"]) > 1:
        return "complex"
    return "uncertain"


async def stub_workflow(_key, _model, _state):
    return "Synthetic workflow response."


def load_cases():
    with FIXTURE.open(encoding="utf-8", newline="") as file:
        return list(csv.DictReader(file))


async def evaluate(mode):
    cases = load_cases()
    results = []
    with (
        patch.dict("os.environ", {"TYPESAFE_API_KEY": "stub-jev", "OPENAI_API_KEY": "stub-openai"}, clear=True),
        patch.object(assistant, "budget", assistant.CallBudget()),
        patch.object(assistant.typesafe_jev, "classify", stub_classify),
        patch.object(assistant, "generate_workflow", stub_workflow),
    ):
        for case in cases:
            # Each row represents an independent synthetic account.
            result = await assistant.answer_account_question(case["question"], case["id"], mode)
            results.append(result)
    misses = [
        {"id": case["id"], "expected": case["expected_route"], "actual": result["route"]}
        for case, result in zip(cases, results, strict=True)
        if result["route"] != case["expected_route"]
    ]
    return {
        "mode": mode,
        "cases": len(cases),
        "route_accuracy": (len(cases) - len(misses)) / len(cases),
        "jev_attempts": sum(result["jev_attempted"] for result in results),
        "escalation_rate": sum(result["escalated"] for result in results) / len(cases),
        "route_misses": misses,
    }


if __name__ == "__main__":
    reports = [asyncio.run(evaluate(mode)) for mode in ("low", "high")]
    print(json.dumps(reports, indent=2))
    raise SystemExit(any(report["route_misses"] for report in reports))
