# Load testing (#70)

User simulation for InternRadar with [k6](https://grafana.com/docs/k6/latest/).
`GET /api/health/` is never part of the load. Results: `docs/load-testing/REPORT.md`.

| File | What it does |
|---|---|
| `k6/protocol.js` | Protocol users. Four personas, each an arrival-rate scenario where one iteration is one visit |
| `k6/browser.js` | Real headless Chromium users (k6/browser): type a search, open a vacancy, go back; reports LCP, FCP, CLS, INP |
| `k6/lib/config.js` | Tiers and Little's Law math (active users → sessions/s → concurrent users → RPS) |
| `k6/lib/personas.js` | What each persona does, with think time between pages |
| `run-tiers.sh` | Runs all seven tiers one after another and keeps each summary |

## Personas

| Persona | Share | Visit |
|---|---|---|
| `browse` | 60% | feed, 3-4 vacancy cards, a company page, another feed page |
| `apply` | 25% | signs in, searches, opens a vacancy, applies with their CV, edits the profile, sometimes saves a search, checks the tracker and notifications, signs out |
| `search` | 10% | eight filtered searches (skills, city, format, salary, no-experience) and some cards |
| `employer` | 5% | signs in, lists new applications, moves up to two to `under_review` (this writes notifications and queues e-mails on Celery), signs out |

## Parameters (`-e NAME=value`)

| Name | Default | Meaning |
|---|---|---|
| `TIER` | `1k` | `1k`, `5k`, `10k`, `25k`, `50k`, `75k`, `100k` or a number: active users in the busiest hour |
| `RAMP` | `1m` | time to reach the target arrival rate |
| `DURATION` | `3m` | time held at the target |
| `ARRIVAL_RATE` | from tier | visits per minute; overrides the tier math |
| `WEIGHT_BROWSE`, `WEIGHT_APPLY`, `WEIGHT_SEARCH`, `WEIGHT_EMPLOYER` | 0.60, 0.25, 0.10, 0.05 | persona mix |
| `SESSION_SECONDS` | 120 | average visit length W in Little's Law |
| `REQUESTS_PER_SESSION` | 9 | average requests per visit, for the target RPS |
| `THINK_SCALE` | 1 | multiplies think time; 0.25 keeps the same visits/s and RPS with 4x fewer open sessions on the load generator |
| `MATCH` | off | `1` adds the AI "check my fit" call to the apply persona (use with the fake provider, `infra/chaos/`) |
| `PEAK_FACTOR` | 1 | multiplies the arrival rate for spike tests |
| `BASE_URL` | `http://localhost:8000` | API under test |
| `FRONTEND_URL` | `http://localhost:5173` | frontend for `browser.js` |
| `LOAD_TEST_PASSWORD` | none | password of the seeded users (never commit it) |

## Run

```bash
# 1. Data: 200 verified companies, 20,000 approved vacancies, 2,000 candidates with a CV, 200 employers.
#    Emails end in @load.internradar.test. Refuses to run with DEBUG off unless --allow-production.
export LOAD_TEST_PASSWORD='<any long random string>'
uv run python manage.py seed_load_test            # --clear removes it again

# 2. The API under test needs higher throttles, because all virtual users share a few IPs:
#    THROTTLE_PUBLIC_SEARCH=1000000/minute THROTTLE_SIGN_IN=1000000/minute
#    Metered APIs stay off: no OPENAI_API_KEY / RESEND_API_KEY in the load-test environment,
#    so matching uses its local fallback and e-mails are recorded but not sent.

# 3. One tier
k6 run -e TIER=25k -e BASE_URL=https://api.<domain> load-testing/k6/protocol.js

# 4. Browser users at the same time (from a second terminal or machine)
K6_BROWSER_HEADLESS=true k6 run -e TIER=25k -e FRONTEND_URL=https://<domain> load-testing/k6/browser.js

# 5. All tiers
load-testing/run-tiers.sh
```

Thresholds (the run fails if broken): errors < 1%, checks > 99%, p95 < 800 ms for search and the feed,
p95 < 500 ms for a vacancy card; for browsers LCP p75 < 2.5 s, FCP p75 < 1.8 s, CLS p75 < 0.1.
