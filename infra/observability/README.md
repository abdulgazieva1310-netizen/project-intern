# Observability (#69)

The API and the Celery worker export traces and metrics with OpenTelemetry when
`OTEL_EXPORTER_OTLP_ENDPOINT` is set (see `config/telemetry.py`). Logs are JSON on stdout
with `trace_id`, `span_id` and `user_id` (the user's id, never the email).

## Local stack

```bash
docker compose -f infra/observability/docker-compose.yaml up -d   # Grafana on :3000 (admin/admin)
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 uv run gunicorn config.wsgi -b :8000
```

`grafana/otel-lgtm` bundles the collector, Prometheus, Tempo, Loki and Grafana.
Provisioned on start:

- dashboard "InternRadar API (RED / USE)": request rate, 5xx rate, p50/p95 by route,
  CPU, memory, threads, open files, provider fallbacks
- alerts (Telegram contact point, token from `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` env, never committed):
  5xx > 5% for 1m, p95 > 800 ms for 2m, API down. Runbooks: `docs/infra/RUNBOOKS.md`
- a second webhook integration on the same contact point forwards firing alerts to
  the read-only on-call responder; the responder sends an evidence-backed diagnostic
  packet to the same Telegram chat. Resolved notifications stay on the direct alert path.

## Environment variables

| Variable | Meaning |
|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Collector URL; unset turns telemetry off (tests, local dev) |
| `APP_VERSION` | `service.version` on every span and metric (the image tag) |
| `APP_ENVIRONMENT` | `deployment.environment` (dev, prod) |
| `LOG_LEVEL` | Root log level, default `INFO` |
| `ONCALL_WEBHOOK_URL` | Responder `/grafana` URL reachable from Grafana |
| `ONCALL_WEBHOOK_TOKEN` | Shared bearer token for Grafana to authenticate to the responder |
| `ONCALL_PROMETHEUS_URL` / `ONCALL_LOKI_URL` / `ONCALL_TEMPO_URL` | Read-only datasource API base URLs reachable from the responder |
| `ONCALL_GITHUB_REPOSITORY` / `ONCALL_GITHUB_TOKEN` | Repository and read-only token for production deployment comparisons |
| `ONCALL_AI_MODEL` | Model used to summarize the bounded evidence, default `gpt-4o-mini` |
| `OPENAI_API_KEY` | Server-side key used only for the read-only diagnosis request |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | Bot and destination chat for the diagnostic packet |

To run the local responder, set the required values in the environment and use
`docker compose -f infra/observability/docker-compose.yaml --profile oncall up -d`.
Without the `oncall` profile, the local Grafana stack and direct Telegram alert
integration continue to run independently.

The webhook uses bearer authentication and limits the request body to 1 MB. The
responder reads only aggregate Prometheus values, selected error-log metadata,
trace span names/status, and read-only GitHub deployment comparisons. Arbitrary
log messages and request bodies are never sent to the model. The model has no
tools; the responder has no Kubernetes credentials and cannot roll back, scale,
restart, or modify production.

![Dashboard with local traffic](../../docs/infra/img/grafana-dashboard.png)
