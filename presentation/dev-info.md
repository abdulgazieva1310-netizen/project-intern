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
- **Initial dev check**: `https://dev.internradar.kz/` returned HTTP 200 at 07:52 UTC on 2026-12-17, but still served the Dec 15 bundle before the deployment path was added. The initial feature deployment was therefore still outstanding at that point.
- **Dev deployment path**: [PR #197](https://github.com/abdulgazieva1310-netizen/project-intern/pull/197) added the manual dev-only Helm action; [PR #198](https://github.com/abdulgazieva1310-netizen/project-intern/pull/198) fixed its verification to inspect Vite's lazy-loaded vacancy page chunk.
- **Successful dev deployment**: [Terraform workflow run #41](https://github.com/abdulgazieva1310-netizen/project-intern/actions/runs/50010779363) completed successfully on 2026-12-17. It ran `deploy-dev` from workflow commit `061cc0538e559da28f9aa4836254031442ea0042`, resolved requested image SHA `c760cb0`, verified both immutable GHCR images, upgraded only Helm release `internradar-dev` in namespace `dev`, and confirmed the web rollout and lazy-loaded button bundle. The Terraform `apply` and dual-environment `bootstrap` steps were skipped; prod was not deployed by this run.
- **Dev screenshot**: [Vacancy search on dev.internradar.kz with the Remote internships button active](img/dev-remote-internships-2026-12-17.png), captured 2026-12-17 at `https://dev.internradar.kz/vacancies?work_format=remote&opportunity_type=internship`.
- **Telegram screenshot**: no Telegram capture was present among the tracked presentation assets or attached to [issue #192](https://github.com/abdulgazieva1310-netizen/project-intern/issues/192) or [PR #193](https://github.com/abdulgazieva1310-netizen/project-intern/pull/193). The [issue](https://github.com/abdulgazieva1310-netizen/project-intern/issues/192) and [run trace](../orchestrator/runs/192-20261217T073532Z-d5f7c94e.json) are linked as the available intake evidence; no Telegram screenshot is represented as existing.
- **Usage and privacy**: the trace records 283,980 input + 2,318 output = 286,298 tokens and `$0.1747837` estimated API-equivalent; `actual_subscription_charge_usd` is `null`, so this is not an actual subscription charge. The trace omits the issue title and stage summaries; this note contains no secrets, raw prompts, personal data, or raw request text.
- **#127 status**: the remote shortcut is now deployed and verified on dev, completing the deployment evidence requested by #127. This PR closes #127.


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
