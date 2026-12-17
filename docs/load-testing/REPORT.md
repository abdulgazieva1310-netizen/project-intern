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

## Live cluster run, 17 Dec 2026 (#122)

Same k6 protocol suite (`MODE=protocol`, 4 personas, RAMP 1m + 3m steady) from a GitHub runner
in the US against **https://dev.internradar.kz** (Terraform workflow, action `load`, run
50029348611). Dev is what a single replica looks like on the real platform: **1 API pod with 2
gunicorn workers, CPU limit 1 core**, on the shared 2-vCPU k3s node in Yandex Cloud Kazakhstan.
The run seeded 20,000 vacancies / 2,000 candidates into dev only (13 s) and lifted the per-IP
limits for the test window, because every virtual user shares the runner's IP: the Traefik
limit and the app throttles (120 searches and 10 sign-ins a minute per IP). On 16 Dec, without
that, 31-65% of requests got 429 from 5K up (run 49817030739).

| Tier | Target RPS | Sent RPS | p50 | p95 | Errors | Successful RPS |
|---|---|---|---|---|---|---|
| 1K | 2.5 | 1.8 | 236 ms | 1.01 s | 0% | 1.8 |
| 5K | 12.5 | 8.9 | 270 ms | 1.61 s | 0% | 8.9 |
| 10K | 25 | 13.4 | 2.09 s | 9.96 s | 25.9% | 9.9 |
| 25K | 62.5 | 23.2 | 242 ms | 28.3 s | 54.0% | 10.7 |
| 50K | 125 | 38.0 | 225 ms | 34.8 s | 82.3% | 6.7 |
| 75K, 100K | | | | | not run | |

75K and 100K did not run: the job was cancelled at 75K when another team run took the
shared `terraform` concurrency group. LCP/FCP are still missing: Chromium crashed at launch on
the runner (`aborted (core dumped)`, user-namespace sandbox; run 50027157784), fixed by
`K6_BROWSER_ARGS=no-sandbox` in #204.

What it says:
- **One live replica holds about 10 successful requests/s.** Up to 5K (9 RPS) nothing fails;
  from 10K the two workers queue, latency climbs to the 30 s timeout and errors follow. In the
  sandbox one pod held ~130 RPS with 3 workers and a whole machine. Here it gets 2 workers and
  shares 2 vCPUs with prod, Postgres, Redis and Grafana.
- **~230 ms of every request is distance.** The runner is in the US; p50 at 1K is 236 ms, almost
  all network. A Kazakhstan user gets that time back.
- **The next step is capacity, not code.** Prod runs 2-3 API pods (HPA), which is about 2-3x
  this. Getting to the 100K target (250 RPS) means about 25 such pods, that is, a second and third
  node or bigger nodes. That costs about 27,800 KZT a month per extra 2-vCPU/8 GB node
  (`docs/infra/finops.md`).

## Live hybrid run with a real browser, 17 Dec 2026 (#122)

