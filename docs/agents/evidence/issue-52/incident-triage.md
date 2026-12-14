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

## PR #52 application

Pending PR creation. After the PR exists, run a tabletop against the high-5xx alert using the PR as a hypothetical release candidate. Keep it explicitly labeled as a drill; record the PR commit, hypothetical evidence gaps, and runbook next steps. Do not call the PR a production deployment.
