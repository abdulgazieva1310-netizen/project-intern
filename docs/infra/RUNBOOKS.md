# Runbooks

One section per Grafana alert in `infra/observability/grafana/provisioning/alerting/internradar.yaml`.
Each alert links here by anchor. The game day (`chaos-game-day.md`) tested the first four.

Top failure modes covered: API down, 5xx errors, slow API, AI provider down, Redis down,
database connections exhausted.

## jooble-discovery

**Symptom:** Jooble discovery is unavailable, returns HTTP 503, or Redis-backed quota/pause state is not working.

1. Use presence-only checks; never print secret values:
   `kubectl -n prod get secret internradar-secrets -o jsonpath='{.data.JOOBLE_API_KEY}' | wc -c`
   and verify the equivalent key presence check for `REDIS_CACHE_URL`.
2. Confirm PROD Redis connectivity from the API pod with a Django cache set/get ping.
   If Redis is unavailable or cache failover is not shared across API replicas, keep Jooble disabled or leave the feature flag off.
3. The Jooble feature is discovery-only. Check the API for Jooble metadata and external `kz.jooble.org/jdp/...` links only; it must create no vacancy, application, CV, or AI records.
4. Disable immediately after a quota/provider incident:
   `helm upgrade --install internradar-prod infra/helm/internradar -n prod -f infra/helm/internradar/values-prod.yaml --set config.JOOBLE_SEARCH_ENABLED=0 --atomic --wait --timeout 15m`
   Confirm the PROD ConfigMap has `JOOBLE_SEARCH_ENABLED=0`, `/api/vacancies/jooble/` returns 404, and `/api/vacancies/` still works.
5. Re-enable only after approval and a green PR/CI: restore the PROD flag to `"1"`, verify the PROD Secret and Redis in namespace `prod`, restart the PROD API if a Secret changed, and verify rollout.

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

## ai-provider-down

**Alert:** AI matching degraded: more than 50% of OpenAI calls fall back for 30 seconds.

Users still get a rule-based match (`"source": "rule_based"`), so this is a warning, not an outage.

1. Check the provider's status page and the `openai fallback` series in "External providers".
2. Logs: `{service_name="internradar-api"} |= "AI skills matching used fallback"`; the `code` says
   why (`provider_http_503`, `provider_http_429`, `provider_unavailable`, `invalid_provider_response`).
3. `429` or `insufficient_quota`: check the billing limit; do not raise it without the team.
4. Nothing to roll back unless a deploy changed the prompt or model (`OPENAI_MODEL`).
5. Drill: game day scenario 2.

## redis-down

**Symptom:** e-mails stop going out, the worker logs `Cannot connect to redis`, `EmailDelivery`
rows stay `pending`. Requests keep working (fixed in postmortem-01).

1. `kubectl -n prod get pods` for the worker; check the managed Redis/Valkey status.
2. When Redis is back the worker reconnects by itself; check it with
   `kubectl -n prod logs deploy/internradar-worker | tail`.
3. Count stuck e-mails: `SELECT count(*) FROM domain_emaildelivery WHERE status = 'pending' AND created_at < now() - interval '10 minutes';`
   Re-sending them is an open action item in postmortem-01.
4. Drill: game day scenario 3.

## db-connections

**Symptom:** 5xx with `too many connections` or `query_wait_timeout` in the API logs, p95 rising
on every route at once.

1. PgBouncer prints a stats line every minute: `kubectl -n prod logs deploy/internradar-pgbouncer | grep stats | tail`.
   A `wait` well above 0 us means clients queue for a server connection: the pool is too small.
2. Database side: `SELECT state, count(*) FROM pg_stat_activity GROUP BY 1;` Long `idle in transaction`
   sessions point to a stuck job.
3. Raise `pgbouncer.defaultPoolSize` only while `defaultPoolSize` x PgBouncer replicas stays under the
   plan's connection limit; otherwise move to a bigger database plan.
4. Pooling setup and load evidence: `infra/helm/README.md`.
