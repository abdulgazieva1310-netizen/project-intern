---
name: incident-triage
description: Use when an InternRadar API, worker, database, queue, storage, or provider alert needs investigation, including a clearly labeled tabletop drill based on the runbooks.
---

# Incident Triage

Build a diagnosis from evidence before proposing a change. Keep the impact, evidence, uncertainty, and next action visible. Never include credentials, tokens, CV contents, or unnecessary candidate data in notes or commands.

## Workflow

1. **Establish scope and safety.** Record the alert name, start time, affected environment, impacted routes/services, and who is coordinating. Mark the work `LIVE INCIDENT` or `TABLETOP DRILL`; never present a drill as a production incident. Prefer read-only inspection first.
2. **Check impact.** Compare affected route/service and time window with the service dashboard, health endpoint, and alert threshold. Separate confirmed user impact from symptoms and unknowns.
3. **Correlate traces and logs.** Use a failing trace's `trace_id` to find related spans/logs. For the API, follow `docs/infra/RUNBOOKS.md`: inspect route/error panels, the Tempo failing span, and matching Loki log entry. For latency, compare one route against all routes and inspect database spans, connections, and saturation.
4. **Correlate recent changes.** Compare first-failure time with the last deployment/release and schema migration. If a deploy is a plausible cause, inspect the release and rollback compatibility before recommending the documented rollback. Do not execute a production rollback, scale action, migration, or provider retry without the operator's explicit authorization.
5. **Check dependencies and recovery state.** Review database, Redis, storage, workers, scheduler, and provider state relevant to the alert. Use durable delivery/calendar state for task/provider failures; do not delete records to clear a queue issue.
6. **Write the diagnosis.** Use the helper to emit a blank note, then fill it with timestamps, route/service, trace IDs, redacted evidence, deploy correlation, impact, competing explanations, confidence, and next steps. If no live incident exists, a tabletop may exercise one runbook alert but must be labeled as a hypothetical.
7. **Communicate and follow up.** State the next owner/action and what evidence would confirm or disprove the diagnosis. Record mitigations and unresolved questions separately; create a follow-up issue for durable fixes after stabilization.

## Checklist

- [ ] Clearly labeled `LIVE INCIDENT` or `TABLETOP DRILL` with environment and time window.
- [ ] Impact is bounded by affected routes/services and supported by dashboard/health evidence.
- [ ] Alert, trace/span, and log evidence share a time window and trace/route identifier where available.
- [ ] Recent deployments and migrations were checked against the first-failure time.
- [ ] Dependency, worker, queue, and provider state were checked where relevant.
- [ ] Diagnosis distinguishes observations from hypotheses and includes a confidence level.
- [ ] Proposed actions include an owner, verification signal, and rollback/recovery considerations.
- [ ] Evidence is redacted: no secrets, access tokens, CV contents, or unnecessary personal data.
- [ ] Any hypothetical exercise is explicitly described as a tabletop based on `docs/infra/RUNBOOKS.md` and/or `_docs/operations.md`, not a live incident.

## Helper

From the repository root, generate a blank triage note:

```sh
python3 .claude/skills/incident-triage/scripts/new_triage_note.py \
  --mode "TABLETOP DRILL" --alert "high-5xx-rate" --started-at "2026-12-14T10:00:00Z"
```

The helper writes a Markdown template to stdout only. It does not query production systems or populate evidence; complete it only with authorized, redacted observations.
