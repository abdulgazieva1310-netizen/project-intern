#!/usr/bin/env python3
"""Print a redaction-aware incident or tabletop triage note template."""

from __future__ import annotations

import argparse


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", required=True, choices=("LIVE INCIDENT", "TABLETOP DRILL"))
    parser.add_argument("--alert", required=True, help="Alert name or short scenario name")
    parser.add_argument("--started-at", required=True, help="ISO-8601 time with timezone")
    parser.add_argument("--environment", default="unknown", help="Environment name; never include secrets")
    args = parser.parse_args()
    print(f"# {args.mode}: {args.alert}\n")
    print(f"- Started: {args.started_at}\n- Environment: {args.environment}\n- Coordinator/owner: TBD\n")
    print("## Impact\n\n- Affected routes/services: TBD\n- User impact and evidence: TBD\n- Unknowns: TBD\n")
    print("## Correlated evidence\n\n- Dashboard/alert window: TBD\n- Trace ID and relevant span: TBD\n- Redacted log evidence: TBD\n- Recent deploy/migration and timing: TBD\n- Dependency/worker/provider state: TBD\n")
    print("## Diagnosis\n\n- Observations: TBD\n- Hypotheses and confidence: TBD\n- Next action, owner, and verification signal: TBD\n- Recovery/rollback considerations: TBD\n")
    print("## Safety\n\nThis note must not contain credentials, tokens, CV contents, or unnecessary personal data. A TABLETOP DRILL is hypothetical and is not evidence of a live production incident.\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
