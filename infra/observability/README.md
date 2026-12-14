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

## Environment variables

| Variable | Meaning |
|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Collector URL; unset turns telemetry off (tests, local dev) |
| `APP_VERSION` | `service.version` on every span and metric (the image tag) |
| `APP_ENVIRONMENT` | `deployment.environment` (dev, prod) |
| `LOG_LEVEL` | Root log level, default `INFO` |

![Dashboard with local traffic](../../docs/infra/img/grafana-dashboard.png)
