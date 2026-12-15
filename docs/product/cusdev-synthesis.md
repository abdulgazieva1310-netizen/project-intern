# Customer development synthesis

Issue #45. This synthesis uses the anonymized [interview log](cusdev-log.md)
from #44, not independently verified transcripts. The owner reports 15 candidate
interviews on December 11 or 14, 2026: 10 students and five recent graduates.
Individual interview dates were not recorded; some profile and timeline details
changed between supplied versions, so eligibility for those records remains
unverified. Claims below describe the supplied accounts, not verified employer
behavior or prevalence among all candidates. No employer interviews were
supplied.

## Three recurring pains

Counts are a transparent, conservative coding of the log: each candidate is
counted once per theme only when the described experience explicitly fits the
definition. Themes overlap; they are not a ranking of statistically representative
population needs. Quotes are excerpts recorded in the log.

1. **Substantial effort on hiring tasks.** Seven of 15 accounts describe a
   task taking at least four hours: C-01, C-06, C-07, C-08, C-09, C-11 and
   C-15. This does not establish that all such tasks were unreasonable or that
   a listing would disclose their duration. C-15: “Game studios love handing
   out mini-game test tasks that eat up 16 hours of your life”. C-06: “I spent
   four hours writing 30 test cases and Postman collections for a retail company”.
2. **Silence or no useful feedback after work.** Five of 15 accounts explicitly
   report no subsequent reply or no feedback after a task: C-01, C-06, C-07,
   C-09 and C-15. C-01: “Not even a 'no, thanks'—just total silence.” C-07:
   “I spent 10 hours writing a six-page product spec and user flows, got a
   one-sentence 'no' back”. A tracker alone cannot make an employer respond.
3. **Role details learned too late.** Four of 15 accounts describe a material
   role or eligibility detail emerging after significant effort: C-02 (seniority),
   C-08 (year of study), C-11 (actual duties) and C-14 (technology stack).
   C-02: “HR copied the wrong template, we actually need a Middle Data Engineer.”
   C-08: “They could have put '4th-year only' in the job post and saved me an
   entire weekend.” These reports do not establish that every listing is inaccurate.

All 15 log entries also describe some tracking workaround, including notes,
spreadsheets and boards. That establishes reported use of workarounds in this
sample; it does not establish that everyone found tracking painful or wants a
new tracker.

## Assumptions and contradictions

- **Challenged:** An internship or junior title reliably communicates eligibility
  and the work involved. C-02, C-08 and C-11 describe counterexamples. Whether
  these cases generalize, or can be detected automatically, is unknown.
- **Challenged:** Submitting an assignment reliably produces a response or useful
  feedback. C-01, C-06, C-07, C-09 and C-15 report otherwise. The reason for an
  employer's silence is not established.
- **Unvalidated:** Candidates will adopt InternRadar, trust an AI assessment, or
  pay for it. Existing use of spreadsheets or courses is not evidence of demand
  for this product or willingness to pay. The reported agreement to further
  research is not a scheduled commitment or purchase.
- **Unvalidated:** Employers will provide accurate requirements, participate in
  a pilot, respond through the platform, or allow vacancy republication and
  application delivery. There is no employer interview evidence yet.
- **Unresolved source discrepancies:** The log notes changed profiles and
  timelines, including C-03's year of study. A participant's account of automatic
  filtering (C-03) and another's account of design use (C-09) are not independently
  verified. These claims cannot establish the causes of rejection or misuse.

## Product implications and decisions

The following connect the findings to **existing** owner-approved scope and
tracked work. The reviews preceded this interview log; the interviews did not
themselves cause these decisions. No new scope change is claimed here.

| Finding | Existing decision or work | What remains to validate |
| --- | --- | --- |
| Candidates track stages and sometimes miss replies | The approved [design review](design-review.md) calls for application confirmation and a link to tracking; candidate journey coverage is tracked in [#31](https://github.com/abdulgazieva1310-netizen/project-intern/issues/31) and [#63](https://github.com/abdulgazieva1310-netizen/project-intern/issues/63). | Whether tracking helps candidates and whether status information is timely; do not promise employer feedback. |
| Eligibility and actual work can be unclear | The approved [CEO review](ceo-review.md) retains evidence-backed CV and vacancy assessment in MVP scope, initially tested manually; implementation is tracked in [#78](https://github.com/abdulgazieva1310-netizen/project-intern/issues/78). | Whether source requirements are accurate and assessments help without inventing evidence; unknown details must remain unknown. |
| Candidates invest effort before learning details | The [design review](design-review.md) places vacancy requirements and supporting evidence near the application decision. | Test whether available vacancy details help; task duration and recruiter response cannot be inferred from the interviews or a CV. |
| Supply and employer behavior are unverified | The [CEO review](ceo-review.md) retains a hybrid source strategy; [#60](https://github.com/abdulgazieva1310-netizen/project-intern/issues/60) tracks permitted ATS ingestion. | Obtain source permission, employer participation and a verified delivery path before claiming imported applications are delivered. |

Candidate and employer observations must remain separate. Recruit and interview
employers before drawing employer-side conclusions. Pilot measures, numerical
success thresholds, employer interview quota and continue/change criteria remain
pending owner approval; the [CEO review](ceo-review.md) records proposed
observations but no approved thresholds. Any further scope change needs an owner
decision and a linked issue or PR.
