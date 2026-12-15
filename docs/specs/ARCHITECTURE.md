# InternRadar Architecture

> **Status:** Aligned with the current Django + DRF backend repository, container/Helm deployment artifacts, and approved MVP scope in [PRD.md](./PRD.md) (reconciled with issue #40).
>
> **Related specs:** [PRD.md](./PRD.md) · [DATA_MODEL.md](./DATA_MODEL.md) · [Architecture Decision Records](../adr/README.md) · [API Notes](../../_docs/api.md) · [Operations Guide](../../_docs/operations.md)

## 1. Purpose and scope

This document describes the technical architecture of InternRadar, mapping implemented backend components, planned MVP capabilities, and deferred post-MVP integrations to concrete modules and runtime boundaries.

InternRadar is built as a **modular Django + Django REST Framework backend** paired with **Celery background workers** and a **separately maintained browser client** (planned in #58/#27, not stored in this repository). Every authorization, ownership, validation, and external-provider boundary is enforced server-side.

## 2. Technology stack and component status

| Concern | Technology | Responsibility | Status |
|---|---|---|---|
| **Web client** | Browser SPA (separate repo, without Lovable) | Public search, candidate/employer/admin interfaces | **Planned (MVP)** (#58, #27) |
| **API service** | Python 3.13+, Django 5.2+, Django REST Framework, Gunicorn | Domain rules, session + CSRF auth, RBAC/ownership checks, REST endpoints, OpenAPI schema | **Implemented (Backend API)** |
| **Relational database** | PostgreSQL 16 (`psycopg[binary]`); SQLite fallback for local tests | Authoritative state for all domain entities, constraints, audit trails, and delivery state | **Implemented** |
| **Broker & shared cache** | Redis 7 | Celery task broker/result backend (DB 0/1) and shared DRF `ScopedRateThrottle` cache (DB 2; `LocMemCache` locally) | **Implemented** |
| **Background processing** | Celery worker + Celery Beat | Async Resend email delivery, hourly vacancy expiration, daily deadline reminders, opt-in ATS ingestion | **Implemented** (fixture-tested #60) |
| **Private document storage** | S3-compatible object storage (MinIO in local Compose) | Private CV and supporting document bytes accessed via stdlib AWS SigV4 client | **Implemented** |
| **Transactional email** | Resend HTTP API (`config/emailing.py`) | Account verification/recovery, application, interview, and deadline reminder emails | **Implemented (MVP)** |
| **AI matching / analysis** | OpenAI Responses API (`domain/skills_matching.py`) | Strict-schema advisory skill matching with deterministic rule-based fallback; evolving to evidence-backed CV analysis | **Implemented baseline** · **Planned MVP extension** (#78) |
| **ATS vacancy sources** | Greenhouse and Lever JSON boards | Permitted entry-level IT vacancy ingestion, deduplication, and field extraction | **Fixture-tested** (#60, live permission and R1 pending) |
| **External calendar sync** | Google Calendar API & Microsoft Graph OAuth | Syncing internal interviews to external user calendars with Fernet-encrypted refresh tokens | **Implemented (historical #24/#25)** · **Post-MVP (Deferred)** |
| **Container & K8s delivery** | Multi-stage `Dockerfile`, Docker Compose, Helm chart (`infra/helm/internradar`) | Local dev stack, Trivy-scanned GHCR image, dev/prod Kubernetes deployment with HPA/PDB/migration hook | **Implemented** |

See [ADRs 0001–0008](../adr/README.md) for the rationale and trade-offs behind each major choice.

## 3. System context

```mermaid
flowchart LR
    Browser["Candidate, employer, or admin browser"] --> Web["Separate Web Client (Planned MVP #58)"]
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

The backend uses two Python packages — `config/` (project wiring, middleware, security, OpenAPI schema, email adapter) and `domain/` (models, permissions, feature API modules, services, Celery tasks) — keeping modules cleanly separated by domain responsibility inside a single deployable unit.

| Package / Module | Responsibility | Status |
|---|---|---|
| `config/settings.py` | Environment-driven config, fail-fast production security guards (`security_settings`), DB/Redis/S3/Celery Beat setup, DRF throttle rates | Implemented |
| `config/middleware.py` | `AllowedOriginMiddleware` — exact-origin CORS enforcement tied to `CSRF_TRUSTED_ORIGINS` | Implemented |
| `config/views.py`, `domain/authentication.py`, `domain/account_tokens.py` | Health check, OpenAPI JSON serving, CSRF bootstrap, registration, sign-in/out, email verification, password reset (`AccountActionToken`) | Implemented |
| `config/api_schema.py`, `domain/management/commands/export_openapi.py` | Maintained OpenAPI 3.1 schema and `openapi.yaml` export/drift checker (reconciliation tracked in #79) | Implemented (reconciliation in #79) |
| `config/emailing.py`, `domain/tasks.py` | Resend HTTP client, idempotent `EmailDelivery` queueing (`transaction.on_commit`), Celery retry task, Beat tasks (`expire_vacancies`, `queue_vacancy_deadline_reminders`) | Implemented |
| `domain/models.py` | 19 relational models with database constraints, indexes, and immutability guards (see [DATA_MODEL.md](./DATA_MODEL.md)) | Implemented |
| `domain/permissions.py` | Reusable DRF permissions: `IsCandidate`, `IsEmployer`, `IsAdministrator`, `IsCompanyMember`, `IsCandidateOwner`, `IsPrivateRecordOwner` | Implemented |
| `domain/profile_api.py` | Candidate private profile management and visibility-filtered employer profile view | Implemented |
| `domain/document_api.py`, `domain/document_storage.py` | PDF/DOCX structural validation, stdlib AWS SigV4 S3/MinIO client, private streaming download, protected deletion | Implemented |
| `domain/company_api.py`, `domain/company_verification_api.py` | Company profiles, team memberships (`owner`/`admin`/`recruiter`), verification submissions, admin approve/reject | Implemented |
| `domain/vacancy_api.py`, `domain/vacancy_moderation_api.py` | Employer vacancy CRUD/submit, admin moderation queue, public search/detail (basic + historical advanced filters) | Implemented |
| `domain/favorite_api.py`, `domain/saved_search_api.py` | Candidate saved vacancies and validated saved search criteria | Implemented |
| `domain/application_api.py`, `domain/employer_application_api.py` | Application submission, duplicate protection, immutable status history, employer review, authorized CV streaming | Implemented |
| `domain/interview_api.py`, `domain/notification_api.py` | Timezone-aware internal interview scheduling, candidate accept/decline, cancellation, recipient-scoped notifications | Implemented |
| `domain/matching_api.py`, `domain/skills_matching.py` | Privacy-minimized skill matching via OpenAI Responses API + deterministic fallback; planned extension to CV evidence in #78 | Implemented baseline / Planned #78 |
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

### 5.6 AI skills matching and planned CV evidence analysis
1. **Implemented baseline (`domain/matching_api.py`, `domain/skills_matching.py`):** Sends only cleaned candidate skill labels and vacancy `required_skills` (no personal profile fields or CV bytes) to OpenAI's Responses API (`POST https://api.openai.com/v1/responses`, `store: false`, strict JSON schema, 20 s timeout). Responses are strictly validated so every required skill appears in exactly one of `matched_skills` or `skill_gaps`, and the explanation is grounded deterministically. Any missing key, refusal, HTTP/network error, or schema violation falls back transparently to `_fallback` (`source="rule_based"`).
2. **Planned MVP extension (#78):** Extend matching to extract/cite verifiable CV and vacancy evidence, separate mandatory from preferred (or unknown) requirements, enforce explicit candidate data-use notice/consent, and evaluate accuracy on synthetic and consented datasets (#55).

## 6. API contract, security, and privacy controls

### API contract
- Core routes are registered in `config/urls.py` and documented in `config/api_schema.py` (exported to `openapi.yaml` via `uv run python manage.py export_openapi` and enforced in CI via `--check`).
- Standard pagination uses `page` (default 1) and `page_size` (default 20, max 100) returning `{count, page, page_size, next, previous, results}`.
- **Known discrepancies tracked in #79 (not modified by #59):**
  1. `/api/candidate/profile/` update method in `config/api_schema.py` (`PUT`) vs. `domain/profile_api.py` (`PATCH`).
  2. Public search work-format value in `config/api_schema.py` (`onsite`) vs. `domain/models.py` / `domain/vacancy_api.py` (`on_site`).
  3. `/api/candidate/vacancies/{vacancy_id}/match/` is routed in `config/urls.py` but not yet documented in `config/api_schema.py`.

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
- CI (`.github/workflows/ci.yml`, `helm.yml`) validates PostgreSQL + Redis backend tests, `makemigrations --check --dry-run`, `export_openapi --check`, `helm lint` + `kubeconform`, and `gitleaks`.
- Backup, restore, and operational procedures are documented in [`_docs/operations.md`](../../_docs/operations.md).

## 8. Open technical decisions and blockers

| Item | Tracking | Current Status |
|---|---|---|
| **ATS provider, permissions & R1 application delivery** | #60 | Owner selected Option C in Engineering Review: select a permitted ATS source and participating employer, and verify real application delivery before claiming imported-vacancy delivery works. |
| **Evidence-backed CV analysis contract & consent** | #78, #55 | Define CV text extraction, data minimization/consent flow, mandatory-vs-preferred evidence schema, and evaluation benchmarks. |
| **OpenAPI contract reconciliation** | #79 | Align profile HTTP method, `on_site` enum, and matching endpoint schema with backend behavior and regression tests. |
| **Frontend origin & cookie topology** | #58, #68 | Confirm whether the separate web client shares a site/origin with the API (affecting `SameSite` cookie policy and `CSRF_TRUSTED_ORIGINS`) and enable TLS/Ingress. |
| **CV retention & malware scanning** | Operations | Automatic CV purge/account-deletion retention policy and production malware scanning remain to be defined before public launch. |
