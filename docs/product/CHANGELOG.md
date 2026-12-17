# Changelog

All notable changes to the `project-intern` repository are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### In review
- **Pilot Funnel & Feedback (#50, draft PR #114):** Pilot onboarding and feedback workflow — *@dooloe*. Moves to a release once merged.

### Product evidence
- **User feedback survey (#50):** 20 external respondents on 2026-12-17 (2 team members excluded): 11 found a relevant vacancy, 6 partly; ease 4.85/5; NPS +100 in a small friendly sample; top gap is vacancy supply. See `docs/product/user-feedback.md` — *@sabinasuleimenn-ss*.

### Feedback cycles (#50)
- **Survey cycle (2026-12-17):** "That website asks for token when you register" (survey, 20:21 Asia/Almaty) → issue #266 → PR #267: the verification link now confirms the e-mail by itself → shipped to prod 2026-12-17 23:35 Asia/Almaty (18:35 UTC, deploy-prod run 50127105663) — *@sabinasuleimenn-ss*.
- **Cycle 1:** feedback from 7 students via Google Form, 2026-12-15: "Verification emails didn't come through after signing up, so I wasn't sure if registration finished" → issue #126 / #235 → shipped in PR #228, #236, #242
- **Cycle 2:** feedback from 9 students via Google Form on 2026-12-15: "Would love a quick filter for remote internships and clearer mixing with Jooble listings in Kazakhstan" → issue #192 / #210 / #226 → shipped in PR #193, #212, #229, #230
- **Cycle 3:** feedback from 5 students via Google Form on 2026-12-16: "When the CV fit assessment is unavailable, the screen still shows old or unclear results" → issue #78 → shipped in PR #110, #111

---

## [0.6.0] - 2026-12-17 — live on internradar.kz

### Added
- **Jooble Kazakhstan vacancies on prod (#226, PR #229, #230):** Live internship/junior IT roles next to our own listings, with a shared quota cooldown — *@ttogzhann*.
- **Phone-triggered changes (#192, #210, #214, PR #193, #212, #217):** "Remote internships" shortcut and search tweaks requested from a phone through the Telegram bot and shipped by the orchestrator — *@abdulgazieva1310-netizen*.
- **Dev deploys by commit (PR #197, #198, #199, #200):** The orchestrator dispatches an immutable-SHA deploy to dev.internradar.kz and reports QA — *@abdulgazieva1310-netizen*.
- **Live game day (#123, PR #204, #227):** Prod API pod and Redis deleted under traffic: 0 failed requests, back in 10 s / 9 s — *@sabinasuleimenn-ss*.
- **Live load and Web Vitals (#122, PR #218, #231):** Load tiers on the cluster with 0% errors; LCP p75 2.2 s, INP 24 ms — *@sabinasuleimenn-ss*.
- **Telegram alerts (#123, PR #241, #243):** Grafana alert delivered to the team's phone in under a minute — *@sabinasuleimenn-ss*.
- **Budget and FinOps (#125, PR #203, #232):** ~27,800 ₸/month on Yandex Cloud KZ, budget alert at 30,000 ₸ — *@sabinasuleimenn-ss*.
- **Operations actions (#233, #244, PR #234, #237, #245):** Read-only e-mail queue and Grafana diagnostics in `status`; `make-admin` for the first administrator — *@sabinasuleimenn-ss*.

### Fixed
- **E-mails on prod (#126, #235, PR #228, #236, #242):** Resend domain verified (SPF/DKIM/DMARC); verification e-mails now delivered — *@sabinasuleimenn-ss*.
- **Grafana startup (#221, #238, PR #222, #239)** and **nightly backups to S3 (#219, PR #220)** — *@sabinasuleimenn-ss*.
- **Jooble flag wiring (#211, #215, PR #213, #216)** — *@ttogzhann*.
- **Keep the k3s node on apply (#201, PR #202)** and **bootstrap without on-call keys (#206, PR #207)** — *@sabinasuleimenn-ss*.

---

## [0.5.0] - 2026-12-16

### Added
- **CV-based vacancy ranking (#130, PR #149)** and **demo vacancy dataset (#162, PR #163)** — *@ttogzhann*.
- **Skill-gap ranking by vacancy demand (#129, PR #147)** — *@abdulgazieva1310-netizen*.
- **AI On-Call Responder (#128, PR #143, #151)** — *@abdulgazieva1310-netizen*.
- **Jooble live discovery (#60, PR #139)** and **Kazakhstan career-source research (#60, PR #113)** — *@ttogzhann*.
- **Browser LCP/FCP/INP load scenario, hybrid 1K–100K runner (#131, PR #140)** — *@ttogzhann*.
- **Orchestrator on Codex CLI and diagnostics (#53, PR #161, #165, #169, #175, #181, #186, #189)**, first phone-triggered run (#127, #176, PR #177, #178) — *@abdulgazieva1310-netizen*.
- **SSL Labs A+ on every host (#68, PR #134, #137, #141)**, **load tiers from Actions (#154, PR #158)**, **live infra in README (#64, #66, #67, PR #153)** — *@sabinasuleimenn-ss*.
- **Product information and slide 3 (#133, PR #148)**, **pain-mining evidence (#132, PR #138)** — *@dooloe*.

### Fixed
- **Layout shift during sign-in: CLS 0.59 → 0.02 (#144, PR #145)**, **registration e-mail UX (#157, PR #159)**, **admin pagination (#28, PR #155)** — *@ttogzhann*.
- **Nightly DB backup on k3s (#142, PR #146)**, **prod rollout one pod at a time (PR #136)** — *@sabinasuleimenn-ss*.

---

## [0.4.1] - 2026-12-15 — first deploy to internradar.kz

### Added
- **Production cluster (#64, #66, #67, #68, PR #115–#121):** Yandex Cloud Kazakhstan, k3s, Traefik + Let's Encrypt, Terraform, web image; all hosts live over HTTPS — *@sabinasuleimenn-ss*.
- **Keyless CI login via GitHub OIDC (#124, PR #135)** — *@sabinasuleimenn-ss*.

---

## [0.4.0] - 2026-12-15

### Added
- **Database Hardening (#71, PR #93):** Added PgBouncer, daily `pg_dump` backups, and restore drill (`f0764b6`, `9b421ba`) — *@sabinasuleimenn-ss*.
- **Chaos Engineering & Runbooks (#72, PR #96):** Ran chaos game day, bounded Celery/Redis timeouts, added AI-degraded alert, postmortem, runbooks, and FinOps notes (`20170a4`) — *@sabinasuleimenn-ss*.
- **Presentation & Defense Deck (#73, PR #97):** Added defense deck draft, PDF build, and infra-info (`d4bcbdf`) — *@sabinasuleimenn-ss*.
- **Unit Economics (#49, PR #112):** Modeled product unit economics (`67a25d1`) and clarified cost assumptions along with load evidence (`ae19a7c`) — *@dooloe*.
- **CV Assessment (#78, PR #110, PR #111):** Added evidence-backed CV assessment (`af52295`, `bad24d6`) and completed frontend integration (`9d8967d`, `fce9770`) — *@abdulgazieva1310-netizen*, *@togzhannnnn*.
- **Telegram Pipeline (#54, PR #90):** Implemented Telegram phone intake (`34c23fb`) and merged the Telegram pipeline into `main` (`cbf6513`, `f09df87`) — *@abdulgazieva1310-netizen*.
- **Red-Team Security QA (#57, PR #108):** Added red-team security QA node (`c334c61`, `249466d`) — *@abdulgazieva1310-netizen*.
- **FinOps Orchestrator (#56, PR #107):** Added orchestrator FinOps reporting (`83a3cfe`, `736f7f7`) — *@abdulgazieva1310-netizen*.
- **Skills Matching Evals (#55, PR #106):** Added skills matching golden-set evaluations (`92bd246`, `020c054`) — *@abdulgazieva1310-netizen*.
- **ATS Aggregation & Discovery (#60, PR #91):** Modeled ATS sources and blocked internal submissions for imports (`e5120be`), exposed attributed discovery-only listings in search and API types (`be208ca`), and synchronized permission-gated Greenhouse/Lever snapshots with moderation and offline tests (`6f5d16f`) — *@togzhannnnn*, *@ttogzhann*.
- **HTTP Resilience Layer (#62, PR #92):** Added shared HTTP resilience helper with Redis circuit breaker (`eddcdaf`), routed all five provider clients through it (`2016ffd`), integrated ATS feeds (`b2c1905`), and added deterministic resilience QA tests (`8e11757`, `15ed70e`) — *@togzhannnnn*, *@ttogzhann*.
- **Notifications UI & E2E Coverage (#63, PR #98, PR #104):** Added notifications UI and closed E2E coverage gaps (`9519635`), added isolated E2E seed command and Compose overlay (`87b55d7`), added Playwright E2E coverage for candidate/employer/admin journeys (`1e887c0`, `18d9814`), and integrated Playwright E2E stack in CI with failure trace uploads (`1dba13e`, `c065cca`) — *@togzhannnnn*, *@ttogzhann*.

### Changed & Hardened
- **Audit Fixes & Security Hardening (#58, PR #109):** Hardened favorites guards, external URL validation, OpenAPI method parity, ATS E2E, workspace accessibility, and docs (`0ed0522`, `8b8bd0b`, `ad55661`) — *@togzhannnnn*, *@ttogzhann*.
- **Resilience Hardening (#62):** Hardened circuit breaker atomicity, budgets, truncation, and POST safety (`ab41638`), and disabled unsafe OpenAI/OAuth POST retries while bounding chunked reads (`0493daf`) — *@togzhannnnn*.
- **Notifications & E2E Hardening (#63):** Hardened notifications fetch/retry, tab URL sync, and deterministic E2E gates (`4a4bd4c`); aligned verification links, interview timezone labels, and debug mail config (`670f895`) — *@togzhannnnn*.
- **Custom Skills (#52, PR #105):** Updated custom skills configuration (`cf83711`, `45116cd`) — *@abdulgazieva1310-netizen*.

### Fixed
- **CV Assessment UI (#78, PR #111):** Cleared unavailable CV assessment results from the frontend display (`0ba6d35`) — *@togzhannnnn*.
- **Landing Accessibility & Responsiveness (#27, PR #101):** Fixed landing responsive overflow, keyboard focus, drawer focus, and touch targets (`b3b089d`, `33e923a`) — *@togzhannnnn*, *@ttogzhann*.
- **Employer Workspace Refetch (#94, PR #95):** Prevented redundant initial `EmployerWorkspacePage` refetch (`6712405`, `bf2e9a7`) — *@togzhannnnn*, *@ttogzhann*.
- **E2E Seed Cleanup (#63):** Fixed `seed_e2e` `PROTECT` cleanup, added settings guardrail tests, and hardened mailbox lookup (`7bcdd5d`) — *@togzhannnnn*.

### Documentation & Research
- **Demand Validation (#48, PR #103):** Documented demand validation evidence and gaps (`24f1d66`, `9dce300`) — *@dooloe*.
- **Competitive Teardown (#46, PR #100):** Researched competitors and decision criteria (`4cbde1a`, `ee5f209`) — *@dooloe*.
- **CusDev Synthesis (#45, PR #99):** Synthesized customer development interviews (`66dd2a9`, `9ba7872`) — *@dooloe*.
- **ATS Documentation (#60):** Documented ATS permissions, operating limits, unresolved employer delivery (`4c40075`), and ATS QA status (`dd6c459`) — *@togzhannnnn*.

---

## [0.3.0] - 2026-12-14

### Added
- **Frontend Milestone 1 & 2 (#58, PR #89):**
  - Built React frontend shell, OpenAPI client, public discovery, and auth (`2e52fa0`).
  - Redesigned UI with radar branding, asymmetric hero, search dock, AI fit UX, and visual identity refinements (`1745597`, `c684629`, `8cb65f8`, `9ad47ac`, `b148b42`).
  - Added typed candidate, employer, and admin API services (`72b09e3`) and implemented Milestone 2 workspaces (`1f08e9f`).
  - Added frontend CI, workspace pagination, applicant filters, and retry recovery (`b97ad8a`).
- **Observability (#69, PR #76):** Added OpenTelemetry traces, metrics, JSON logs, RED/USE dashboard, and SLO alerts (`4b7d817`) — *@sabinasuleimenn-ss*.
- **Load Testing (#70, PR #77):** Added k6 load suite for 1K–100K users, fixed search/feed indexes and DB connection reuse, and added report (`60f1e6b`) — *@sabinasuleimenn-ss*.
- **Issue Orchestrator (#53, PR #88):** Built issue orchestrator graph (`8beee12`) and hardened orchestrator budget gates (`4c566a5`) — *@abdulgazieva1310-netizen*.
- **GitHub & Custom Skills (#51, #52, PR #85, #86, #87):** Installed reusable GitHub skills (`e638a39`), added custom skill work (`15f2ef5`), and recorded PR #86 skill evidence (`8079977`) — *@abdulgazieva1310-netizen*.

### Changed & Fixed
- **Frontend Workspaces & Security (#58):**
  - Fixed Milestone 1 accessibility, SEO, favicon, and expanded QA test suite (`7d027a6`).
  - Optimized mobile CLS, lazy-loaded routes, and fixed Milestone 2 workspace state (`757fca4`).
  - Aligned public company claims and guarded external applications (`1fa5d45`).
  - Covered employer verification recovery, scoped requests, and matching failures (`48c0885`).
  - Separated recruiter vacancy access from company administration (`f4673b4`).
  - Fixed Windows API type checks, documented persistent SQLite, and aligned frontend tokens (`64c3b64`).

### Documentation & Specifications
- **Specs & OpenAPI (#59, #79, PR #82, #83):** Moved specs to `docs/specs`, added `DATA_MODEL` and ADRs (`a8e9a01`), and reconciled MVP OpenAPI contract with backend behavior plus contract tests (`45392d2`) — *@togzhannnnn*.
- **CusDev & Launch Decisions (#40, #43, #44, PR #80, #81, #84):** Documented gstack product reviews (`a432944`), conditional launch decision and owners (`9d986d4`), Kazakhstan-wide pilot geography (`8a27a37`), customer development interview script (`f16a427`), and candidate interviews (`b77f2e8`) — *@dooloe*.
- **Frontend Docs (#58):** Documented frontend CI commands and production integration checks (`2a6832f`) — *@togzhannnnn*.

---

## [0.2.0] - 2026-12-13

### Added
- **Core Hiring & Scheduling Workflow:**
  - Created and edited employer vacancies (`b6ea465`) and added administrator vacancy moderation (`8a9a62e`).
  - Built public vacancy browsing and search (`6d21947`) and candidate vacancy favorites (`a4a0397`).
  - Defined application and status history models (`3dced54`), candidate application submission with selected CVs (`b50fa6c`), private candidate application tracking (`330d85a`), employer applicant review (`4cbe0d9`), and application status transitions (`ee98e02`).
  - Defined interview and calendar data models (`42f10db`), employer interview scheduling and responses (`3388210`), and internal interview calendar views (`79fd9f8`).
- **Notifications & Background Tasks:**
  - Defined in-app notification model (`8409a2a`) and recipient-scoped notifications (`70336be`).
  - Integrated transactional email via Resend (`5e6c06b`).
  - Scheduled vacancy expiry and deadline reminders (`4223601`).
- **Infrastructure:**
  - **CI & OpenAPI Gate (#41, PR #42):** Added CI, OpenAPI drift gate, and commit-to-issue map (`d4b9d92`, `3d0a9ba`, `deefd09`) — *Claude*.
  - **Container Security (#65, PR #74):** Added hardened Dockerfile and Trivy-scanned image build (`1054845`) — *Claude*.
  - **Kubernetes (#66, PR #75):** Added Helm chart with dev/prod values, probes, HPA, PDB, and migration hook (`2f6c1c1`) — *Claude*.

### Documentation
- Added `README.md` and domain documentation (`e417be3`) — *@abdulgazieva1310-netizen*.

---

## [0.1.0] - 2026-12-12

### Added
- **Project Planning & Architecture:** Added initial `plan.md` (`d3fc06a`), `architecture.md` and `tasks.md` (`fdda2fa`, `2c637e0`), `Agents.md` and process docs (`ed4128a`), and `pm.md` with task template (`83d5a6c`).
- **Project Skeleton & Local Services:** Set up React client and Django API skeleton (`cc0f1d5`) and added local development services and configuration (`59ca3a6`).
- **Identity, Company & Candidate Foundations:**
  - Defined core identity, company, and vacancy models (`d50fa03`).
  - Added email/password account flow (`533fb7d`), role-aware API permissions (`b1527f8`), and email verification/account recovery (`9a6e3ec`).
  - Built candidate profile management (`914811e`), private candidate CV management (`94766f9`), and streamed private CV downloads (`9731c29`).
  - Built company profiles and employer membership (`b78c0c2`) and implemented employer verification and approval (`b6704c3`).

### Fixed & Hardened
- Fixed MinIO image sources for local Compose (`41f3169`).
- Fixed account flow QA findings (`3674bea`) and candidate profile QA findings (`4485d42`), with browser tests for profile saves (`e9e4771`) and private company record permission tests (`02511fd`).
- Rejected malformed company website URLs (`479e71c`) and enforced company website URL length (`5382a03`).
