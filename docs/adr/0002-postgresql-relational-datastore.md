# ADR 0002: Use PostgreSQL as the primary relational data store

- **Status:** Accepted
- **Scope:** Implemented (MVP)
- **Related:** [DATA_MODEL.md](../specs/DATA_MODEL.md), `domain/models.py`, `config/settings.py`, `compose.yaml`, `.github/workflows/ci.yml`

## Context

InternRadar's core entities have strict relational integrity and audit requirements: case-insensitive unique user emails, one application per `(candidate, vacancy)`, protected foreign keys preventing deletion of CVs attached to applications, immutable status and moderation logs, database-level check constraints on salary ranges and interview intervals, and atomic creation of domain rows alongside `Notification` and `EmailDelivery` records.

## Decision

Use **PostgreSQL 16** (via `psycopg[binary]` and `django.db.backends.postgresql`) as the durable relational source of truth for local Docker Compose, CI, staging, and production:

- Enforce invariants at the database layer using `UniqueConstraint` (including functional `Lower("email")`), `CheckConstraint`, `on_delete=PROTECT` on audit/application references, and targeted B-tree indexes.
- Use `JSONField` (validated as JSON lists/dicts) for flexible multi-value attributes (`skills`, `education`, `experience`, `links`, `locations`, `benefits`, `required_skills`, `criteria`) without introducing premature join-table proliferation.
- Retain SQLite (`:memory:` default when `DB_ENGINE` is unset) solely as a zero-setup default for quick local unit tests, while CI (`ci.yml`) always runs the full test suite against PostgreSQL 16.

## Alternatives considered

- **Document database (MongoDB):** Weak fit for multi-entity transactions (`Application` + `ApplicationStatusEvent` + `Notification` + `EmailDelivery`), foreign-key `PROTECT` semantics, and strict relational constraints.
- **MySQL / MariaDB:** Viable, but PostgreSQL offers stronger check constraints, functional unique indexes (`Lower("email")`), transactional DDL for Django migrations, and first-class JSONB support.
- **SQLite in production:** Unsuitable for multi-replica Kubernetes deployments (`infra/helm/internradar` with API + Celery workers) and concurrent writes.

## Consequences

- **Positive:** Strong ACID guarantees, `select_for_update()` locking for idempotent email delivery (`domain/tasks.py`), enforced database constraints, and reliable logical backups (`pg_dump`/`pg_restore` in `_docs/operations.md`).
- **Negative / Trade-offs:** Developers running local SQLite tests can occasionally miss PostgreSQL-specific behavior unless they run against Compose PostgreSQL or CI; CI mitigates this by running every PR on PostgreSQL 16.
