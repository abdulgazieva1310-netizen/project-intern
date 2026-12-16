# Competitive teardown

Issue #46. Research collected December 15, 2026. Public descriptions and
individual reports are attributed below; signup and paid features were not tested
with accounts or purchases. Prices and features can vary by country and change
over time. User reports are self-selected and unverified, not prevalence estimates.

## Alternatives

| Alternative | Positioning and evidence | Price and onboarding | Return visits / friction |
| --- | --- | --- | --- |
| DirectRoles | [Its homepage](https://directroles.net/) markets employer-direct jobs and a profile, matching and application tracker. | A [December 8 independent investigation](https://stringers.io/en/news/revenue-directroles.html) reports a lengthy questionnaire followed by an offer of a seven-day trial then $39/month, with pricing experiments. This is one observed offer, not a verified current or Kazakhstan price. | Its homepage advertises daily freshness and tracking; actual retention and local coverage are unverified. The same investigation reports discrepancies between its employer-direct marketing and a published source breakdown; this is a third-party finding, not a customer complaint or an independent audit. |
| hh.kz | A local job-search alternative with vacancy search, applications and employer responses; its [FAQ](https://hh.kz/faq) describes response status and saved searches. | The FAQ requires an account for application tracking and email alerts. Candidate pricing and the full signup flow could not be independently confirmed; employers can [buy access to resume contacts](https://feedback.hh.kz/knowledge-base/article/kz-0823). | Saved searches and daily vacancy emails support return visits. Individual [app reviews](https://appshunter.io/ios/app/hh/id502838820/reviews) complain about unanswered applications and paid promotion; these reports are unverified and the app's review pool is not specific to Kazakhstan. |
| LinkedIn | Professional network and job search. Its [plan comparison](https://premium.linkedin.com/careers/compare-plans.html) lists basic job search and networking on a free account. | [Premium Career](https://premium.linkedin.com/content/lem/premium/us/en/careers/career.html) lists US pricing from $39.99/month or $239.88/year; Kazakhstan pricing and taxes are unverified. [Guest applications](https://www.linkedin.com/help/linkedin/answer/a507985) are available for many jobs, while alerts and Easy Apply use an account. | [Job alerts](https://www.linkedin.com/help/linkedin/answer/a511279/job-alerts-on-linkedin?lang=en) and networking encourage return visits. LinkedIn says its application list excludes applications completed on company sites ([guidance](https://www.linkedin.com/help/linkedin/answer/a509392/)). One [job seeker on Reddit](https://www.reddit.com/r/linkedin/comments/1w9ruzp/linkedin_have_started_becoming_useless_for_job/) complains of suspected fake jobs; another [Premium user on Trustpilot](https://uk.trustpilot.com/review/www.linkedin.com?page=2) complains about irrelevant language matches. Their claims are not verified. |
| Telegram channels | [Dev KZ Vacancy](https://t.me/s/devkz_jobs) publishes Kazakhstan IT vacancies, including internships; [KBTU Career Center](https://t.me/s/kbtucareer) publishes openings and internships for students and graduates. | Public channel previews can be read on the web; applying may require an external form or contacting the poster. Fees and signup requirements differ by channel and destination and are unverified. | Posts and channel notifications can bring readers back. Search, freshness, duplicate listings and verification across channels need direct testing; do not assume every listing is validated. |

## DirectRoles revenue snapshot

[Screenshot captured December 15, 2026](img/trustmrr-directroles-2026-12-15.png)
from the [DirectRoles TrustMRR listing](https://trustmrr.com/startup/directroles):
all-time revenue **$83,657**, rank **#747**, MRR **$63,463**, and 1,790 active
subscriptions. The page labels revenue as verified via Whop API and last updated
December 15, 2026 at 12:04 AM; the page does not state a timezone. The screenshot's
chart area did not render in the headless browser. These are time-specific
platform figures, not an independent audit; MRR is not cash received in the last
30 days. Historical snapshots and ranks can differ.

## InternRadar hypotheses

The planned focus is Kazakhstan students and recent graduates, combining permitted
local vacancy discovery, transparent fit evidence, and application tracking.
This is a hypothesis about differentiation, not a demonstrated advantage: hh.kz,
LinkedIn and Telegram already provide discovery, and LinkedIn also advertises fit
insights. Test whether candidates find the proposed combination more useful than
their current tools. Imported listing permission, employer participation and
delivery remain open under [#60](https://github.com/abdulgazieva1310-netizen/project-intern/issues/60);
evidence-backed assessment remains open under [#78](https://github.com/abdulgazieva1310-netizen/project-intern/issues/78).

The [interview log](cusdev-log.md) reports use of spreadsheets, notes and boards,
and examples of delayed feedback and role details learned late. These are
candidate-reported observations, not proof of competitor-specific complaints,
product adoption or willingness to pay. Employer interview evidence is absent.

## Proposed decision criteria — pending owner approval

Define the sample, method, dates, numerical thresholds and decision owner before
using any of these to stop or change direction. The approved [CEO review](ceo-review.md)
does not yet set success or continue/change thresholds.

These are concrete **proposals**, not approved targets or findings. Use a fresh
consented sample and record exclusions and denominators; the existing interviews
were not collected under this protocol.

1. **Problem — reconsider audience/problem** if fewer than 5 of 15 eligible
   candidates independently report checking company career sites for internship
   or junior roles in the previous six months. Ask an open question before naming
   a source; this measures a behavior, not demand by itself.
2. **Incremental value — reconsider discovery proposition** if fewer than 8 of 15
   eligible candidates in a paired task find at least one relevant, currently open
   opportunity in InternRadar that they had not already found with their usual
   sources. Randomize order, record time, and verify openings against their source.
3. **Trust — pause assessment rollout and revise it** if any of 30 independently
   reviewed requirement conclusions asserts candidate evidence absent from the
   supplied synthetic or consented CV. Record unsupported claims and uncertainty;
   review all failures before retesting.
4. **Supply — reconsider the delivery model** if, by an owner-set review date,
   no employer has granted source/republication permission and confirmed a working
   application destination with a test receipt. Measure each requirement separately;
   a discovery link alone is not delivery.

## Remaining decisions and evidence

- Owner approval is needed for the proposed criteria, sample, evaluation date,
  decision owner and any scope change; none is implied by this document.
- DirectRoles independent customer complaints were not found in the sources
  consulted; do not convert a journalist's observations into customer reviews.
  Seek consented users and more reviews before making a prevalence claim.
- Confirm current Kazakhstan prices and actual signup and application flows
  before a purchasing or implementation decision. Interview agreement is not
  payment or an employer commitment.
