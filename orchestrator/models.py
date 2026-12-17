"""Persisted orchestration state and per-node accounting."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
import json
import os
import re
import tempfile


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@dataclass
class NodeLog:
    node: str
    attempt: int
    started_at: str
    ended_at: str
    status: str
    input_tokens: int = 0
    output_tokens: int = 0
    cost_usd: float = 0.0
    cost_basis: str = "actual"
    actual_charge_usd: float | None = None
    summary: str = ""
    error: str | None = None
    decision: str | None = None
    failure_category: str | None = None
    node_token_limit: int | None = None
    execution_trace: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class RunState:
    run_id: str
    issue_number: int
    issue_title: str
    issue_url: str
    issue_body_sha256: str
    branch: str
    base_ref: str
    status: str
    current_node: str
    created_at: str
    updated_at: str
    max_qa_retries: int
    max_tokens: int
    max_usd: float
    max_node_tokens: int = 150_000
    used_input_tokens: int = 0
    used_output_tokens: int = 0
    used_usd: float = 0.0
    cost_basis: str = "actual"
    actual_subscription_charge_usd: float | None = None
    qa_retries: int = 0
    pr_url: str | None = None
    preserved_worktree_path: str | None = None
    preserved_branch: str | None = None
    preserved_at: str | None = None
    preserve_until: str | None = None
    preservation_status: str | None = None
    cleaned_at: str | None = None
    dev_url: str | None = None
    dev_deploy_status: str = "not_started"
    qa_test_summary: str | None = None
    escalation_reason: str | None = None
    node_logs: list[NodeLog] = field(default_factory=list)
    summaries: dict[str, str] = field(default_factory=dict)

    @property
    def used_tokens(self) -> int:
        return self.used_input_tokens + self.used_output_tokens

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "RunState":
        values = dict(data)
        # Traces written before blocked-worktree retention have no retention fields.
        for key in ("preserved_worktree_path", "preserved_branch", "preserved_at",
                    "preserve_until", "preservation_status", "cleaned_at"):
            values.setdefault(key, None)
        values["node_logs"] = [NodeLog(**item) for item in values.get("node_logs", [])]
        return cls(**values)


class RunStore:
    """Write run state atomically so interruption never leaves half a JSON file."""

    def __init__(self, runs_dir: Path) -> None:
        self.runs_dir = runs_dir

    def path_for(self, run_id: str) -> Path:
        return self.runs_dir / f"{run_id}.json"

    def save(self, state: RunState) -> Path:
        self.runs_dir.mkdir(parents=True, exist_ok=True)
        state.updated_at = utc_now()
        target = self.path_for(state.run_id)
        fd, temporary = tempfile.mkstemp(prefix=f".{state.run_id}.", suffix=".tmp", dir=self.runs_dir)
        try:
            persisted = state.to_dict()
            # Keep substantive agent/issue text in memory for subsequent nodes,
            # but never write it to trace files that may be committed.
            persisted["summaries"] = {key: "[content omitted from persisted trace]" for key in state.summaries}
            persisted["qa_test_summary"] = (
                state.qa_test_summary
                if _is_safe_qa_test_summary(state.qa_test_summary)
                else "QA test summary unavailable."
            )
            persisted["issue_title"] = "[title omitted from persisted trace]"
            if state.escalation_reason:
                persisted["escalation_reason"] = (
                    state.escalation_reason
                    if _is_safe_failure_category(state.escalation_reason)
                    else "[details omitted from persisted trace]"
                )
            for log in persisted["node_logs"]:
                if log["node"] == "eng_review" and log["decision"] == "BLOCK" and log["status"] == "fail":
                    log["summary"] = _safe_eng_review_block_summary(log["summary"])
                else:
                    log["summary"] = (
                        "Agent stage completed." if log["status"] == "pass"
                        else "Agent stage did not pass."
                    )
                category = log["failure_category"] if _is_safe_failure_category(log["failure_category"]) else None
                if log["error"]:
                    log["error"] = category or "Agent stage failed; details omitted from persisted trace."
                if log["decision"] not in {"PASS", "FAIL", "BLOCK", "REVISE"}:
                    log["decision"] = None
                log["failure_category"] = category
            with os.fdopen(fd, "w", encoding="utf-8") as output:
                json.dump(persisted, output, indent=2, sort_keys=True)
                output.write("\n")
                output.flush()
                os.fsync(output.fileno())
            os.replace(temporary, target)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)
        return target

    def load(self, run_id: str) -> RunState:
        with self.path_for(run_id).open(encoding="utf-8") as source:
            return RunState.from_dict(json.load(source))


def _is_safe_failure_category(value: str | None) -> bool:
    """Allow only fixed-shape, non-content failure labels in persisted traces."""
    if not value:
        return False
    return bool(re.fullmatch(
        r"(?:[a-z][a-z0-9_]* (?:PASS|FAIL|BLOCK|REVISE|timeout|parse error|backend error|budget exceeded|failed)"
        r"|[a-z][a-z0-9_]* node token budget exceeded"
        r"|Intake returned no recognized decision|QA retry budget exhausted|Security QA retry budget exhausted|"
        r"run budget exceeded)",
        value,
    ))


def _is_safe_qa_test_summary(value: str | None) -> bool:
    """Allow only the numeric, bounded QA result generated by the test runner."""
    if not value or len(value) > 200:
        return False
    return bool(re.fullmatch(
        r"QA (?:PASS|FAIL) — Django tests: (?:\d+ passed|\d+ run, \d+ failures, \d+ errors|"
        r"test count unavailable \(exit code \d+\)); QA review: (?:PASS|FAIL)\.",
        value,
    ))


def _safe_eng_review_block_summary(value: str | None) -> str:
    """Keep only a brief, redacted summary of engineering BLOCK findings."""
    if not value:
        return "No safe reviewer finding summary was available."
    decision_marker = re.search(r"DECISION:\s*BLOCK\b", value, re.IGNORECASE)
    text = value[decision_marker.end():] if decision_marker else value
    text = re.sub(
        r"(?is)-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----.*?-----END [A-Z0-9 ]*PRIVATE KEY-----",
        "[REDACTED_KEY]", value,
    )
    text = re.sub(r"(?i)\b(bearer\s+)[A-Za-z0-9._~+/=-]+", r"\1[REDACTED]", text)
    text = re.sub(
        r"(?i)\b(password|secret|token|api[\s_-]?key|credential|authorization|cookie)\s*[:=]\s*\S+",
        r"\1=[REDACTED]", text,
    )
    text = re.sub(r"\bAKIA[0-9A-Z]{16}\b", "[REDACTED_CREDENTIAL]", text)
    text = re.sub(r"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9_-]{20,})\b", "[REDACTED_CREDENTIAL]", text)
    text = re.sub(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", "[REDACTED_EMAIL]", text)
    text = re.sub(r"(?<!\w)\+?\d[\d .()/-]{8,}\d(?!\w)", "[REDACTED_PHONE]", text)
    text = re.sub(r"https?://\S+", "[URL_OMITTED]", text)
    text = re.sub(r"(?<!\w)/(?:home|Users|tmp)/\S+", "[LOCAL_PATH]", text)
    text = re.sub(r"\b[A-Za-z0-9_+/=-]{40,}\b", "[REDACTED_LONG_VALUE]", text)

    lines = []
    for line in text.splitlines():
        line = re.sub(r"^\s*(?:[-*•]|\d+[.)])\s*", "", line).strip()
        if (
            not line
            or re.fullmatch(r"DECISION:\s*BLOCK", line, re.IGNORECASE)
            or re.fullmatch(r"findings?:?", line, re.IGNORECASE)
        ):
            continue
        lines.append(line)
        if len(lines) == 3:
            break
    summary = " ".join(" ".join(lines).split())[:500]
    return summary or "No safe reviewer finding summary was available."
