"""Focused tests for state transitions and persisted run records."""

from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from .engine import Orchestrator, OrchestratorError
from .graph import TRANSITIONS, next_node
from .models import RunState, RunStore, utc_now


class GraphTests(unittest.TestCase):
    def test_qa_retry_loop_is_bounded_by_transition_outcomes(self) -> None:
        self.assertEqual(next_node("qa", "retry"), "dev")
        self.assertEqual(next_node("qa", "exhausted"), "escalate")
        self.assertEqual(next_node("qa", "pass"), "deploy_dev")

    def test_release_requires_human_gate(self) -> None:
        self.assertEqual(next_node("deploy_dev", "pass"), "human_gate")
        self.assertEqual(next_node("human_gate", "pending"), "awaiting_human")
        self.assertEqual(next_node("human_gate", "approved"), "prod")
        self.assertNotIn("main", {value for edges in TRANSITIONS.values() for value in edges.values()})

    def test_invalid_edge_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            next_node("qa", "prod")


class StateStoreTests(unittest.TestCase):
    def test_run_state_round_trips_atomically(self) -> None:
        with TemporaryDirectory() as directory:
            store = RunStore(Path(directory))
            state = RunState(
                run_id="53-test-1234", issue_number=53, issue_title="test", issue_url="https://example/53",
                issue_body_sha256="abc", branch="agent/53", base_ref="origin/main", status="running",
                current_node="intake", created_at=utc_now(), updated_at=utc_now(), max_qa_retries=3,
                max_tokens=1000, max_usd=1.0,
            )
            store.save(state)
            loaded = store.load(state.run_id)
            self.assertEqual(loaded.to_dict(), state.to_dict())
            self.assertEqual(list(Path(directory).glob("*.tmp")), [])


class ConfigurationTests(unittest.TestCase):
    def test_qa_retry_limit_cannot_exceed_three(self) -> None:
        with self.assertRaises(ValueError):
            Orchestrator(Path.cwd(), max_qa_retries=4)
