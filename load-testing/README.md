# Load testing (#70, #131)

User simulation for InternRadar with [k6](https://grafana.com/docs/k6/latest/) and real headless Chromium ([k6/browser](https://grafana.com/docs/k6/latest/using-k6-browser/) + Playwright fallback reusing `e2e/`).
`GET /api/health/` is never part of the load. Results: `docs/load-testing/REPORT.md`.

| File | What it does |
|---|---|
| `k6/protocol.js` | Protocol users. Four personas, each an arrival-rate scenario where one iteration is one visit |
| `k6/lib/browser-scenario.js` | Shared k6/browser React user journey: optional candidate sign-in, landing, vacancy search & filtering, vacancy detail, application initiation, mocked Jooble/OpenAI routes, Web Vitals & error counters |
| `k6/browser.js` | Real headless Chromium users (k6/browser) across the 7 tiers (`1k`–`100k`); reports LCP, FCP, CLS, INP, and browser errors |
| `k6/hybrid.js` | Single-command hybrid runner combining all 4 protocol arrival-rate personas with concurrent real Chromium users across `1k`–`100k` |
| `k6/browser-compat-check.js` | Lightweight (~1 s) zero-backend `k6/browser` runtime self-check verifying `context.addInitScript` error tracking and RegExp `page.route` Jooble/OpenAI mocks |
| `k6/lib/config.js` | Tiers (`1k`, `5k`, `10k`, `25k`, `50k`, `75k`, `100k`), Little's Law math, and tier-scaled `browserVusForTier` (1–20 browsers) |
| `k6/lib/personas.js` | What each protocol persona does, with think time between pages |
| `run-tiers.sh` | Runs all seven tiers (`MODE=protocol`, `MODE=hybrid`, or `MODE=browser`) and saves per-tier JSON summaries |
| `playwright/browser-load.mjs` | Playwright Chromium load & Web Vitals runner (reuses `e2e/` Chromium with zero extra dependencies) for local smoke tests or side-by-side execution with `protocol.js` |
| `playwright/lib/metrics.mjs` | Shared tier scaling, deterministic fixtures, percentile aggregation, threshold checks, and Markdown reporting |
| `playwright/metrics.test.mjs` | Unit tests for tier math, deterministic account/fixture planning, and threshold evaluation (`node --test`) |

## Personas

| Persona | Share | Visit |
|---|---|---|
| `browse` | 60% | feed, 3-4 vacancy cards, a company page, another feed page |
| `apply` | 25% | signs in, searches, opens a vacancy, applies with their CV, edits the profile, sometimes saves a search, checks the tracker and notifications, signs out |
| `search` | 10% | eight filtered searches (skills, city, format, salary, no-experience) and some cards |
| `employer` | 5% | signs in, lists new applications, moves up to two to `under_review` (this writes notifications and queues e-mails on Celery), signs out |
| `browser` | 1–20 VUs (tier-scaled) | isolated Chromium context: optional seeded candidate sign-in (`candidate<N>@load.internradar.test`) → landing (`/`) → keyword search + city/format/level filtering (`/vacancies`) → open vacancy detail (`/vacancies/<id>`) → application initiation (`Apply with CV` → `/candidate/applications?apply=<id>` or guest `Sign in to apply` gate) |

## Parameters (`-e NAME=value` for k6, env vars for Playwright)

| Name | Default | Applies to | Meaning |
|---|---|---|---|
| `TIER` | `1k` | All | `1k`, `5k`, `10k`, `25k`, `50k`, `75k`, `100k` or a number: active users in the busiest hour |
| `RAMP` | `1m` | k6 protocol/hybrid | time to reach the target arrival rate |
| `DURATION` | `3m` | k6 | steady-state duration held at target |
| `DURATION_SECONDS` | `0` | Playwright | run browser VUs for N seconds instead of fixed `ITERATIONS` |
| `ITERATIONS` | `BROWSER_VUS * 2` | Playwright | total browser visits when `DURATION_SECONDS=0` |
| `BROWSER_VUS` | `clamp(round(users/5000), 1, 20)` | browser/hybrid/Playwright | concurrent Chromium sessions (`1, 1, 2, 5, 10, 15, 20` across `1k`–`100k`); set `0` in `hybrid.js` for protocol-only |
| `BROWSER_ITERATIONS` | `0` (uses `DURATION`) | k6 browser | when `> 0`, switches `browser.js` to `shared-iterations` for deterministic smoke runs |
| `BROWSER_START_TIME` | `RAMP` | k6 hybrid | when browser VUs start (defaults to steady state after protocol ramp) |
| `BROWSER_DURATION` | `DURATION` | k6 hybrid | how long browser VUs run during hybrid execution |
| `ARRIVAL_RATE` | from tier | k6 protocol/hybrid | visits per minute; overrides the tier math |
| `WEIGHT_BROWSE`, `WEIGHT_APPLY`, `WEIGHT_SEARCH`, `WEIGHT_EMPLOYER` | `0.60, 0.25, 0.10, 0.05` | k6 protocol/hybrid | persona mix |
| `SESSION_SECONDS` | `120` | k6 protocol/hybrid | average visit length W in Little's Law |
| `REQUESTS_PER_SESSION` | `9` | k6 protocol/hybrid | average requests per visit, for target RPS |
| `THINK_SCALE` | `1` | All | multiplies realistic think times; `0.25` keeps visits/s & RPS with 4× fewer open sessions, `0.1` speeds up local smoke tests |
| `MATCH` | off | k6 protocol/hybrid | `1` adds AI "check my fit" to protocol `apply` persona (use only with fake provider) |
| `PEAK_FACTOR` | `1` | k6 protocol/hybrid | multiplies arrival rate for spike tests |
| `BASE_URL` | `http://localhost:8000` | k6 protocol/hybrid | API under test |
| `FRONTEND_URL` | `http://localhost:5173` (k6) / `http://127.0.0.1:8080` (Playwright) | browser/hybrid/Playwright | React frontend origin |
| `LOAD_TEST_PASSWORD` | none | All | password for seeded `@load.internradar.test` users (never commit it) |
| `SEED_CANDIDATES` | `2000` | All | seeded candidate pool size for deterministic account rotation |
| `BROWSER_AUTH` | `1` when password set | browser/hybrid/Playwright | `0` forces unauthenticated guest browser visits |
| `SUBMIT_APPLICATION` | `0` | browser/hybrid/Playwright | `0` initiates the application form (`?apply=<id>`) without mutating DB; `1` also clicks `Submit application` |
| `MOCK_EXTERNAL_APIS` | `1` | browser/hybrid/Playwright | intercepts `/api/vacancies/jooble/` and `/api/candidate/vacancies/*/match/` in Chromium with deterministic mocks so metered Jooble and OpenAI APIs are never called |
| `OUT_FILE` | none | Playwright | path to write JSON summary report |
| `ALLOW_THRESHOLD_FAIL` | `0` | Playwright | `1` exits 0 even if a threshold fails (report-only collection) |

## Metric Collection & Thresholds

- **Protocol (`protocol.js`, `hybrid.js`)**: `http_req_failed < 1%`, checks `> 99%`, `p95 < 800 ms` for feed/search, `p95 < 500 ms` for vacancy detail.
- **Browser Web Vitals (`browser.js`, `hybrid.js`, `playwright/browser-load.mjs`)**:
  - **LCP** (`browser_web_vital_lcp` / `vitals.lcpMs`): `p75 < 2500 ms`
  - **FCP** (`browser_web_vital_fcp` / `vitals.fcpMs`): `p75 < 1800 ms`
  - **INP** (`browser_web_vital_inp` / `vitals.inpMs`): `p75 < 200 ms` where supported by Chromium Event Timing API (reported as `unsupported` if unavailable)
  - **CLS** (`browser_web_vital_cls` / `vitals.cls`): `p75 < 0.1` (Playwright reports both initial-load session-window CLS and full-SPA-session CLS)
  - **Browser errors**: `0` uncaught `pageerror`, `0` `console.error`, `0` HTTP `>= 500` responses, `0` failed network requests (`checks > 95%` in k6, `0` failed visits in Playwright).

## Local Smoke Tests (Docker `k6/browser` + Playwright)

### Quick zero-backend `k6/browser` runtime regression check (~1 s)

Verifies `browser-scenario.js` in `grafana/k6:latest-with-browser` (`k6 v2.4.0`), including `context.addInitScript` page-error tracking and RegExp `page.route` interception for Jooble and OpenAI match endpoints:

```bash
node --test load-testing/playwright/metrics.test.mjs

docker run --rm -v "$PWD/load-testing/k6:/scripts:ro" \
  -e K6_BROWSER_HEADLESS=true -e K6_BROWSER_ARGS="no-sandbox" \
  grafana/k6:latest-with-browser run /scripts/browser-compat-check.js
```

### Full local Compose smoke (`k6/browser`, `k6/hybrid`, and Playwright)

```bash
# 1. Build the production React bundle and install E2E Playwright deps
(cd frontend && npm ci && npm run build)
(cd e2e && npm ci && npx playwright install chromium)

# 2. Start isolated Compose stack (PostgreSQL, Redis, MinIO, Django API, Nginx frontend)
mkdir -p e2e/.mail
docker compose -p internradar-smoke -f compose.yaml -f compose.e2e.yaml up -d --build --wait

# 3. Seed deterministic synthetic data (@load.internradar.test)
export LOAD_TEST_PASSWORD='<local-random-password>'
docker compose -p internradar-smoke -f compose.yaml -f compose.e2e.yaml exec -T \
  -e LOAD_TEST_PASSWORD="$LOAD_TEST_PASSWORD" api \
  python manage.py seed_load_test --companies 10 --vacancies 200 --candidates 20

# 4a. Run real k6/browser & hybrid smoke via Docker (shares Compose frontend localhost:8080)
docker run --rm --network=container:internradar-smoke-frontend-1 \
  -v "$PWD/load-testing/k6:/scripts:ro" \
  -e K6_BROWSER_HEADLESS=true -e K6_BROWSER_ARGS="no-sandbox" \
  -e TIER=1k -e FRONTEND_URL=http://127.0.0.1:8080 \
  -e BROWSER_AUTH=0 -e BROWSER_VUS=1 -e BROWSER_ITERATIONS=2 -e THINK_SCALE=0.1 \
  grafana/k6:latest-with-browser run /scripts/browser.js

docker run --rm --network=container:internradar-smoke-frontend-1 \
  -v "$PWD/load-testing/k6:/scripts:ro" \
  -e K6_BROWSER_HEADLESS=true -e K6_BROWSER_ARGS="no-sandbox" \
  -e TIER=1k -e BASE_URL=http://127.0.0.1:8080 -e FRONTEND_URL=http://127.0.0.1:8080 \
  -e RAMP=5s -e DURATION=20s -e BROWSER_START_TIME=2s -e BROWSER_DURATION=18s \
  -e BROWSER_VUS=1 -e SEED_CANDIDATES=20 -e SEED_COMPANIES=10 \
  -e LOAD_TEST_PASSWORD="$LOAD_TEST_PASSWORD" -e THINK_SCALE=0.1 \
  grafana/k6:latest-with-browser run /scripts/hybrid.js

# 4b. Optional Playwright fallback smoke (authenticated candidate + guest)
FRONTEND_URL=http://127.0.0.1:8080 TIER=1k BROWSER_VUS=2 ITERATIONS=4 \
  THINK_SCALE=0.1 SEED_CANDIDATES=20 LOAD_TEST_PASSWORD="$LOAD_TEST_PASSWORD" \
  npm --prefix e2e run load:browser

FRONTEND_URL=http://127.0.0.1:8080 TIER=1k BROWSER_VUS=2 ITERATIONS=4 \
  THINK_SCALE=0.1 BROWSER_AUTH=0 npm --prefix e2e run load:browser

# 5. Tear down isolated stack and volumes
docker compose -p internradar-smoke -f compose.yaml -f compose.e2e.yaml down -v
```

## Integration & Cluster Execution Guide for Sabina (#122)

Do **not** run uncontrolled load against live user data. Coordinate the 1K–100K cluster rerun in **#122** with these safeguards:

1. **Cost & external API guardrails (mandatory before starting)**:
   - Keep metered APIs disabled on the target API pods: `OPENAI_API_KEY=""`, `RESEND_API_KEY=""`, `JOOBLE_SEARCH_ENABLED="0"`, `JOOBLE_API_KEY=""` (and `ATS_IMPORT_ENABLED="0"`).
   - Keep `MOCK_EXTERNAL_APIS=1` (default) on browser runners so Chromium intercepts `/api/vacancies/jooble/` and `/api/candidate/vacancies/*/match/` even if any flag is toggled.
   - Temporarily raise API throttles on the test target (`THROTTLE_PUBLIC_SEARCH=1000000/minute`, `THROTTLE_SIGN_IN=1000000/minute`) because load generators share few egress IPs; restore defaults immediately after #122 finishes.
2. **Seed isolated load-test fixtures (`@load.internradar.test`)**:
   ```bash
   export LOAD_TEST_PASSWORD='<ephemeral-random-password>'
   kubectl -n <ns> exec deploy/<release>-api -- env LOAD_TEST_PASSWORD="$LOAD_TEST_PASSWORD" \
     python manage.py seed_load_test --allow-production
   ```
3. **Run hybrid 7-tier execution (choose Option A or Option B)**:
   - **Option A — Single-command k6 hybrid (recommended when Chromium + k6 >= 0.52 or Docker image `grafana/k6:latest-with-browser` with `K6_BROWSER_ARGS="no-sandbox"` are available on the load generator; verified on `k6 v2.4.0`)**:
     ```bash
     # Single tier check first (1K)
     K6_BROWSER_HEADLESS=true k6 run -e TIER=1k -e THINK_SCALE=0.25 \
       -e BASE_URL=https://api.internradar.kz -e FRONTEND_URL=https://internradar.kz \
       -e LOAD_TEST_PASSWORD="$LOAD_TEST_PASSWORD" load-testing/k6/hybrid.js

     # Full 7-tier sweep (1k, 5k, 10k, 25k, 50k, 75k, 100k)
     MODE=hybrid load-testing/run-tiers.sh \
       -e BASE_URL=https://api.internradar.kz \
       -e FRONTEND_URL=https://internradar.kz \
       -e LOAD_TEST_PASSWORD="$LOAD_TEST_PASSWORD" \
       -e THINK_SCALE=0.25
     ```
   - **Option B — Protocol k6 + Playwright Chromium in parallel (if k6/browser is not installed on the generator)**:
     ```bash
     # Terminal 1: protocol load for the tier
     k6 run -e TIER=25k -e THINK_SCALE=0.25 -e BASE_URL=https://api.internradar.kz \
       -e LOAD_TEST_PASSWORD="$LOAD_TEST_PASSWORD" \
       --summary-export load-testing/results/k6-protocol-25k.json load-testing/k6/protocol.js

     # Terminal 2 (once steady state starts): real Chromium browser users for the same tier
     FRONTEND_URL=https://internradar.kz TIER=25k DURATION_SECONDS=120 THINK_SCALE=0.25 \
       LOAD_TEST_PASSWORD="$LOAD_TEST_PASSWORD" \
       OUT_FILE=load-testing/results/pw-browser-25k.json \
       npm --prefix e2e run load:browser
     ```
4. **Capture cluster telemetry & clean up**:
   - Record HPA replica counts (`kubectl -n <ns> get hpa,pods`), Grafana RED/USE screenshots, and per-tier `LCP / FCP / INP / CLS` p75 values into `docs/load-testing/REPORT.md` under #122.
   - Remove synthetic load data and restore production throttles immediately after the run:
     ```bash
     kubectl -n <ns> exec deploy/<release>-api -- python manage.py seed_load_test --clear --allow-production
     ```
