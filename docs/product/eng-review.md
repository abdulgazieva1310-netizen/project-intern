# Engineering Review — InternRadar MVP

Status: review findings documented; issues open. Branch: `docs/gstack-validation`. Review target: the branch diff against the locally available `origin/main` at review time, including the then-untracked Office Hours, CEO Review and Design Review documents. At that time the tracked branch diff was empty and application code was reviewed as supporting context. The remote had not been fetched during the review. Before the documentation PR, `origin/main` was fetched and had advanced; the five review-document paths did not exist on that base. The engineering findings are a snapshot and have not been reverified against the advanced base. GitHub issue: #40.

## Scope record

The selected review comprises three new review documents and introduces no application classes or services in the branch diff. The owner-approved MVP retains AI-assisted resume analysis and matching, ATS vacancy aggregation, basic search, internal interview scheduling, and essential candidate and employer workflows. Advanced filters and external calendar synchronization are deferred. The December 17 course deadline is an owner-stated target.

Engineering findings and technical decisions are recorded below without changing existing application code or reopening approved product decisions.

## Decision ledger

### R1 — Delivery of applications for ATS-imported vacancies

**Finding:** High severity, high confidence. The approved product plan includes ATS aggregation and applying inside InternRadar. The existing vacancy model requires a company and creator (`domain/models.py`), while candidate submissions create an internal application (`domain/application_api.py`) for authorized company members to review (`domain/employer_application_api.py`). The reviewed code does not show that an external ATS employer receives an application when it is recorded internally. The Lever postings API, for example, documents application submission separately from fetching published listings and requires an API key for submissions.

**Current approved behavior:** candidates apply inside InternRadar and employers can review applications. ATS aggregation remains in the MVP. Nothing in this review approves changing that scope.

**Pending decision:** for the December 17 demonstration, determine how ATS-imported vacancies will satisfy the existing application-delivery promise.

| Option | Behavior | Benefit | Cost or gap |
|---|---|---|---|
| A | Use an ATS source with authorized application submission and verified delivery; retain internal tracking. | Preserves the intended end-to-end experience for imported vacancies. | Requires a suitable employer, credentials, provider integration and delivery tests before the deadline. |
| B | Only accept internal applications for imported vacancies when the employer has an active InternRadar account and can review them; mark other imported listings as discovery-only until a delivery path is verified. | Keeps internal applications meaningful for participating employers and avoids implying unverified delivery. | Reduces the number of imported vacancies accepting applications inside InternRadar; affects candidate coverage. |
| C | Defer the choice pending a named provider and employer; mark the issue as a demonstration blocker. | Preserves all current requirements without selecting an unverified mechanism. | Cannot claim the ATS application flow is ready until the decision and verification are complete. |

**Decision:** C, approved by the owner. Keep the requirement open until a specific ATS provider and employer are identified. Mark verified application delivery for imported vacancies as a December 17 demonstration blocker; do not change the approved internal application workflow. Source: https://github.com/lever/postings-api

**Approval readiness:** R1 option C was explicitly selected by the owner. The frontend is a separately developed implementation dependency, as the owner confirmed. The findings and test suggestions below do not authorize application changes. Provider selection and delivery remain unresolved rather than silently decided.

## Existing system and integration architecture

The approved design and `_docs/plan.md` describe the intended behavior. The Django/DRF backend and `config/api_schema.py` provide a starting contract; neither proves the complete product exists. The frontend has not been implemented and the team will develop it separately without Lovable. End-to-end integration, responsive behavior, accessibility and browser verification are pending until an actual frontend or approved mockups exist; mockups alone cannot verify backend integration.

```text
Candidate browser [pending] -> public vacancies -> vacancy detail
  -> session + CSRF -> profile / private CV -> fit assessment -> application
  -> notifications + interview response
Employer browser [pending] -> session + company authorization
  -> vacancies -> applications / authorized CV -> status -> interview
                                               ^
ATS source [provider and delivery pending] -> imported vacancy -> employer delivery [unverified]
```

Retain existing authentication, document storage, internal applications, notifications and interviews where they satisfy the requirements. Avoid rebuilding them merely because frontend work is new. `domain/matching_api.py:19` reads profile skills and compares them to vacancy skills; `domain/skills_matching.py:106` sends only skill labels to the provider, with deterministic fallback. `domain/document_api.py:107` stores uploaded documents. This is useful existing functionality, but the reviewed matching path does not extract and cite CV evidence, distinguish required from preferred qualifications, or establish the approved evidence-based resume analysis. Those capabilities and their evaluation remain implementation work, not a scope reduction.

