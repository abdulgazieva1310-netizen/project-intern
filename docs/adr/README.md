# Architecture Decision Records (ADRs)

This directory records the major architectural decisions made for InternRadar, grounded in the implemented backend codebase and reconciled with the owner-approved gstack product reviews ([`docs/product/review-changes.md`](../product/review-changes.md), issue #40).

| ADR | Title | Status | Scope / Notes |
|---|---|---|---|
| [0001](./0001-django-and-drf-backend.md) | Use Django and Django REST Framework for a modular API backend | Accepted | Implemented (MVP) |
| [0002](./0002-postgresql-relational-datastore.md) | Use PostgreSQL as the primary relational data store | Accepted | Implemented (MVP) |
| [0003](./0003-celery-and-redis-async-processing.md) | Use Celery and Redis for background tasks, schedules, and throttling | Accepted | Implemented (MVP) |
| [0004](./0004-s3-compatible-private-storage-for-cvs.md) | Store candidate CVs in private S3-compatible object storage (MinIO locally) | Accepted | Implemented (MVP) |
| [0005](./0005-session-authentication-and-csrf.md) | Use HTTP-only session cookies, CSRF tokens, and exact-origin CORS | Accepted | Implemented (MVP) |
| [0006](./0006-openai-skills-matching-with-fallback.md) | Use OpenAI Responses API for advisory matching with deterministic fallback | Accepted (Extending in #78) | Baseline implemented; CV evidence planned (#78) |
| [0007](./0007-employer-submitted-vacancies-and-hybrid-ats-supply.md) | Start with employer-submitted vacancies; extend MVP to hybrid ATS supply | Amended (#40 / #60) | Employer flow implemented; ATS planned (#60, R1 blocker) |
| [0008](./0008-internal-interview-scheduling-and-post-mvp-calendar-sync.md) | Keep internal interview scheduling in MVP and defer external calendar sync | Accepted (#40) | Internal MVP implemented; Google/Outlook preserved as post-MVP |
