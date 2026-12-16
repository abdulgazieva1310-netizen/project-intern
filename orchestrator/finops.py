"""Generate an agent spend report from persisted orchestrator run records."""

from __future__ import annotations

from datetime import datetime, timezone
import json
import math
from pathlib import Path
import re
import subprocess
from typing import Any


def _number(value: Any, field: str, path: Path, *, integer: bool = False) -> int | float:
    try:
        number = int(value or 0) if integer else float(value or 0)
    except (TypeError, ValueError, OverflowError) as error:
        raise ValueError(f"{path}: invalid {field}") from error
    if number < 0 or (not integer and not math.isfinite(number)):
        raise ValueError(f"{path}: invalid {field}")
    return number


def _load_run(path: Path) -> dict[str, Any]:
    try:
        with path.open(encoding="utf-8") as source:
            run = json.load(source)
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError(f"Could not read run record {path}: {error}") from error
    if not isinstance(run, dict):
        raise ValueError(f"{path}: run record must be a JSON object")

    logs = run.get("node_logs", [])
    if not isinstance(logs, list) or any(not isinstance(log, dict) for log in logs):
        raise ValueError(f"{path}: node_logs must be an array of objects")
    input_tokens = run.get("used_input_tokens")
    output_tokens = run.get("used_output_tokens")
    cost = run.get("used_usd")
    if input_tokens is None:
        input_tokens = sum(_number(log.get("input_tokens"), "input_tokens", path, integer=True) for log in logs)
    if output_tokens is None:
        output_tokens = sum(_number(log.get("output_tokens"), "output_tokens", path, integer=True) for log in logs)
    if cost is None:
        cost = sum(_number(log.get("cost_usd"), "cost_usd", path) for log in logs)

    failures = sum(1 for log in logs if str(log.get("status", "")).lower() in {"fail", "failed"})
    return {
        "run_id": str(run.get("run_id") or path.stem),
        "issue_number": run.get("issue_number", "?"),
        "issue_title": str(run.get("issue_title") or "").replace("|", "\\|").replace("\n", " "),
        "created_at": str(run.get("created_at") or "unknown"),
        "status": str(run.get("status") or "unknown"),
        "input_tokens": _number(input_tokens, "used_input_tokens", path, integer=True),
        "output_tokens": _number(output_tokens, "used_output_tokens", path, integer=True),
        "qa_retries": _number(run.get("qa_retries"), "qa_retries", path, integer=True),
        "failures": failures,
        "cost_usd": _number(cost, "used_usd", path),
        "cost_basis": str(run.get("cost_basis") or "actual"),
        "actual_subscription_charge_usd": run.get("actual_subscription_charge_usd"),
        "pr_url": str(run.get("pr_url") or ""),
        "path": path,
    }


def _pull_request_number(url: str) -> str | None:
    match = re.fullmatch(r"https://github\.com/[^/]+/[^/]+/pull/(\d+)/?", url)
    return match.group(1) if match else None