### Workflow-to-contract mapping

| Approved flow | Contract and existing issue | Engineering assessment |
|---|---|---|
| Search, basic filters and vacancy details | `/api/vacancies/`, `_docs/api.md`, #29, candidate journey #31 | Use public paginated results; verify current filter contract. Advanced filter UI is post-MVP per CEO Review; reconcile #38 later. |
| Registration and session | `/api/auth/csrf/`, registration, verification, sign-in and sign-out in `config/urls.py`; #29, #31, #32 | Browser must use cookie credentials, fetch the CSRF token and send `X-CSRFToken` for unsafe requests; configure exact trusted origins and cross-origin cookie/CORS settings for the actual deployment. |
| Profile and CV | `/api/candidate/profile/`, `/api/candidate/documents/`; #29, #31 | Current OpenAPI says PUT (`config/api_schema.py:33`); implementation accepts PATCH (`domain/profile_api.py:135`). Reconcile and test before clients depend on either contract. Uploads use multipart and private storage; verify ownership, validation and recovery. |
| Fit analysis | `/api/candidate/vacancies/{vacancy_id}/match/` in `config/urls.py:91`; #29, #31 | Endpoint is absent from the reviewed OpenAPI paths and currently compares profile skill labels. Define and document evidence-backed CV and vacancy results, uncertainty and failure behavior before claiming design compliance. |
| Apply and track | `/api/candidate/applications/`; #29, #31 | Verify CV association, duplicate protection, candidate ownership and visible application status. Imported ATS delivery is R1. |
| Employer reviews and updates applications | `/api/employer/companies/{company_id}/applications/...`; #29, #32 | Verify membership and company isolation, authorized CV access and allowed status transitions. |
| Interview and notification | `/api/interviews/`, interview response, employer interview endpoints, `/api/notifications/`; #29, #31, #32 | Verify role-scoped visibility, response/status changes, notification recipients and timezone-safe display. External calendar synchronization is post-MVP. |
| Vacancy sourcing | Employer/admin creation and planned ATS aggregation; #29, #32 | Choose permitted source and verify ingestion, duplicate handling, freshness and R1 delivery. Source availability and employer participation remain unvalidated. |

**Contract mismatch:** public search OpenAPI lists `onsite` (`config/api_schema.py:31`), whereas the model and filter validator use `on_site` (`domain/models.py:275`, `domain/vacancy_api.py:34`). Align contract, backend and client with a regression check; no canonical replacement is approved by this review. Do not assume the published schema alone is sufficient for frontend generation.

## Failure modes, security and performance

| Failure | Required user-visible behavior / check | Current evidence and status |
|---|---|---|
| Expired session or invalid CSRF | Preserve form input, explain recovery and allow sign-in/retry. Verify cross-origin credentials and CSRF in a real browser. | Frontend and deployed origins pending. |
| Unauthorized profile, CV or employer application | Deny cross-user and cross-company access, without revealing private files; test both direct API and browser paths. | Existing authorization and document tests are starting points; current review did not execute them. |
| Bad/oversized upload or unavailable storage | Explain the error and allow retry without losing the rest of the form; never publish private CV bytes. | Validate format, limits and storage failure handling with isolated fake storage; browser behavior pending. |
| No vacancy results or failed search | Distinguish empty results, loading and recoverable errors; retain filters. | UX is specified in Design Review; frontend pending. |
| AI timeout, malformed output or insufficient evidence | Show uncertainty and source evidence where available; avoid unsupported claims. Search and application must remain usable. | Existing label comparison has fallback, but full evidence-backed analysis and its error UI are not established. |
| Imported listing cannot receive application | Do not claim successful employer delivery without verification. | R1 is an explicit demonstration blocker. The reviewed internal application path alone does not establish external ATS delivery; an unobserved downstream failure could be silent. **Critical gap: delivery not established.** |
| Repeated application, invalid status or interview response | Show a clear conflict or validation message and preserve submitted data; enforce permitted role/state transitions. | Check direct API and eventual browser behavior against #31/#32. |
| Interview time ambiguity | Store and exchange timezone-aware timestamps and display explicit local timezone; check day boundaries. | `config/settings.py:223` sets UTC; browser display and cross-zone behavior remain unverified. |

