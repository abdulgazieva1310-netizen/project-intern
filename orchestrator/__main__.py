"""Command-line entry point for the issue orchestrator."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import subprocess
import sys

from .engine import Orchestrator, OrchestratorError
from .retention import cleanup_blocked_worktrees


def repository_root() -> Path:
    result = subprocess.run(["git", "rev-parse", "--show-toplevel"], text=True, capture_output=True)
    if result.returncode:
        raise OrchestratorError("Run this command from inside the InternRadar repository")
    return Path(result.stdout.strip())


def parser() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(description="Run the issue-driven InternRadar agent graph.")
    commands = root.add_subparsers(dest="command", required=True)

    run = commands.add_parser("run", help="Run an existing open GitHub issue through QA to a PR.")
    run.add_argument("issue", type=int)
    run.add_argument("--max-qa-retries", type=int, default=3)
    run.add_argument("--max-tokens", type=int, default=100_000)
    run.add_argument("--max-node-tokens", type=int, default=150_000)
    run.add_argument("--max-usd", type=float, default=5.0)
    run.add_argument("--base-ref", default="origin/main")

    create = commands.add_parser("create-and-run", help="Create a labeled issue, then run it through the graph.")
    create.add_argument("--title", required=True)
    create.add_argument("--body", required=True)
    create.add_argument("--label", default="ai-agent")
    create.add_argument("--max-qa-retries", type=int, default=3)
    create.add_argument("--max-tokens", type=int, default=100_000)
    create.add_argument("--max-node-tokens", type=int, default=150_000)
    create.add_argument("--max-usd", type=float, default=5.0)
    create.add_argument("--base-ref", default="origin/main")

    resume = commands.add_parser("resume-prod", help="Pass the human gate after a merged PR and deploy explicitly.")
    resume.add_argument("run_id")
    resume.add_argument("--operator", required=True, help="Name of the human approving production deployment.")
    cleanup = commands.add_parser(
        "cleanup-blocked", help="Clean expired retained Dev BLOCK worktrees, or one selected run."
    )
    cleanup.add_argument("--run-id", help="Clean this retained run immediately instead of only expired runs.")
    cleanup.add_argument("--dry-run", action="store_true", help="List eligible local cleanup actions.")
    return root


def _report(state) -> None:
    print(json.dumps({
        "run_id": state.run_id,
        "issue": state.issue_number,
        "status": state.status,
        "stage": state.current_node,
        "pr_url": state.pr_url,
        "preserved_worktree_path": state.preserved_worktree_path,
        "preserved_branch": state.preserved_branch,
        "preserve_until": state.preserve_until,
        "preservation_status": state.preservation_status,
        "dev_url": state.dev_url,
        "qa_summary": state.qa_test_summary or state.summaries.get("qa_test_summary", ""),
        "intake_reply": state.summaries.get("intake_reply", ""),
        "qa_retries": state.qa_retries,
        "tokens": state.used_tokens,
        "max_tokens": state.max_tokens,
        "max_node_tokens": state.max_node_tokens,
        "cost_usd": round(state.used_usd, 6),
        "cost_basis": state.cost_basis,
        "actual_subscription_charge_usd": state.actual_subscription_charge_usd,
        "dev_deploy_status": state.dev_deploy_status,
        "escalation_reason": state.escalation_reason,
        "trace": f"orchestrator/runs/{state.run_id}.json",
    }, indent=2))


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    repo = repository_root()
    if args.command == "cleanup-blocked":
        try:
            results = cleanup_blocked_worktrees(repo, run_id=args.run_id, dry_run=args.dry_run)
            print(json.dumps({"cleanups": [{"run_id": run_id, "result": result}
                                           for run_id, result in results]}, indent=2))
            return 0
        except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
            print(f"orchestrator error: {error}", file=sys.stderr)
            return 2
    if args.command == "create-and-run":
        result = subprocess.run(
            ["gh", "issue", "create", "--title", args.title, "--body", args.body, "--label", args.label],
            cwd=repo,
            text=True,
            capture_output=True,
            timeout=60,
        )
        if result.returncode:
            print(result.stderr.strip() or "Could not create GitHub issue", file=sys.stderr)
            return 2
        issue_number = int(result.stdout.strip().rstrip("/").split("/")[-1])
    else:
        issue_number = getattr(args, "issue", None)

    try:
        if args.command == "resume-prod":
            state = Orchestrator(repo).resume_for_production(args.run_id, operator=args.operator)
        else:
            workflow = Orchestrator(
                repo,
                max_qa_retries=args.max_qa_retries,
                max_tokens=args.max_tokens,
                max_node_tokens=args.max_node_tokens,
                max_usd=args.max_usd,
                base_ref=args.base_ref,
            )
            state = workflow.run(issue_number)
        _report(state)
        return 0 if state.status in {"awaiting_human", "complete"} else 1
    except (OrchestratorError, OSError, ValueError, subprocess.TimeoutExpired) as error:
        print(f"orchestrator error: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
