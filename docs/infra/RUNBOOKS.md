# Runbooks

One section per Grafana alert in `infra/observability/grafana/provisioning/alerting/internradar.yaml`.
Each alert links here by anchor. Chaos drills and postmortems (#72) extend this file.

## high-5xx-rate

**Alert:** API 5xx error rate above 5% for 1 minute.

1. Open the "InternRadar API (RED / USE)" dashboard, panel "Errors by route": which route?
2. Click an error in Tempo (Explore → Tempo, `status=error`) and read the failing span.
3. Search logs by that `trace_id` in Loki: `{service_name="internradar-api"} | json | trace_id="<id>"`.
4. If it started with a deploy, roll back: `helm rollback internradar -n internradar`.
5. If one provider is failing (`internradar_provider_calls_total{outcome=~"error|fallback"}`), the app degrades to the fallback; open an issue for the provider.

## slow-api

**Alert:** API p95 latency above 800 ms for 2 minutes.

1. Panel "p95 by route": one route or all?
2. One route: open its slowest trace in Tempo and look for long `postgresql` spans (missing index, N+1).
3. All routes: check the USE panels (CPU, memory). If saturated, scale out:
   `kubectl -n internradar scale deploy/internradar-api --replicas=<n>` (the HPA does this up to its max).
4. Check database connections and slow queries (`pg_stat_activity`).

## api-down

**Alert:** no telemetry from `internradar-api` for 45 seconds (fires about 90 seconds after the process dies).

1. `kubectl -n internradar get pods` and `kubectl -n internradar describe pod <pod>`: CrashLoopBackOff, OOMKilled, evicted?
2. `kubectl -n internradar logs <pod> --previous` for the crash reason.
3. If pods are running, the collector may be unreachable: check `OTEL_EXPORTER_OTLP_ENDPOINT` and `curl https://<api host>/api/health/`.
4. Roll back the last release if it started after a deploy.