Performance is not measured. Prioritize bounded vacancy pagination, database query counts for list/detail and employer queues, file-size and memory limits for uploads, provider timeouts and rate limits, and bounded ATS retries/deduplication. Test against representative data once expected volumes are known; do not infer capacity from this review.

## Test environment and isolated data

Use an isolated local or CI environment with a disposable database, private test-only document storage, fake email/notification and AI providers, and a controlled ATS fixture or mock. Configure session, CSRF and exact allowed origins to match the planned frontend deployment. Never use production CVs, credentials or live third-party writes in routine tests. Use synthetic candidate A/B, employer members in separate companies, administrator, draft/published/imported vacancies, fake PDF/DOCX documents, applications, and interviews spanning UTC/local-date boundaries. Validate real ATS delivery separately with authorized credentials and a consenting participating employer; fixture success does not prove delivery.

### Test plan for #31, #32 and #29

These are proposed verification requirements; tests were not run during this plan review. Extend the relevant existing `domain/test_*` suites where practical; create frontend/browser coverage in the separately developed frontend when available.

| Layer | Critical checks and expected result |
|---|---|
| API contract | Exercise actual profile update method, on-site filter value, pagination and match endpoint against OpenAPI; documented request and backend behavior must agree. |
| Candidate permissions and CV | Candidate A can upload and use A's synthetic CV; candidate B and unrelated employers cannot access it. Reject invalid type/oversize, test storage failure and retry. |
| Application and employer isolation | Candidate applies once; duplicate returns a conflict. Only authorized company members see the application and its CV; other companies cannot change its status. Candidate sees the resulting status. |
| Notifications and interviews | Correct recipient sees each event; unrelated users do not. Check allowed and repeated interview responses, cancellation and status changes, with timezone-aware UTC and Kazakhstan local-date boundaries. |
| AI evidence and failure | Given synthetic CV/project and vacancy excerpts, verify each displayed claim links to actual input, mandatory/preferred and unknowns are distinguished, missing evidence is not invented, and provider failure leaves browsing/application usable. Compare with human-reviewed cases; no accuracy baseline has been measured. |
| ATS | With a fake provider, test duplicate records, retries and unavailable sources. With a named participating employer, verify authorized real application delivery before claiming the imported-vacancy flow works. |
| Browser E2E and accessibility | Once frontend exists, exercise #31 and #32 on desktop/mobile with keyboard and assistive technology: loading, empty/error states, preserved inputs, session/CSRF, CV access, application, status, notifications and interview responses. Pending; no visual or browser verification was performed. |

Tests made obsolete: none identified. No dependencies are approved by this review; ask before adding any to `pyproject.toml`.

## Delivery order and follow-up

| Workstream | Depends on | Notes |
|---|---|---|
| Contract alignment and isolated backend verification | Existing API and #29 | Coordinate shared API/schema files. |
| ATS source and employer validation | Provider permissions and employer participation | R1 delivery is a demonstration blocker. |
| Evidence-backed assessment | CV extraction and evidence contract; provider/privacy feasibility | Preserve approved MVP scope and use consented/synthetic data. |
| Separate frontend | Approved design and aligned API | Candidate and employer interfaces; parallelizable with source research, coordinate contracts. |
| Integrated QA | Frontend, backend, test environment and participating provider for live ATS delivery | Execute #31/#32; browser, accessibility and live delivery are pending. |

Parallel work is possible across contract/backend, ATS research and frontend, with shared contract changes coordinated; integrated QA follows their convergence. Worktree creation or merging is not authorized by this review.

## Implementation Tasks

- [ ] **T1 (P1)** — API contract: reconcile profile method, work-format enum and match endpoint documentation. Verify against runtime and regression tests. Files: `config/api_schema.py`, `domain/profile_api.py`, `domain/vacancy_api.py`, relevant `domain/test_*`. Effort: unknown pending implementation assessment.
- [ ] **T2 (P1)** — ATS: identify permitted provider and participating employer, settle R1 delivery, implement and verify ingestion and actual application delivery. Files depend on chosen provider; extend relevant domain tests. Effort: unknown; external dependencies unverified.
- [ ] **T3 (P1)** — Matching: specify and implement evidence-backed CV/vacancy assessment with uncertainty and safe failure behavior, then evaluate on synthetic and consented examples. Files: `domain/matching_api.py`, `domain/skills_matching.py`, document processing and relevant tests; exact additions pending design. Effort: unknown.
- [ ] **T4 (P1)** — Frontend and integration: implement approved candidate/employer flows separately; run #31/#32 browser, accessibility and API integration checks. Frontend paths and effort unknown until its repository and stack are chosen.
- [ ] **T5 (P1)** — QA environment: execute isolated role, CV, state, notification and timezone tests described above, then perform authorized provider checks. Files: existing domain tests and eventual frontend test suite; effort unknown.
- [ ] **T6 (P2)** — Reconcile `_docs/plan.md`, #38 and historical calendar issues with owner-approved deferrals when separately authorized. No issue or specification changes are made here.

