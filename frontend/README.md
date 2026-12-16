# InternRadar browser client

Run commands from the repository root unless shown otherwise. Use Node 24 and npm.
The client reads the repository OpenAPI file during the build. Keep the root checkout available.

## Local development

The React client lives in `frontend/` and uses the Django API in this checkout.
Run `uv sync` at the repository root. For local SQLite development, set the
database name in the Django terminal before migrating. The default in-memory
database disappears when the migration process exits. Repeat the setting in
each new terminal that runs Django, including when creating a test account.
Skip this step if you already use a persistent development database.

In PowerShell use

```powershell
$env:DB_NAME = "internradar.local.sqlite3"
```

In a POSIX shell use

```sh
export DB_NAME=internradar.local.sqlite3
```

Then start Django in that same terminal.

```sh
uv run python manage.py migrate
uv run python manage.py runserver 127.0.0.1:8000
```

Start the client in a second terminal.

```sh
cd frontend
npm ci
npm run dev
```

Open http://127.0.0.1:5173. Leave VITE_API_BASE_URL empty to proxy /api to Django.
Set VITE_DEV_PROXY_TARGET to change the local upstream. Keep VITE_DEV_MOCK_AI_EVIDENCE
off for API testing. Synthetic previews cannot demonstrate CV analysis.

## CI and deployment

Run these checks from a clean checkout. The build checks generated API types,
runs TypeScript checks and writes the static bundle to frontend/dist.

```sh
cd frontend
npm ci
npm test
npm run build
```

After an agreed contract change in `config/api_schema.py`, export `openapi.yaml`
(`uv run python manage.py export_openapi`), run `npm run generate:api-types` from
`frontend/`, and review the generated diff. All routed `/api/` endpoints in
`config/urls.py` are covered in `openapi.yaml` and verified against route drift.

Serve dist at the HTTPS site root. Route /api/ to Django before applying the
index.html fallback for browser navigation. Preserve the original host, HTTPS
scheme, cookies, CSRF header and multipart uploads. Keep private responses out
of shared caches. The Vite development proxy does not ship with the bundle.
Leave VITE_API_BASE_URL empty for same-origin deployment. A separate API origin
requires credentialed CORS, trusted CSRF origins and compatible cookie settings
before building with that origin. Never put secrets in VITE variables.

Before release, reload /vacancies and /candidate/applications directly. Check
/api/health/, sign in, submit an application with a private CV, check the tracker
and confirm that only authorized users can download the CV. Verify sign-out
and email verification/reset links against the deployed hostname.

## Integration boundaries

- Public company profiles require approval in domain/company_api.py. Public
  vacancies require both approval and verification in domain/vacancy_api.py.
  Active recruiters can manage vacancies. Company edits and verification
  submissions require an owner or admin.
- For #78, live skill matching is advisory. Confirm consent, evidence and
  failure responses against the published API before enabling CV analysis.
- For #60, source metadata is provisional. Confirm attribution, source links
  and delivery with a participating employer before claiming imported
  applications reach that employer.
