# InternRadar

InternRadar is an opportunity platform for students and recent graduates. This
repository contains the Django REST API (`config/`, `domain/`), the React + Vite
browser client (`frontend/`), and the Playwright end-to-end suite (`e2e/`).

## Live

| Environment | Site | API health |
|---|---|---|
| prod | https://internradar.kz | https://api.internradar.kz/api/health/ |
| dev | https://dev.internradar.kz | https://api.dev.internradar.kz/api/health/ |
| observability | https://obs.internradar.kz (Grafana, login required) | |

k3s on Yandex Cloud Kazakhstan, deployed with Terraform and Helm from GitHub Actions; see
[`infra/cluster/README.md`](./infra/cluster/README.md) and
[`presentation/infra-info.md`](./presentation/infra-info.md).

## Requirements

- Python 3.10 or newer and [uv](https://docs.astral.sh/uv/)
- Node.js 24 and npm (for `frontend/` and `e2e/`)
- Docker Engine with the Compose v2 plugin

## Configure local services

From the repository root, create a local environment file and validate the
sample Compose configuration (the provider entries are placeholders; no live
provider credentials are needed for local startup):

```sh
cp .env.example .env
uv run python scripts/check_local_config.py
```

Start PostgreSQL, Redis, and MinIO, then run the repeatable bucket setup:

```sh
docker compose --env-file .env up -d --wait postgres redis minio
docker compose --env-file .env run --rm minio-init
```

PostgreSQL is available on port 5432, Redis on 6379, and MinIO on 9000 with its
console on 9001. Redis database 2 is used for shared API rate-limit state. The
development bucket is `internradar-local` by default.
Compose keeps database, Redis, and MinIO data in named volumes. To stop the
services while retaining their data, run:

```sh
docker compose --env-file .env down
```

To remove the local data as well, use `docker compose --env-file .env down -v`.

## Run the API

From the repository root:

```sh
set -a
. ./.env
set +a
uv sync
uv run python manage.py migrate
uv run python manage.py runserver
```

The public health endpoint is available at `http://127.0.0.1:8000/api/health/`
and returns `{"status":"ok"}`.

### Seed demo vacancies

To populate 14 clearly labeled synthetic Kazakhstan IT internship, trainee, and
junior vacancies for testing CV-to-vacancy ranking and evidence-based AI
assessment locally:

```sh
uv run python manage.py seed_demo
```

Re-running the command is idempotent. To remove only the synthetic demo dataset:

```sh
uv run python manage.py seed_demo --clear
```

Demo records use `@demo.internradar.invalid`, set `is_demo=True`, are excluded
from administrator analytics, and stay hidden in production (`DJANGO_DEBUG=false`)
unless `DEMO_VACANCIES_ENABLED=1` and `--allow-non-debug` are explicitly set.

## Specifications and documentation

- [Product Requirements (PRD)](./docs/specs/PRD.md) — MVP scope, status matrix, and acceptance criteria
- [Architecture](./docs/specs/ARCHITECTURE.md) — system context, backend modules, workflows, and deployment shape
- [Data Model](./docs/specs/DATA_MODEL.md) — entities, relations, constraints, and Mermaid ER diagram
- [Architecture Decision Records (ADRs)](./docs/adr/README.md) — recorded architectural decisions
- [Product Review Summary](./docs/product/review-changes.md) — consolidated gstack review decisions (#40)
- [Customer development synthesis](./docs/product/cusdev-synthesis.md) — candidate interview findings, limitations, and open questions (#45)

### Application architecture

```mermaid
flowchart LR
  Browser --> React["React + TypeScript client"]
  React --> API["Django REST API"]
  API --> PostgreSQL
  API --> Redis
  API --> S3["Private S3-compatible CV storage"]
  Redis --> Celery["Celery workers"]
  Celery --> Resend
  API --> OpenAI
```

See the [full architecture and scope](./docs/specs/ARCHITECTURE.md).

## Client and deployment

The React + TypeScript browser client lives in [`frontend/`](./frontend/README.md)
and talks to the Django API over `/api/...` using HTTP-only session cookies and
CSRF tokens. In local development, Vite proxies `/api` to `http://127.0.0.1:8000`
when `VITE_API_BASE_URL` is left empty.

```sh
cd frontend
npm ci
npm test        # Vitest unit & component suite
npm run build   # checks generated OpenAPI types, typechecks, and writes frontend/dist
npm run dev     # local dev server on http://127.0.0.1:5173
```

See [`frontend/README.md`](./frontend/README.md) for local SQLite setup, generated
OpenAPI type commands (`npm run generate:api-types` / `npm run check:api-types`),
and same-origin vs. cross-origin deployment guidance, and see
[deployment and recovery guidance](./_docs/operations.md) before deploying an
environment or planning a restore. Provider credentials always stay on the server.

The [public vacancy search contract](./_docs/public-vacancy-search.md)
documents the backend filter parameters (basic filters are in the MVP; advanced
filter UI is deferred to post-MVP per #40).
The core API contract is available at `/api/openapi.json` in development; see
[API documentation](./_docs/api.md) for session authentication, CSRF, pagination,
and error behavior.
Historical backend setup instructions for external calendar sync (deferred to
post-MVP per #40) are preserved for [Google](./_docs/google-calendar.md)
and [Microsoft](./_docs/microsoft-calendar.md) OAuth integrations.

## Container image

`Dockerfile` builds one image for the API and the Celery worker: multi-stage,
`python:3.13-slim` pinned by digest, dependencies from `uv.lock`, non-root user
(uid 10001), health check on `/api/health/`. CI builds it on every PR, fails on
fixable critical CVEs (Trivy) and pushes `ghcr.io/<owner>/project-intern/api`
on `main`.

```sh
docker build -t internradar-api .
docker run --env-file .env -p 8000:8000 internradar-api                         # API (gunicorn)
docker run --env-file .env internradar-api celery -A config worker -l INFO      # worker
```

## Run the background worker

In another repository-root terminal, load the same local environment and start
Celery:

```sh
set -a
. ./.env
set +a
uv run celery -A config worker --loglevel=INFO
```

## Run the backend smoke test

From the repository root:

```sh
uv run python manage.py test
```

## Run browser end-to-end tests

Playwright E2E tests live in [`e2e/`](./e2e/README.md) and run against the full
Compose stack (`compose.yaml` + `compose.e2e.yaml`) with isolated synthetic data
seeded via `manage.py seed_e2e`. See [`e2e/README.md`](./e2e/README.md) for the
complete local startup, run, and trace-inspection commands.
