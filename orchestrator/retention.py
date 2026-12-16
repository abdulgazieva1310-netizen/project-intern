"""Safe, explicit cleanup for locally retained Dev BLOCK worktrees."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import re
import subprocess
import tempfile

from .models import RunState, RunStore, utc_now


def cleanup_blocked_worktrees(repo: Path, *, run_id: str | None = None,
                              dry_run: bool = False) -> list[tuple[str, str]]:
    """Clean expired retained worktrees, or one selected run, without remote git operations."""
    runs_dir = repo / "orchestrator" / "runs"
    store = RunStore(runs_dir)
    now = datetime.now(timezone.utc)
    if run_id and not re.fullmatch(r"\d{1,10}-[A-Za-z0-9T-]+-[a-f0-9]{8}", run_id):
        raise ValueError("Malformed run ID")
    candidates: list[RunState] = []
    paths = [store.path_for(run_id)] if run_id else sorted(runs_dir.glob("*.json"))
    for trace_path in paths:
        if not trace_path.is_file():
            if run_id:
                raise FileNotFoundError(f"No run trace found for {run_id}")
            continue
        state = store.load(trace_path.stem)
        if state.preservation_status != "preserved":
            continue
        if not run_id:
            try:
                expiry = datetime.fromisoformat(state.preserve_until or "")
            except ValueError:
                continue
            if expiry.tzinfo is None:
                expiry = expiry.replace(tzinfo=timezone.utc)
            if expiry > now:
                continue
        candidates.append(state)

    results: list[tuple[str, str]] = []
    for state in candidates:
        path = Path(state.preserved_worktree_path or "").resolve()
        safe_root = (Path(tempfile.gettempdir()) / "internradar-orchestrator").resolve()
        if path.parent != safe_root or path.name != state.run_id:
            raise ValueError(f"Refusing unsafe retained worktree path in run {state.run_id}")
        expected_branch = f"agent/{state.issue_number}"
        if state.preserved_branch != expected_branch or state.branch != expected_branch:
            raise ValueError(f"Refusing unexpected retained branch in run {state.run_id}")
        action = "would clean" if dry_run else "cleaned"
        results.append((state.run_id, f"{action} {path} ({expected_branch})"))
        if dry_run:
            continue
        if path.exists():
            result = subprocess.run(
                ["git", "worktree", "remove", "--force", str(path)], cwd=repo,
                text=True, capture_output=True, timeout=60,
            )
            if result.returncode:
                raise RuntimeError(result.stderr.strip() or "Could not remove retained worktree")
        else:
            subprocess.run(["git", "worktree", "prune"], cwd=repo, text=True,
                           capture_output=True, timeout=60, check=True)
        result = subprocess.run(
            ["git", "branch", "-D", expected_branch], cwd=repo,
            text=True, capture_output=True, timeout=60,
        )
        if result.returncode and "not found" not in result.stderr.lower():
            raise RuntimeError(result.stderr.strip() or "Could not delete local retained branch")
        state.preservation_status = "cleaned"
        state.cleaned_at = utc_now()
        store.save(state)
    return results
