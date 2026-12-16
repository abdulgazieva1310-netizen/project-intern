"""Focused tests for state transitions and persisted run records."""

from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import json
import unittest

from .engine import AgentReply, CodexCLI, Orchestrator, OrchestratorError, Usage, _codex_events
from .graph import TRANSITIONS, next_node
from .models import NodeLog, RunState, RunStore, utc_now


class GraphTests(unittest.TestCase):
    def test_qa_retry_loop_is_bounded_by_transition_outcomes(self) -> None:
        self.assertEqual(next_node("qa", "retry"), "dev")
        self.assertEqual(next_node("qa", "exhausted"), "escalate")
        self.assertEqual(next_node("qa", "pass"), "qa_security")
        self.assertEqual(next_node("qa_security", "pass"), "deploy_dev")
        self.assertEqual(next_node("qa_security", "retry"), "dev")

    def test_release_requires_human_gate(self) -> None:
        self.assertEqual(next_node("deploy_dev", "pass"), "human_gate")
        self.assertEqual(next_node("human_gate", "pending"), "awaiting_human")
        self.assertEqual(next_node("human_gate", "approved"), "prod")
        self.assertNotIn("main", {value for edges in TRANSITIONS.values() for value in edges.values()})

    def test_invalid_edge_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            next_node("qa", "prod")

    def test_run_summary_redacts_credentials_and_email(self) -> None:
        summary = Orchestrator._safe_summary("token=abc123 and person@example.com")
        self.assertNotIn("abc123", summary)
        self.assertNotIn("person@example.com", summary)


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
            self.assertEqual(loaded.run_id, state.run_id)
            self.assertEqual(loaded.status, state.status)
            self.assertEqual(loaded.summaries, {})
            self.assertEqual(list(Path(directory).glob("*.tmp")), [])

    def test_run_trace_drops_untrusted_issue_text(self) -> None:
        with TemporaryDirectory() as directory:
            state = RunState(
                run_id="53-private", issue_number=53, issue_title="test", issue_url="https://example/53",
                issue_body_sha256="abc", branch="agent/53", base_ref="origin/main", status="escalated",
                current_node="escalate", created_at=utc_now(), updated_at=utc_now(), max_qa_retries=3,
                max_tokens=1000, max_usd=1.0, summaries={"pm": "PRIVATE_CANDIDATE_DATA"},
                escalation_reason="PRIVATE_CANDIDATE_DATA", node_logs=[NodeLog(
                    node="pm", attempt=1, started_at=utc_now(), ended_at=utc_now(), status="fail",
                    summary="PRIVATE_CANDIDATE_DATA", error="PRIVATE_CANDIDATE_DATA",
                )],
            )
            path = RunStore(Path(directory)).save(state)
            raw = path.read_text(encoding="utf-8")
            self.assertNotIn("PRIVATE_CANDIDATE_DATA", raw)
            self.assertIn("[content omitted from persisted trace]", raw)


class ConfigurationTests(unittest.TestCase):
    def test_qa_retry_limit_cannot_exceed_three(self) -> None:
        with self.assertRaises(ValueError):
            Orchestrator(Path.cwd(), max_qa_retries=4)

    def test_usd_budget_breach_is_logged_and_stops_next_node(self) -> None:
        class ExpensiveClaude:
            def run(self, prompt: str, *, cwd: Path, remaining_usd: float) -> AgentReply:
                return AgentReply("DECISION: PASS", Usage(10, 20, 0.75))

        with TemporaryDirectory() as directory:
            repo = Path(directory)
            workflow = Orchestrator(repo, max_usd=0.5, claude=ExpensiveClaude())
            workflow._prompt = lambda state, node, extra="": "test prompt"
            state = RunState(
                run_id="53-budget", issue_number=53, issue_title="test", issue_url="https://example/53",
                issue_body_sha256="abc", branch="agent/53", base_ref="origin/main", status="running",
                current_node="eng_review", created_at=utc_now(), updated_at=utc_now(), max_qa_retries=3,
                max_tokens=1000, max_usd=0.5,
            )
            with self.assertRaises(OrchestratorError):
                workflow._agent_node(state, "eng_review", repo)
            self.assertEqual(state.node_logs[-1].status, "fail")
            self.assertEqual(workflow.store.load(state.run_id).used_usd, 0.75)

