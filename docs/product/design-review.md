# Design Review — InternRadar MVP plan

Status: plan review completed with issues open; visual verification pending. Branch: `docs/gstack-validation`. Review target: the existing MVP specification in `_docs/plan.md`, informed by `docs/product/office-hours.md` and `docs/product/ceo-review.md`. Issue: #40.

## Scope and evidence

Review candidate and employer journeys, navigation, usability, accessibility, responsive behavior, and loading, empty and error states. The team has decided not to use Lovable. The approved MVP scope in the CEO Review remains unchanged. The team intends to use the actual frontend or approved mockups for visual verification when available.

No current frontend, approved mockups, or DESIGN.md were found in this checkout. The owner subsequently confirmed that the frontend has not been implemented and will be developed separately without Lovable. The installed gstack designer reported no image API key. No visual verification or mockup approval has been completed.

## Initial assessment

The preliminary overall assessment was 3/10. It was subsequently recalibrated to 2/10 using the lowest-rated dimension, as recorded in the completion summary; the individual dimension scores remain unchanged. The product plan describes roles and desired capabilities, but does not fully specify interface hierarchy, navigation, interaction states, or responsive behavior for the end-to-end workflows. A complete plan would describe the screens and states for both roles, keyboard and screen-reader behavior, and actions at each step, then be checked against the actual frontend or approved mockups.

## Existing requirements and decisions

- Candidates can browse opportunities publicly; sign-in is needed for applications and private features.
- Candidates should find a vacancy, understand their fit using CV and vacancy evidence, apply with a CV, and track status. AI-assisted resume analysis and matching remain planned MVP capabilities; initial assessment validation may be manual.
- Employers should publish vacancies, review candidates and applications, and invite candidates to interviews.
- Basic vacancy filters and internal interview scheduling remain in the MVP. Advanced filters and external Google/Outlook calendar synchronization are deferred.
- Approved vacancy sources include employer submissions and administrator curation. ATS aggregation remains in the planned MVP, with access and feasibility to be assessed in Engineering Review.

## Review findings

The decisions below were individually approved by the owner. Remaining gaps are recorded as pending. No MVP scope change was approved during this review.

### Pass 1 — Information architecture

Initial assessment: 3/10. The plan establishes public browsing and employer access but does not define their relative priority on the landing page.

**Approved decision:** vacancy search is the primary action for first-time visitors. A clear employer entry remains in navigation. The owner selected this direction during Design Review. It refines interface priority without changing MVP scope.

The owner subsequently approved the vacancy-detail and fit-assessment hierarchy described in the visual direction below. Application tracking hierarchy and the actual frontend remain to be verified.

**Approved employer hierarchy:** make posting a vacancy and reviewing received applications easy to find on the first employer screen. Show vacancy posting first when the employer has no vacancy, then show application review first once applications arrive. When vacancies exist but no applications have arrived, lead with vacancy management and explain that applications will appear when received. The owner approved these rules.

### Pass 2 — Interaction states

Initial assessment: 2/10. The plan names the CV and application workflows but leaves their failure recovery unspecified.

**Approved decision:** when a CV upload or application submission fails, keep the candidate's entered information on screen, explain the failure, and offer a retry. The scope and limitations of retaining an uploaded file across navigation or reload require Engineering Review.

Loading, empty, success and partial-result states for candidate and employer journeys remain to be specified and verified.

**Approved search empty state:** explain that no vacancies match and provide an action to clear filters. The owner approved this behavior.

**Approved search error state:** show an error and a Retry action while retaining the candidate's search terms and filters. The owner approved this behavior.

**Approved employer submission recovery:** when vacancy submission fails, keep the entered vacancy details visible, explain the error, and offer a retry. The owner approved this behavior.

**Approved employer application-list error state:** show an error and retry action while retaining the selected vacancy and filters. The owner approved this behavior.

**Approved application success state:** show a clear confirmation after successful submission and link the candidate to their application tracking page. The owner approved this behavior.

**Approved loading behavior:** during vacancy search, fit assessment, and employer application review, show a clear loading indicator, keep the page understandable, and prevent duplicate submissions. The owner approved this behavior. Exact timing and control states require verification with the frontend.

**Approved AI-unavailable state:** explain that the assessment could not be completed while keeping vacancy details and the application action available. The owner approved this behavior; Engineering Review must confirm how this interacts with any rule-based fallback.

### Pass 3 — Candidate journey and fit assessment

Initial assessment: 4/10. Office Hours identifies uncertainty about eligibility, but the plan does not fully define how an assessment supports the decision to apply.

**Approved decision:** present matched requirements, gaps, and the CV evidence behind each conclusion as the primary fit assessment, with uncertain requirements clearly marked. The owner approved this presentation. AI-assisted analysis remains planned for the MVP, and the initial validation may be manual.

