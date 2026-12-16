# InternRadar Architecture

> **Status:** Aligned with the Django + DRF backend, the in-repo React + Vite browser client (`frontend/`), the Playwright E2E suite (`e2e/`), container/Helm deployment artifacts, and approved MVP scope in [PRD.md](./PRD.md) (reconciled with issue #40).
>
> **Related specs:** [PRD.md](./PRD.md) · [DATA_MODEL.md](./DATA_MODEL.md) · [Architecture Decision Records](../adr/README.md) · [API Notes](../../_docs/api.md) · [Operations Guide](../../_docs/operations.md)

## 1. Purpose and scope

This document describes the technical architecture of InternRadar, mapping implemented full-stack and backend components, planned MVP capabilities, and deferred post-MVP integrations to concrete modules and runtime boundaries.

InternRadar is built as a **modular Django + Django REST Framework backend** paired with **Celery background workers** and an **in-repository React + TypeScript + Vite browser client** (`frontend/`, built without Lovable in #58/#27). Every authorization, ownership, validation, and external-provider boundary is enforced server-side.

## 2. Technology stack and component status

| Concern | Technology | Responsibility | Status |
|---|---|---|---|
| **Web client** | React 19, TypeScript, Vite (`frontend/`, without Lovable) | Public search, candidate/employer/admin workspaces, notifications UI, generated OpenAPI types | **Implemented (MVP)** (#58, #27) |
| **Browser E2E** | Playwright (`e2e/`) against Compose + Nginx stack | Full-stack candidate, employer, admin, synthetic ATS, responsive, and workspace accessibility journeys | **Implemented (MVP)** (#63, #58) |
| **API service** | Python 3.13+, Django 5.2+, Django REST Framework, Gunicorn | Domain rules, session + CSRF auth, RBAC/ownership checks, REST endpoints, OpenAPI schema | **Implemented (Backend API)** |
| **Relational database** | PostgreSQL 16 (`psycopg[binary]`); SQLite fallback for local tests | Authoritative state for all domain entities, constraints, audit trails, and delivery state | **Implemented** |
| **Broker & shared cache** | Redis 7 | Celery task broker/result backend (DB 0/1) and shared DRF `ScopedRateThrottle` cache (DB 2; `LocMemCache` locally) | **Implemented** |
| **Background processing** | Celery worker + Celery Beat | Async Resend email delivery, hourly vacancy expiration, daily deadline reminders, opt-in ATS ingestion | **Implemented** (fixture-tested #60) |
| **Private document storage** | S3-compatible object storage (MinIO in local Compose) | Private CV and supporting document bytes accessed via stdlib AWS SigV4 client | **Implemented** |
| **Transactional email** | Resend HTTP API (`config/emailing.py`) | Account verification/recovery, application, interview, and deadline reminder emails | **Implemented (MVP)** |
| **AI matching / analysis** | OpenAI Responses API (`domain/skills_matching.py`, `domain/cv_assessment.py`) | Strict-schema skill matching and consented CV evidence assessment with deterministic/transparent failure behavior | **Implemented (MVP)** (#78) |
| **CV-to-vacancy map / skill gaps** | Local extraction and public vacancy records (`domain/skill_gap_api.py`, `frontend/src/components/CvVacancyMap.tsx`) | Evidence-backed ranking and vacancy-demand counts; no AI-generated scores | **Implemented (MVP)** (#129, #130) |
| **ATS vacancy sources** | Greenhouse and Lever JSON boards | Permitted entry-level IT vacancy ingestion, deduplication, and field extraction | **Fixture-tested** (#60, live permission and R1 pending) |
| **External calendar sync** | Google Calendar API & Microsoft Graph OAuth | Syncing internal interviews to external user calendars with Fernet-encrypted refresh tokens | **Implemented (historical #24/#25)** · **Post-MVP (Deferred)** |
| **Container & K8s delivery** | Multi-stage `Dockerfile`, Docker Compose, Helm chart (`infra/helm/internradar`) | Local dev stack, Trivy-scanned GHCR image, dev/prod Kubernetes deployment with HPA/PDB/migration hook | **Implemented** |

See [ADRs 0001–0008](../adr/README.md) for the rationale and trade-offs behind each major choice.

## 3. System context

```mermaid
flowchart LR
    Browser["Candidate, employer, or admin browser"] --> Web["React Web Client (frontend/)"]
    Web -->|"HTTPS + Session Cookie + CSRF"| API["Django REST API (Gunicorn)"]
    API --> DB[("PostgreSQL 16")]
    API -->|"AWS SigV4 (private bucket)"| Files["S3 / MinIO Object Storage"]
    API -->|"Rate-limit cache (DB 2)"| Redis[("Redis 7")]
    API -->|"Enqueue on_commit (DB 0)"| Redis
    Beat["Celery Beat Scheduler"] -->|"Hourly / daily schedules"| Redis
    Redis --> Worker["Celery Workers"]
    Worker --> DB
    Worker -->|"Transactional email"| Resend["Resend API"]
    API -->|"Structured JSON, store=false"| OpenAI["OpenAI Responses API"]
    Worker -.->|"Opt-in (#60)"| ATS["Permitted ATS APIs"]
    Worker -.->|"Post-MVP / Historical (#24, #25)"| ExtCal["Google Calendar & Microsoft Graph"]
```

Key architectural boundaries:
- The browser client holds **no** provider credentials, storage keys, or database access.
- PostgreSQL is the durable source of truth; Redis holds transient queue and throttle state only.
- All external provider calls use explicit timeouts and degrade gracefully without rolling back committed domain writes.

## 4. Codebase module structure

The repository houses two backend Python packages — `config/` (project wiring, middleware, security, OpenAPI schema, email adapter) and `domain/` (models, permissions, feature API modules, services, Celery tasks) — alongside `frontend/` (the React + Vite browser client and generated OpenAPI contract types) and `e2e/` (Playwright end-to-end tests).

| Package / Module | Responsibility | Status |
|---|---|---|
| `frontend/` | React + TypeScript + Vite SPA, `scripts/generate-openapi-types.mjs` (`openapi.generated.ts`), Vitest component/service suite | Implemented (#58, #27) |
| `e2e/` | Playwright E2E specs, Nginx same-origin proxy config (`compose.e2e.yaml`), synthetic `@e2e.internradar.invalid` fixtures | Implemented (#63, #58) |
| `config/settings.py` | Environment-driven config, fail-fast production security guards (`security_settings`), DB/Redis/S3/Celery Beat setup, DRF throttle rates | Implemented |
| `config/middleware.py` | `AllowedOriginMiddleware` — exact-origin CORS enforcement tied to `CSRF_TRUSTED_ORIGINS` | Implemented |
| `config/views.py`, `domain/authentication.py`, `domain/account_tokens.py` | Health check, OpenAPI JSON serving, CSRF bootstrap, registration, sign-in/out, email verification, password reset (`AccountActionToken`) | Implemented |
| `config/api_schema.py`, `domain/management/commands/export_openapi.py` | Maintained OpenAPI 3.1 schema covering all routed `/api/` endpoints, `openapi.yaml` export/drift checker, and contract tests | Implemented (#79, #58) |
| `config/emailing.py`, `domain/tasks.py` | Resend HTTP client, idempotent `EmailDelivery` queueing (`transaction.on_commit`), Celery retry task, Beat tasks (`expire_vacancies`, `queue_vacancy_deadline_reminders`) | Implemented |
| `domain/models.py` | 19 relational models with database constraints, indexes, and immutability guards (see [DATA_MODEL.md](./DATA_MODEL.md)) | Implemented |
| `domain/permissions.py` | Reusable DRF permissions: `IsCandidate`, `IsEmployer`, `IsAdministrator`, `IsCompanyMember`, `IsCandidateOwner`, `IsPrivateRecordOwner` | Implemented |
| `domain/profile_api.py` | Candidate private profile management and visibility-filtered employer profile view | Implemented |
| `domain/document_api.py`, `domain/document_storage.py` | PDF/DOCX structural validation, stdlib AWS SigV4 S3/MinIO client, private streaming download, protected deletion | Implemented |
| `domain/company_api.py`, `domain/company_verification_api.py` | Company profiles, team memberships (`owner`/`admin`/`recruiter`), verification submissions, admin approve/reject | Implemented |
| `domain/vacancy_api.py`, `domain/vacancy_moderation_api.py` | Employer vacancy CRUD/submit, admin moderation queue, public search/detail (basic + historical advanced filters) | Implemented |
| `domain/favorite_api.py`, `domain/saved_search_api.py` | Candidate saved vacancies and validated saved search criteria | Favorites implemented; saved-search API exists, full #37 client workflow is post-MVP |
| `domain/application_api.py`, `domain/employer_application_api.py` | Application submission, duplicate protection, immutable status history, employer review, authorized CV streaming | Implemented |
| `domain/interview_api.py`, `domain/notification_api.py` | Timezone-aware internal interview scheduling, candidate accept/decline, cancellation, recipient-scoped notifications | Implemented |
| `domain/matching_api.py`, `domain/skills_matching.py`, `domain/cv_assessment.py`, `domain/skill_gap_api.py` | OpenAI skill matching, consented CV evidence assessment, and deterministic vacancy ranking/skill-gap responses | Implemented (#78, #129, #130) |
| `domain/http_resilience.py` | Shared outbound HTTP resilience helper: per-provider timeouts, bounded full-jitter exponential backoff, Redis-backed circuit breakers (`CACHES["default"]`), custom opener and byte-cap support | Implemented (#62) |
| `domain/admin_dashboard_api.py` | Read-only admin counts and paginated user/employer/vacancy summaries | Implemented |
| `domain/calendar_api.py`, `domain/google_calendar.py`, `domain/microsoft_calendar.py` | OAuth connect/callback/disconnect/retry, Fernet credential encryption, idempotent event sync | Implemented (historical) / Post-MVP |
| `domain/ats.py`, `domain/ats_extraction.py` | `VacancySource` model, Celery ingestion, robots.txt compliance, deduplication, structured extraction | Fixture-tested (#60) |

## 5. Core workflows

### 5.1 Vacancy publishing, moderation, and expiration (Implemented)
1. An active member of a verified and approved company (`Company.is_vacancy_submission_eligible`) creates a `Vacancy` (`status=draft`) and submits it (`pending_review`).
2. An administrator reviews pending vacancies and approves or rejects each one, creating an immutable `VacancyModerationDecision`.
3. Public search (`GET /api/vacancies/`) exposes only `approved` vacancies whose company is verified and approved and whose `application_deadline` is null or `>= today`.
4. Celery Beat runs `domain.expire_vacancies` hourly (marking past-deadline approved vacancies `expired` while preserving applications) and `domain.queue_vacancy_deadline_reminders` daily at 09:00 UTC (emailing vacancy creators at configured `VACANCY_REMINDER_DAYS`, default `7, 3, 1`).

### 5.2 ATS vacancy ingestion (#60)

1. Beat schedules approved Greenhouse and Lever feeds every six hours when enabled. Each worker checks source permission, company eligibility, the exact provider host and robots rules before downloading a bounded snapshot.
2. Normalization and extraction run outside the transaction. The worker locks the source and discards stale results if the configuration or last successful fetch changed. New, changed and reappearing listings require moderation. Public search exposes the canonical link and timestamp. See [operating limits and permission checklist](./ATS.md).
3. **Unresolved boundary (Engineering Review R1):** The existing `Application` workflow assumes an InternRadar company with active employer members. Until a permitted ATS provider and participating employer are confirmed (#60), imported vacancies do **not** have a verified external application delivery path.

### 5.3 Private CV storage and application flow (Implemented)
1. A verified candidate uploads a PDF or DOCX file (`POST /api/candidate/documents/`). `domain/document_api.py` validates non-empty size (`<= CV_MAX_FILE_SIZE`, default 10 MiB), extension match, and file structure (PDF header/`startxref`/`%%EOF` + xref table/stream, or DOCX ZIP with valid `[Content_Types].xml` and `word/document.xml`).
2. Bytes are written to the private S3/MinIO bucket under an opaque key `candidate-documents/<uuid4-hex>` via `domain/document_storage.py`, and metadata is stored in `CandidateDocument`.
3. Applying (`POST /api/candidate/applications/`) validates candidate ownership of the CV and supporting documents, active vacancy state, and `(candidate, vacancy)` uniqueness, then records `Application`, initial `ApplicationStatusEvent`, `Notification`, and queued `EmailDelivery`.
4. Downloads (`GET /api/candidate/documents/{id}/` for the candidate; `GET /api/employer/companies/{company_id}/applications/{id}/cv/` for authorized active company members) stream bytes directly through Django (`StreamingHttpResponse`, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`). `CandidateDocument` deletion is blocked (`409 Conflict` via `on_delete=PROTECT`) while attached to any application.

### 5.4 Application updates and notifications (Implemented)
1. An authorized company member updates an application status (`PATCH/POST` on `/api/employer/companies/{company_id}/applications/{id}/status/`).
2. Inside a database transaction, the backend updates `Application.status`, appends an immutable `ApplicationStatusEvent`, creates a recipient-scoped `Notification`, and inserts an `EmailDelivery` row keyed by `(recipient_email, event_type, event_key)`.
3. On transaction commit (`transaction.on_commit`), Celery dispatches `domain.send_email_delivery`, which calls Resend with `Idempotency-Key: <delivery.idempotency_key>`. Transient errors (`408`, `429`, `5xx`, network failures) retry up to 5 times with exponential backoff (`60s` to `3600s`); failures remain recorded on `EmailDelivery` without rolling back the application update.

### 5.5 Interview scheduling and calendar sync (Internal MVP; External Post-MVP)
1. **MVP (Implemented):** An authorized employer creates, updates, or cancels an `Interview` with timezone-aware UTC `start_at`/`end_at` (`end_at > start_at`) and a validated IANA `timezone_name`. Saving `Interview` atomically creates a candidate `Notification` and queues an `EmailDelivery`. Candidates respond (`accepted`/`declined`) via `/api/interviews/{id}/respond/`, and both roles read their scoped schedule at `/api/interviews/`.
2. **Post-MVP (Historical implementation preserved):** `Interview.save()` also hooks `schedule_interview_sync(...)` for active `CalendarConnection` records. Google Calendar and Microsoft Graph OAuth flows, Fernet-encrypted credentials (`CalendarConnection.encrypted_credentials`), `CalendarEventLink` mappings, and Celery sync tasks remain in the codebase from closed #24 and #25, but external calendar sync is deferred from the MVP release (#40).

### 5.6 AI skills matching and CV evidence
1. **Implemented baseline (`domain/matching_api.py`, `domain/skills_matching.py`):** Sends only cleaned candidate skill labels and vacancy `required_skills` (no personal profile fields or CV bytes) to OpenAI's Responses API (`POST https://api.openai.com/v1/responses`, `store: false`, strict JSON schema) via `domain/http_resilience.py` (`12s` timeout/budget, `1` attempt — retries disabled because OpenAI Responses `POST` has no `Idempotency-Key` and returns `429` for non-transient `insufficient_quota`, plus Redis circuit breaker). Responses are strictly validated so every required skill appears in exactly one of `matched_skills` or `skill_gaps`, and the explanation is grounded deterministically. Any missing key, refusal, HTTP/network/truncation error, open circuit, or schema violation falls back transparently to `_fallback` (`source="rule_based"`).
2. **Implemented evidence-backed assessment (#78):** Candidate-owned CVs are extracted locally with bounded parsing and contact redaction. Each assessment requires explicit consent and returns traceable CV/vacancy evidence, matched and missing requirements, and mandatory/preferred/unknown priority. Provider failure, unreadable CVs, and insufficient evidence are reported without blocking vacancy browsing or applications. The assessment remains advisory; independent human review of its synthetic evaluation packet is pending.
3. **Implemented deterministic discovery (#129, #130):** Skill-gap results count eligible vacancies from the database and include learning resources. The landing-page map ranks public vacancies from distinct skills supported by the candidate's CV, returns evidence excerpts and missing/ambiguous requirements, and makes no AI or Jooble request for ranking.

### 5.7 External provider resilience (`domain/http_resilience.py`, #62)
All implemented external HTTP provider clients route through `domain/http_resilience.py` (`resilient_urlopen`) so failures stay bounded across Gunicorn web workers and Celery workers:

- **Timeouts, end-to-end budgets, & jittered retries:** Each provider enforces both a per-attempt socket `timeout` and an end-to-end `total_timeout` budget (`<= 20s` across all defaults) that clamps subsequent attempt timeouts, aborts retries before exceeding the deadline, and checks the deadline between 64 KiB body chunks for real `HTTPResponse` streams to catch slow-drip responses. Retries use full-jitter exponential backoff (`random.uniform(0, min(max_delay, base_delay * 2**attempt))`), clamping numeric `Retry-After` headers to `max_delay`. Overrides can be supplied via `settings.HTTP_RESILIENCE_POLICIES`.
  - **Stdlib `urllib` timeout boundaries:** `urllib.request.urlopen(..., timeout=...)` sets a per-socket-operation timeout (connect and each `recv()`), not a preemptive syscall interrupt. Synchronous DNS resolution (`getaddrinfo`), a single blocking kernel syscall, and post-header client streaming (`stream=True` on S3 CV downloads) are bounded by OS/socket timeouts rather than forcibly killed mid-call.
- **Atomic Redis-backed circuit breakers & probe lock ownership:** Per-provider breaker state is stored in Django's default cache (`CACHES["default"]`, backed by Redis DB 2 when `REDIS_CACHE_URL` is configured and `LocMemCache` locally) using atomic failure counters (`cache.add` + `cache.incr`, preventing lost updates under concurrency), wall-clock `opened_at` timestamps, and unique ownership-tokenized half-open probe locks (`cache.add` + atomic Redis Lua compare-and-delete on `RedisCache`, lock-guarded compare-and-delete on `LocMemCache`). Stale probes that lose lock ownership cannot delete another worker's lock or clobber circuit state, and in-flight non-probe successes cannot close a concurrently opened circuit. If Redis is transiently unreachable, breaker operations fail open with a warning.
- **Idempotency, truncation, & security boundaries:** By default (`retryable=None`), only RFC-idempotent methods (`GET`, `HEAD`, `PUT`, `DELETE`, `OPTIONS`) or requests carrying an `Idempotency-Key` header retry; `POST`/`PATCH` without `Idempotency-Key` default to a single attempt unless callers explicitly opt in (`retryable=True`) for verified idempotent calls (Google `POST /revoke` accepting `200`/`400`, Google `POST /events` with deterministic `body["id"]` + `409 -> PUT`, Microsoft `POST /me/events` with deterministic `transactionId` and deterministic `PATCH`). Retries are explicitly disabled (`retryable=False`) on OpenAI `POST /v1/responses` (no `Idempotency-Key`, risk of duplicate billing on timeout, and non-transient `429 insufficient_quota`) and on OAuth `POST /token` for both `authorization_code` and `refresh_token` grants (Microsoft Entra ID rotates refresh tokens on use with single-use reuse detection; RFC 6749 permits rotation on Google too). Transient HTTP statuses (`408`, `429`, `5xx`), transport/timeout errors (`URLError`, `TimeoutError`, `OSError`), and truncated responses (`http.client.IncompleteRead` / `HTTPException` and short `Content-Length` reads) are retried when allowed and counted toward circuit tripping. Non-transient `4xx` responses and configuration errors (`ImproperlyConfigured`) never retry and never trip breakers. S3 uses a request factory for fresh AWS SigV4 signatures per attempt and `stream=True` for chunked downloads; ATS feeds (`domain/ats.py`) pass a non-redirecting `NoRedirect` opener and `max_bytes` caps (512 KiB for `robots.txt`, 5 MiB for board snapshots) so redirects and oversized responses raise `InvalidFeed` immediately without retrying or tripping the circuit breaker.

| Provider | Module | Per-Attempt / Total Budget / Attempts / Cooldown | Degraded / User-Visible Behavior | Integration Status |
|---|---|---|---|---|
| **OpenAI (`openai`)** | `domain/skills_matching.py` | `12s` / `12s` · `1` attempt (no POST retry) · `5` failures / `30s` | Falls back immediately to deterministic `source="rule_based"` match (`200 OK`); search and apply remain unaffected. | Implemented & verified (#62) |
| **Resend (`resend`)** | `config/emailing.py`, `domain/tasks.py` | `10s` / `20s` · `3` attempts (`Idempotency-Key`) · `5` failures / `30s` | Sends `Idempotency-Key`; transient failures, truncation, and `resend_circuit_open` mark `EmailDelivery` `retrying` for Celery backoff without rolling back domain writes. | Implemented & verified (#62) |
| **S3 / MinIO (`s3`)** | `domain/document_storage.py`, `domain/document_api.py`, `domain/employer_application_api.py` | `10s` / `20s` · `3` attempts · `5` failures / `20s` | Fresh SigV4 signature per retry; outage/truncation/open circuit returns `503 Document storage is unavailable.` without creating orphan DB rows. | Implemented & verified (#62) |
| **Google Calendar (`google_calendar`)** | `domain/google_calendar.py`, `domain/calendar_api.py` | `10s` / `20s` · `3` attempts (`1` for OAuth `/token`) · `5` failures / `30s` | Sync sets `sync_status="error"` (`provider_circuit_open`) and retries in Celery; disconnect returns `503`; OAuth callback redirects `?calendar=error`. | Implemented & verified (Post-MVP deferred) |
| **Microsoft Graph (`microsoft_graph`)** | `domain/microsoft_calendar.py`, `domain/calendar_api.py` | `10s` / `20s` · `3` attempts (`1` for OAuth `/token`) · `5` failures / `30s` | Sync sets `sync_status="error"` (`provider_circuit_open`) and retries in Celery; OAuth callback redirects `?calendar=microsoft-error`. | Implemented & verified (Post-MVP deferred) |
| **ATS feeds (`ats`)** | `domain/ats.py`, `domain/tasks.py` | `8s` / `20s` · `3` attempts · `5` failures / `60s` (`NoRedirect` opener + `max_bytes`) | Transient HTTP (`408`/`429`/`5xx`), truncation, timeouts, and open circuits raise `OSError` for Celery `refresh_ats` backoff while preserving `last_fetched_at` and active listings; redirects, `4xx`, and oversized payloads raise `InvalidFeed` without retrying or tripping the breaker. AI extraction (`domain/ats_extraction.py`) shares the `openai` breaker and falls back to deterministic regex extraction. | Implemented & fixture-verified (#60, #62; live permission & R1 pending) |
| **Stripe** | Not implemented (`#61`) | N/A | Deferred post-MVP; will adopt `resilient_urlopen` when `#61` is built. | Not implemented (Post-MVP `#61`) |

## 6. API contract, security, and privacy controls

### API contract
- Every routed `/api/` path in `config/urls.py` is documented in `config/api_schema.py` (exported to `openapi.yaml` via `uv run python manage.py export_openapi` and enforced in CI via `--check` and `domain/test_openapi_contract.py`).
- Standard pagination uses `page` (default 1) and `page_size` (default 20, max 100) returning `{count, page, page_size, next, previous, results}`.
- `frontend/scripts/generate-openapi-types.mjs` generates `frontend/src/services/openapi.generated.ts` from `openapi.yaml` (enforced by `npm run check:api-types` in `npm run build` and CI), keeping frontend route methods and domain enums aligned with the backend contract.

### Security controls (Implemented)
- **Authentication & CSRF:** Cookie-backed Django sessions (`SESSION_COOKIE_HTTPONLY=True`, `CSRF_COOKIE_HTTPONLY=True`), custom `domain.authentication.SessionAuthentication` returning HTTP `401` on unauthenticated calls, and `GET /api/auth/csrf/` issuing the token for `X-CSRFToken`.
- **Origin & transport hardening:** `AllowedOriginMiddleware` permits only same-origin requests and exact origins listed in `CSRF_TRUSTED_ORIGINS` (rejecting wildcards and unknown origins with `403`). When `DJANGO_DEBUG=False`, `security_settings()` refuses startup unless `DJANGO_SECRET_KEY` is unique (≥ 32 chars), `DJANGO_ALLOWED_HOSTS` is explicit, HTTPS redirect, secure cookies, and HSTS (`SECURE_HSTS_SECONDS >= 1`) are enabled.
- **Authorization:** Server-side role checks, active company membership checks (`IsCompanyMember`), object ownership checks, and `404` responses on unauthorized private detail reads to prevent resource enumeration.
- **Rate limiting:** DRF `ScopedRateThrottle` backed by Redis DB 2 (`sign_in`: `10/minute`, `registration`: `5/hour`, `account_recovery`: `5/hour`, `public_search`: `120/minute`, `matching`: `10/minute`).
- **Secrets & tokens:** Account verification/reset tokens store only SHA-256 digests (`AccountActionToken.token_digest`). Calendar OAuth credentials are Fernet-encrypted at rest. Logs avoid passwords, tokens, and CV payloads. CI runs `gitleaks` across full Git history.

## 7. Deployment, CI/CD, and operations

### Local development (`compose.yaml`)
- Docker Compose provisions PostgreSQL 16 (`5432`), Redis 7 (`6379`), MinIO (`9000` API / `9001` console), and a repeatable `minio-init` bucket setup (`internradar-local`).
- Django API runs via `uv run python manage.py runserver`; Celery worker via `uv run celery -A config worker`.

### Container image & Kubernetes (`Dockerfile`, `infra/helm/internradar`)
- Single multi-stage `Dockerfile` (`python:3.13-slim` pinned by digest, `uv.lock`, non-root uid `10001`, health check on `/api/health/`) serves both the Gunicorn API and Celery workers.
- `.github/workflows/image.yml` scans images with Trivy (failing on fixable critical CVEs) and publishes `ghcr.io/<owner>/project-intern/api` on `main`.
- `infra/helm/internradar` deploys separate `dev` (`values-dev.yaml`) and `prod` (`values-prod.yaml`) releases with `pre-install,pre-upgrade` migration hook Jobs, startup/readiness/liveness probes, CPU/memory HPAs, production PDBs (`minAvailable: 1`), `RollingUpdate` (`maxUnavailable: 0`), read-only root filesystems, and external Secrets (never committed to values).
- CI (`.github/workflows/ci.yml`, `helm.yml`) validates PostgreSQL + Redis backend tests, `makemigrations --check --dry-run`, `export_openapi --check`, deterministic skills-matching golden-set replay (`evals/run_skills_matching.py`, #55), frontend Vitest tests + generated API typecheck + production Vite build, Playwright E2E against Compose, `helm lint` + `kubeconform`, and `gitleaks`.
- Backup, restore, and operational procedures are documented in [`_docs/operations.md`](../../_docs/operations.md).

## 8. Open technical decisions and blockers

| Item | Tracking | Current Status |
|---|---|---|
| **ATS provider, permissions & R1 application delivery** | #60 | Owner selected Option C in Engineering Review: select a permitted ATS source and participating employer, and verify real application delivery before claiming imported-vacancy delivery works. `ATS_IMPORT_ENABLED` remains off (`0`). |
| **Independent review of synthetic CV assessment cases** | #55 / #78 | Implementation and synthetic regression coverage are merged; human review of the evaluation packet remains pending. |
| **Production Ingress, TLS & cookie topology** | #68 | Serve the built `frontend/dist` bundle and `/api/` on a shared HTTPS origin behind Ingress (matching `e2e/nginx.conf`) and enable TLS/security headers. |
| **CV retention & malware scanning** | Operations | Automatic CV purge/account-deletion retention policy and production malware scanning remain to be defined before public launch. |
