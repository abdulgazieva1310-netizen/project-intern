# InternRadar — Product Requirements Document (PRD)

> **Status:** Reconciled with the Django REST API, the in-repo React + Vite browser client (`frontend/`), the Playwright E2E suite (`e2e/`), and the owner-approved gstack product reviews ([`docs/product/review-changes.md`](../product/review-changes.md), issue #40).
>
> **Related specs:** [Architecture](./ARCHITECTURE.md) · [Data Model](./DATA_MODEL.md) · [Architecture Decision Records](../adr/README.md)
>
> **Scope convention:** Every capability below is tagged as **Implemented (MVP)**, **Implemented (Backend API)**, **Planned (MVP)**, or **Post-MVP (Deferred)** so that product intent, completed full-stack/backend work, and deferred features remain distinct.

## 1. Product overview

**Product name:** InternRadar

**Tagline:** Find your first IT opportunity.

InternRadar is a responsive web platform connecting university students and recent graduates with entry-level IT internships, trainee programs, and junior roles. Candidates discover opportunities, evaluate their fit against vacancy requirements, apply with a CV, and track applications through interview scheduling. Employers publish vacancies, review applicants, and schedule interviews. Administrators verify employers, moderate vacancies, and monitor platform activity.

**Core value proposition:** One platform for discovering suitable entry-level IT opportunities, understanding candidate–vacancy fit with traceable evidence, and managing the journey from application to interview.

**Current delivery posture (per #40 and subsequent #60 decision):**
- InternRadar is **pre-launch**. The repository contains the tested Django + Django REST Framework backend API, the in-repo React + TypeScript + Vite browser client (`frontend/`, without Lovable, #58/#27), the reconciled OpenAPI 3.1 contract (`config/api_schema.py` / `openapi.yaml`, #79/#58), and the Playwright E2E suite (`e2e/`, #63).
- The team will deliver a **single functional MVP** rather than a separate pilot application, with lightweight manual validation (candidate interviews and manual fit assessments) informing rollout.
- Launch readiness remains **conditional** on production TLS/Ingress (#68) and deployment verification. Direct ATS integration and its R1 employer application delivery path were moved to Post-MVP by the Product owner in #60 on 17 December 2026; they are not MVP launch gates. The #78 assessment implementation is merged; independent human review of its synthetic evaluation packet remains pending.

## 2. Target users, opportunity types, and geography

### Target users
- University students (initially 3rd- and 4th-year IT students).
- Recent IT graduates (within 12 months of graduation).
- Employers and recruiting teams hiring interns and junior IT specialists.
- Platform administrators.

### Opportunity types
- Internships (`internship`).
- Trainee programs (`trainee`).
- Junior positions (`junior`).
- Entry-level remote jobs (represented via `work_format=remote` across the three opportunity types).

### Geographic and industry scope
- **Initial pilot geography:** All of Kazakhstan (initial candidate research recruitment starts in Almaty; pilot scope is Kazakhstan-wide).
- **Longer-term geographic vision:** Kazakhstan, CIS, and remote entry-level IT opportunities worldwide.
- **Industry scope:** IT only.

## 3. Roles and access

InternRadar enforces three primary roles (`User.Role`):

1. **Candidate** — searches for opportunities, manages a profile and private CVs, requests fit analysis, applies, tracks applications, and responds to interview invitations.
2. **Employer** — manages a company profile and team memberships, completes company verification, publishes vacancies, reviews applications and authorized CVs, updates statuses, and schedules interviews.
3. **Administrator** — reviews employer verification submissions, moderates submitted vacancies, and inspects platform summaries and queues.

Access rules (**Implemented (Backend API)**):
- Public visitors browse and search approved, active vacancies and approved company profiles without registering.
- Registration, email verification, and role-based session authentication are required for protected candidate, employer, and administrator actions.
- Candidate profiles are **private by default** (`visible_to_employers=False`); candidates explicitly opt in and select which profile sections (`employer_visible_sections`) are visible to employers.
- Private candidate documents (CVs) are never exposed publicly and are accessible only to the owning candidate and authorized members of companies to which the candidate applied.

## 4. Capability status matrix

| Area | Capability | Status | Tracking / Notes |
|---|---|---|---|
| **Auth & Accounts** | Email/password registration, sign-in, sign-out, session + CSRF, email verification, password reset | **Implemented (MVP)** | `config/views.py`, `domain/account_tokens.py`, `frontend/src/pages/AuthPages.tsx` |
| **Auth & Accounts** | Google OAuth user sign-in | **Post-MVP (Deferred)** | Not implemented; email/password is the MVP auth flow |
| **Candidate Profile & CVs** | Candidate profile CRUD, granular visibility controls, private PDF/DOCX CV upload/list/stream/delete | **Implemented (MVP)** | `domain/profile_api.py`, `domain/document_api.py`, `frontend/src/pages/CandidateProfilePage.tsx` (`PATCH` reconciled in #79) |
| **Vacancy Discovery** | Public paginated vacancy search & basic filters (`q`, `country`, `city`, `work_format`, `opportunity_type`, `experience_required`) | **Implemented (MVP)** | `domain/vacancy_api.py`, `frontend/src/pages/VacancySearchPage.tsx` (`on_site` reconciled in #79) |
| **Vacancy Discovery** | Advanced filters (`salary_min/max/currency`, `skills`, `deadline_from/to`, `employment_type`, `english_requirement`) | **Implemented (Backend API — historical)** · **Post-MVP (Deferred for MVP UI)** | Preserved in `domain/vacancy_api.py` and [`_docs/public-vacancy-search.md`](../../_docs/public-vacancy-search.md); deferred from MVP UI per CEO Review (#40, #38) |
| **Vacancy Discovery** | Saved favorites & saved search criteria | **Implemented (MVP — Favorites)** · **Partial historical saved-search implementation** · **Post-MVP (#37 full client workflow)** | The API supports saved-search CRUD and the client lists/deletes saved searches; create/edit/reapply controls in the full #37 client workflow are deferred. |
| **Vacancy Discovery** | Customizable job alerts & side-by-side vacancy comparison | **Post-MVP (Deferred)** | `EmailDelivery.EventType.JOB_ALERT` reserved; alert subscriptions not built |
| **Vacancy Supply** | Direct employer vacancy authoring, submission, admin moderation, scheduled expiry & deadline reminders | **Implemented (MVP)** | `domain/vacancy_api.py`, `domain/vacancy_moderation_api.py`, `domain/tasks.py`, `frontend/src/pages/EmployerWorkspacePage.tsx`, `AdminDashboardPage.tsx` |
| **Vacancy Supply** | Direct ATS vacancy aggregation (e.g., Greenhouse/Lever/Workable/career pages) | **Fixture-tested, Post-MVP (Deferred)** | CEO Review (#40) originally retained ATS aggregation in the MVP. The Product owner later moved direct ATS integration to Post-MVP in #60 (17 Dec 2026). `ATS_IMPORT_ENABLED=0`; no participating employer permissions or verified application-delivery path are available. Existing fixtures and guards remain; they do not establish live permission or delivery. |
| **Vacancy Supply** | Broad web scraping & source marketplace | **Post-MVP (Deferred)** | Out of MVP scope |
| **AI Assessment** | Baseline advisory skill-label matching (OpenAI + deterministic rule-based fallback) | **Implemented (MVP)** | `domain/matching_api.py`, `domain/skills_matching.py`, `frontend/src/components/FitAssessmentPanel.tsx` (reconciled in #79; synthetic golden-set replay eval in CI via #55) |
| **AI Assessment** | Evidence-backed CV & vacancy assessment with consent, citations, and uncertainty (#78) | **Implemented (MVP)** | `domain/cv_assessment.py`, `frontend/src/components/FitAssessmentPanel.tsx`; synthetic tests and E2E are in #110/#111; independent human review of the synthetic evaluation packet remains pending. |
| **AI Assessment** | Deterministic CV-to-vacancy ranking and demand-based skill gaps (#129/#130) | **Implemented (MVP)** | `domain/skill_gap_api.py`, `frontend/src/components/CvVacancyMap.tsx`; ranks public database vacancies from CV evidence and reports persisted demand counts. |
| **AI Assessment** | AI CV rewriting / improvement suggestions & AI job recommendations | **Post-MVP (Deferred)** | Explicitly excluded from #78 MVP scope |
| **Applications** | Direct application submission with CV/supporting docs, duplicate protection, immutable status history, employer review & status updates | **Implemented (MVP)** | `domain/application_api.py`, `domain/employer_application_api.py`, `frontend/src/pages/CandidateApplicationsPage.tsx`, `EmployerWorkspacePage.tsx` |
| **Applications** | Candidate application withdrawal | **Post-MVP (Deferred)** | Recommended policy; not yet implemented |
| **Interviews & Calendars** | Internal timezone-aware interview scheduling, candidate accept/decline, cancellation, internal calendar listing | **Implemented (MVP)** | `domain/interview_api.py`, `domain/models.py`, `frontend/src/pages/CandidateApplicationsPage.tsx`, `EmployerWorkspacePage.tsx` |
| **Interviews & Calendars** | Google Calendar & Microsoft Outlook OAuth synchronization | **Implemented (Backend API — historical)** · **Post-MVP (Deferred)** | Preserved from closed #24 and #25 (`domain/google_calendar.py`, `domain/microsoft_calendar.py`); deferred from MVP delivery per CEO Review (#40) |
| **Notifications & Email** | In-app notifications (`Notification`) & async transactional email via Resend (`EmailDelivery` + Celery) | **Implemented (MVP)** | `domain/notification_api.py`, `config/emailing.py`, `domain/tasks.py`, `frontend/src/pages/NotificationsPage.tsx` |
| **Employer & Admin** | Company profiles, `EmployerMembership` roles, email/domain verification, admin approval/rejection queues, admin read-only dashboard | **Implemented (MVP)** | `domain/company_api.py`, `domain/company_verification_api.py`, `domain/admin_dashboard_api.py`, `frontend/src/pages/EmployerWorkspacePage.tsx`, `AdminDashboardPage.tsx` |
| **Moderation & Community** | User reports (vacancies/companies/reviews), company reviews & ratings | **Post-MVP (Deferred)** | No models or endpoints in MVP |
| **Frontend Client** | Responsive web application (public landing/search, candidate & employer flows, admin UI) | **Implemented (MVP)** | In-repo React + TypeScript + Vite SPA in `frontend/` without Lovable (#27, #58, #63) |
| **Commercial & Public API** | Employer monetization, paid featured listings/Stripe (#61), and third-party developer API keys | **Post-MVP (Deferred)** | Stripe/payment processing is not implemented; core first-party REST API & OpenAPI contract only (#79, #58). |

## 5. Candidate functionality

### Account and profile
- **Implemented (Backend API):** Register and sign in with email and password; verify email and reset password via single-use expiring tokens; manage candidate profile fields (`first_name`, `last_name`, `headline`, `biography`, `city`, `country`, `skills`, `education`, `experience`, `links`); control employer visibility (`visible_to_employers`, `employer_visible_sections`); upload, list, download, and delete multiple PDF and DOCX CVs (default 10 MiB limit, structural file validation, deletion blocked while referenced by an application).
- **Post-MVP (Deferred):** Google OAuth sign-in.

### Vacancy discovery
- **MVP scope (Implemented):** Public paginated search and basic filters (`q`, `country`, `city`, `work_format`, `opportunity_type`, `experience_required`), vacancy detail, saved favorites with state hydration and retryable error handling, and the existing saved-search list/removal UI.
- **Post-MVP:** The complete #37 named saved-search client workflow (create/edit/reapply; backend CRUD remains available), advanced filters UI (`salary_min`, `salary_max`, `salary_currency`, `skills`, `deadline_from`, `deadline_to`, `employment_type`, `english_requirement` — backend support is preserved as historical work per CEO Review #40 / #38), customizable job alerts, personalized AI job recommendations, and side-by-side vacancy comparison.

### Fit assessment and AI functionality
- **Implemented baseline (Backend API):** `/api/candidate/vacancies/{vacancy_id}/match/` compares candidate profile `skills` against vacancy `required_skills` via the OpenAI Responses API with a strict JSON schema and a deterministic rule-based fallback (`match_level`, `matched_skills`, `skill_gaps`, grounded `explanation`, `source`).
- **Implemented (#78):** A candidate-owned PDF/DOCX assessment requires a clear data-use notice and per-request consent, uses bounded local text extraction and contact redaction, and reports matched/missing evidence with source citations and mandatory/preferred/unknown priority. Provider failure, unreadable files, or insufficient evidence are surfaced without blocking vacancy browsing or applications. Results remain advisory.
- **Implemented (#129/#130):** Demand-based skill gaps use counts from current public vacancies and free learning resources. The landing-page map ranks up to ten eligible public vacancies using distinct skills supported by CV text, with evidence excerpts and explicit missing/ambiguous evidence. It does not invent scores or call AI/Jooble for the ranking.
- **Evaluation limitation:** Synthetic regression and browser coverage are in CI; independent human review of the synthetic #78 evaluation packet and production verification remain separate evidence requirements.
- **Post-MVP (Deferred):** AI CV rewriting/improvement suggestions and AI-driven personalized job recommendations.

### Applications and notifications
- **Implemented (MVP):** Apply directly inside InternRadar with a selected private CV, optional portfolio links, and optional supporting documents; enforce one application per candidate per vacancy; preserve form state with retry on CV upload, CSRF, expired-session, or submission failure; confirm submission with a link to tracking; track status (`applied`, `under_review`, `interview`, `rejected`, `accepted`) with immutable status history (`ApplicationStatusEvent`); view recipient-scoped in-app notifications (`/notifications`) with read/unread toggles and receive async transactional emails (`EmailDelivery` via Resend) for application submission, status changes, and interview lifecycle events.
- **Post-MVP (Deferred):** Candidate application withdrawal, advanced candidate analytics (success rate, aggregated skill-gap trends), and job-alert subscriptions.

## 6. Employer functionality

### Company profile and verification
- **Implemented (Backend API):** Create and manage company profiles (`name`, `description`, `industry`, `website`, `social_links`, `size`, `headquarters_city`, `headquarters_country`, `locations`, `benefits`), manage company team memberships (`owner`, `admin`, `recruiter`), and submit company email or domain verification evidence (`EmployerVerificationSubmission`) for administrator review. Only verified **and** approved companies (`is_vacancy_submission_eligible`) may submit vacancies or appear in public company endpoints.
- **Post-MVP (Deferred):** Company logos, company ratings and reviews.

### Vacancy management
- **Implemented (Backend API):** Create and edit draft vacancies (`title`, `description`, `opportunity_type`, `required_skills`, `experience_required`, `salary_min/max/currency`, `city`, `country`, `work_format`, `employment_type`, `application_deadline`, `english_requirement`, `position_count`), submit for administrator moderation (`pending_review`), and view company vacancies. Approved vacancies automatically transition to `expired` after `application_deadline` via hourly Celery Beat task while preserving application history; employers receive upcoming deadline reminders (`7, 3, 1` days prior by default).

### Application review and interview scheduling
- **Implemented (Backend API):** List and inspect applications for authorized companies only, stream submitted CVs securely, update application statuses with validated transitions and audit trail, and propose, update, or cancel interviews (`Interview`) stored in UTC with an IANA `timezone_name`, optional `meeting_url`, `location`, and `notes`. Candidates accept or decline invitations; both roles view upcoming and past interviews via the internal calendar endpoint (`GET /api/interviews/`).
- **Post-MVP (Deferred):** External Google Calendar and Microsoft Outlook synchronization (historical backend OAuth and Celery sync code from #24 and #25 is preserved in the repository, but external calendar sync is excluded from the MVP deliverable per CEO Review #40), full real-time chat/messaging, and advanced employer analytics.

## 7. Vacancy supply, verification, and expiration

### MVP vacancy sources and Jooble discovery (reconciled with #40, #60, and #226)

The Jooble Kazakhstan pilot adds an on-demand **Search Jooble** action to public vacancy search. It shows title, employer, location, and Jooble attribution for Kazakhstan IT internships, trainee, graduate and junior roles from a bounded result page. The original Jooble listing is the destination. This discovery flow does not create InternRadar vacancies or accept applications. The discovery feature is enabled in PROD; remaining activation/security acceptance for #226 is tracked in that issue.

- [ ] Verify that Jooble results respect supported keyword, location and level filters, show the original Jooble link, and remain separate from InternRadar results through empty and unavailable states.
- [ ] Confirm the discovery path retains no provider listings or descriptions, does not send content to AI, and never accepts CVs or applications.

Jooble is an active, on-demand MVP discovery channel. It is separate from direct ATS ingestion: it does not create InternRadar vacancies, retain imported listings, or accept applications. It does not implement the direct ATS integration deferred under #60.
1. **Direct employer submissions** — **Implemented (Backend API)**. Verified, approved employers author and submit vacancies for administrator review.
2. **Administrator curation** — **Planned (MVP)** (supported via admin/company workflows for seed curation where permitted).
3. **Jooble external discovery** — **Implemented (MVP, on-demand)**. Candidates can manually search eligible Kazakhstan listings and follow original Jooble links; results are not imported or directly applied to through InternRadar (#226).

### Post-MVP direct ATS integration (#60)

The Product owner approved moving direct ATS integration from MVP to Post-MVP on 17 December 2026 (recorded in issue #60). CEO Review (#40) had earlier approved ATS aggregation as MVP scope; that decision is retained as history and superseded by the later scope change. Greenhouse/Lever parsing and synchronization remain fixture-tested only. Live imports stay disabled (`ATS_IMPORT_ENABLED=0`) because no participating employer has granted confirmed source permissions and no external application-delivery path has been verified. Reconsider direct ingestion after a permitted provider and participating employer are confirmed. Until then, do not claim ATS-imported listings or employer application delivery.

### Moderation and expiration
- **Implemented (Backend API):** Submitted employer vacancies enter `pending_review`; administrators approve or reject with an immutable `VacancyModerationDecision` record (`action`, `actor`, `reason`, `decided_at`). Only `approved`, non-expired vacancies belonging to verified and approved companies appear in public search. Expired vacancies are marked `expired` automatically without deleting applications.
- **Post-MVP (Deferred):** Automated duplicate/suspicious-listing heuristics, expired-vacancy renewal workflows, and user-reported moderation queues.

## 8. Administrator functionality

- **Implemented (Backend API):**
  - Employer verification queue (`GET /api/admin/employer-verifications/`) with approve/reject actions recording immutable `EmployerVerificationDecision` records.
  - Vacancy moderation queue (`GET /api/admin/vacancies/pending/`) with detail inspection and approve/reject actions recording immutable `VacancyModerationDecision` records.
  - Read-only admin dashboard (`GET /api/admin/dashboard/summary/`, `users/`, `employers/`, `vacancies/`) providing aggregate user, company, vacancy-by-status, and application-by-status counts and paginated summaries without exposing candidate private profiles or CV metadata/bytes.
- **Post-MVP (Deferred):** User/company/review abuse reporting queues, account suspension workflows, monetization/subscription administration, and external ATS source management UI.

## 9. User interface and design direction

Per the owner-approved [Design Review](../product/design-review.md) (#40), the in-repo responsive React + Vite web client (`frontend/`, #58, #27) implements:
- **Public landing and search hierarchy:** Vacancy search is the primary entry action for visitors; a clear employer entry remains visible in navigation.
- **Contextual employer entry:** Show vacancy posting first when an employer has no vacancies; once vacancies exist without applications, lead with vacancy management and explain where applications will appear; once applications arrive, lead with application review.
- **Fit assessment presentation:** Present matched requirements, gaps, supporting CV evidence, and explicit uncertainty directly alongside vacancy requirements, preceded by an AI data-use transparency notice.
- **Resilient interaction states:** Show clear loading indicators and prevent duplicate submissions; on empty search results offer clear-filters; on search, CV upload, application, or vacancy submission errors preserve entered inputs and offer Retry; on AI unavailability explain the limitation while keeping vacancy details and applying available; on application success confirm submission and link to tracking.
- **Accessibility and responsive layout:** Responsive web only (no native mobile app or PWA in MVP), light and dark themes using the approved calm palette (`#F6F8FA`/`#101821` backgrounds, `#075985`/`#7DD3FC` primary accents) and `Inter` typography, single-column mobile layout with ≥ 44 × 44 px touch targets and keyboard-accessible expandable secondary menu with visible focus indicators and focus return.

## 10. Non-functional requirements

| Area | Requirement | Current Status |
|---|---|---|
| **Security & Auth** | HTTP-only session cookies, CSRF enforcement on unsafe requests, exact-origin allowlisting, server-side role/membership/ownership checks, Django password hashing, production HTTPS/HSTS fail-fast checks. | Implemented in backend and verified end to end in Compose Playwright E2E (`e2e/`, #58, #63); production TLS/Ingress tracked in #68. |
| **Privacy & Data Minimization** | Candidate profiles private by default; CVs stored in private S3-compatible storage with opaque keys and authenticated streaming; minimize data sent to AI providers (`store: false`); avoid logging credentials, tokens, or CV content. | Implemented in the baseline and consented #78 flow; #129/#130 return scoped, evidence-backed results from the candidate's own CV. |
| **External Service Resilience** | Bounded timeouts, safe retries with backoff, durable delivery state (`EmailDelivery`), deterministic fallbacks; external failures must not roll back core application/interview state. | Implemented via `domain/http_resilience.py` (#62) across Resend, OpenAI, S3, ATS, and calendar clients; #78 surfaces assessment failure and keeps browsing/applying usable. |
| **Performance & Scalability** | Paginated list endpoints (`page_size` default 20, max 100), indexed vacancy/application/notification queries, bounded CV upload size (10 MiB default), shared Redis rate-limiting. Load testing tracked in #70. | Implemented and benchmarked 1K–100K in #70 ([`docs/load-testing/REPORT.md`](../load-testing/REPORT.md)). |
| **Compatibility & Accessibility** | Current Chrome, Firefox, Edge, and Safari on desktop, tablet, and mobile; keyboard operation, visible focus, readable contrast, labeled controls. | Implemented in `frontend/` and verified in Vitest + Playwright E2E (`e2e/tests/03-responsive-states-a11y.spec.ts`, #27, #58, #63). |
| **Maintainability & Contract Integrity** | Modular Django domain code, automated CI tests on PostgreSQL + Redis, migration check (`makemigrations --check`), OpenAPI drift check (`export_openapi --check`), generated frontend API types (`check:api-types`), secret scanning (gitleaks). | Implemented in CI; full OpenAPI coverage reconciled (#79, #58). |

## 11. MVP acceptance criteria

The InternRadar MVP is complete when all of the following are verified end to end (coordinating #31, #32, #58, #63, #78, #79):

### Candidate journey
- [ ] A public visitor can browse and search approved, non-expired vacancies using basic filters (`q`, `country`, `city`, `work_format`, `opportunity_type`, `experience_required`) and view vacancy details without signing in.
- [ ] A candidate can register, verify their email, sign in/out via session + CSRF, recover a forgotten password, edit their private profile, and control employer visibility.
- [ ] A candidate can upload valid PDF/DOCX CVs (rejecting invalid/oversized files with preserved form input), list/download their own CVs, and cannot access another candidate's profile or CV.
- [ ] Before requesting AI fit analysis, the candidate sees what data is used; the assessment returns matched requirements, gaps, traceable CV/vacancy evidence, and explicit mandatory/preferred/unknown markers without inventing evidence (#78). If the AI provider fails, vacancy browsing and applying remain usable.
- [ ] A candidate can apply once per active vacancy with a selected CV, receive confirmation linking to application tracking, view status history, receive in-app and email notifications, and accept or decline interview invitations in their local timezone.

### Employer and administrator journey
- [ ] An employer can create a company, manage team memberships, submit email/domain verification, and is blocked from submitting vacancies until verified and approved by an administrator.
- [ ] An approved employer can create, edit, and submit vacancies; submitted vacancies remain hidden from public search until approved by an administrator, and expire automatically after their deadline.
- [ ] Authorized company members can view only their company's applications, download attached CVs, update application statuses, and schedule, update, or cancel internal interviews; unrelated companies are denied access.
- [ ] An administrator can approve or reject employer verifications and pending vacancies with an immutable audit trail, and view read-only dashboard summaries without accessing private candidate CVs or profile details.

### Hybrid vacancy supply and platform integrity
- [x] The OpenAPI contract (`config/api_schema.py` / `openapi.yaml`) matches implemented Django behavior across all routed API endpoints, including profile `PATCH`, `on_site` work format, matching, favorites, notifications, employer, and admin routes (#79, #58).
- [ ] Backend test suite passes on PostgreSQL + Redis, migrations, OpenAPI drift, and frontend generated-type checks pass, and desktop/mobile browser E2E and accessibility checks pass against the in-repo `frontend/` bundle (#58, #63 — verified in CI; issue #58/#63 closure coordinated with team review).

## 12. Product boundaries, assumptions, and evolution log

- **Boundaries:** InternRadar focuses exclusively on entry-level IT opportunities and is not a general-purpose job board or social network. Direct ATS ingestion, monetization, third-party developer APIs, real-time chat, company reviews, advanced filter UI, and external Google/Outlook calendar synchronization are **Post-MVP (Deferred)**. On-demand Jooble external discovery remains a separate MVP capability.
- **Historical reconciliation (#40):**
  - Initial `_docs/plan.md` placed ATS aggregation in later releases, AI CV analysis/improvement in later releases, and Google/Outlook calendar sync in the MVP.
  - Owner-approved CEO Review ([`docs/product/ceo-review.md`](../product/ceo-review.md)) originally retained **ATS aggregation** (#60) and **AI-assisted CV & vacancy analysis** (#78) in the MVP alongside basic filters and internal interview scheduling, while deferring **advanced filter UI** (#38) and **Google/Outlook calendar synchronization** to post-MVP. The later Product-owner decision in #60 (17 Dec 2026) moved **direct ATS integration** to Post-MVP; it did not remove the historical CEO Review decision or change the separate MVP Jooble discovery channel.
  - Existing backend implementations for advanced vacancy query filters and Google/Microsoft calendar OAuth/sync (#24, #25) are preserved as historical work in the codebase and are not deleted by this scope reconciliation.
