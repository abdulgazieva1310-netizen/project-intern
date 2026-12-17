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

## Live re-run on the k3s cluster, 17 Dec 2026 (#123)

The same drill, this time against production on internradar.kz (Yandex Cloud Kazakhstan,
k3s, 3 API replicas behind a PodDisruptionBudget). Run with the `gameday` action of the
Terraform workflow, [run 50048960294](https://github.com/abdulgazieva1310-netizen/project-intern/actions/runs/50048960294).
A GitHub runner in the US probed `https://internradar.kz/api/health/` and
`/api/vacancies/?search=python` in a loop (86 probes, ~230 ms round trip to KZ) while
Grafana's alert states were polled through a port-forward. Times are UTC.

| Time | Step | What users saw |
|---|---|---|
| 12:07:53 | 60 s baseline | all 200 |
| 12:08:54 | delete prod API pod `internradar-prod-api-699dd56dcb-2mzkc` | all 200: the 2 other replicas served |
| 12:09:04 | Deployment back to 3/3 (10 s) | all 200 |
| 12:10:04 | delete `redis-0` (cache, Celery broker) | health 200; 2 search requests timed out at 5 s (12:10:10, 12:10:17) |
| 12:10:13 | Redis ready again (9 s) | all 200 from 12:10:18 |
| 12:10:41 | "API 5xx error rate above 5%" goes **Pending**, then "p95 latency above 800 ms" | |
| 12:11:43 | end: both rules back to Normal before their `for` period | |

**Results**

- Losing an API pod is invisible to users: 0 failed requests, back to full strength in 10 s.
- Losing Redis costs about 8 s of slow search (2 of 86 probes timed out); the health endpoint
  never failed, and Redis came back in 9 s from its StatefulSet volume.
- Both blips were short, so the error-rate and latency rules went Pending and returned to
  Normal without paging. That is the intended behaviour: a 10-second blip should not wake anyone.
- The AI on-call packet is covered by the responder drill below (#128, #256).

### Telegram delivery check, 17 Dec 2026

After `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` were set and bootstrap 78 deployed them, the
`alert-test` action of the Terraform workflow
([run 50071488189](https://github.com/abdulgazieva1310-netizen/project-intern/actions/runs/50071488189))
sent a test alert through Grafana's provisioned `team-telegram` contact point (Grafana's
receiver test API, with the stored bot token). Grafana answered `ok` at 14:07:57 UTC and the
message was on the phone at 19:08 Almaty (14:08 UTC), within a minute:

![Telegram: test alert from Grafana](img/telegram-alert-test.png)

What this proves and what it does not: it is the same contact point and notification template
that the real alert rules route to, so the phone path works end to end. It is not a fresh
outage on prod: the time from failure to *Alerting* is the 82 s (API down) and 75 s (AI
degraded) measured in the 14 Dec drill above, and the 12:10 blips here never reached Alerting.
So "failure to phone" is about 82 s + under 1 min of delivery, under the 2-minute target, but
it was not measured as one live run.

Backups on the same day ([run 50048642725](https://github.com/abdulgazieva1310-netizen/project-intern/actions/runs/50048642725)):
dev 877 KiB and prod 116 KiB `pg_dump` files plus their manifests uploaded to
`internradar-ao74a078-backups/db-backups/` in Object Storage.

### AI on-call responder on prod, 17 Dec 2026 (#256)

The responder runs in `prod` with read-only access to Prometheus, Loki, Tempo and GitHub
deployments. Its LLM is Groq's OpenAI-compatible API (`openai/gpt-oss-20b`, #247), since the
team has no paid OpenAI account; AI calls needed a real User-Agent to pass Cloudflare (#254).

The `oncall-test` action ([run 50111167955](https://github.com/abdulgazieva1310-netizen/project-intern/actions/runs/50111167955))
sent one labelled synthetic firing alert, "InternRadar on-call drill" (`environment=prod`,
`route=/api/vacancies/`), at 17:15:42 UTC. No real outage was caused.

| Path | Result |
|---|---|
| Grafana → Telegram (`team-telegram`) | `ok` |
| Grafana receiver *test* → responder webhook | `401`: Grafana's test API does not send the stored webhook token of a provisioned receiver; the tokens in both Secrets were checked and **match** |
| Same Grafana-shaped payload posted straight to the responder | `{"status": "ok", "diagnostics_sent": 1}`: evidence collected, AI diagnosis built, packet sent to Telegram |

The packet reached the team's Telegram at 22:15 Almaty (17:15 UTC), within the same minute as
the alert. The model read the live evidence correctly: it called the alert a planned drill with
high confidence, cited Prometheus (`api_5xx_rate` 0, 11 API processes), noted there were no
trace or error logs, listed the commits between the deployed image and main, and suggested no
action beyond an operator-approved rollback candidate:

![Telegram: AI on-call diagnosis for the drill](img/oncall-ai-diagnosis.png)

Not proven by this run: a real rule reaching *Alerting* and Grafana itself delivering to the
webhook. That path uses the same token and URL, but the end-to-end timing for it is not measured.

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
