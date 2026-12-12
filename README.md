# InternRadar

InternRadar is an opportunity platform for students and recent graduates. This
repository starts with a React/TypeScript client and a Django REST API.

## Requirements

- Python 3.10 or newer and [uv](https://docs.astral.sh/uv/)
- Node.js 20 or newer and npm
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
console on 9001. The development bucket is `internradar-local` by default.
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

## Run the client

In another terminal:

```sh
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite.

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
