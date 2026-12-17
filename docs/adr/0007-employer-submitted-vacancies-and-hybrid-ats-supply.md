# ADR 0007: Start with employer-submitted vacancies; extend MVP to hybrid ATS supply

- **Status:** Historical MVP scope amended by CEO Review (#40); direct ATS scope subsequently changed by Product-owner decision in #60 (17 Dec 2026)
- **Current scope:** Direct employer submissions **Implemented (MVP)** · Permitted direct ATS aggregation **Fixture-tested; Post-MVP (Deferred, disabled)** · Broad scraping **Post-MVP (out of scope)**
- **Related:** [PRD.md](../specs/PRD.md), [ARCHITECTURE.md](../specs/ARCHITECTURE.md), `docs/product/office-hours.md`, `docs/product/ceo-review.md`, `docs/product/eng-review.md`, `domain/vacancy_api.py`, `domain/vacancy_moderation_api.py`

## Context

In the initial project plan (`_docs/plan.md`), InternRadar prioritized direct employer-submitted vacancies (plus manual administrator curation) for the MVP and deferred automated vacancy aggregation to later releases. That approach minimized legal, parsing, and maintenance risk while the core two-sided workflow was built.

During product discovery and CEO Review (#40), the team identified a high **vacancy cold-start risk**: relying solely on newly onboarded employers and manual entry may leave candidates with too few relevant entry-level IT listings in Kazakhstan to validate discovery and fit assessment.

## Decision

Adopt a **staged hybrid vacancy-supply strategy**:

1. **Foundation implemented first (Implemented in codebase):**
   - Verified and admin-approved employers create, edit, and submit vacancies (`Company.is_vacancy_submission_eligible`, `Vacancy`, `VacancyModerationDecision`), giving full ownership, structured fields, moderation audit trails, automatic expiration, and direct in-platform applications.
2. **Historical owner-approved MVP amendment (#40, tracked in #60):**
   - At that time, retain direct employer submissions and administrator curation **and** add **permitted ATS vacancy aggregation** (e.g., public Greenhouse/Lever/Workable JSON APIs and permitted company career pages) to the MVP scope.
   - The partial implementation includes fixture-tested Greenhouse/Lever parsing and synchronization, permission gates, moderation, deduplication, and source links. It does not establish live permissions or a participating employer.
3. **Subsequent scope change — direct ATS moved to Post-MVP (#60, 17 Dec 2026):**
   - The Product owner later moved direct ATS integration from MVP to Post-MVP because employer source permissions, a participating employer, and a verified external application-delivery path are unavailable. `ATS_IMPORT_ENABLED` remains off; existing code and tests are retained but no live imports are enabled.
   - This later decision supersedes only the MVP timing of direct ATS aggregation. It preserves the historical #40 decision and leaves the separate, on-demand Jooble external-discovery feature in the MVP; Jooble does not import ATS listings or deliver applications.
4. **Engineering Review R1 guardrail (applies before any future direct ATS launch):**
   - Because `Application` currently delivers submissions only to active InternRadar company members, the owner selected **Option C** in Engineering Review (`docs/product/eng-review.md`): defer choosing the external application-delivery mechanism until a permitted ATS source and participating employer are confirmed (#60). This remains a blocker for future ATS integration, not an MVP launch blocker. InternRadar will **not** claim employer application delivery for imported vacancies until a real delivery path is verified.

## Alternatives considered

### Separate MVP milestone implemented later: Jooble Kazakhstan live discovery

Use the Kazakhstan partner REST API as a separate live search channel under #60. Candidates explicitly request a bounded source page and follow the original Jooble link. Retain neither the response nor the result records. Exclude provider descriptions, snippets and AI enrichment. Existing application and employer flows continue to use InternRadar vacancies.

The API key lives only in backend secrets. The API embeds the key in its request path, so suppress outbound HTTP instrumentation for the transport and return generic errors. Use a shared Redis-backed request budget, the common HTTP resilience policy and a deployment flag that defaults off. Review provider quota and live response evidence before enabling.

Jooble search was implemented later as on-demand external vacancy discovery in the MVP (#226). It does not create ATS snapshots, imported vacancy records, or an application-delivery path. Greenhouse/Lever direct ingestion remains disabled and deferred to Post-MVP; the permission and R1 delivery requirements above must be met before reconsidering it.

- **Employer submissions only in MVP:** Cleanest application delivery and lowest maintenance, but leaves candidates exposed to an empty vacancy catalog before employer onboarding succeeds.
- **Unrestricted web scraping from day one:** High legal/terms-of-service risk, brittle HTML parsing, and unverified application delivery.
- **Redirect-only job aggregator:** Solves listing volume quickly, but abandons InternRadar's in-platform application tracking, employer review, and interview scheduling workflows.

## Consequences

- **Positive:** Preserves the clean, already-tested employer moderation and internal application architecture. The MVP can offer Jooble discovery separately, while direct ATS integration waits for confirmed permissions and a participating employer.
- **Negative / Trade-offs:** Direct ATS aggregation remains incomplete and disabled. A future integration still needs permitted sources, employer participation, verified application delivery, and operational validation before InternRadar can claim end-to-end imported-vacancy applications work.