## Scope, acceptance and completion summary

- **Scope changes:** none approved during Engineering Review. CEO-approved deferrals remain advanced vacancy filters and external calendar synchronization; internal scheduling and basic filters remain in scope. R1 defers a technical selection, not the MVP requirement.
- **Issue #40 engineering criterion:** this document maps flows to API paths and #29/#31/#32, specifies isolated data and environment, identifies blockers and records the requested role, CV, status, notification, interview response and timezone checks. Execution and live integration are pending. The owner confirmed a single functional MVP without a separate pilot application and a conditional readiness decision: launch follows resolution of the identified implementation blockers. Confirmed work owners are recorded in #40 and `docs/product/review-changes.md`; the participating ATS employer remains to be identified.
- **Review target:** current branch diff and the owner's approved context; application implementation was inspected, not changed. No test suite or browser was run. December 17 readiness and customer demand are not established.
- **Review findings:** architecture 3 (ATS delivery, missing frontend, evidence-backed AI gap); code quality/contract 2 (profile method and work-format enum); test/verification 1 (end-to-end and live provider unverified); performance 1 (capacity unknown). One critical silent-delivery gap flagged. One engineering decision remains unresolved: R1 provider/employer and delivery mechanism. These are review counts, not measured defects or test results.
- **Prior status:** CEO Review and Design Review were logged as `issues_open`; the CEO history includes a future-dated inconsistent entry, preserved rather than rewritten. Design plan score 6/10, with actual visual verification pending.
- **Workflow limitations:** `.gstack/tmp` remains unchanged at the owner's direction, so the optional task aggregation artifact is not written there. Provider selection, implementation and tests are follow-up work; estimates and metrics remain unknown.

## Reality checks

REALITY: premise-table finding Existing profile skill matching is not CV-evidence analysis; provider and employer remain unverified. domain/matching_api.py:19
REALITY: already-done finding During the review local origin/main was checked but not fetched; a later pre-PR fetch found that main had advanced. docs/product/eng-review.md:3
REALITY: surface-check finding Profile update and on-site filter disagree with documented schema; match route is absent from reviewed schema. config/api_schema.py:31
REALITY: binding-decisions pass Owner-approved MVP and deferrals are retained. docs/product/ceo-review.md:24
REALITY: numbers finding Effort and capacity unknown; no performance measurement or tests were run. docs/product/eng-review.md:1
REALITY: deferred-asks finding Browser verification and ATS delivery await frontend and a participating provider/employer. docs/product/eng-review.md:1
REALITY: pr-count pass No ship-policy file is present; default is one PR per wave. No PR or split is authorized here. docs/product/eng-review.md:1

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|---|---|---|---|---|---|
| CEO Review | `/plan-ceo-review` | Scope and strategy | 2 recorded | ISSUES OPEN | Approved scope; preserve history inconsistency and outstanding risks. |
| Outside Review | Claude Code, plan review | Independent second opinion | 0 | UNAVAILABLE | Claude Code not found; no independent outside result. |
| Eng Review | `/plan-eng-review` | Architecture and tests | 1 | ISSUES OPEN | ATS delivery, AI evidence, contract discrepancies, frontend and verification pending. |
| Design Review | `/plan-design-review` | UI/UX | 2 recorded | ISSUES OPEN | Approved design direction; visual verification pending. |
| DX Review | `/plan-devex-review` | Developer experience | 0 | NOT RUN | Not requested. |

**OUTSIDE COVERAGE:** Claude Code plan review unavailable; no cross-model completion is claimed. Codex has no read-only native fallback.

**VERDICT:** Engineering review records issues open; implementation readiness and the December 17 demonstration remain unverified. Engineering review required before treating the delivery blocker as cleared.

**UNRESOLVED DECISIONS:**
- R1: select a permitted ATS provider and participating employer, then decide and verify the application-delivery mechanism.
- Prior review unresolved items remain in their original records; the CEO review history has inconsistent timestamps and counts, so no definitive combined count is asserted here.
