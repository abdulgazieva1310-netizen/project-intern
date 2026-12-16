# Why InternRadar is more than one AI prompt

Issue: [#48](https://github.com/abdulgazieva1310-netizen/project-intern/issues/48). This is a product hypothesis, not proof of demand or a claim that all workflows are live.

A candidate can ask an AI assistant to explain a vacancy, suggest search terms, or compare a CV with a job description. InternRadar's proposed value is the continuing workflow around that analysis: collecting permitted opportunities, retaining application state, and connecting candidates with employer actions. A prompt can help with parts of that workflow, but a single response does not independently keep those records current or cause an employer to participate. An assistant with integrations and scheduled tasks could reproduce some of these capabilities, so the product must demonstrate a useful advantage in practice rather than rely on an AI label.

| Workflow | Product capability and current boundary | What remains to validate |
|---|---|---|
| Find current opportunities | Employer submissions and administrator curation are complemented by permitted ATS ingestion. Ingestion is fixture-tested; live source onboarding and permissions remain pending. A schedule or daily coverage is not established by a one-off import. | Secure permitted sources and measure coverage, freshness and failed imports against candidates' existing search methods. |
| Avoid missed deadlines | Vacancy expiry and employer deadline reminders exist in the backend. Candidate job-alert subscriptions are post-MVP; employer reminders must not be presented as candidate alerts. | Learn whether candidates need deadline reminders and test any future candidate-facing alert before claiming it works. |
| Track an application | The backend records applications and status history, with notifications for relevant events. This state persists across visits and can reflect employer updates. | Test the end-to-end candidate journey and whether status updates arrive promptly; a tracker cannot guarantee an employer response. |
| Act on both sides | Verified employers can submit vacancies, review applications and update statuses through the platform's workflows. Imported vacancies have a separate unresolved delivery path. | Recruit real employers, observe their participation and verify delivery for a specific imported vacancy before promising it. |
| Assess fit | Current matching is advisory and based on skill labels; evidence-backed CV and vacancy assessment is planned. | Check assessments against real CV and vacancy evidence, including uncertainty, and compare candidate decisions with their usual approach. |

The source of these scope and implementation boundaries is the [product requirements](../specs/PRD.md), [ATS specification](../specs/ATS.md), and [review decisions](review-changes.md). The [candidate interview synthesis](cusdev-synthesis.md) records reported tracking workarounds, but does not establish that candidates want a new tracker; it also records that employer interviews have not yet supplied evidence of employer behavior.

## How to test the proposition

Observe eligible candidates finding a relevant vacancy and deciding whether to apply with their usual method, including any AI tools they already use, then with InternRadar. Record task completion, time, source freshness, missed or uncertain requirements, and whether they return to track an application. Separately observe employers reviewing real applications and record actual participation and any stated willingness to pay. Agree on success thresholds before treating the comparison as evidence of an advantage. Employer monetization, including featured listings, remains post-MVP; an LOI or hypothetical price alone is not evidence of payment.
