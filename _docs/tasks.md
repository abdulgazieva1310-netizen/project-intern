# InternRadar MVP Backlog

> **Historical backlog note:** This file records the initial MVP task breakdown. Reconciled MVP scope, post-MVP deferrals, and current specifications live in [PRD.md](../docs/specs/PRD.md), [ARCHITECTURE.md](../docs/specs/ARCHITECTURE.md), [DATA_MODEL.md](../docs/specs/DATA_MODEL.md), and [review-changes.md](../docs/product/review-changes.md).

Each task is intended to be understandable and finishable in one focused work session. The task descriptions include enough product context to hand them off independently. The product scope is in [PRD.md](../docs/specs/PRD.md), and the selected technical design is in [ARCHITECTURE.md](../docs/specs/ARCHITECTURE.md).

## 1. Set up the empty project and a passing smoke test
Goal: Create a runnable React and Django project skeleton with a passing test.
Description: Set up the repository structure for a React and TypeScript web client and a Django REST Framework backend, including clear local run instructions and minimal configuration. Add one small automated smoke test that verifies the starter backend responds successfully, and confirm the test passes.

## 2. Add local development services and configuration guidance
Goal: Make the empty project straightforward to run locally with its required services.
Description: Document how to configure PostgreSQL, Redis, and local or development object storage alongside the React client, Django API, and Celery worker. Provide example environment-variable names without real secrets, and explain how to start each component and apply database migrations.

## 3. Define the initial database entities and migrations
Goal: Establish the shared data foundation for InternRadar's candidate, employer, and vacancy workflows.
Description: Add Django models and migrations for users, candidate profiles, companies, employer memberships, vacancies, applications, application status events, interviews, and notifications. Use relational constraints and indexes for ownership, uniqueness, vacancy filtering, and common dashboard lookups, while keeping candidate document bytes out of PostgreSQL.

## 4. Implement account registration and sign-in
Goal: Let users securely create an account, sign in, and sign out.
Description: Build the authentication API and minimal client screens for email-and-password registration, sign-in, and sign-out using the project's chosen Django authentication approach. Validate inputs, use Django password hashing, and add focused tests for success, invalid credentials, and duplicate accounts.

## 5. Add role-aware access control
Goal: Restrict candidate, employer, and administrator actions to authorized users.
Description: Implement backend permissions for the candidate, employer, and administrator roles, including employer membership in a company. Add tests showing that protected endpoints reject anonymous users, wrong-role users, and users attempting to access records they do not own.

## 6. Add email verification and account recovery
Goal: Help users verify account ownership and regain access safely.
Description: Implement expiring, single-use verification and password-reset flows for InternRadar accounts, with neutral responses that do not reveal whether an email is registered. Send the messages through an email-provider interface, and cover token expiry, reuse, and invalid-token cases.

## 7. Build candidate profile management
Goal: Let candidates maintain the information used for applications and skills matching.
Description: Add authenticated endpoints and responsive client forms for candidate profile details, skills, education, experience, and portfolio links. Keep profiles private by default and enforce ownership on every read and update, with tests for both owner and non-owner access.

## 8. Add private CV upload and management
Goal: Let candidates securely upload, list, and remove their CV documents.
Description: Implement PDF and DOCX uploads to private S3-compatible storage, recording metadata and opaque object keys in the database. Validate file type and size, restrict document access to the owning candidate and authorized application reviewers, and test upload validation and access denial.

## 9. Build company profiles and employer membership
Goal: Let an employer maintain company details and manage authorized company users.
Description: Add company profile endpoints and responsive forms for company name, description, website, size, and locations, along with employer membership management. Ensure only authorized members can edit their company and do not expose unapproved company information in public responses.

## 10. Implement employer verification and approval
Goal: Prevent unverified employers from publishing vacancies.
Description: Add company email or domain verification state and an administrator approval workflow for employer accounts. Provide an admin review view with approve and reject actions, record who acted and when, and test that pending or rejected employers cannot publish vacancies.

## 11. Create and edit employer vacancies
Goal: Let approved employers prepare and manage entry-level IT vacancy listings.
Description: Add employer endpoints and forms for vacancy title, description, required skills, opportunity type, experience level, salary, location, work format, employment type, deadline, and English requirements. Enforce company ownership and required-field validation, and keep newly submitted vacancies pending moderation.

## 12. Add administrator vacancy moderation
Goal: Let administrators review submitted vacancies before public publication.
Description: Build an admin queue with vacancy details and approve or reject actions, including a recorded reason for rejection. Ensure only approved, active vacancies appear in public search and that moderation actions are limited to administrators.

## 13. Build public vacancy browsing and search
Goal: Let visitors discover approved opportunities without registering.
Description: Add a responsive public vacancy list and detail page backed by paginated API endpoints. Support keyword, country/city, work format, opportunity type, experience requirement, salary range, skills, deadline, employment type, and English requirement filters, while returning only public fields.

## 14. Add candidate favorites and saved searches
Goal: Let signed-in candidates save interesting vacancies and search criteria.
Description: Add candidate-owned favorite vacancy and saved-search records with API endpoints and simple client controls. Prevent duplicate saves, preserve privacy, and ensure users cannot view or modify another candidate's saved items.

## 15. Submit applications with a selected CV
Goal: Let a candidate apply to an approved vacancy and attach relevant materials.
Description: Build the application flow for selecting an uploaded CV and optionally including portfolio links or supporting documents. Validate vacancy availability and candidate ownership, prevent duplicate applications according to the product policy, and record the initial status and submission time.

## 16. Build candidate application tracking
Goal: Let candidates see their application statuses and history.
Description: Add a private, paginated application list and detail view showing vacancy information, current status, submission date, and status history. Test that candidates can see their own applications only and that expired or closed vacancies do not erase application history.

