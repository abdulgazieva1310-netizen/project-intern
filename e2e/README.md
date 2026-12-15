# InternRadar Playwright E2E Suite (#63, #31, #32)

End-to-end browser tests exercising the real React frontend, Django REST API,
PostgreSQL, Redis, and private MinIO CV storage using isolated synthetic data
under `@e2e.internradar.invalid`.

## What is covered

- `tests/01-candidate-journey.spec.ts` (**#31**, **#63**, **#40**): candidate registration,
  real email verification link confirmation, sign-in, profile skills, private PDF CV upload
  (including invalid-file rejection and protected attached-CV deletion `409`), search loading,
  empty, and error/retry states with retained inputs, fit assessment transparency notice,
  loading/busy state & error recovery, CV upload and application submission error/CSRF/expired-session
  recovery retaining portfolio links, in-flight duplicate-submission prevention, direct reload on
  `/candidate/applications`, duplicate-application `409`, `/notifications` UI error/retry & read/unread
  controls, sign-out and password-reset link flow, and cross-candidate isolation for applications,
  CV downloads, and notification read/write isolation (`404`).
- `tests/02-employer-admin-journey.spec.ts` (**#32**, **#63**, **#40**): employer registration,
  company onboarding, unverified publish gating, domain verification retry retaining input,
  administrator approval, all three contextual employer entry states (post-first, vacancies-first
  empty applicants, applicants-first), vacancy authoring with error/retry input retention, public
  visibility gating until admin approval, candidate private-profile redaction, authorized CV
  download, applicant filter error/loading/retry, status transitions verified on the candidate's
  applications tracker & status timeline, interview scheduling across UTC / `Asia/Almaty` day
  boundaries with explicit timezone rendering, candidate accept, repeated response `409`, employer
  cancellation, follow-up interview decline, recipient-scoped `/notifications` UI & read/unread
  filters, and cross-employer (`403`/`404`) + cross-role authorization checks.
- `tests/03-responsive-states-a11y.spec.ts` (**#63**, **#40**): landing hierarchy, theme toggle,
  retained sign-in input and password visibility toggle, direct SPA reloads, and mobile
  expandable navigation keyboard open/close with focus return.

Each journey registers fresh per-attempt `@e2e.internradar.invalid` accounts so tests are
order-independent and safe under Playwright retries.

## Run locally against the Compose stack

From the repository root:

```sh
# 1. Build the production frontend bundle
(cd frontend && npm ci && npm run build)

# 2. Prepare the isolated mailbox directory (writable by container uid 10001)
mkdir -p e2e/.mail
chmod 777 e2e/.mail

# 3. Start PostgreSQL, Redis, MinIO, Django API, and Nginx frontend proxy
docker compose -f compose.yaml -f compose.e2e.yaml up -d --build --wait

# 4. Seed isolated synthetic actors and vacancies
export E2E_PASSWORD="replace-with-local-e2e-password"
docker compose -f compose.yaml -f compose.e2e.yaml exec -T \
  -e E2E_PASSWORD="$E2E_PASSWORD" api \
  python manage.py seed_e2e --run-id local > e2e/.seed.json

# 5. Install Playwright dependencies and run the suite
(cd e2e && npm ci && npx playwright install chromium && E2E_PASSWORD="$E2E_PASSWORD" npm test)

# 6. Tear down the isolated E2E stack and volumes
docker compose -f compose.yaml -f compose.e2e.yaml down -v
```

## Inspecting failure artifacts

On failure, Playwright retains traces, screenshots, and videos under `e2e/test-results/`
and writes an HTML report to `e2e/playwright-report/`. Inspect a trace with:

```sh
cd e2e
npx playwright show-trace test-results/<test-folder>/trace.zip
```
