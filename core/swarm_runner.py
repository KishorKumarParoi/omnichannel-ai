"""Autonomous multi-agent swarm runner (Planner -> Parallel Workers -> Verifier Gate)."""

from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
import time
from typing import Any, Callable, Dict, List


@dataclass(frozen=True)
class SwarmTask:
    """A scoped worker task with explicit ownership paths."""

    name: str
    owned_paths: List[str]
    handler: Callable[[str], Any]


@dataclass(frozen=True)
class SwarmVerdict:
    """Structured verifier decision over joined worker outputs."""

    accepted: bool
    score: int
    findings: List[str] = field(default_factory=list)


@dataclass(frozen=True)
class SwarmRunResult:
    """Complete execution trace for a multi-agent swarm run."""

    goal: str
    worker_outputs: Dict[str, Any]
    verdict: SwarmVerdict
    duration_ms: float


class AutonomousSwarmRunner:
    """Executes scoped worker tasks in parallel, joins outputs, and gates on a verifier."""

    def __init__(self, max_workers: int = 4) -> None:
        self.max_workers = max_workers

    def run(
        self,
        goal: str,
        tasks: List[SwarmTask],
        verifier: Callable[[str, Dict[str, Any]], SwarmVerdict],
    ) -> SwarmRunResult:
        """Fan out tasks in parallel, join results, and run the verifier gate."""
        started = time.perf_counter()
        worker_outputs: Dict[str, Any] = {}

        if tasks:
            pool_size = min(self.max_workers, len(tasks))
            with ThreadPoolExecutor(max_workers=pool_size) as executor:
                future_to_name = {executor.submit(task.handler, goal): task.name for task in tasks}
                for future in as_completed(future_to_name):
                    name = future_to_name[future]
                    worker_outputs[name] = future.result()

        verdict = verifier(goal, worker_outputs)
        duration_ms = round((time.perf_counter() - started) * 1000.0, 2)
        return SwarmRunResult(
            goal=goal,
            worker_outputs=worker_outputs,
            verdict=verdict,
            duration_ms=duration_ms,
        )
