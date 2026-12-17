# Development environment notes

## Telegram phone-triggered orchestration (#54)

The repository implementation is in `telegram_bot/`. It supports allowlisted private text and voice requests, creates a `phone-triggered` GitHub issue, runs the orchestrator, and replies with the PR, dev URL, QA summary, token count, and cost when available.

### Live run evidence

- **Status**: completed via Codex CLI backend (`ORCHESTRATOR_BACKEND=codex`). Claude Code authentication was unavailable; Codex CLI was used.
- **Phone-triggered issue**: #176 (`phone-triggered`, `ai-agent` labels)
- **PR**: https://github.com/abdulgazieva1310-netizen/project-intern/pull/177
- **Run trace**: `orchestrator/runs/176-20261216T190147Z-a110e8f3.json`
- **CI**: 7/7 checks passed — Backend tests (PostgreSQL), Browser E2E (Playwright), Container image/Build + Trivy, Frontend tests and production build, Secret scan (gitleaks), Skills matching golden-set, Web image.
- **QA**: passed (`qa_retries: 0`)
- **Tokens**: 287,390
- **Cost**: $0.1628 estimated API-equivalent (`actual_subscription_charge_usd: null`)
- **Dev deployment**: `dev_deploy_status: blocked`, `dev_url: null` — `ORCHESTRATOR_DEV_DEPLOY_COMMAND` not configured by Infra.
- **Run status**: `awaiting_human` (human review gate reached)

### Follow-up evidence: remote internships shortcut (#192)

- **Phone-triggered issue**: [#192](https://github.com/abdulgazieva1310-netizen/project-intern/issues/192), requesting a one-click Remote internships shortcut on vacancy search.
- **PR**: [#193](https://github.com/abdulgazieva1310-netizen/project-intern/pull/193), merged as commit `0acc89f0e5dcd29bce1977061ca44c61c2869de7` on 2026-12-17.
- **Run trace**: [`192-20261217T073532Z-d5f7c94e.json`](../orchestrator/runs/192-20261217T073532Z-d5f7c94e.json)
- **CI and QA**: all 7 PR checks passed; normal QA and security QA passed with `qa_retries: 0`.
- **Usage**: 283,980 input + 2,318 output = 286,298 tokens. Cost was `$0.1747837` estimated API-equivalent; `actual_subscription_charge_usd` is `null` (not an actual subscription charge).
- **Dev deployment**: not completed. The trace records `dev_deploy_status: blocked`, `deploy_dev` decision `BLOCK`, and `dev_url: null`; it does not retain the specific blocking reason or deployment-command configuration.
- **Live-site check**: `https://dev.internradar.kz/` returned HTTP 200 when checked on 2026-12-17 at 07:52 UTC, but served bundle `/assets/index-BYhnoERu.js` did not contain the `Remote internships` shortcut label. Its `Last-Modified` header was 2026-12-15 11:37:38 UTC, before PR #193 merged. The feature was therefore not present on the checked dev site.
- **Privacy and evidence limits**: the trace omits the issue title and all stage summaries; it contains the issue-body hash, public issue URL/run metadata, node decisions/statuses, accounting, and event types. This note contains no secrets, raw prompts, personal data, or raw request text. No screenshot of this run is included.
- **#127 status**: this run adds phone-triggered, PR, QA, and accounting evidence, but it does not meet #127's dev-deployment/preview acceptance criterion. Keep #127 open until the shortcut is deployed and verified on the dev site.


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