**Approved transparency notice:** before requesting AI analysis, show candidates what information will be used. The owner approved this notice. Provider data-handling details require Engineering Review.

The candidate and employer journeys require further review against the actual frontend or approved mockups.

### Pass 4 — Interface specificity

Initial assessment: 2/10. The public landing page is a persuasive entry point, while search, application, assessment, and employer screens are task-oriented interfaces. The owner approved the visual direction below. No rendered interface or approved mockup is available, so visual checks cannot be scored as passing or failing.

### Pass 5 — Design system alignment

Initial assessment: 2/10. No DESIGN.md or current frontend design system was found in this checkout. The owner approved the proposed tokens and component direction below. Inspect the separate frontend for existing patterns and verify consistency before implementation.

### Pass 6 — Responsive behavior and accessibility

Initial assessment: 3/10. The product specification calls for responsive layouts and accessible controls but leaves the mobile navigation treatment open.

**Approved decision:** on mobile, prioritize the current task's primary action and place secondary navigation in an expandable menu. The menu must open and close by keyboard, show a visible focus indicator, and return focus to its menu button when closed. The owner approved these behaviors. Its accessible name and layout require specification and verification against the actual frontend or approved mockups.

### Pass 7 — Unresolved decisions

- Screen-level hierarchy beyond the approved landing and employer entry rules.
- Loading, error, empty, partial and success states beyond the explicitly approved states.
- Screen-reader announcements, menu naming, touch targets, contrast and responsive layouts for the actual frontend.
- Actual application of the approved visual tokens and component patterns. No current visual artifact has been reviewed.
- How the AI-unavailable state interacts with a verified rule-based fallback, and whether an uploaded file can be retained after reload.

## Journey and state coverage

The planned candidate journey is public vacancy search → vacancy details and fit evidence → application with CV → confirmation → application tracking. The planned employer journey is vacancy management or application review → candidate assessment → internal interview scheduling. The owner-approved entry and error behavior above refines these journeys. Actual user emotions and behavior remain unvalidated pending research.

| Workflow | Loading | Empty | Error | Success / partial |
|---|---|---|---|---|
| Vacancy search | Show loading feedback. | Explain no matches and offer clear filters. | Show an error and Retry while retaining search terms and filters. | Result display and partial data are pending. |
| Fit assessment | Show loading feedback. | Pending. | Explain unavailable assessment; keep vacancy details and application action available. | Show matches, gaps, CV evidence and uncertainty. Partial-data treatment pending. |
| CV and application | Pending. | Pending. | Keep entered information visible, explain failure and offer retry. | Confirm submission and link to tracking. |
| Employer applications | Show loading feedback. | If vacancies exist without applications, lead with vacancy management and explain where applications will appear. | Show an error and retry while retaining the selected vacancy and filters. | Review details and partial-data treatment pending. |
| Employer vacancy submission | Pending. | Pending. | Keep entered details visible, explain failure and offer retry. | Pending. |

These are plan decisions, not verified UI behavior. Prevent duplicate submissions as approved where a submission is in progress.

## Approved visual direction

The owner approved this direction for a calm professional workspace, with a welcoming public entry point and task-focused candidate and employer screens. The approved direction changes the design plan, not the agreed MVP feature scope.

### Color tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| Background | `#F6F8FA` | `#101821` | Page background |
| Surface | `#FFFFFF` | `#1A2632` | Forms, menus and detail areas |
| Primary text | `#172A3A` | `#F1F5F8` | Headings and body text |
| Secondary text | `#4B5F70` | `#B9C7D1` | Supporting information |
| Primary action | `#075985` | `#7DD3FC` | Links, primary controls and focus accents |
| Border | `#CCD6DE` | `#506373` | Inputs, separators and outlines |

Use green, amber and red for success, warning and error states, and convey meaning with text or icons as well. Verify foreground/background contrast in the actual frontend, including button text, focus indicators and disabled states.

### Typography and spacing

Use Inter for interface text, forms and tables. Page titles are approximately 32 px on desktop and 26 px on mobile; section headings are 22 px, body and form text 16 px, and secondary labels 14 px. Use a 4 px spacing scale, commonly 8, 12, 16, 24, 32 and 48 px. Keep form labels close to their controls and preserve readable spacing.

### Hierarchy and components

- Landing and search lead with vacancy search, then concise context and relevant opportunities; the employer entry remains visible in navigation.
- Vacancy details lead with title, company, location, opportunity type and application action. Place fit evidence close to the requirements it explains.
- Fit assessment leads with matched requirements, gaps and supporting CV evidence. Mark uncertainty and retain access to vacancy details and applying.
- Employer entry follows the approved contextual hierarchy above.
- Reuse buttons, labeled fields, navigation, vacancy rows, status labels, filters, notices and dialogs. Specify consistent focus, disabled, loading and error behavior. Use lists or rows for results, cards when grouping improves scanning, and keyboard-accessible dialogs with predictable focus return for focused confirmations.