def _merged_state(run: dict[str, Any], *, cwd: Path) -> bool | None:
    """Return True/False when GitHub confirms PR state, otherwise unknown."""
    number = _pull_request_number(run["pr_url"])
    if not number:
        return None
    try:
        result = subprocess.run(
            ["gh", "pr", "view", number, "--json", "state,mergedAt"],
            cwd=cwd,
            text=True,
            capture_output=True,
            timeout=15,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if result.returncode:
        return None
    try:
        pr = json.loads(result.stdout)
    except json.JSONDecodeError:
        return None
    return bool(pr.get("state") == "MERGED" and pr.get("mergedAt"))


def render_report(repo: Path, *, generated_at: str | None = None) -> str:
    runs_dir = repo / "orchestrator" / "runs"
    run_paths = sorted(runs_dir.glob("*.json")) if runs_dir.exists() else []
    runs = [_load_run(path) for path in run_paths]
    for run in runs:
        run["merged"] = _merged_state(run, cwd=repo)

    run_count = len(runs)
    total_input = sum(run["input_tokens"] for run in runs)
    total_output = sum(run["output_tokens"] for run in runs)
    total_tokens = total_input + total_output
    total_retries = sum(run["qa_retries"] for run in runs)
    failed_runs = sum(run["status"].lower() in {"failed", "fail", "escalated"} for run in runs)
    failed_nodes = sum(run["failures"] for run in runs)
    estimated_cost = sum(run["cost_usd"] for run in runs if run["cost_basis"] == "estimated_api_equivalent")
    measured_cost = sum(run["cost_usd"] for run in runs if run["cost_basis"] == "actual")
    subscription_costs = [
        _number(run["actual_subscription_charge_usd"], "actual_subscription_charge_usd", run["path"])
        for run in runs if run["actual_subscription_charge_usd"] is not None
    ]
    subscription_cost = sum(subscription_costs)
    total_cost = estimated_cost + measured_cost
    avg_run_cost = total_cost / run_count if run_count else None

    merged_prs = {run["pr_url"] for run in runs if run["merged"] is True and run["pr_url"]}
    merged_cost = sum(run["cost_usd"] for run in runs if run["merged"] is True)
    cost_per_merged = merged_cost / len(merged_prs) if merged_prs else None
    unknown_prs = sum(bool(run["pr_url"]) and run["merged"] is None for run in runs)
    subscription_label = f"${subscription_cost:.6f}" if subscription_costs else "Not reported"

    stamp = generated_at or datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    lines = [
        "# Agent FinOps",
        "",
        f"Generated from `{len(runs)} orchestrator/runs/*.json` record(s) at {stamp}.",
        "",
        "## Totals",
        "",
        "| Metric | Value |",
        "| --- | ---: |",
        f"| Runs | {run_count} |",
        f"| Input tokens | {total_input:,} |",
        f"| Output tokens | {total_output:,} |",
        f"| Total tokens | {total_tokens:,} |",
        f"| QA retries | {total_retries} |",
        f"| Failed runs | {failed_runs} |",
        f"| Failed node attempts | {failed_nodes} |",
        f"| Estimated API-equivalent total | ${estimated_cost:.6f} |",
        f"| Measured API cost total | ${measured_cost:.6f} |",
        f"| Actual subscription charges reported | {subscription_label} |",
        f"| Average recorded amount per run (mixed basis) | {_money(avg_run_cost)} |",
        f"| Merged features with linked run records | {len(merged_prs)} |",
        f"| Average cost per merged feature | {_money(cost_per_merged)} |",
        "",
        "## Runs",
        "",
        "| Run | Issue | Status | Input tokens | Output tokens | Retries | Failed nodes | Cost | Basis | PR merge state |",
        "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |",
    ]
    if not runs:
        lines.append("| — | — | — | 0 | 0 | 0 | 0 | $0.000000 | — | — |")
    for run in runs:
        merge_state = "merged" if run["merged"] is True else "not merged" if run["merged"] is False else "unknown / no PR"
        issue = f"[#{run['issue_number']}](https://github.com/abdulgazieva1310-netizen/project-intern/issues/{run['issue_number']})"
        label = f"{run['run_id']} — {run['issue_title']}" if run["issue_title"] else run["run_id"]
        lines.append(
            f"| {label} | {issue} | {run['status']} | {run['input_tokens']:,} | {run['output_tokens']:,} "
            f"| {run['qa_retries']} | {run['failures']} | ${run['cost_usd']:.6f} | {run['cost_basis']} | {merge_state} |"
        )
    lines.extend([
        "",
        "## Definitions and limits",
        "",
        "- `estimated_api_equivalent` is a token-rate estimate, not a subscription charge. `actual` is the provider cost returned by the backend. Subscription charges are listed only when a backend reports them; Codex CLI does not report per-run subscription charges.",
        "- Average recorded amount per run combines measured costs and estimates and should not be treated as a like-for-like price comparison.",
        "- Average cost per merged feature is spend from records linked to confirmed merged PRs divided by the number of distinct confirmed merged PRs. It is `N/A` when no merged feature is linked.",
        "- PR merge state comes from `gh pr view`. If GitHub cannot be queried or a record has no valid PR URL, its merge state is unknown and it is excluded from the merged-feature denominator. Unknown linked PRs: " + str(unknown_prs) + ".",
        "- Failed runs are records with a failed/escalated run status; failed node attempts are node logs marked `fail` or `failed`. A run can contain more than one failed node attempt.",
        "",
    ])
    return "\n".join(lines)


def _money(value: float | None) -> str:
    return f"${value:.6f}" if value is not None else "N/A (no confirmed merged features)"


def write_report(repo: Path) -> Path:
    repo = repo.resolve()
    destination = repo / "docs" / "agents" / "finops.md"
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(render_report(repo), encoding="utf-8")
    return destination


def main() -> int:
    repo = Path(__file__).resolve().parents[1]
    try:
        output = write_report(repo)
    except (OSError, ValueError) as error:
        print(f"FinOps report error: {error}")
        return 2
    print(f"Generated {output.relative_to(repo)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
