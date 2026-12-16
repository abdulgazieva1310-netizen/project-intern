# Chaos game day, 14 Dec 2026 (#72)

Three controlled failures under steady user traffic. The real cluster is not up yet (#66/#67),
so the drill ran on one machine with the same pieces it will have there:

- the API in a container with a restart policy (what Kubernetes does for a crashed pod);
- PostgreSQL 16, Redis 7 and a Celery worker;
- the OpenTelemetry stack with the provisioned dashboard and alert rules (`infra/observability/`);
- `infra/chaos/fake_provider.py` standing in for OpenAI, so faults cost nothing and touch no real account.

Traffic: k6 `TIER=25k` with `MATCH=1` (the apply persona also asks for an AI skills match),
about 45 requests/s for 15 minutes. Alert states were polled from Grafana every 5 seconds.
Times are UTC.

![Dashboard during the game day](img/chaos-game-day.png)

## Scenario 1a: the API process is killed, the platform restarts it

| Time | Event |
|---|---|
| 21:14:28.1 | `kill -9` on the gunicorn master (simulates a crashed pod) |
| 21:14:29.4 | the restarted container answers 200 again: **1.3 s** of downtime |
| | no alert fired: the outage was shorter than the 45 s "no telemetry" window, which is the intended behaviour |

Self-healing: the restart policy brings the process back. Requests in flight at that moment
failed; k6 retried nothing. In the cluster the second API replica and the PDB keep serving
while one pod restarts.

## Scenario 1b: the API stays down (node lost, nothing restarts it)

| Time | Event |
|---|---|
| 21:16:35 | API killed with the restart policy switched off |
| 21:17:27 | "API is down (no telemetry)" goes **Pending** |
| 21:17:57 | it goes **Alerting**: **82 s** after the failure (course target: under 2 minutes) |
| 21:19:36 | API started again |
| by 21:20:18 | the alert is back to Normal |

## Scenario 2: OpenAI returns 503

| Time | Event |
|---|---|
| 21:21:40 | the fake provider switched to `503` for every call |
| 21:22:25 | "AI matching degraded" goes **Pending** |
| 21:22:55 | it goes **Alerting**: **75 s** after the fault |
| 21:23:55 | provider healthy again |
| 21:24:36 | alert back to Normal |

Graceful degradation: every `POST .../match/` still answered 200, with `"source": "rule_based"`
instead of `"ai"` (71 fallbacks logged as `provider_http_503`), and the API's 5xx rate stayed at 0%.
The "External providers" panel shows the `openai fallback` series rise and fall.

## Scenario 3: Redis goes down (found during the load tests, see postmortem-01)

| Time | Event |
|---|---|
| 21:24:28 | `redis-cli shutdown` |
| | candidate applies on the code from `main`: 201 after **19.2 s** (blocked in Celery's reconnect loop) |
| | the same on this branch: 201 after **0.03 s** |
| | browsing during the outage: 200 in 14 ms |
| 21:25:15 | Redis back; the worker reconnects by itself |

The fix (`CELERY_TASK_IGNORE_RESULT`, broker and socket timeouts of 2 s, one publish retry) is in
`config/settings.py`. 104 e-mails could not be queued during the 47 s outage; their
`EmailDelivery` rows stay `pending`. That gap is an action item in the postmortem.

## Summary

| Requirement | Result |
|---|---|
| 2 or more controlled failures | 4 (1a, 1b, 2, 3) |
| Graceful degradation / self-healing | restart in 1.3 s; AI falls back with 0% 5xx; Redis outage no longer blocks requests |
| Alert in under 2 minutes | 82 s (API down), 75 s (AI degraded) |
| AI on-call diagnosis | responder implemented in #128; run a separate responder drill below before treating live delivery as verified |

## Repeat it

```bash
python infra/chaos/fake_provider.py --port 9500 &
# API with OPENAI_BASE_URL=http://127.0.0.1:9500/v1 OPENAI_API_KEY=chaos-drill THROTTLE_MATCHING=1000000/minute
k6 run -e TIER=25k -e MATCH=1 -e DURATION=15m load-testing/k6/protocol.js &
curl -X POST 'http://127.0.0.1:9500/__fault?mode=503'      # scenario 2
kubectl -n prod delete pod -l app.kubernetes.io/component=api --wait=false   # scenario 1 in the cluster
```

## Read-only on-call responder drill (#128)

This drill is separate from the 14 Dec 2026 run above. The current report does
not claim that the responder was exercised. Run the local stack with the
`oncall` profile and test credentials, then send a synthetic firing alert to the
local Grafana webhook integration. Use the existing API-down or high-5xx runbook
alert; do not stop a production service for this drill. Verify the Telegram
packet names the alert, environment, endpoint or states it is unknown, cites
available telemetry and recent production deployment comparison (or says that
data is unavailable), and gives a rollback suggestion only for operator review.
Confirm the direct Grafana alert still arrives if the responder is stopped.

Record the alert payload source, Telegram screenshot, responder logs with
secrets removed, and whether each datasource was available before marking the
game-day check complete. Never use a production write action as part of the
responder drill.