[Run 50056671237](https://github.com/abdulgazieva1310-netizen/project-intern/actions/runs/50056671237)
(`load` action, `load_mode=hybrid`): k6 protocol personas plus headless Chromium
(`k6/browser`) against `https://dev.internradar.kz`, one API pod, from a GitHub runner in the US
(about 230 ms to Kazakhstan, which is inside every TTFB below). 5 minutes per tier. The seeded
load-test data was removed at the end, so dev holds only its own vacancies again.

| Tier | HTTP requests | Errors | p50 / p95 (protocol) | LCP p75 | FCP p75 | CLS p75 | INP p75 | TTFB p75 |
|---|---|---|---|---|---|---|---|---|
| 1K | 514 | 0% | 247 / 328 ms | 2.20 s | 1.95 s | 0.136 | 24 ms | 917 ms |
| 5K | 2,493 | 0% | 250 / 366 ms | 2.18 s | 1.95 s | 0.137 | 24 ms | 902 ms |
| 10K | 5,042 | 0% | 270 / 1,420 ms | 2.25 s | 2.01 s | 0.148 | 24 ms | 915 ms |

What it says:

- **LCP stays under the 2.5 s "good" line at every tier**, and it barely moves with load
  (2.18-2.25 s): the browser waits on the network, not on the server.
- **INP 24 ms** is far below the 200 ms limit.
- **FCP p75 ≈ 1.95 s** misses the 1.8 s target by about 150 ms, and most of that is the
  ~0.9 s TTFB from the US runner. From Almaty the TTFB is roughly 230 ms shorter.
- **CLS p75 0.14** is above 0.1. Something on the search page shifts after the first paint
  (most likely the results list or the Jooble block arriving after the skeleton). Reserving
  their height is the fix (Full-Stack follow-up).
- At 10K the protocol p95 rises to 1.4 s while errors stay at 0%. That matches the earlier
  live run: one dev pod with one CPU is near its limit there. Prod runs 3 API pods.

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

Run on 16 Dec 2026 against the local Docker Compose stack (`compose.yaml` + `compose.e2e.yaml`, Nginx serving `frontend/dist`, 2 gunicorn workers, PostgreSQL 16, Redis 7, MinIO, seeded with `manage.py seed_load_test --companies 10 --vacancies 200 --candidates 20`, `THINK_SCALE=0.1`, `MOCK_EXTERNAL_APIS=1`). Verified live Django API settings before execution: `OPENAI_API_KEY` unset, `RESEND_API_KEY` unset, `JOOBLE_SEARCH_ENABLED=False`, `JOOBLE_API_KEY` unset, `ATS_IMPORT_ENABLED=False`, `EMAIL_BACKEND=django.core.mail.backends.filebased.EmailBackend`, and 30/30 users in the DB isolated to `@load.internradar.test` (0 non-load users). These are local smoke measurements only and do **not** represent cluster load capacity under #122.

### k6/browser & hybrid runtime smoke (`grafana/k6:latest-with-browser`, `k6 v2.4.0`)

Executed directly via Docker (`k6 v2.4.0`, `commit/dd9395906d`, Chromium headless with `K6_BROWSER_ARGS="no-sandbox"`). All iterations completed with **0 unhandled exceptions**, **100% check pass rate**, **0.00% HTTP failures**, and **0 browser page/console/5xx errors**.

| Script & Flow | Iterations / Checks | Protocol HTTP (`p95` / fail %) | LCP p50 / p75 / p95 | FCP p50 / p75 / p95 | INP p50 / p75 / p95 | CLS p50 / p75 | Errors (page / console / 5xx) | Exit |
|---|---|---|---|---|---|---|---|---|
| `k6/browser.js` — Guest (`BROWSER_AUTH=0`, `BROWSER_VUS=1`, `BROWSER_ITERATIONS=2`) | 2 / 2 (`8/8`, 100%) | n/a (browser: 0 / 29 failed) | 300 / 314 / 325.2 ms | 300 / 314 / 325.2 ms | 128 / 144 / 156.8 ms | 0.0148 / 0.0148 | 0 / 0 / 0 | `0` (all 8 thresholds pass) |
| `k6/browser.js` — Auth candidate (`@load.internradar.test`, `BROWSER_VUS=1`, `BROWSER_ITERATIONS=2`) | 2 / 2 (`10/10`, 100%) | n/a (browser: 0 / 69 failed) | 258 / 288 / 297.6 ms | 186 / 199 / 225.4 ms | 88 / 120 / 139.2 ms | 0.5811 / 0.5935 | 0 / 0 / 0 | `99` (CLS only; 7/8 pass) |
| `k6/hybrid.js` — `TIER=1k` (`RAMP=5s`, `DURATION=20s`, `BROWSER_START_TIME=2s`, `BROWSER_DURATION=18s`, `BROWSER_VUS=1`) | 11 total (`88/88`, 100%) | list 20.0 ms, search 22.7 ms, detail 17.4 ms / 0.00% (0 / 82) | 210 / 259 / 304.6 ms | 188 / 202 / 216.4 ms | 96 / 112 / 170.4 ms | 0.5808 / 0.5934 | 0 / 0 / 0 | `99` (CLS only; all protocol + other browser thresholds pass) |

Additionally verified the lightweight zero-backend compatibility regression script `load-testing/k6/browser-compat-check.js` under `grafana/k6:latest-with-browser` (`k6 v2.4.0`): `7/7` checks passed in `0.9 s` (`context.addInitScript` page-error counter, RegExp `page.route` interception for `/api/vacancies/jooble/` and `/api/candidate/vacancies/*/match/`, tier scaling, and threshold exports).

### Playwright Chromium fallback smoke (`playwright/browser-load.mjs`, `BROWSER_VUS=2`, 4 iterations per mode)

| Flow | Visits (ok / failed) | LCP p50 / p75 / p95 | FCP p50 / p75 / p95 | INP p50 / p75 / p95 | CLS p75 (initial / SPA) | Errors (page / console / 5xx / net) |
|---|---|---|---|---|---|---|
| Guest (landing → search & filter → vacancy detail → Sign in to apply) | 4 / 0 | 644 / 1121 / 1123.4 ms | 644 / 1121 / 1123.4 ms | 36 / 40 / 40 ms | 0.0121 / 0.0121 | 0 / 0 / 0 / 0 |
| Authenticated candidate (`@load.internradar.test`, landing → search & filter → vacancy detail → Apply with CV) | 4 / 0 | 128 / 129 / 131.4 ms | 128 / 129 / 131.4 ms | 40 / 42 / 46.8 ms | 0.5813 / 0.5813 | 0 / 0 / 0 / 0 |

Observations from both local smoke suites (preserved as follow-ups without masking or redesigning the frontend in #131):
- **Authenticated landing-page CLS (`0.58–0.59`)**: independently reproduced by both Playwright (`0.5813` p75) and `k6/browser` v2.4.0 (`0.5934–0.5935` p75) when the authenticated session header/feed settles after initial paint, causing k6 exit `99` on `browser_web_vital_cls` while LCP, FCP, INP, error, and check thresholds all pass.
- **Guest cold-load FCP/LCP (`1121 ms` p75 under 2 concurrent cold Playwright contexts vs `314 ms` p75 under 1-VU `k6/browser`)**: stays below the `1800 ms` FCP / `2500 ms` LCP budgets locally, but should continue to be monitored under higher concurrency and real network latency in #122.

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

- Live LCP/FCP are measured for 1K-10K (above). 25K-100K on the live cluster need more than one dev pod (more nodes), so they stay measured locally only.
- Investigate and fix the authenticated landing-page CLS (`0.5813` in Playwright / `0.5935` in `k6/browser` v2.4.0) and monitor guest cold-load FCP (`1121 ms` p75 under 2 concurrent cold local contexts) under real cluster latency before locking final cluster thresholds.
- Next candidate bottleneck: `COUNT(*)` for the feed's total (about 13 ms on 20,000
  vacancies, the largest remaining query). Cache the count for 30 s or switch the feed to
  cursor pagination.
- Found while setting up: with Redis down, a request that queues an e-mail hangs for about
  19 s in Celery's reconnect loop before it fails. Bound the broker timeouts and add it to
  the chaos drills (#72).
