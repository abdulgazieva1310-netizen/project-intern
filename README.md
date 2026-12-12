# InternRadar

InternRadar is an opportunity platform for students and recent graduates. This
repository starts with a React/TypeScript client and a Django REST API.

## Requirements

- Python 3.10 or newer and [uv](https://docs.astral.sh/uv/)
- Node.js 20 or newer and npm

## Run the API

From the repository root:

```sh
uv sync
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

## Run the backend smoke test

From the repository root:

```sh
uv run python manage.py test
```
