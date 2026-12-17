# Pilot funnel and feedback log

Tracking for [#50](https://github.com/abdulgazieva1310-netizen/project-intern/issues/50). The target is 20 real external users and three feedback-to-ship cycles completed within 24 hours. On 17 December 2026, 20 external people answered the feedback survey (see [user-feedback.md](user-feedback.md)); their signups and activation are not yet verified against production data, and no feedback-to-ship cycle from the survey is complete yet.

## Before outreach

- Confirm the live URL and launch readiness with the team. The [PRD](../specs/PRD.md) records outstanding launch dependencies.
- Agree on the pilot start time, timezone, observation window, and how to distinguish external participants from team, test, and duplicate accounts. Keep any identifying roster in an access-controlled location, not in this repository.
- Confirm a reliable way to measure acquisition and activation before reporting conversions. UTM parameters alone do not record visits or attribute registrations: the current application does not capture them. The administrator dashboard shows total users and application counts by status, and a user list with registration dates; it does not provide campaign attribution, first saves, or a cohort activation funnel. Coordinate measurement needs with the engineering owner.
- Once the URL and measurement method are confirmed, prepare one link per channel using `utm_source`, `utm_medium=telegram`, and `utm_campaign=pilot`. Record the exact channel and link in the outreach table. Share only after launch is ready and the channel permits it.

## Definitions

- **Visits:** unique visitors to a campaign link, if a suitable measurement source is available. A click count is not necessarily a unique visit; label it separately.
- **Signups:** distinct, real external candidate accounts created during the pilot window. Record the source and exclusion method; dashboard totals alone include other users and roles.
- **Activated:** distinct pilot signups whose first saved vacancy or submitted application occurs during the observation window. Count each candidate once even if they do both. Record the observation window and measurement source.
- **Conversion:** signups divided by attributable unique visits, or activated signups divided by signups, respectively. Report as unavailable if the numerator and denominator cannot be measured for the same cohort; do not infer attribution from a UTM link alone.

`User.date_joined`, `CandidateFavorite.created_at`, and `Application.submitted_at` exist in the database. A favorite is deleted when unsaved, so current favorites cannot establish every historical first save; applications also only cover applications retained in the database. Access to database records requires an authorized operator. Do not publish account identifiers or candidate data in this log.

## Outreach

No outreach recorded.

| Date and timezone | Channel | Campaign link | Measurement source | Notes |
| --- | --- | --- | --- | --- |
| Pending | Pending | Pending live URL | Pending | Pending launch readiness |

## Funnel snapshots

Use cumulative counts for the same signup cohort and state the reporting time and observation window. Use “unavailable” for unmeasured values rather than zero.

| As of (timezone) | Cohort window | Source / exclusions | Unique visits | External signups | Activated signups | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Pending | Pending | Pending | Unavailable | Unavailable | Unavailable | No verified pilot data yet |
| 2026-12-17 23:17 (Asia/Almaty) | Survey responses 2026-12-17 20:06–23:17 | Google Form export ([user-feedback.md](user-feedback.md)); 2 team-member responses excluded | Unavailable | Unavailable (20 external survey respondents, not yet matched to prod accounts) | Unavailable (11 of 20 report finding a relevant vacancy, 6 partly) | Self-reported survey, friendly sample |

## Feedback-to-ship cycles

For each real feedback item, open a GitHub issue labelled `feedback`, link the fix PR, and add a dated entry to `CHANGELOG.md` once the change ships. Record the feedback received time and the actual ship time with timezone; calculate elapsed time between them to verify the under-24-hour target. Reply to the affected users through the original channel when authorized, and record the reply time without personal details.

| Feedback received (timezone) | Issue | Fix PR | Shipped (timezone) | Elapsed | Changelog entry | User reply (timezone) |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-17 20:21 Asia/Almaty (15:21 UTC), survey: "That website asks for token when you register" | [#266](https://github.com/abdulgazieva1310-netizen/project-intern/issues/266) | [#267](https://github.com/abdulgazieva1310-netizen/project-intern/pull/267) | 2026-12-17 23:35 Asia/Almaty (18:35 UTC, deploy-prod run 50127105663) | 3 h 14 min | `docs/product/CHANGELOG.md`, Feedback cycles | Not sent (no reply channel agreed) |

## Operational checklist

1. Confirm launch readiness, administrator access, and a safe way to exclude internal and test accounts. Agree who owns recruitment, feedback triage, fixes, and user replies.
2. Create separate campaign links for approved student channels. Verify a test signup and save on an isolated test environment, and exclude that account from pilot results.
3. After launch, share the approved link through authorized channels. Record the posting time and aggregate evidence; do not publish identities here.
4. Review feedback promptly, create a `feedback` issue for each item, and note its received timestamp. Link each fix PR to its issue. Once shipped, add the dated issue and PR links to `CHANGELOG.md`, record the ship time, and reply to the users through an authorized channel.
5. Update the snapshot and cycle tables using verified evidence. Escalate missing instrumentation or delivery blockers rather than filling gaps with estimates.

Completion requires evidence for 20 real external users and three completed cycles with dated changelog entries linked to their issues and PRs. Keep #50 open until the evidence is recorded.
