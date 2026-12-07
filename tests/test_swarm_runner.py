import time

from core.swarm_runner import AutonomousSwarmRunner, SwarmTask, SwarmVerdict


def test_autonomous_swarm_runner_executes_parallel_workers_and_verifies():
    """Workers execute concurrently, join into a dict, and pass through the verifier gate."""
    runner = AutonomousSwarmRunner(max_workers=3)

    def make_worker(label: str):
        def _run(goal: str):
            time.sleep(0.02)
            return {"worker": label, "goal": goal, "status": "done"}
        return _run

    tasks = [
        SwarmTask(name="voice", owned_paths=["backend/routers/voice.py"], handler=make_worker("voice")),
        SwarmTask(name="whatsapp", owned_paths=["backend/routers/messaging.py"], handler=make_worker("whatsapp")),
        SwarmTask(name="tests", owned_paths=["tests/"], handler=make_worker("tests")),
    ]

    def verifier(_goal: str, outputs: dict) -> SwarmVerdict:
        all_done = all(v.get("status") == "done" for v in outputs.values())
        return SwarmVerdict(accepted=all_done and len(outputs) == 3, score=100 if all_done else 0)

    result = runner.run("Verify omnivoice.chat voice + WhatsApp sync", tasks, verifier)
    assert result.verdict.accepted is True
    assert result.verdict.score == 100
    assert set(result.worker_outputs.keys()) == {"voice", "whatsapp", "tests"}
    assert result.duration_ms >= 0


def test_autonomous_swarm_runner_verifier_can_reject_incomplete_work():
    """Verifier gate returns accepted=False when a worker output fails validation."""
    runner = AutonomousSwarmRunner()
    tasks = [
        SwarmTask(name="api", owned_paths=["backend/"], handler=lambda _g: {"tests_passed": False}),
    ]

    def verifier(_goal: str, outputs: dict) -> SwarmVerdict:
        if not outputs["api"]["tests_passed"]:
            return SwarmVerdict(accepted=False, score=40, findings=["api tests failed"])
        return SwarmVerdict(accepted=True, score=100)

    result = runner.run("Check API health", tasks, verifier)
    assert result.verdict.accepted is False
    assert result.verdict.score == 40
    assert result.verdict.findings == ["api tests failed"]
