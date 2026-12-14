# ADR 0003: Use Celery and Redis for background tasks, schedules, and throttling

- **Status:** Accepted
- **Scope:** Implemented (MVP; planned ATS ingestion tasks in #60)
- **Related:** [ARCHITECTURE.md](../specs/ARCHITECTURE.md), `config/celery.py`, `config/settings.py`, `config/emailing.py`, `domain/tasks.py`

## Context

Several InternRadar workflows call slow or unreliable external services or run on recurring schedules: transactional email delivery via Resend, hourly vacancy expiration, daily deadline reminders, planned ATS vacancy collection (#60), and historical external calendar synchronization (#24, #25). Blocking HTTP requests on external API calls would degrade latency and risk rolling back or failing core user actions when providers experience transient outages. In addition, multi-instance API deployments need shared rate-limit counters.

## Decision

Use **Celery** workers and **Celery Beat** backed by **Redis 7**:

- **Durable outbox pattern:** Persist intent in PostgreSQL first (e.g., `EmailDelivery` with a unique `(recipient_email, event_type, event_key)` constraint and `UUID4` `idempotency_key`), then enqueue the Celery task inside `transaction.on_commit(..., robust=True)`.
- **Bounded retries:** Retry transient provider failures with exponential backoff (`max_retries=5`, `60s`–`3600s` for `domain.send_email_delivery`) and record status and bounded error codes in PostgreSQL.
- **Scheduled jobs:** Run Celery Beat in UTC (`CELERY_ENABLE_UTC=True`) for `domain.expire_vacancies` (hourly) and `domain.queue_vacancy_deadline_reminders` (daily at 09:00 UTC), and reuse the same worker infrastructure for planned ATS ingestion (#60).
- **Shared rate-limit cache:** Use Redis DB 2 (`REDIS_CACHE_URL`) as Django's cache backend for DRF `ScopedRateThrottle` across API replicas, with `LocMemCache` fallback only for isolated local tests.
- **Non-durable broker assumption:** Treat Redis strictly as transient queue/cache state; PostgreSQL remains the source of truth so Redis restarts do not lose domain records.

## Alternatives considered

- **Synchronous provider calls inside HTTP views:** Couples request latency and reliability to Resend/ATS availability and prevents automatic retries.
- **Django-Q2 / Dramatiq / RQ:** Lighter in some setups, but Celery is the standard Django ecosystem choice with built-in Beat scheduling, retry backoff, Helm worker health checks (`celery inspect ping`), and broad operational tooling.
- **Database-backed task queue only:** Avoids Redis, but lacks shared high-throughput rate-limiting cache and puts polling load on PostgreSQL.

## Consequences

- **Positive:** Fast HTTP responses, resilient external integrations, idempotent retryable email delivery, consistent multi-replica throttling, and a ready worker tier for ATS ingestion (#60).
- **Negative / Trade-offs:** Adds Redis, worker, and single-instance Beat processes to local and Kubernetes operations; requires monitoring worker heartbeats and queue backlog (`_docs/operations.md`).
