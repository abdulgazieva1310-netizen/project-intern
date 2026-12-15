# Core REST API

The maintained OpenAPI 3.1 contract is served at `GET /api/openapi.json` when
the Django development server is running (`http://127.0.0.1:8000/api/openapi.json`).
It describes first-party application routes. The API does not issue third-party
developer keys or expose private candidate profile fields or document bytes in
public schemas.

## Authentication and CSRF

Authentication uses Django session cookies. `GET /api/auth/csrf/` sets the CSRF
cookie and returns a `csrfToken`; send that value as `X-CSRFToken` on unsafe
requests. Register and sign-in are public but still require CSRF. `GET
/api/auth/me/` returns the current session state. Candidate, employer, and admin
routes require a signed-in user with the relevant role and, for company
resources, an active membership. Public vacancy browsing needs no account.

Email verification and password recovery use one-time links. Their request
endpoints return neutral responses so clients cannot discover whether an email
has an account. Throttled routes return HTTP 429.

## Requests, responses, pagination, and errors

JSON write endpoints accept `application/json`. Validation errors use HTTP 400
and return field-to-message arrays, for example:

```json
{"page_size": ["Ensure this value is between 1 and 100."]}
```

Role or membership failures return 403. Unauthenticated private requests return
401. Resource details that a user may not access return 404, protecting private
resource existence. List endpoints use `page` (default 1) and `page_size`
(default 20, maximum 100) and return `count`, `page`, `page_size`, `next`,
`previous`, and `results`. The OpenAPI contract contains representative request
and response shapes for the core routes and shared error responses.

## Core route groups

- Meta & Auth: `/api/openapi.json`, `/api/health/`, `/api/auth/*`
- Public companies & vacancies: `/api/companies/`, `/api/companies/{company_id}/`,
  `/api/vacancies/`, `/api/vacancies/{vacancy_id}/`
- Candidate profile and documents: `/api/candidate/profile/` (`GET`, `PATCH`),
  `/api/candidate/documents/` (`GET`, `POST`), `/api/candidate/documents/{document_id}/` (`GET`, `DELETE`)
- Candidate–vacancy advisory matching:
  `POST /api/candidate/vacancies/{vacancy_id}/match/` (session + CSRF,
  candidate role, throttled)
- Candidate applications and saved vacancies: `/api/candidate/applications/`,
  `/api/candidate/applications/{application_id}/`, `/api/candidate/favorites/` (`GET`, `POST`),
  `/api/candidate/favorites/{vacancy_id}/` (`DELETE`)
- Saved search criteria: `/api/candidate/saved-searches/` (candidate-owned CRUD;
  each response includes a `search_url` that can be reapplied to public search)
- Employer company, membership, verification, vacancy, application, and interview routes:
  `/api/employer/companies/*`
- Interviews and notifications: `/api/interviews/*`, `/api/notifications/` (`GET`),
  `/api/notifications/{notification_id}/` (`PATCH`)
- Admin verification, moderation queues, and read-only dashboard: `/api/admin/*`
- Historical external calendar sync (Post-MVP deferred): `/api/calendar/*`

### Candidate saved searches

`GET /api/candidate/saved-searches/` lists the signed-in candidate's saved
searches. `POST` creates one with a name and public vacancy criteria:

```json
{
  "name": "Remote Python",
  "criteria": {"work_format": "remote", "skills": ["Python", "Django"]}
}
```

The response contains the saved `id`, `name`, validated `criteria`, and a
`search_url`, plus creation and update timestamps. Open `search_url` to reapply
those criteria to public vacancy browsing. `PATCH
/api/candidate/saved-searches/{id}/` can update the name, criteria, or both;
`DELETE` removes the candidate's own saved search. A different candidate sees
404 for another user's item. Criteria accept the public filters described in
[public vacancy search](./public-vacancy-search.md); unknown or invalid filters
return HTTP 400.

### Administrator dashboard

These read-only endpoints require the administrator role:

- `GET /api/admin/dashboard/summary/` returns total user and employer-company
  counts, plus vacancy and application counts keyed by each persisted status.
- `GET /api/admin/dashboard/users/` returns paginated minimal user records
  (`id`, `email`, `role`, `is_active`, `email_verified`, `date_joined`).
- `GET /api/admin/dashboard/employers/` returns paginated company summaries
  with verification and approval states and active-member counts.
- `GET /api/admin/dashboard/vacancies/` returns paginated vacancy summaries
  with the current moderation status and company name.

The dashboard responses exclude candidate profile fields and CV metadata or
contents. List endpoints use the shared `page` and `page_size` parameters and
pagination envelope above.

The OpenAPI path list covers every routed `/api/` endpoint in `config/urls.py`;
update `config/api_schema.py`, run `uv run python manage.py export_openapi`, and
regenerate `frontend/src/services/openapi.generated.ts` (`npm run generate:api-types`)
whenever a route or its request/response contract changes. The search-specific
filter semantics are documented in [public vacancy search](./public-vacancy-search.md).
