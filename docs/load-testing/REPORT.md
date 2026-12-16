# Load-testing report (#70)

Seven tiers, 1K to 100K users, run with the k6 suite in `load-testing/`
(how to run it: `load-testing/README.md`). `GET /api/health/` is not part of the load.

**Where these numbers come from.** The production cluster is not up yet (#66, #67), so this
first round ran on one 4-vCPU / 15 GB machine: gunicorn (3 sync workers, the image default),
PostgreSQL 16, Redis 7, one Celery worker, the OpenTelemetry stack and k6 itself, all on the
same machine. That makes it a per-pod capacity test: it shows what one API pod can carry and
where it breaks. The cluster round reruns the same scripts against the real domain and adds
the HPA replica counts and managed-database CPU. Run on 13 Dec 2026.

## Little's Law

A tier is the number of **active users in the busiest hour**. Each makes one visit.

| Symbol | Meaning | Value |
|---|---|---|
| N | active users in the peak hour (the tier) | 1,000 ... 100,000 |
| λ = N / 3600 | visits starting per second | 0.28 ... 27.8 |
| W | average visit length | 120 s (`SESSION_SECONDS`) |
| L = λ · W | users on the site at the same moment | 33 ... 3,333 |
| R | requests per visit, weighted by persona (7 browse, 12 apply, 11 search, 8 employer) | 9 |
| RPS = λ · R | target request rate | 2.5 ... 250 |

Persona mix: 60% browse, 25% apply (signed-in candidates who apply, edit the profile and save
searches), 10% search power users, 5% employers (status changes write notifications and queue
e-mails on Celery, so they drive the async path).

k6 runs each persona as an arrival-rate scenario where one iteration is one visit, so the visit
rate λ and the request rate are what the tier says, whatever the server latency. The runs below
used `THINK_SCALE=0.25`: the same λ and RPS with a quarter of the think time, so the load
generator holds about 4x fewer open visits. Every tier: 45 s ramp, 2 min steady, 30 s ramp down.
"Achieved RPS" is the average over the whole run including the ramps, so it sits below the
target even when nothing is wrong.

Cost safety: no `OPENAI_API_KEY` or `RESEND_API_KEY` in the test environment, so skills
matching uses its local fallback and e-mails are recorded but never sent. Seeded users use the
reserved `.test` domain.

## Results after the fixes

| Tier | Concurrent users (Little) | Max VUs (protocol + browser) | Target RPS | Achieved RPS | p50 ms | p95 ms | p99 ms | Errors % | LCP / FCP | DB connections: max open / new | Busy CPU cores (whole box) | Replicas (local / planned HPA) | Cost estimate / month |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1K | 33 | 9 + 0 | 2.5 | 1.9 | 8 | 75 | 288 | 0.00 | pending #122 | 4 / 61 | 0.18 | 1 pod, 3 workers / 2 | ~$90 |
| 5K | 167 | 31 + 0 | 12.5 | 9.3 | 8 | 91 | 273 | 0.00 | pending #122 | 4 / 109 | 0.4 | 1 pod, 3 workers / 2 | ~$90 |
| 10K | 333 | 62 + 0 | 25.0 | 18.5 | 8 | 85 | 263 | 0.00 | pending #122 | 4 / 178 | 0.62 | 1 pod, 3 workers / 2 | ~$90 |
| 25K | 833 | 147 + 0 | 62.5 | 46.8 | 9 | 100 | 275 | 0.01 | pending #122 | 4 / 382 | 1.3 | 1 pod, 3 workers / 2 | ~$90 |
| 50K | 1667 | 303 + 0 | 125.0 | 93.2 | 22 | 187 | 298 | 0.01 | pending #122 | 5 / 734 | 2.19 | 1 pod, 3 workers / 3 | ~$105 |
| 75K | 2500 | 1098 + 0 | 187.5 | 129.7 | 3638 | 4830 | 5018 | 0.06 | pending #122 | 5 / 1061 | 2.82 | 1 pod, 3 workers / 4 | ~$160 |
| 100K | 3333 | 1949 + 0 | 250.0 | 132.6 | 7889 | 11737 | 11968 | 0.06 | pending #122 | 4 / 1072 | 3.05 | 1 pod, 3 workers / 5 | ~$160 |

## Results before the fixes

| Tier | Concurrent users (Little) | Max VUs (protocol + browser) | Target RPS | Achieved RPS | p50 ms | p95 ms | p99 ms | Errors % | LCP / FCP | DB connections: max open / new | Busy CPU cores (whole box) | Replicas (local / planned HPA) | Cost estimate / month |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1K | 33 | 8 + 0 | 2.5 | 1.9 | 22 | 125 | 271 | 0.00 | pending #58 | 1 / 405 | 0.22 | 1 pod, 3 workers / 2 | ~$90 |
| 5K | 167 | 31 + 0 | 12.5 | 9.2 | 23 | 132 | 294 | 0.00 | pending #58 | 3 / 1880 | 0.64 | 1 pod, 3 workers / 2 | ~$90 |
| 10K | 333 | 61 + 0 | 25.0 | 18.6 | 22 | 145 | 271 | 0.00 | pending #58 | 4 / 3746 | 0.99 | 1 pod, 3 workers / 2 | ~$90 |
| 25K | 833 | 157 + 0 | 62.5 | 46.5 | 56 | 269 | 398 | 0.02 | pending #58 | 4 / 9378 | 2.04 | 1 pod, 3 workers / 2 | ~$90 |
| 50K | 1667 | 903 + 0 | 125.0 | 71.7 | 6516 | 9087 | 9259 | 0.04 | pending #58 | 4 / 15144 | 2.77 | 1 pod, 3 workers / 3 | ~$105 |
| 75K | 2500 | 1796 + 0 | 187.5 | 65.7 | 13512 | 25165 | 25360 | 0.03 | pending #58 | 4 / 13258 | 2.89 | 1 pod, 3 workers / 4 | ~$160 |
| 100K | 3333 | 2542 + 0 | 250.0 | 60.0 | 24629 | 31624 | 38217 | 1.34 | pending #58 | 4 / 12614 | 3.09 | 1 pod, 3 workers / 5 | ~$160 |

Replicas: locally one API process with 3 workers. "Planned HPA" is the replica count the
chart (`infra/helm/internradar`) needs at about 60 RPS per pod, the rate one pod held with
p95 under 200 ms here. Cost: DigitalOcean prices read on 13 Dec 2026 (Basic node 2 vCPU / 4 GB
$24, managed PostgreSQL 1 GB $15.15 / 2 GB $30.45 / 4 GB $60.90, managed Valkey $15, load
balancer $12), for the cluster kept at that size for a month; a 4-minute test run itself costs
cents. `docs/infra/finops.md` (#72) will replace this with the real bill.

LCP / FCP: The React client (#58) and real-browser Web Vitals scenario (#131 — `load-testing/k6/browser.js`, `load-testing/k6/hybrid.js`, and `load-testing/playwright/browser-load.mjs`) are now implemented. The 1K–100K cluster table cells above remain `pending #122` until the hybrid cluster rerun executes against `https://internradar.kz`.

## Local browser smoke baseline (#131)

Run on 16 Dec 2026 against the local Docker Compose stack (`compose.yaml` + `compose.e2e.yaml`, Nginx serving `frontend/dist`, 2 gunicorn workers, PostgreSQL 16, Redis 7, MinIO, seeded with `manage.py seed_load_test --companies 10 --vacancies 200 --candidates 20`, `TIER=1k`, `BROWSER_VUS=2`, 4 iterations per mode, `THINK_SCALE=0.1`, `MOCK_EXTERNAL_APIS=1`). These are local smoke measurements only and do **not** represent cluster load capacity under #122.

| Flow | Visits (ok / failed) | LCP p50 / p75 / p95 | FCP p50 / p75 / p95 | INP p50 / p75 / p95 | CLS p75 (initial / SPA) | Errors (page / console / 5xx / net) |
|---|---|---|---|---|---|---|
| Guest (landing → search & filter → vacancy detail → Sign in to apply) | 4 / 0 | 644 / 1121 / 1123.4 ms | 644 / 1121 / 1123.4 ms | 36 / 40 / 40 ms | 0.0121 / 0.0121 | 0 / 0 / 0 / 0 |
| Authenticated candidate (`@load.internradar.test`, landing → search & filter → vacancy detail → Apply with CV) | 4 / 0 | 128 / 129 / 131.4 ms | 128 / 129 / 131.4 ms | 40 / 42 / 46.8 ms | 0.5813 / 0.5813 | 0 / 0 / 0 / 0 |

Observation from the local smoke run: guest LCP/FCP/INP/CLS all passed thresholds (`< 2500 ms` / `< 1800 ms` / `< 200 ms` / `< 0.1`), and authenticated candidate LCP/FCP/INP passed with 0 errors, while authenticated landing-page CLS measured `0.5813` (above the `0.1` target) when the session header/feed settled after initial paint—tracked as an honest frontend layout-stability follow-up rather than masked.

## What the numbers say

- After the fixes, up to 50K users one pod is comfortable: p95 under 200 ms, errors at or near zero.
  Before them it already saturated at 50K.
- Between 50K and 75K one pod saturates: the request rate stops growing while the arrival rate
  keeps rising, and requests queue in front of the 3 workers (p50 goes from tens of
  milliseconds to seconds). That is the point where the HPA has to add pods.
- The fixes moved that ceiling up (see the tuning log), and the same tier now finishes with
  more requests served and far fewer database connections opened.
- The few errors (0.01-0.06%) are `400` answers to `application status`: two load-test
  sessions signed in as the same employer tried to move the same application at once, the
  row lock let the first win and rejected the second. That is correct behaviour, caused by
  the generator reusing 200 employer accounts.

## Bottleneck and tuning log

All three fixes are in the same PR as this report. "Before" = the code on `main` before it,
"after" = with it; same data (re-seeded before each round), same machine, same scripts.

| # | Symptom under load | Cause (how we found it) | Fix | Before | After |
|---|---|---|---|---|---|
| 1 | `vacancies search` slowest route, p95 ~170 ms even at 1K | `EXPLAIN ANALYZE`: the skills filter is a text match on the JSON column (`required_skills::text ILIKE '%"Python"%'`); PostgreSQL estimated 2 rows instead of 3,778 and chose a nested loop with 751,822 join comparisons | GIN index on `lower(required_skills::text)::jsonb` (migration 0017, PostgreSQL only) and a `@>` containment filter, still case-insensitive and whole-skill only (new test) | 116 ms in the database | 7 ms |
| 2 | Feed (`vacancies list`) ~65 ms per request at no load | Newest-first ordering sorted every visible vacancy (seq scan + top-N heapsort over 15,000 rows) | Index on `(-created_at, -id)` | 17.6 ms in the database | 0.5 ms |
| 3 | A new PostgreSQL connection for nearly every request | `pg_stat_database.sessions` grew by 9,378 during the 25K run (6,458 requests). Django's default `CONN_MAX_AGE=0` closes the connection after each request, and every new one forks a backend process | `CONN_MAX_AGE` (env `DB_CONN_MAX_AGE`, default 60 s) with `CONN_HEALTH_CHECKS`; PgBouncer (#71) comes on top in the cluster | 9,378 new connections at 25K | 382 |

Effect on the whole system:

| | Before | After |
|---|---|---|
| Highest tier with p95 < 300 ms on one pod | 25K (p95 269 ms) | 50K (p95 187 ms) |
| Throughput ceiling of one pod (3 workers) | ~72 RPS | ~130 RPS (+80%) |
| 25K tier: p50 / p95 | 56 / 269 ms | 9 / 100 ms |
| 50K tier: p50 / p95 | 6,516 / 9,087 ms (saturated) | 22 / 187 ms |
| 100K tier: errors | 1.34% (connect and request timeouts while queued) | 0.06% |
| Median of a vacancy card at 25K | 39 ms | 6 ms |

Raw k6 summaries for both rounds are not committed (they are large); rerun with
`load-testing/run-tiers.sh`.

## Grafana

The OpenTelemetry dashboard (`infra/observability`) during both rounds:

![RED and USE dashboard during the load tests](img/grafana-before-after.png)

15:36-16:01 UTC is the "after" round, 16:04-16:31 UTC the "before" round, each going from 1K up
to 100K. After the fixes the API served up to ~45 requests/s on the busiest route, before them
it flattened at ~23. These are server-side timings: they leave out the time a request waits for
a free gunicorn worker, which is why k6's p95 in the tables is much higher once a pod saturates.

## Still to do

- Rerun all 7 tiers (`1K`–`100K`) on the live cluster (`https://internradar.kz`) in hybrid mode (`MODE=hybrid load-testing/run-tiers.sh` or `protocol.js` + `npm --prefix e2e run load:browser`) under **#122**; fill `LCP / FCP` for every tier and record HPA replicas, Grafana screenshots, and managed-database CPU.
- Investigate and fix the authenticated landing-page CLS (`0.5813` observed in the #131 local smoke run) before locking final cluster CLS thresholds.
- Next candidate bottleneck: `COUNT(*)` for the feed's total (about 13 ms on 20,000
  vacancies, the largest remaining query). Cache the count for 30 s or switch the feed to
  cursor pagination.
- Found while setting up: with Redis down, a request that queues an e-mail hangs for about
  19 s in Celery's reconnect loop before it fails. Bound the broker timeouts and add it to
  the chaos drills (#72).
