# Development environment notes

## Telegram phone-triggered orchestration (#54)

The repository implementation is in `telegram_bot/`. It supports allowlisted private text and voice requests, creates a `phone-triggered` GitHub issue, runs the orchestrator, and replies with the PR, dev URL, QA summary, token count, and cost when available.

### Live run evidence

- Status: **not run in this environment**. `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_USER_IDS`, `OPENAI_API_KEY`, `ORCHESTRATOR_DEV_DEPLOY_COMMAND`, and Claude Code authentication were not configured during implementation.
- Screenshot: pending a real authorized phone-triggered run; no screenshot is fabricated.
- Run log: pending a real run. Unit tests use mocked Telegram/GitHub/OpenAI interfaces and are not production or deployment evidence.

## Full-Stack & API contribution (#78, #129, #130)

### Architecture and API contract

The browser client is React, TypeScript, and Vite; the API is Django REST Framework backed by PostgreSQL, Redis/Celery, and private S3-compatible CV storage. [`config/api_schema.py`](../config/api_schema.py) is the maintained OpenAPI contract; [`openapi.yaml`](../openapi.yaml) and generated client types are checked for drift in CI.

### Evidence-backed candidate assessment

- **#78:** A candidate selects their own PDF/DOCX and gives per-request consent. The API extracts bounded text locally, redacts contact details, and returns cited CV/vacancy evidence with matched, missing, and mandatory/preferred/unknown requirements. Unreadable CVs, insufficient evidence, and provider failures are reported without blocking vacancy browsing or applications. See [`cv_assessment.py`](../domain/cv_assessment.py) and [`test_cv_assessment.py`](../domain/test_cv_assessment.py).
- **#129:** Skill-gap results use counts from eligible vacancy records and include free learning resources; they do not invent demand numbers.
- **#130:** The landing-page map ranks up to ten public vacancies from distinct skills supported by the CV, with evidence excerpts and missing/ambiguous requirements. It is deterministic and does not call AI or Jooble for ranking. See [`CvVacancyMap.tsx`](../frontend/src/components/CvVacancyMap.tsx).

### Resilience, testing, and measured CLS

The three core MVP provider paths use the shared resilience layer (#62): OpenAI assessment failures fall back transparently without unsafe POST retries; Resend uses idempotency keys and durable Celery delivery state; S3 retries with fresh signatures and bounded errors. Provider tests use deterministic mocks, not live credentials. Assessment, skill-gap, map, OpenAPI, and browser flows are covered by merged PRs [#110](https://github.com/abdulgazieva1310-netizen/project-intern/pull/110), [#111](https://github.com/abdulgazieva1310-netizen/project-intern/pull/111), [#147](https://github.com/abdulgazieva1310-netizen/project-intern/pull/147), and [#149](https://github.com/abdulgazieva1310-netizen/project-intern/pull/149); their required CI checks passed.

The authenticated landing-page CLS p75 fell from **0.5935 to 0.0160** in the local Compose/k6 v2.4.0 verification (two browser iterations; zero browser errors), a 97.3% reduction. The measurement setup and before/after results are in [`cls-144-verification.md`](../docs/load-testing/cls-144-verification.md). This is local runtime evidence, not proof of production deployment or live vacancy availability. Independent human review of the synthetic #78 evaluation packet remains pending.
