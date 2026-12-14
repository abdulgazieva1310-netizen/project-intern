# CEO Review — InternRadar MVP

Status: approved by the owner with issues open and the documented limitations. Branch: `docs/gstack-validation`. GitHub issue: #40. Review depth: product strategy and MVP scope. The course deadline is December 17, 2026, as stated by the owner.

Review history contains an earlier SCOPE_REDUCTION entry with an incorrect future timestamp and a subsequent HOLD_SCOPE entry recording the owner's approved mode. The entries are preserved. The outside review did not complete, and the full official workflow completion was not independently confirmed.

## Owner decisions and MVP scope

- Deliver the planned MVP under the course deadline. The owner states that course requirements do not mandate a separate pilot application. Lightweight manual validation may be conducted without a separate application.
- The first validation focus is candidate vacancy discovery and deciding whether to apply. This focuses validation within the planned two-sided MVP; it does not remove employer workflows.
- Keep AI-assisted resume analysis and vacancy matching, ATS vacancy aggregation, basic vacancy filters, and essential candidate and employer workflows in the planned MVP.
- Defer advanced vacancy filters and Google/Outlook calendar synchronization to post-MVP development. Keep basic vacancy filters and internal interview scheduling in the December 17 deliverable. The owner approved these scope changes to focus the course deliverable within the available time.
- The first fit assessment experiment will be manual. It should connect candidate CV evidence to vacancy requirements. This tests the assessment before automation; AI-assisted analysis and matching remain planned MVP features.
- The product owner intends ATS API integrations, direct employer submissions, and administrator curation as a hybrid vacancy strategy. ATS feasibility and final implementation scope still require engineering review.

## Evidence and limitations

The owner reports that InternRadar is pre-launch, with no functional application available to users, no users, no payments, and no candidate or employer interviews completed. The owner's own job search provides one firsthand example of uncertainty about fit. It does not establish broader demand. The planned 15 candidate interviews and their December 14–15 targets are prospective; completion has not been reported. See `docs/product/office-hours.md`.

The repository contains a Django API with vacancy search, candidate profiles and documents, application and employer workflows, interview records, calendar adapters, and advisory skills matching with a rule-based fallback. The owner subsequently clarified that the frontend has not been implemented and will be developed separately, without Lovable. The existing API matching code does not by itself establish that full AI-assisted resume analysis, ATS aggregation, or the end-to-end MVP is working for users.

