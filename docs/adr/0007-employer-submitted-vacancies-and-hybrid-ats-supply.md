# ADR 0007: Start with employer-submitted vacancies; extend MVP to hybrid ATS supply

- **Status:** Amended by CEO Review (#40) — Employer workflow implemented; ATS aggregation planned in #60
- **Scope:** Direct employer submissions **Implemented (MVP)** · Permitted ATS aggregation **Planned (MVP — #60)** · Broad scraping **Post-MVP**
- **Related:** [PRD.md](../specs/PRD.md), [ARCHITECTURE.md](../specs/ARCHITECTURE.md), `docs/product/office-hours.md`, `docs/product/ceo-review.md`, `docs/product/eng-review.md`, `domain/vacancy_api.py`, `domain/vacancy_moderation_api.py`

## Context

In the initial project plan (`_docs/plan.md`), InternRadar prioritized direct employer-submitted vacancies (plus manual administrator curation) for the MVP and deferred automated vacancy aggregation to later releases. That approach minimized legal, parsing, and maintenance risk while the core two-sided workflow was built.

During product discovery and CEO Review (#40), the team identified a high **vacancy cold-start risk**: relying solely on newly onboarded employers and manual entry may leave candidates with too few relevant entry-level IT listings in Kazakhstan to validate discovery and fit assessment.

## Decision

Adopt a **staged hybrid vacancy-supply strategy**:

1. **Foundation implemented first (Implemented in codebase):**
   - Verified and admin-approved employers create, edit, and submit vacancies (`Company.is_vacancy_submission_eligible`, `Vacancy`, `VacancyModerationDecision`), giving full ownership, structured fields, moderation audit trails, automatic expiration, and direct in-platform applications.
2. **Owner-approved MVP amendment (#40, tracked in #60):**
   - Retain direct employer submissions and administrator curation **and** add **permitted ATS vacancy aggregation** (e.g., public Greenhouse/Lever/Workable JSON APIs and permitted company career pages) to the MVP scope.
   - Planned ingestion (#60) will introduce a `VacancySource` model, Celery fetch tasks with timeouts/retries, `robots.txt` compliance, entry-level IT filtering, URL deduplication, and original source links.
3. **Engineering Review R1 guardrail (Open demonstration blocker):**
   - Because `Application` currently delivers submissions only to active InternRadar company members, the owner selected **Option C** in Engineering Review (`docs/product/eng-review.md`): defer choosing the external application-delivery mechanism until a permitted ATS source and participating employer are confirmed (#60). InternRadar will **not** claim employer application delivery for imported vacancies until a real delivery path is verified.

## Alternatives considered

### Jooble Kazakhstan live discovery

Use the Kazakhstan partner REST API as a separate live search channel under #60. Candidates explicitly request a bounded source page and follow the original Jooble link. Retain neither the response nor the result records. Exclude provider descriptions, snippets and AI enrichment. Existing application and employer flows continue to use InternRadar vacancies.

The API key lives only in backend secrets. The API embeds the key in its request path, so suppress outbound HTTP instrumentation for the transport and return generic errors. Use a shared Redis-backed request budget, the common HTTP resilience policy and a deployment flag that defaults off. Review provider quota and live response evidence before enabling.

Jooble search is a separate milestone. The Greenhouse and Lever onboarding and the R1 delivery requirements above remain open.

- **Employer submissions only in MVP:** Cleanest application delivery and lowest maintenance, but leaves candidates exposed to an empty vacancy catalog before employer onboarding succeeds.
- **Unrestricted web scraping from day one:** High legal/terms-of-service risk, brittle HTML parsing, and unverified application delivery.
- **Redirect-only job aggregator:** Solves listing volume quickly, but abandons InternRadar's in-platform application tracking, employer review, and interview scheduling workflows.

## Consequences

- **Positive:** Preserves the clean, already-tested employer moderation and internal application architecture while allowing #60 to solve cold-start listing supply legally via permitted ATS APIs.
- **Negative / Trade-offs:** Introduces an explicit MVP demonstration blocker (R1 in `eng-review.md` / #60) around verifying ATS permissions, employer participation, and application delivery before claiming end-to-end imported-vacancy applications work.