## 17. Build employer applicant review
Goal: Let employers review candidates who applied to their vacancies.
Description: Add an employer dashboard for listing and filtering applications to vacancies owned by the employer's company, viewing candidate-provided application details, and accessing submitted CVs. Enforce company membership and document authorization, and do not reveal profile fields whose visibility the candidate has not enabled.

## 18. Add application status updates and audit history
Goal: Let employers update application progress while preserving a reliable history.
Description: Implement authorized status transitions for Applied, Under Review, Interview, Rejected, and Accepted, recording the actor, prior and new status, and timestamp for every change. Reject invalid transitions and ensure candidates can read the history but cannot alter employer decisions.

## 19. Add in-app notifications
Goal: Inform users about important application and interview events inside InternRadar.
Description: Create notification records and client views for application submission confirmations, status changes, interview invitations or updates, and relevant reminders. Provide unread state and mark-as-read behavior, with recipient-only access checks.

## 20. Send transactional email notifications
Goal: Deliver account, application, and interview messages through Resend.
Description: Integrate the backend with Resend for verification, recovery, application updates, and interview messages, keeping credentials server-side. Queue delivery through Celery, record delivery state, retry transient failures safely, and test provider failures without losing the underlying product event.

## 21. Schedule vacancy expiration and deadline reminders
Goal: Keep expired listings out of search and remind relevant users about deadlines.
Description: Add scheduled Celery tasks that mark past-deadline vacancies inactive while retaining their application records, and queue configured deadline reminders. Make tasks safe to run repeatedly, use timezone-aware comparisons, and record or report failures for operational follow-up.

## 22. Add employer interview proposals and candidate responses
Goal: Let employers propose interviews and candidates accept or decline them.
Description: Build interview scheduling endpoints and client views linked to an application, with proposed times, online meeting links or in-person locations, and candidate responses. Store timezone-aware interview instants and display them in the current user's local timezone; enforce access for the candidate and relevant employer members.

## 23. Add internal interview calendars
Goal: Give candidates and employers a calendar view of InternRadar interviews.
Description: Build calendar and upcoming-interview views for invitations, accepted meetings, updates, and cancellations using the internal interview records as the source of truth. Support desktop and mobile layouts and show times in the viewer's local timezone.

## 24. Integrate Google Calendar
Goal: Synchronize authorized users' InternRadar interviews with Google Calendar.
Description: Implement Google OAuth connection and the minimum Calendar API operations needed to create, update, and cancel interview events after explicit user authorization. Store protected connection metadata and provider event IDs, make sync jobs retryable and idempotent, and show users when synchronization fails.

## 25. Integrate Microsoft Outlook Calendar
Goal: Synchronize authorized users' InternRadar interviews with Outlook calendars.
Description: Implement Microsoft OAuth and Microsoft Graph operations for creating and updating interview events after explicit user authorization. Track provider event IDs and sync state, make background jobs retryable and idempotent, and handle revoked permissions or provider errors without losing the internal interview.

## 26. Implement AI skills matching
Goal: Explain how a candidate's skills compare with a vacancy's requirements.
Description: Add a backend matching service that sends only necessary candidate skills and vacancy requirements to the configured OpenAI API and validates the response against a fixed schema. Return an advisory match level, matched skills, gaps, and short explanation, with a rule-based fallback and tests for malformed responses and provider outages.

## 27. Build the public landing page and responsive navigation
Goal: Present InternRadar clearly to visitors on desktop and mobile.
Description: Create a responsive landing page with vacancy search, featured opportunities, IT categories, platform information, candidate and employer benefits, and sign-in or registration links. Add accessible navigation and light/dark theme controls that work across current public pages.

## 28. Build the administrator dashboard and basic analytics
Goal: Give administrators a safe overview of moderation and platform activity.
Description: Add administrator-only views for users, employers, vacancies, and moderation status, plus MVP counts for vacancies and application statuses. Paginate larger lists, avoid exposing CV contents in analytics, and test that non-administrators cannot access these endpoints or screens.

## 29. Document and expose the core REST API
Goal: Make the internal API understandable to frontend and integration developers.
Description: Generate and maintain OpenAPI documentation for the MVP endpoints, including authentication expectations, request and response shapes, pagination, and common validation or authorization errors. Keep third-party public access and API key management out of this task; those are later-release features.

## 30. Add security and upload hardening
Goal: Apply consistent protections to InternRadar's API and candidate documents.
Description: Review and configure HTTPS assumptions, secure cookies and CSRF behavior, origin checks, rate limits for authentication and expensive endpoints, upload limits, and safe error responses. Confirm that secrets and personal data are excluded from browser bundles and logs, and add focused checks for the highest-risk access paths.

## 31. Add end-to-end coverage for the core candidate journey
Goal: Verify that a candidate can complete the main MVP application workflow.
Description: Add an automated browser-level flow that registers or signs in a candidate, finds a public vacancy, uploads or selects a CV, submits an application, and sees it in application tracking. Use isolated test data and verify that a different candidate cannot access the resulting application or document.

## 32. Add end-to-end coverage for employer and admin workflows
Goal: Verify that vacancies are moderated and employers can manage applicants.
Description: Add an automated browser-level flow covering employer verification or approval, vacancy submission, administrator approval, public visibility, and employer review of an application. Include authorization checks showing that an unrelated employer cannot manage the vacancy or access its applicants.

## 33. Prepare deployment and recovery documentation
Goal: Document how to deploy, monitor, back up, and restore the MVP.
Description: Describe the production components for the React client, Django API, Celery worker and scheduler, PostgreSQL, Redis, private object storage, and secrets. Include migration and rollback considerations, health checks and task-failure monitoring, database backup and restore steps, and document retention assumptions.

