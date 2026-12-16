# InternRadar Data Model

> **Source of truth:** [`domain/models.py`](../../domain/models.py) (20 implemented Django models on PostgreSQL 16, with SQLite fallback for default local tests).
>
> **Related specs:** [PRD.md](./PRD.md) · [ARCHITECTURE.md](./ARCHITECTURE.md) · [Architecture Decision Records](../adr/README.md)

## 1. Overview and scope status

All persistent application state lives in relational tables managed by Django migrations under `domain/migrations/`. Binary CV files are **never** stored in PostgreSQL; `CandidateDocument` stores metadata and an opaque object key pointing to private S3/MinIO storage.

| Group | Models | Release Status |
|---|---|---|
| **Accounts & Auth** | `User`, `AccountActionToken` | Implemented (MVP) |
| **Candidate Profile & Documents** | `CandidateProfile`, `CandidateDocument` | Implemented (MVP) |
| **Companies & Verification** | `Company`, `EmployerMembership`, `EmployerVerificationSubmission`, `EmployerVerificationDecision` | Implemented (MVP) |
| **Vacancies & Discovery** | `Vacancy`, `VacancyModerationDecision`, `CandidateFavorite`, `CandidateSavedSearch` | Implemented (MVP; advanced filter UI deferred per #40) |
| **Applications & Interviews** | `Application`, `ApplicationStatusEvent`, `Interview` | Implemented (MVP) |
| **Notifications & Email** | `Notification`, `EmailDelivery` | Implemented (MVP) |
| **External Calendar Sync** | `CalendarConnection`, `CalendarEventLink` | Implemented (historical #24/#25) · **Post-MVP (Deferred)** |
| **ATS Vacancy Sources** | `VacancySource` (and source attribution fields on `Vacancy`) | **Implemented in migration 0018** |
| **AI Fit Assessment** | Currently stateless (`domain/skills_matching.py`); persistence/audit schema for CV evidence TBD | **Planned (MVP — #78)** |

## 2. Entity-relationship diagram

```mermaid
erDiagram
    User ||--o{ AccountActionToken : "owns"
    User ||--o| CandidateProfile : "has_profile"
    User ||--o{ CandidateDocument : "uploads"
    User ||--o{ EmployerMembership : "joins"
    User ||--o{ EmployerVerificationSubmission : "submits"
    User ||--o{ EmployerVerificationDecision : "decides"
    User ||--o{ VacancySource : "configures"
    Company ||--o{ VacancySource : "owns"
    VacancySource |o--o{ Vacancy : "supplies"
    User ||--o{ Vacancy : "creates"
    User ||--o{ VacancyModerationDecision : "moderates"
    User ||--o{ CandidateFavorite : "favorites"
    User ||--o{ CandidateSavedSearch : "saves_search"
    User ||--o{ Application : "applies"
    User ||--o{ ApplicationStatusEvent : "acts_on"
    User ||--o{ Interview : "schedules"
    User ||--o{ CalendarConnection : "connects"
    User ||--o{ Notification : "receives"

    Company ||--o{ EmployerMembership : "has_member"
    Company ||--o{ EmployerVerificationSubmission : "has_submission"
    Company ||--o{ EmployerVerificationDecision : "has_decision"
    Company ||--o{ Vacancy : "publishes"

    EmployerVerificationSubmission ||--o| EmployerVerificationDecision : "resolved_by"

    Vacancy ||--o{ VacancyModerationDecision : "moderated_by"
    Vacancy ||--o{ CandidateFavorite : "favorited_in"
    Vacancy ||--o{ Application : "receives"

    CandidateDocument ||--o{ Application : "cv_document"
    CandidateDocument }o--o{ Application : "supporting_documents"

    Application ||--o{ ApplicationStatusEvent : "tracks_status"
    Application ||--o{ Interview : "has_interview"
    Application ||--o{ Notification : "triggers"

    Interview ||--o{ Notification : "triggers"
    Interview ||--o{ CalendarEventLink : "synced_as"

    CalendarConnection ||--o{ CalendarEventLink : "maps_event"

    User {
        bigint id PK
        string email UK
        bool email_verified
        string role
        bool is_active
        datetime date_joined
    }

    AccountActionToken {
        bigint id PK
        bigint user_id FK
        string purpose
        string token_digest UK
        datetime expires_at
        datetime used_at
    }

    CandidateProfile {
        bigint id PK
        bigint user_id FK
        string first_name
        string last_name
        string headline
        string city
        string country
        json skills
        bool visible_to_employers
        json employer_visible_sections
    }

    CandidateDocument {
        bigint id PK
        bigint user_id FK
        string object_key UK
        string filename
        string content_type
        bigint size
    }

    Company {
        bigint id PK
        string name
        string industry
        string website
        string size
        string verification_status
        string approval_status
    }

    EmployerMembership {
        bigint id PK
        bigint user_id FK
        bigint company_id FK
        string role
        bool is_active
    }

    EmployerVerificationSubmission {
        bigint id PK
        bigint company_id FK
        bigint submitted_by_id FK
        string email
        string domain
        datetime submitted_at
    }

    EmployerVerificationDecision {
        bigint id PK
        bigint company_id FK
        bigint submission_id FK
        string action
        bigint actor_id FK
        datetime decided_at
    }

    VacancySource {
        bigint id PK
        bigint company_id FK
        bigint created_by_id FK
        string provider
        string url UK
        datetime permission_verified_at
        datetime last_fetched_at
    }

    Vacancy {
        bigint id PK
        bigint source_id FK
        string source_url UK
        boolean source_active
        bigint company_id FK
        bigint created_by_id FK
        string title
        string opportunity_type
        string work_format
        string employment_type
        date application_deadline
        string status
    }

    VacancyModerationDecision {
        bigint id PK
        bigint vacancy_id FK
        string action
        bigint actor_id FK
        datetime decided_at
    }

    CandidateFavorite {
        bigint id PK
        bigint user_id FK
        bigint vacancy_id FK
        datetime created_at
    }

    CandidateSavedSearch {
        bigint id PK
        bigint user_id FK
        string name
        json criteria
    }

    Application {
        bigint id PK
        bigint candidate_id FK
        bigint vacancy_id FK
        bigint cv_document_id FK
        string status
        json portfolio_links
        datetime submitted_at
    }

    ApplicationStatusEvent {
        bigint id PK
        bigint application_id FK
        string previous_status
        string new_status
        bigint actor_id FK
        datetime created_at
    }

    Interview {
        bigint id PK
        bigint application_id FK
        bigint created_by_id FK
        datetime start_at
        datetime end_at
        string timezone_name
        string response_status
        bool is_cancelled
    }

    CalendarConnection {
        bigint id PK
        bigint user_id FK
        string provider
        string provider_account_id
        string state
        string sync_status
    }

    CalendarEventLink {
        bigint id PK
        bigint connection_id FK
        bigint interview_id FK
        string provider_event_id
    }

    Notification {
        bigint id PK
        bigint recipient_id FK
        string event_type
        bigint application_id FK
        bigint interview_id FK
        bool is_read
        datetime read_at
    }

    EmailDelivery {
        bigint id PK
        string recipient_email
        string event_type
        string event_key
        uuid idempotency_key UK
        string status
        smallint attempt_count
    }
```

## 3. Implemented entities and details

### 3.1 Accounts and access

#### `User` (extends `AbstractUser`)
- **Identity:** Uses `email` (`EmailField`, unique, case-folded on `save()`) as `USERNAME_FIELD`; `username = None`.
- **Key fields:** `email`, `email_verified` (`BooleanField`, default `False`), `role` (`candidate` | `employer` | `administrator`), standard Django auth fields (`password`, `is_active`, `is_staff`, `is_superuser`, `date_joined`, `last_login`).
- **Constraints:** `domain_user_email_ci_uniq` — case-insensitive unique constraint on `Lower("email")`.

#### `AccountActionToken`
- **Purpose:** Expiring single-use tokens for email verification and password reset.
- **Relations:** `user` → `User` (`CASCADE`, `related_name="account_tokens"`).
- **Key fields:** `purpose` (`verify_email` | `reset_password`), `token_digest` (`CharField(64)`, unique SHA-256 hex digest; plaintext token is never stored), `created_at`, `expires_at`, `used_at` (nullable).
- **Behavior:** `is_usable` checks `used_at is None and expires_at > timezone.now()`.

### 3.2 Candidate profile and private documents

#### `CandidateProfile`
- **Purpose:** Candidate-owned professional profile, private to the candidate by default.
- **Relations:** `user` → `User` (`OneToOneField`, `CASCADE`, `related_name="candidate_profile"`).
- **Key fields:** `first_name` (150), `last_name` (150), `headline` (200), `biography` (`TextField`), `city` (120), `country` (120), JSON list fields (`skills`, `education`, `experience`, `links`, validated by `validate_json_list`), `visible_to_employers` (default `False`), `employer_visible_sections` (JSON list), `created_at`, `updated_at`.

#### `CandidateDocument`
- **Purpose:** Metadata pointer for a private PDF or DOCX CV stored in S3/MinIO.
- **Relations:** `user` → `User` (`CASCADE`, `related_name="documents"`).
- **Key fields:** `object_key` (`CharField(512)`, unique opaque key `candidate-documents/<uuid4>`), `filename` (255, sanitized), `content_type` (128), `size` (`PositiveBigIntegerField`), `created_at`, `updated_at`.
- **Ordering:** `("-created_at", "-pk")`.
- **Deletion protection:** Referenced via `PROTECT` from `Application.cv_document`, preventing deletion while attached to any application (`409 Conflict` in API).

### 3.3 Companies, memberships, and employer verification

#### `Company`
- **Purpose:** Employer organization profile and publication eligibility gate.
- **Key fields:** `name` (200), `description`, `industry` (120), `website` (`URLField`), `social_links` (JSON list), `size` (`1-10` | `11-50` | `51-200` | `201-500` | `501-1000` | `1001+`), `headquarters_city` (120), `headquarters_country` (120), `locations` (JSON list), `benefits` (JSON list), `verification_status` (`unverified` | `pending` | `verified` | `rejected`, default `unverified`), `approval_status` (`pending` | `approved` | `rejected`, default `pending`), `created_at`, `updated_at`.
- **Derived property:** `is_vacancy_submission_eligible` is `True` only when `verification_status == "verified"` **and** `approval_status == "approved"`.

#### `EmployerMembership`
- **Purpose:** Associates an employer-role user with a company and intra-company permission role.
- **Relations:** `user` → `User` (`CASCADE`, `related_name="employer_memberships"`), `company` → `Company` (`CASCADE`, `related_name="memberships"`).
- **Key fields:** `role` (`owner` | `admin` | `recruiter`), `is_active` (default `True`), `created_at`.
- **Constraints & validation:** `domain_membership_user_company_uniq` on `(user, company)`; `clean()` enforces `user.role == User.Role.EMPLOYER`.

#### `EmployerVerificationSubmission`
- **Purpose:** Immutable record of company email or domain evidence submitted for admin review.
- **Relations:** `company` → `Company` (`PROTECT`), `submitted_by` → `User` (`PROTECT`).
- **Key fields:** `email` (`EmailField`, blank), `domain` (`CharField(253)`, blank), `submitted_at`.
- **Constraints:** `domain_verification_submission_one_evidence` — CHECK constraint ensuring **exactly one** of `email` or `domain` is non-empty.
- **Ordering:** `("-submitted_at", "-pk")`.

#### `EmployerVerificationDecision`
- **Purpose:** Audit record of an administrator approving or rejecting a verification submission.
- **Relations:** `company` → `Company` (`PROTECT`), `submission` → `EmployerVerificationSubmission` (`PROTECT`), `actor` → `User` (`PROTECT`).
- **Key fields:** `action` (`approved` | `rejected`), `decided_at`, `reason` (`CharField(2000)`, blank).
- **Constraints:** `domain_one_decision_per_verification_submission` — unique constraint on `submission`.
- **Ordering:** `("-decided_at", "-pk")`.

### 3.4 Vacancies, moderation, and candidate discovery

#### `VacancySource` (#60)

A unique board URL belongs to one protected company and configuring user. The provider is Greenhouse or Lever. Null permission disables fetching and public visibility. The last successful snapshot timestamp is independent of permission. Imported vacancies carry both a protected source reference and a unique canonical posting URL. Direct vacancies leave both null. Withdrawal sets `source_active=False` without deleting history.

#### `Vacancy`
- **Purpose:** Entry-level IT opportunity authored by an employer and moderated by an administrator.
- **Relations:** `company` → `Company` (`PROTECT`, `related_name="vacancies"`), `created_by` → `User` (`PROTECT`, `related_name="created_vacancies"`).
- **Key fields:** `title` (200), `description` (`TextField`), `opportunity_type` (`internship` | `trainee` | `junior`), `required_skills` (JSON list), `experience_required` (`BooleanField`, default `False`), `salary_min` / `salary_max` (`DecimalField(12, 2)`, nullable), `salary_currency` (`CharField(3)`, blank), `city` (120), `country` (120), `work_format` (`remote` | `hybrid` | `on_site`), `employment_type` (`full_time` | `part_time`), `application_deadline` (`DateField`, nullable), `english_requirement` (`none` | `basic` | `intermediate` | `advanced` | `fluent`, default `none`), `position_count` (`PositiveIntegerField`, default `1`), `status` (`draft` | `pending_review` | `approved` | `rejected` | `closed` | `expired`, default `draft`), `created_at`, `updated_at`.
- **Check constraints:**
  - `domain_vacancy_salary_min_nonnegative`: `salary_min IS NULL OR salary_min >= 0`
  - `domain_vacancy_salary_max_nonnegative`: `salary_max IS NULL OR salary_max >= 0`
  - `domain_vacancy_salary_ordered`: `salary_min IS NULL OR salary_max IS NULL OR salary_min <= salary_max`
  - `domain_vacancy_position_count_positive`: `position_count > 0`
- **Indexes:** Single-column indexes on `status` (`domain_vac_status_idx`), `opportunity_type` (`domain_vac_opp_type_idx`), `work_format` (`domain_vac_work_format_idx`), `employment_type` (`domain_vac_emp_type_idx`), `country` (`domain_vac_country_idx`), `city` (`domain_vac_city_idx`), and `application_deadline` (`domain_vac_deadline_idx`).

#### `VacancyModerationDecision`
- **Purpose:** Immutable audit log for administrator vacancy approval/rejection decisions.
- **Relations:** `vacancy` → `Vacancy` (`PROTECT`, `related_name="moderation_decisions"`), `actor` → `User` (`PROTECT`).
- **Key fields:** `action` (`approved` | `rejected`), `decided_at`, `reason` (`CharField(2000)`, blank).
- **Immutability:** `save()` rejects updates to existing rows and `delete()` always raises `ValidationError`.
- **Ordering:** `("-decided_at", "-pk")`.

#### `CandidateFavorite`
- **Purpose:** Bookmarked vacancies per candidate.
- **Relations:** `user` → `User` (`CASCADE`), `vacancy` → `Vacancy` (`CASCADE`).
- **Key fields:** `created_at`.
- **Constraints:** `domain_favorite_user_vacancy_uniq` on `(user, vacancy)`. Ordering: `("-created_at", "-pk")`.

#### `CandidateSavedSearch`
- **Purpose:** Named public-search filter presets owned by a candidate.
- **Relations:** `user` → `User` (`CASCADE`).
- **Key fields:** `name` (120), `criteria` (`JSONField`, default `dict`), `created_at`, `updated_at`.
- **Constraints:** `domain_saved_search_user_name_uniq` on `(user, name)`. Ordering: `("name", "pk")`.

### 3.5 Applications and interviews

#### `Application`
- **Purpose:** Candidate submission for a specific vacancy.
- **Relations:** `candidate` → `User` (`PROTECT`, `related_name="applications"`), `vacancy` → `Vacancy` (`PROTECT`, `related_name="applications"`), `cv_document` → `CandidateDocument` (`PROTECT`, `related_name="applications"`), `supporting_documents` → `CandidateDocument` (`ManyToManyField`, blank, `related_name="supporting_applications"`).
- **Key fields:** `status` (`applied` | `under_review` | `interview` | `rejected` | `accepted`, default `applied`), `portfolio_links` (JSON list), `submitted_at`.
- **Constraints & indexes:**
  - `domain_application_candidate_vacancy_uniq` — unique `(candidate, vacancy)` preventing duplicate applications.
  - `domain_app_candidate_time_idx` on `(candidate, submitted_at)` and `domain_app_vacancy_time_idx` on `(vacancy, submitted_at)`.
- **Ordering:** `("-submitted_at", "-pk")`.

#### `ApplicationStatusEvent`
- **Purpose:** Append-only status transition history for an application.
- **Relations:** `application` → `Application` (`CASCADE`, `related_name="status_events"`), `actor` → `User` (`PROTECT`).
- **Key fields:** `previous_status` (blank on initial submission), `new_status`, `created_at`.
- **Index & immutability:** `domain_app_event_time_idx` on `(application, created_at)`; `save()` rejects updates to persisted rows and `delete()` raises `ValidationError`. Ordering: `("created_at", "pk")`.

#### `Interview`
- **Purpose:** Authoritative internal interview record for an application.
- **Relations:** `application` → `Application` (`PROTECT`, `related_name="interviews"`), `created_by` → `User` (`PROTECT`, `related_name="interviews_created"`).
- **Key fields:** `start_at`, `end_at` (timezone-aware UTC datetimes), `timezone_name` (IANA timezone string, max 64), `response_status` (`pending` | `accepted` | `declined`, default `pending`), `meeting_url` (`URLField`, blank), `location` (500, blank), `notes` (`TextField`, blank), `is_cancelled` (default `False`), `cancelled_at` (nullable), `created_at`, `updated_at`.
- **Constraints, indexes & validation:**
  - `domain_interview_end_after_start`: CHECK `end_at > start_at`.
  - `domain_interview_app_start_idx` on `(application, start_at)`.
  - `clean()` validates timezone-aware `start_at`/`end_at`, valid `ZoneInfo(timezone_name)`, and `is_cancelled`/`cancelled_at` pairing.
  - `save()` atomically emits candidate `Notification`, queues `EmailDelivery`, and schedules external calendar sync for active connections (if any).
- **Ordering:** `("start_at", "pk")`.

### 3.6 Notifications and transactional email

#### `Notification`
- **Purpose:** Recipient-scoped in-app notifications.
- **Relations:** `recipient` → `User` (`CASCADE`, `related_name="notifications"`), `application` → `Application` (nullable, `CASCADE`), `interview` → `Interview` (nullable, `CASCADE`).
- **Key fields:** `event_type` (`application_submitted` | `application_status_changed` | `interview_invitation` | `interview_updated` | `interview_cancelled`), `is_read` (default `False`), `read_at` (nullable), `created_at`.
- **Constraints & indexes:**
  - `domain_notification_event_reference_valid`: application events require `application IS NOT NULL AND interview IS NULL`; interview events require `interview IS NOT NULL AND application IS NULL`.
  - `domain_notification_read_state_valid`: `is_read=False` requires `read_at IS NULL`; `is_read=True` requires `read_at IS NOT NULL`.
  - `domain_notif_read_time_idx` on `(recipient, is_read, created_at)`.
- **Ordering:** `("-created_at", "-pk")`.

#### `EmailDelivery`
- **Purpose:** Durable, idempotent outbound transactional email log and retry state for Resend.
- **Key fields:** `recipient_email`, `event_type` (`account_verification` | `account_recovery` | `application_submitted` | `application_status_changed` | `interview_invitation` | `interview_updated` | `interview_cancelled` | `vacancy_reminder` | `job_alert`), `event_key` (255), `idempotency_key` (`UUIDField`, default `uuid4`, unique, non-editable), `status` (`pending` | `retrying` | `sent` | `failed`, default `pending`), `attempt_count` (`PositiveSmallIntegerField`, default `0`), `provider_message_id` (255, blank), `last_error_code` (80, blank), `created_at`, `sent_at` (nullable).
- **Constraints & indexes:**
  - `domain_email_delivery_event_recipient_uniq` on `(recipient_email, event_type, event_key)` preventing duplicate queues for the same event.
  - `domain_email_state_time_idx` on `(status, created_at)`.
- **Ordering:** `("-created_at", "-pk")`.

### 3.7 External calendar synchronization (Historical implementation — Post-MVP)

Preserved from closed issues #24 and #25; deferred from the MVP deliverable per CEO Review (#40):

#### `CalendarConnection`
- **Relations:** `user` → `User` (`CASCADE`, `related_name="calendar_connections"`).
- **Key fields:** `provider` (`google` | `microsoft`), `provider_account_id` (255), `state` (`active` | `revoked`, default `active`), `encrypted_credentials` (`BinaryField` holding Fernet ciphertext — never plaintext), `sync_status` (default `"pending"`), `last_sync_error` (80, blank), `last_synced_at`, `connected_at`, `revoked_at`.
- **Constraints:** `domain_calendar_user_provider_account_uniq` on `(user, provider, provider_account_id)`.

#### `CalendarEventLink`
- **Relations:** `connection` → `CalendarConnection` (`CASCADE`, `related_name="event_links"`), `interview` → `Interview` (`CASCADE`, `related_name="calendar_event_links"`).
- **Key fields:** `provider_event_id` (512), `created_at`, `updated_at`.
- **Constraints:** `domain_calendar_provider_event_uniq` on `(connection, provider_event_id)` and `domain_calendar_interview_connection_uniq` on `(connection, interview)`.

## 4. Planned data model extensions (MVP)

The following schema additions are **Planned (MVP)** and not yet migrated in `domain/models.py`:

1. **Evidence-backed CV assessment (#78):** `domain/skills_matching.py` is currently stateless and does not persist match outputs. Whether #78 persists consented assessment snapshots or remains request-scoped will be decided during #78 implementation with privacy minimization in mind.
