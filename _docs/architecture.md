# InternRadar Architecture

## Purpose and scope

This document describes the proposed technical architecture for the InternRadar MVP in [plan.md](./plan.md). It records the selected stack and the boundaries between the main application components. It does not prescribe cloud vendors or deployment topology; those can be selected when the hosting environment is known.

The MVP is a responsive web platform for candidates, employers, and administrators. Its core workflow is vacancy discovery, application submission with a CV, application tracking, employer updates, and interview scheduling. Employer verification and vacancy moderation are part of the same application.

## Selected stack

| Concern | Technology | Responsibility |
|---|---|---|
| Web client | React with TypeScript | Public vacancy pages and candidate, employer, and admin interfaces |
| Application/API | Django with Django REST Framework | Domain rules, authentication, role and ownership checks, REST API, and admin operations |
| Relational data | PostgreSQL | Accounts, profiles, companies, vacancies, applications, interviews, and notifications |
| Background work | Celery with Redis | Email delivery, reminders, calendar synchronization, and other retryable asynchronous tasks |
| Document storage | Private S3-compatible object storage | CVs and application attachments |
| External services | Google Calendar API, Microsoft Graph, OpenAI API, and Resend | Calendar sync, skills matching, and email delivery as authorized and configured |

The backend is a modular Django application with a separate worker process using the same domain code. Keep modules separated by product responsibility, but deploy them as a small number of components until scale or operational needs justify a service split.

## System context

```mermaid
flowchart LR
    Browser[Candidate, employer, or admin browser] --> Web[React web client]
    Web --> API[Django REST API]
    API --> DB[(PostgreSQL)]
    API --> Files[Private object storage]
    API --> Queue[Redis task broker]
    Queue --> Worker[Celery workers]
    Worker --> DB
    Worker --> Email[Resend]
    Worker --> Google[Google Calendar]
    Worker --> Microsoft[Microsoft Graph]
    API --> AI[OpenAI API]
```

The browser communicates with the backend through the REST API. The backend owns authorization and business rules; the client is never trusted to enforce access to private records or files. Background tasks handle work that can take time or needs retries. External API credentials remain on the server.

## Backend modules

Organize Django apps or equivalent modules around these domain areas:

- **Accounts and access:** registration, sign-in, email verification, account recovery, role assignment, and authorization.
- **Candidate profiles:** profile details, skills, education, experience, visibility preferences, and CV metadata.
- **Companies and employers:** company profiles, employer membership, domain verification, and administrator approval.
- **Vacancies:** vacancy lifecycle, search and filters, expiry, and moderation state.
- **Applications:** submissions, attached CV selection, status history, and employer review.
- **Interviews and calendars:** interview proposals, candidate responses, timezone-aware scheduling, and provider sync state.
- **Notifications:** in-app records and delivery requests for email notifications.
- **Matching:** AI skills comparison, validated structured results, and a rule-based fallback or baseline.
- **Administration and reporting:** moderation actions and basic MVP counts and status summaries.

Modules should call domain services for multi-step operations. Views and serializers handle HTTP input and output; they should not contain the only copy of important business rules.

## Data model outline

Use PostgreSQL as the source of truth. The following are conceptual entities; exact fields and relationships should be defined in implementation migrations.

- **User:** identity, verified email, active state, and role or roles.
- **CandidateProfile:** candidate-owned personal and professional details, skills, and visibility settings.
- **CandidateDocument:** private object key, owner, file metadata, upload state, and timestamps. Do not store file bytes in PostgreSQL.
- **Company:** company details, verification state, and approval history.
- **EmployerMembership:** relationship between a user and a company, including permissions within that company.
- **Vacancy:** company, requirements, location and work format, opportunity and employment types, deadline, and publication/moderation state.
- **Application:** candidate, vacancy, selected document or attachments, current status, and submission timestamps.
- **ApplicationStatusEvent:** append-only history of status changes, including actor and time.
- **Interview:** application, proposed or confirmed start and end instants, timezone context, location or meeting link, response state, and cancellation state.
- **CalendarConnection and CalendarEventLink:** user-authorized provider connection metadata and mapping between an InternRadar interview and an external event. Protect refresh credentials as secrets.
- **Notification:** recipient, event type, content reference, read state, and delivery state.
- **SkillMatch:** candidate and vacancy references, matching result, explanation, model/provider metadata, and creation time.
- **ModerationAction:** administrator, affected entity, action, reason, and timestamp for an auditable moderation trail.

Use foreign keys and database constraints for ownership and uniqueness rules where practical. Index vacancy fields used for common filters and search, application lookups by candidate and vacancy, and time/status fields used by dashboards and reminders. Paginate list endpoints.

## Main workflows

### Vacancy publishing and moderation

1. An employer creates or edits a vacancy for a company they are authorized to manage.
2. The backend validates required fields and marks the vacancy as pending review.
3. An administrator approves or rejects it; only approved, active vacancies appear in public search.
4. A scheduled task marks expired vacancies as no longer active while preserving their application history.