### Responsive layout

- **Mobile:** one main column, a visible primary task action, and the approved expandable secondary navigation. Target touch areas of at least 44 × 44 px.
- **Tablet:** preserve a single reading flow; place filters beside results only when both remain usable.
- **Desktop:** use a centered content area of about 1200 px maximum. Search may show filters beside results, and employer review may show the application list beside selected details.

Light and dark themes share the same hierarchy and components. Check breakpoints against real content. These are approved plan decisions; appearance, contrast, accessibility and behavior remain unverified until the actual frontend or approved mockups are available.

## Scope, follow-up and review status

- **Unchanged scope:** preserve the CEO-approved MVP; advanced vacancy filters and external calendar synchronization remain post-MVP.
- **Existing work:** use the API contracts and any current frontend patterns after that frontend is available. Earlier frontend code in Git history does not establish the current design.
- **Next checks:** review the actual frontend or approved mockups on desktop and mobile, including keyboard and screen-reader operation, contrast, touch targets, navigation, and the states above. Verify role access and recovery behavior with Engineering Review and existing issues #31 and #32.
- **Owner deferral:** the owner chose to leave remaining details open for visual verification and finalize the plan review with issues open.
- **Official workflow:** the plan review contains individually approved decisions and unresolved gaps. Visual verification remains pending.
- **Finding priorities:** P1 — evidence and uncertainty in fit assessment, accessible task navigation, role flows, and recovery from failed submissions or unavailable AI; P2 — remaining interaction states, responsive details and design-system consistency. These are review priorities, not completed implementation or a change to MVP scope. Track frontend work in #58, public entry in #27 and browser checks in #63.

## Design Review Completion Summary

| Dimension | Before | After | Remaining gap |
|---|---:|---:|---|
| Information architecture | 3/10 | 6/10 | Application tracking details and actual screen hierarchy unverified. |
| Interaction states | 2/10 | 6/10 | Some loading, empty, error, success and partial states remain unspecified. |
| User journey | 4/10 | 6/10 | Actual candidate and employer behavior and screen transitions remain unverified. |
| Interface specificity | 2/10 | 6/10 | Approved direction has no rendered frontend or approved mockup. |
| Design system | 2/10 | 6/10 | Approved tokens and component directions need application and verification. |
| Responsive and accessibility | 3/10 | 6/10 | Actual screen-reader behavior, contrast, touch targets and layouts unverified. |

Overall: 2/10 before and 6/10 after, using the lowest rated dimension. The owner approved the visual direction as a single package. These are provisional plan-completeness scores, not evaluations of a rendered interface. No mockups were generated or approved. Remaining design details and visual verification remain open. Outside design voices were not run; independent coverage is unavailable. No new MVP feature scope was approved.

## Implementation Tasks

- [ ] Verify approved public-search and employer-entry priorities on the actual frontend or approved mockups.
- [ ] Verify approved loading, empty, error, retry and application-confirmation states for candidate and employer flows.
- [ ] Verify assessment evidence, uncertainty and AI data-use notice against the actual frontend and API.
- [ ] Verify mobile navigation, keyboard behavior and focus return; assess screen-reader behavior, contrast and touch targets.
- [ ] Reconcile unfinished state and visual decisions after the actual frontend or approved mockups are available.

## GSTACK REVIEW REPORT

This report is the historical Design Review snapshot. Engineering Review has since been recorded as `issues_open`; see `docs/product/eng-review.md`. The historical rows and prior CEO history inconsistency are preserved.

| Review | Trigger | Why | Runs | Status | Findings |
|---|---|---|---|---|---|
| CEO Review | `$plan-ceo-review` | Scope | 1 | ISSUES OPEN | Approved scope recorded; prior history timestamp inconsistency remains documented. |
| Outside Review | Design voices | Independent design review | 0 | Not run | Independent coverage unavailable. |
| Engineering Review | `$plan-eng-review` | Architecture and tests | 0 | Pending | Not started. |
| Design Review | `$plan-design-review` | UI and UX | 1 | ISSUES OPEN | Plan 2/10 → 6/10 after approved visual direction; visual verification pending. |
| DX Review | `$plan-devex-review` | Developer experience | 0 | Not run | Not requested. |

OUTSIDE COVERAGE: Independent design voices were not run. No completed outside review is claimed.

VERDICT: The approved plan decisions are recorded with issues open. Visual verification remains pending; engineering review required.

**UNRESOLVED DECISIONS:**
- Complete the remaining interface, interaction-state, accessibility, and design-system decisions using the actual frontend or approved mockups.
- Verify AI fallback behavior and CV retention constraints in Engineering Review.
- + 5 unresolved from the prior CEO review history entry; that entry has a known incorrect future timestamp, so its ordering against the later HOLD_SCOPE entry is unreliable.
