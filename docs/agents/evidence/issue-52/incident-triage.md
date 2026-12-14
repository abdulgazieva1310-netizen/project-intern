# Incident triage — issue #52

## Tabletop drill based on the runbook (not a live incident)

No live production incident, alert, trace, log, or deployment was observed for this work. This is a **TABLETOP DRILL** based on the `high-5xx-rate` scenario in [`docs/infra/RUNBOOKS.md`](../../infra/RUNBOOKS.md), not a report of production impact.

Generated a blank worksheet with:

```sh
python3 .claude/skills/incident-triage/scripts/new_triage_note.py \
  --mode "TABLETOP DRILL" --alert "high-5xx-rate" \
  --started-at "2026-12-14T10:00:00Z" --environment "local tabletop"
```

The helper emitted the expected sections for impact, trace/log evidence, recent deploy/migration, diagnosis, next action, and recovery considerations. No production data was queried. In the scenario, the runbook's prescribed sequence is to identify the route in the error panel, inspect the failing Tempo trace, search Loki by `trace_id`, compare the first-failure time with a deploy, and only then assess an operator-approved rollback. Since this is a drill with no live telemetry, the actual route, trace ID, logs, and deployment remain unknown and are not fabricated.

## PR #86 application

Applied this skill to [PR #86](https://github.com/abdulgazieva1310-netizen/project-intern/pull/86) as a hypothetical release candidate. PR #86 merged commit `15f2ef5115b62137dd177e1b37596b1ef17715ec`; its CI checks for backend tests, container build/scan, and secret scanning succeeded. This was a **TABLETOP DRILL**, not a production incident review: no alert, trace, log, deployment telemetry, or user impact was observed. Generated a blank note with the helper for the high-5xx scenario, treating the PR as hypothetical. The actual route, trace ID, logs, dependency state, and impact remain unknown. Per the runbook, next steps in a real incident would be to identify the affected route, inspect the failing Tempo trace, correlate the trace ID in Loki, compare the first-failure time to a deployment, and assess rollback compatibility before an operator-authorized rollback.