Other Kazakhstan-oriented services already advertise internships and early-career opportunities, including [SkillBridge](https://skillbridge.org.kz/en/opportunities) and [QIntern](https://www.qintern.kz/). Differentiation, listing coverage, and user preference remain hypotheses to test.

## Scope and decision ledger

| Decision | Prior scope | Current owner decision | Rationale and status |
|---|---|---|---|
| Validation approach | Office Hours chose candidate interviews first. | Focus the first validation on candidate discovery and fit, using lightweight manual experiments without a separate pilot application. | Approved by owner for validation. |
| Candidate and employer workflows | The existing MVP describes vacancy discovery, CV application, tracking, employer updates, and interviews. | Keep essential candidate and employer workflows within the planned MVP. | Approved at capability level. Exact minimum screens and flows remain to be confirmed. |
| AI | The existing MVP includes AI skills matching; AI CV improvement is listed for later releases. | Keep AI-assisted resume analysis and vacancy matching in the planned MVP; use manual assessments for initial validation. | Owner-approved direction changes the earlier placement of CV improvement if resume analysis includes that feature. The precise boundaries between analysis and improvement remain open. |
| ATS sources | The existing MVP names employer submissions and manual administrator entry; automated aggregation is later-release scope. | Keep ATS vacancy aggregation in the planned MVP alongside direct employer submissions and curation. | Owner-approved direction changes the planned MVP scope. Provider availability, access permissions, feasibility and final implementation remain open. |
| Basic filters | Core vacancy search and filters are in the existing MVP. | Keep basic filters in the planned MVP. | Confirmed. Exact filter set remains to be agreed. |
| Advanced filters | Existing issue #38 covers advanced filters for the MVP. | Defer advanced filters to post-MVP; retain basic filters in the December 17 deliverable. | Owner-approved to focus on the deadline. Review #38 and its MVP label separately before updating them. |
| Google and Outlook calendars | The specification includes synchronization subject to access and implementation feasibility. | Defer external synchronization to post-MVP; retain internal interview scheduling. | Owner-approved to focus on the deadline. Existing provider implementations and closed issues #24 and #25 are historical work and require scope reconciliation, not deletion or reopening by this review. |

The owner directs that existing specifications and issues remain unchanged during this review. This document records decisions for later reconciliation.

## Product strategy and critical risks

1. **Unvalidated need and willingness to pay.** Candidate interview results and employer participation are unknown. The current plan keeps candidate use free and defers employer monetization; no employer willingness-to-pay evidence or price has been established.
2. **Vacancy cold start.** Employer submissions and manual curation may not produce enough relevant opportunities. ATS availability and permission to use each source are unverified, as are employer participation and freshness of listings.
3. **Fit-assessment trust.** A candidate needs evidence from both CV and vacancy. Incorrect claims, unsupported distinctions between mandatory and preferred requirements, or an overly definitive recommendation could discourage a suitable candidate. Manual testing should record uncertainty and omissions.
4. **Deadline and external dependencies.** December 17 leaves limited time to verify the separate client, integrations, credentials, and the full candidate and employer journey. A provider implementation in the repository is not proof of a working live integration.
5. **Candidate privacy.** CVs are sensitive. Any test or provider use must use materials the participant authorizes and respect existing private-access controls.

## Strategy-level review

- **Architecture and data flow:** The existing modular Django API and planned separately developed browser client are the reference architecture; the frontend is not yet implemented. The intended flow is vacancy source → permitted collection or direct submission → review and discovery → CV-based assessment → candidate decision. Employer application review and interview workflows remain planned MVP capabilities. See Engineering Review for interfaces and remaining boundaries.
- **Errors and recovery:** Record failed or unavailable vacancy sources, stale or duplicate listings, absent CV evidence, unavailable AI responses, and rejected applications or interview actions. The implementation owner must establish user-visible outcomes, recovery paths, and tests. Specific behavior remains unapproved.
- **Security and privacy:** Verify role and ownership checks for CVs and applications, minimum data sent to providers, permitted source access, and candidate consent in the actual workflow.
- **Interactions and edge cases:** Check no relevant vacancies, incomplete CVs, ambiguous job requirements, stale listings, slow or failed responses, and candidates who do not meet every stated requirement.
- **Code quality:** Reuse existing vacancy, document, authorization, and matching logic where it meets the final requirements. ATS aggregation and AI resume analysis require a separate engineering assessment.
- **Testing:** Existing issue #31 covers the candidate journey and #32 covers employer and administrator workflows. Validate manual assessments against actual CV and vacancy evidence. Live-provider and cross-client tests require suitable environments and credentials.
- **Performance:** No measured search, analysis, or import performance target has been agreed. The implementation owner must measure response times and provider limits against the course deadline.
- **Observability:** Track import freshness and failures, assessment failures and uncertainty, and candidate completion of discovery and fit assessment. Existing visibility into live operations remains unverified.
- **Rollout and recovery:** Confirm a demonstrable environment, working client/API connection, available vacancy data, and provider configuration. Where a provider is unavailable, identify and test the actual fallback before claiming the flow works.
- **Long-term trajectory:** Candidate research should guide prioritization of employer tooling, paid services, automated vacancy coverage, and AI assessment. The two-sided vision remains intact.
- **Design and UX:** Design Review should examine mobile and desktop discovery, source freshness, evidence behind fit assessments, empty and error states, and employer workflows.

## Observable outcomes and open decisions

For candidates, observe whether eligible participants can find a relevant vacancy, understand evidence for and against their fit, and decide whether to apply. Record completion, time, uncertainty, and comparison with their existing method. For employers, observe whether recruiters can review applicants and whether they shortlist or invite anyone, while recording screening time and relevant candidates missed.

These are proposed observations, not measured results. Numerical success thresholds, employer interview quota, a continue/change threshold, and the exact basic filter set remain unresolved. At the time of this review no readiness decision was implied. The owner subsequently decided that the single functional MVP will be ready for launch once the identified implementation blockers are resolved; see `docs/product/review-changes.md` and issue #40. This does not claim that the blockers are resolved.

## Related specifications and issues to reconcile

- `_docs/plan.md`: the MVP and later-release lists, calendar decisions, vacancy sources and AI resume scope need review against the approved changes.
- `_docs/tasks.md` and `_docs/architecture.md`: review MVP descriptions and external integration assumptions. Implementation documentation such as `_docs/public-vacancy-search.md`, `_docs/google-calendar.md`, and `_docs/microsoft-calendar.md` describes existing behavior; assess whether release-scope clarification is needed.
- Issue #38 remains open with an MVP label and includes the advanced-filter UI. Reconcile its scope and label with the approved post-MVP deferral. Closed #24 and #25 document Google and Outlook integration work; review their historical status and labels without assuming a need to reopen them.
- Issue #40 tracks this review and subsequent stages. Reconcile its stage criteria and resulting deliverables during the normal workflow.

## Next steps

1. Conduct the planned candidate interviews and record actual observations separately from assumptions.
2. Interview IT recruiters and HR specialists about junior hiring, vacancy submission, screening, and willingness to participate or pay.
3. Evaluate ATS providers, availability, permitted access, listing coverage, and deadline feasibility in Engineering Review.
4. Follow up Design Review against an actual frontend or approved mockups when available; browser integration requires an implemented frontend.
5. Use #31 and #32 for end-to-end coverage and #38 for advanced filters. Confirm owner decisions before changing existing issue scope.

## Review completion summary

Review mode: HOLD SCOPE, explicitly approved by the owner after the earlier scope decisions. The candidate-first validation focus does not reduce the planned MVP's essential employer workflows.

### Reality checks

REALITY: premise-table finding Candidate and employer demand remain unverified; the owner's own account is one observation. docs/product/office-hours.md:18
REALITY: already-done finding Existing API capabilities are present; remote freshness has not been fetched during this review. docs/product/ceo-review.md:18
REALITY: surface-check pass Candidate profile and matching routes appear in the checked-in URL registry. config/urls.py:90
REALITY: binding-decisions pass The owner-approved scope is retained in the decision ledger; the local branch decision search returned no entries. docs/product/ceo-review.md:22
REALITY: numbers finding The deadline and interview counts are owner-stated targets, not measured outcomes. docs/product/office-hours.md:25
REALITY: deferred-asks finding Advanced filters and external calendar synchronization are deferred by the owner; the existing issue and specification updates remain follow-up work. docs/product/ceo-review.md:31
REALITY: pr-count finding No pull request plan has been agreed or authorized in this review. docs/product/ceo-review.md:34

**Reality:** the repository contains a Django API and existing tests. The separate client and live providers have not been demonstrated in this review. Interview and demand evidence are pending.

**Existing capabilities:** vacancy search, candidate documents, applications, employer review, internal interviews, and advisory skills matching have API implementations. Reuse is subject to Engineering Review.

**Post-MVP:** advanced vacancy filters and external Google/Outlook calendar synchronization are deferred by the owner to focus on the course deadline. No existing implementation is removed by this decision.

**Long-term direction:** a two-sided Kazakhstan platform with reliable vacancy supply and evidence-based fit assessment. Employer participation, provider feasibility, and product demand remain unvalidated.

### Failure and recovery registry

| Capability | Failure and user impact | Known safeguard | Verification owner |
|---|---|---|---|
| Vacancy supply | Source unavailable or stale; candidate sees insufficient or outdated vacancies. | Direct submission and administrator curation are intended sources; availability is unverified. | Engineering Review |
| Fit assessment | Missing CV evidence or incorrect conclusions could discourage an eligible candidate. | Rule-based skills matching fallback exists; resume-analysis behavior is unverified. | Engineering Review and QA |
| Candidate privacy | Unauthorized CV access or provider disclosure exposes candidate information. | Backend ownership controls exist; end-to-end behavior is unverified. | Engineering Review and QA |
| Application and interview | Failed submission or scheduling leaves the candidate uncertain. | API and focused tests exist; client integration is unverified. | Engineering Review and QA |

Rescue behavior, user-visible errors, logging and test coverage for these complete user flows are unknown until verified. No claim of a passed live test is made.

### Workflow and verification tasks

```text
ATS / employer / administrator → vacancy discovery → evidence-based fit → apply
                                                   ↓
                                      employer review → internal interview
```

- [ ] Product team: complete the planned candidate interviews and summarize actual behavior and evidence. Verify that completed interviews are recorded separately from targets.
- [ ] Product team: interview recruiters and record employer participation and willingness-to-pay evidence. Confirm an interview quota and date with the owner.
- [ ] Engineering Review: verify ATS access, permissions, coverage and feasibility, and reconcile the separate client with the API. Record the available source and live integration evidence.
- [ ] Design Review: inspect candidate and employer flows and record usability, accessibility, empty and error states.
- [ ] QA: use existing #31 and #32 to verify the relevant end-to-end journeys. Reconcile #38 after an authorized issue update.

**Approval readiness: PASS.** The owner explicitly approved HOLD SCOPE, the recorded scope and handoff, manual initial assessment, retention of AI and ATS in the planned MVP, basic filters and internal scheduling, and deferral of advanced filters and external calendar synchronization. Specific feature boundaries and measurable success thresholds remain open follow-up items.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|---|---|---|---|---|---|
| CEO Review | `$plan-ceo-review` | Scope and strategy | 1 current | ISSUES OPEN | Owner-approved scope recorded; evidence and technical feasibility remain open. |
| Outside Review | Claude Code | Independent second opinion | 0 | Unavailable | Claude Code CLI was not found; no independent review was completed. |
| Engineering Review | `$plan-eng-review` | Architecture and tests | 0 | Pending | Not started. |
| Design Review | `$plan-design-review` | UI and UX | 0 | Pending | Not started. |
| DX Review | `$plan-devex-review` | Developer experience | 0 | Not run | Not requested. |

OUTSIDE COVERAGE: Claude Code CLI unavailable. No completed independent review is claimed.

VERDICT: The owner-approved MVP direction is documented with issues open; engineering review required. Readiness for the December 17 demonstration remains unverified.

**UNRESOLVED DECISIONS:**
- Exact essential workflow and basic filter boundaries, ATS provider feasibility and implementation, employer interview target, and measurable success thresholds remain open.