### Application and CV access

1. A candidate uploads a PDF or DOCX document. The backend validates size and type, then stores it in a private bucket under an opaque key.
2. The candidate submits an application to an active vacancy and selects a CV or adds permitted supporting material.
3. The backend checks candidate ownership, vacancy state, and duplicate-application policy before recording the application and its initial status event.
4. The employer can access application details and documents only for vacancies belonging to a company they are authorized to manage. Administrators receive access only for moderation or support duties that require it.
5. Downloads use short-lived authorized links or a backend streaming endpoint. Object storage must not expose candidate documents publicly.

### Application updates and notifications

1. An authorized employer changes an application status or sends a structured update.
2. The backend records the change and its actor in the application history.
3. It creates an in-app notification and queues email delivery.
4. Failed provider calls are retried with bounded backoff; delivery state and errors are retained without losing the underlying application update.

### Interview scheduling and calendar sync

1. An employer proposes interview times for an application.
2. Store the selected start and end as timezone-aware instants; retain the relevant IANA timezone for user-facing display and recurrence/context where needed.
3. Notify the candidate, who can accept or decline. Keep the internal interview record authoritative.
4. When a user has explicitly connected Google Calendar or Microsoft Graph, enqueue the corresponding event create, update, or cancellation operation.
5. Track provider event IDs and sync state. Provider failures must be visible and retryable without silently changing the internal interview state.

### Skills matching

1. The backend submits only the minimum candidate skills and vacancy requirements needed for matching to the configured AI provider.
2. Validate the response against a fixed schema before storing or returning it.
3. Present matches as advisory, with matching skills, gaps, and a short explanation. Do not present a match as a hiring prediction or guarantee.
4. Keep a transparent rule-based baseline or fallback so the feature degrades gracefully when the provider is unavailable.

## API and client boundary

The Django REST API is the contract between the React client and the backend. Document core endpoints with OpenAPI. Use consistent pagination, validation errors, and authorization failures. Public endpoints support vacancy discovery and company information; authenticated endpoints support profiles, applications, employer workflows, interviews, notifications, and administration according to role.

The client may hide controls based on the current user's role for usability, but every protected read and write must be authorized again by the backend. Avoid returning private candidate profile fields or document URLs in public vacancy responses.

## Security and privacy

- Use a supported Django password hashing configuration; never store plaintext passwords.
- Prefer secure, HTTP-only, same-site session cookies when the client and API deployment allow it. If a different token scheme is selected, document its storage, rotation, revocation, and CSRF/XSS protections before implementation.
- Apply CSRF protection to cookie-authenticated state-changing requests, validate origins, and use HTTPS in deployed environments.
- Enforce role, company membership, record ownership, and visibility checks in backend query and service paths.
- Validate and limit uploaded file size and accepted formats. Use opaque storage keys, private buckets, and malware scanning where the hosting environment supports it.
- Keep OAuth tokens, API keys, and signing secrets out of source control and browser bundles. Request only the calendar scopes needed for the features users enable.
- Minimize candidate data sent to external AI and calendar providers. Make consent and provider connection state clear to users.
- Rate-limit authentication, public search, and expensive integrations. Record security-relevant moderation and access events without logging passwords, tokens, CV contents, or unnecessary personal data.

## Background processing and reliability

Use Celery for email delivery, interview and deadline reminders, calendar synchronization, and other operations that should not block an HTTP response. Tasks should be safe to retry: use idempotency keys or provider event mappings, bound retries, and persist delivery/sync state. A failed email or calendar call must not roll back a successfully recorded application or interview change.

Scheduled work should be safe to run more than once and should use the database as the source of truth. Redis is a broker/cache dependency, not the durable record of business events. Add monitoring for task failures and queue backlog before relying on reminders in production.

## Environments and deployment shape

The minimum production shape is:

- Static or CDN-hosted React assets.
- Django API service.
- Celery worker and scheduler process.
- Managed PostgreSQL database.
- Redis for task brokering.
- Private object storage for documents.
- Secret/configuration management and centralized application/task logs.

Keep local, staging, and production credentials separate. Run database schema changes as controlled migrations. Back up PostgreSQL and document restoration procedures; define document retention and deletion behavior alongside account and application retention policies.

## Decisions to settle before implementation

- Hosting provider, deployment platform, and supported object-storage service.
- Whether the React client and API share an origin, which affects session and CSRF configuration.
- Exact authentication and social sign-in implementation, including Google sign-in if retained for MVP.
- File size limits, retention/deletion policy, and malware scanning approach.
- OAuth consent configuration and provider scopes for Google Calendar and Microsoft Graph.
- AI provider model/configuration, data handling settings, and budget/usage limits.
- Email sender domain, Resend configuration, and retry/monitoring policy.
- Whether calendar synchronization is required for the first usable MVP or can follow the internal calendar workflow.

