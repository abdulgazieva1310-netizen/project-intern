# ADR 0008: Keep internal interview scheduling in MVP and defer external calendar sync

- **Status:** Accepted (Reconciled with CEO Review #40)
- **Scope:** Internal scheduling **Implemented (MVP)** · Google Calendar & Microsoft Outlook sync **Implemented historically (#24, #25) / Post-MVP (Deferred)**
- **Related:** [PRD.md](../specs/PRD.md), [ARCHITECTURE.md](../specs/ARCHITECTURE.md), [DATA_MODEL.md](../specs/DATA_MODEL.md), `docs/product/ceo-review.md`, `domain/interview_api.py`, `domain/google_calendar.py`, `domain/microsoft_calendar.py`

## Context

InternRadar's core workflow includes scheduling interviews between employers and candidates across time zones. Earlier engineering work implemented both:
- Authoritative internal interview scheduling (`Interview` model, timezone-aware UTC storage + IANA `timezone_name`, candidate accept/decline, cancellation, in-app notifications, and Resend email notifications).
- Server-side OAuth and Celery synchronization adapters for Google Calendar (#24) and Microsoft Graph / Outlook (#25), storing Fernet-encrypted credentials in `CalendarConnection` and event mappings in `CalendarEventLink`.

During CEO Review (#40), the owner evaluated remaining scope against the December 17, 2026 course deadline, where external OAuth app verification, tenant configuration, frontend consent flows, and live multi-provider QA add substantial risk without being essential to prove core candidate–employer value.

## Decision

1. **Keep internal interview scheduling authoritative in the MVP:**
   - Employers propose, update, and cancel interviews via `/api/employer/companies/{company_id}/...`; candidates accept or decline via `/api/interviews/{id}/respond/`; both roles inspect their schedule via `/api/interviews/`.
   - Store all timestamps in UTC (`USE_TZ=True`) with a validated IANA `timezone_name` so the web client renders unambiguous local times.
   - Notify candidates via `Notification` and `EmailDelivery` atomically on every interview creation, update, or cancellation.
2. **Defer external Google Calendar and Microsoft Outlook synchronization to post-MVP:**
   - Do **not** require OAuth consent screens, live Google/Microsoft tenant verification, or calendar-connection UI for the MVP release.
   - **Preserve historical backend implementation and documentation** (`domain/calendar_api.py`, `domain/google_calendar.py`, `domain/microsoft_calendar.py`, `CalendarConnection`, `CalendarEventLink`, `_docs/google-calendar.md`, `_docs/microsoft-calendar.md`, closed #24 and #25) without deleting working code or rewriting issue history.

## Alternatives considered

- **Require live Google and Microsoft calendar sync in MVP:** Increases launch risk due to OAuth app review, credential management, frontend connection/retry UX, and cross-provider QA before the course deadline.
- **Delete existing Google/Microsoft calendar code and models:** Unnecessary churn and destructive migration risk when the code is already tested, isolated behind user-initiated OAuth connections, and inert unless a user connects a calendar.

## Consequences

- **Positive:** Focuses MVP frontend (#58) and E2E QA (#31, #32, #63) on the reliable internal scheduling workflow while keeping internal interview records authoritative and immune to external provider failures.
- **Negative / Trade-offs:** MVP users will receive interview details via in-app calendar and email rather than automatic Google/Outlook calendar invites until external sync is enabled post-MVP. Existing calendar endpoints remain in the backend codebase and should remain clearly documented as post-MVP.
