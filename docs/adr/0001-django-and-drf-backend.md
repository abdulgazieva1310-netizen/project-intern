# ADR 0001: Use Django and Django REST Framework for a modular API backend

- **Status:** Accepted
- **Scope:** Implemented (MVP)
- **Related:** [ARCHITECTURE.md](../specs/ARCHITECTURE.md), `pyproject.toml`, `config/`, `domain/`

## Context

InternRadar connects candidates, employers, and administrators across relational workflows (accounts, company verification, vacancy moderation, CV applications, status history, internal interviews, and notifications). The browser client is developed without Lovable (#58, #27 — later brought in-repository under `frontend/`), so the backend must expose a clean, documented, server-enforced REST API while staying small enough for a four-person student team to build, test, and deploy cleanly.

## Decision

Build the backend as a **modular monolith** using **Python 3.13+**, **Django 5.2+**, and **Django REST Framework (DRF)** served by Gunicorn:

- Keep project configuration, middleware, security guards, OpenAPI contract, and email queueing under `config/`.
- Keep relational models, reusable DRF permission classes, feature API modules, domain services, and Celery tasks under `domain/`.
- Enforce all role, company-membership, record-ownership, and state-transition checks server-side in Django/DRF rather than trusting the client.
- Maintain a single container image (`Dockerfile`) deployed for both API and Celery worker processes (`infra/helm/internradar`).

## Alternatives considered

- **TypeScript full-stack (Next.js / NestJS / Express):** Would share a language with a JS frontend, but lacks Django's integrated ORM, migration system, password hashing, and session/CSRF primitives out of the box, and is less ergonomic for Python-based CV parsing and AI evaluation (#78, #55).
- **Microservices split by domain:** Premature operational overhead for an MVP with closely coupled relational invariants (e.g., atomic application + status event + notification + email queue).
- **Managed BaaS (Supabase / Firebase):** Reduces custom boilerplate initially but constrains custom multi-role authorization, private CV streaming, immutable audit logs, and self-hosted Kubernetes/Helm deployment requirements.

## Consequences

- **Positive:** Fast iteration with mature ORM migrations (`makemigrations --check`), built-in security middleware, strong Python ecosystem for document parsing and AI integration, and straightforward CI testing (`manage.py test`).
- **Negative / Trade-offs:** Frontend (`frontend/`, TypeScript/React) and backend (Python/Django) use different languages, requiring disciplined OpenAPI contract alignment (`config/api_schema.py`, `openapi.yaml`, and generated `frontend/src/services/openapi.generated.ts`, reconciled in #79 and #58).