class CodexAdapterTests(unittest.TestCase):
    def test_normalizes_mock_jsonl_usage_message_and_safe_trace(self) -> None:
        events = [
            {"type": "thread.started", "thread_id": "private-thread-id"},
            {"type": "item.completed", "item": {"type": "agent_message", "text": "DECISION: PASS"}},
            {"type": "turn.completed", "usage": {"input_tokens": 1000, "cached_input_tokens": 400, "output_tokens": 100}},
        ]
        text, usage, trace = _codex_events("\n".join(json.dumps(event) for event in events))
        self.assertEqual(text, "DECISION: PASS")
        self.assertEqual((usage.input_tokens, usage.output_tokens), (1000, 100))
        self.assertEqual(usage.cost_basis, "estimated_api_equivalent")
        self.assertIsNone(usage.actual_charge_usd)
        self.assertGreater(usage.cost_usd, 0)
        self.assertNotIn("private-thread-id", json.dumps(trace))
        self.assertEqual(trace[-1]["status"], "completed")

    def test_normalizes_mock_codex_failure(self) -> None:
        with self.assertRaisesRegex(OrchestratorError, "Codex execution failed") as raised:
            _codex_events(json.dumps({"type": "turn.failed", "error": {"message": "mock failure"}}))
        self.assertEqual(raised.exception.execution_trace, [{"type": "turn.failed", "status": "failed"}])

    def test_invokes_codex_exec_json_with_mock_response(self) -> None:
        stream = "\n".join([
            json.dumps({"type": "item.completed", "item": {"type": "agent_message", "text": "hello"}}),
            json.dumps({"type": "turn.completed", "usage": {"input_tokens": 2, "output_tokens": 1}}),
        ])
        completed = type("Completed", (), {"stdout": stream, "stderr": "", "returncode": 0})()
        with patch.dict("os.environ", {"GH_TOKEN": "do-not-pass", "CODEX_HOME": "/local/codex"}):
            with patch("orchestrator.engine.subprocess.run", return_value=completed) as run:
                reply = CodexCLI().run("mock prompt", cwd=Path.cwd(), remaining_usd=1.0)
        self.assertEqual(reply.text, "hello")
        self.assertIn("--json", run.call_args.args[0])
        self.assertIn("read-only", run.call_args.args[0])
        self.assertIn("sandbox_workspace_write.network_access=false", run.call_args.args[0])
        self.assertEqual(run.call_args.kwargs["input"], "mock prompt")
        self.assertNotIn("GH_TOKEN", run.call_args.kwargs["env"])
        self.assertEqual(run.call_args.kwargs["env"]["CODEX_HOME"], "/local/codex")

    def test_intake_can_pause_for_a_phone_clarification(self) -> None:
        class ClarifyingClaude:
            def run(self, prompt: str, *, cwd: Path, remaining_usd: float) -> AgentReply:
                return AgentReply("INTAKE: CLARIFY: Which candidate roles should be included?", Usage(5, 8, 0.01))

        with TemporaryDirectory() as directory:
            repo = Path(directory)
            workflow = Orchestrator(repo, max_usd=1.0, claude=ClarifyingClaude())
            workflow._prompt = lambda state, node, extra="": "test prompt"
            state = RunState(
                run_id="54-clarify", issue_number=54, issue_title="phone request", issue_url="https://example/54",
                issue_body_sha256="abc", branch="agent/54", base_ref="origin/main", status="running",
                current_node="intake", created_at=utc_now(), updated_at=utc_now(), max_qa_retries=3,
                max_tokens=1000, max_usd=1.0,
            )
            response = workflow.intake_node(state, repo)
            self.assertEqual(response, "INTAKE: CLARIFY: Which candidate roles should be included?")
            self.assertEqual(state.status, "needs_clarification")
            self.assertEqual(state.summaries["intake_reply"], "Which candidate roles should be included?")
