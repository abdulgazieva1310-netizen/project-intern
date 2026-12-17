# Competitive teardown

Issue #46. Research collected December 15 and updated December 17, 2026. Public
descriptions and individual reports are attributed below. Public pricing and
application-flow pages were checked on December 17 without signing in, creating
accounts or making purchases. Prices and features can vary by country and change
over time. User reports are self-selected and unverified, not prevalence estimates.

## Alternatives

| Alternative | Positioning and evidence | Price and onboarding | Return visits / friction |
| --- | --- | --- | --- |
| DirectRoles | [Its homepage](https://directroles.net/) markets employer-direct jobs, a profile, matching and an application tracker. It claims coverage in the US, UK, Canada, Europe, Australia and more, but does not name Kazakhstan. | A [December 8 independent investigation](https://stringers.io/en/news/revenue-directroles.html) reports testing a roughly 25-question flow followed by a seven-day trial and a US$39/month paywall. This is a dated, third-party observation of a US-focused offer, not a verified current or Kazakhstan price; no purchase was made. | Its homepage advertises daily freshness and tracking; retention and Kazakhstan coverage are unverified. The investigation reports discrepancies between employer-direct marketing and a published source breakdown; this is a third-party finding, not a customer complaint or an independent audit. |
| hh.kz | A local job-search alternative with vacancy search, applications and employer responses; its [FAQ](https://hh.kz/faq) describes response status and saved searches. The hh.kz request redirected to Almaty during this check. | The [FAQ](https://hh.kz/faq) says visitors can search and view vacancies, while creating a resume and applying with it require registration. It lists name, email and password as registration fields. The [candidate services page](https://hh.kz/services) gives only a general description, and its [candidate price page](https://hh.kz/price/cv) returned 403 during this check; no current candidate price in KZT was verified. The [resume-contact purchase guide](https://feedback.hh.kz/knowledge-base/article/kz-0823) is for employers, not candidates. | Saved searches and daily vacancy emails support return visits. Individual [app reviews](https://appshunter.io/ios/app/hh/id502838820/reviews) complain about unanswered applications and paid promotion; these reports are unverified and the app's review pool is not specific to Kazakhstan. |
| LinkedIn | Professional network and job search. Its [plan comparison](https://premium.linkedin.com/careers/compare-plans.html) describes basic networking and job search on a free account. | The public [Premium Career](https://premium.linkedin.com/content/lem/premium/us/en/careers/career.html) page is US-English and lists paid features but no public price. The plan comparison's pricing link redirected to sign-in during this check, so a Kazakhstan price and taxes could not be verified. [Guest applications](https://www.linkedin.com/help/linkedin/answer/a507985) are available for many jobs via the employer's site; other applications and Easy Apply require an account. | [Job alerts](https://www.linkedin.com/help/linkedin/answer/a511279/job-alerts-on-linkedin?lang=en) and networking encourage return visits. LinkedIn says its application list excludes applications completed on company sites ([guidance](https://www.linkedin.com/help/linkedin/answer/a509392/)). One [job seeker on Reddit](https://www.reddit.com/r/linkedin/comments/1w9ruzp/linkedin_have_started_becoming_useless_for_job/) complains of suspected fake jobs; another [Premium user on Trustpilot](https://uk.trustpilot.com/review/www.linkedin.com?page=2) complains about irrelevant language matches. Their claims are not verified. |
| Telegram channels | [Dev KZ Vacancy](https://t.me/s/devkz_jobs) publishes Kazakhstan IT vacancies, including internships; [KBTU Career Center](https://t.me/s/kbtucareer) publishes openings and internships for students and graduates. | Public previews were accessible on December 17, 2026. In the sampled posts, applications went to a poster contact or an external form; no channel-level fee was shown in those samples. Costs or signup requirements on individual destinations were not verified. | Posts and channel notifications can bring readers back. Search, freshness, duplicate listings and verification across channels need direct testing; do not assume every listing is validated. |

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

## Owner-accepted proposed decision criteria — not evaluated

The owner accepted the four proposed criteria and numerical thresholds from #46
in the [#102 follow-up](https://github.com/abdulgazieva1310-netizen/project-intern/issues/102),
along with the documented research limitations. This records evaluation
criteria; it is not evidence that a threshold has been met and does not decide
to pivot or change scope. The evaluation date, decision owner and operational
details remain unset. Use a fresh consented sample and record exclusions and
denominators; the existing interviews were not collected under this protocol.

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

- The owner accepted the proposed criteria and numerical thresholds. Evaluation
  dates, a decision owner, operational details and any resulting scope decision
  remain unresolved; acceptance is not a pivot decision.
- No attributable independent DirectRoles customer complaint or user interview
  was identified. On December 17, Bing searches for `"DirectRoles reviews" OR
  "DirectRoles complaints"`, `site:reddit.com "DirectRoles" review OR complaint`,
  `site:trustpilot.com/review/directroles.net`, and `"DirectRoles" independent
  customer review` returned no relevant independent complaint or review source.
  Reddit's direct search returned a bot-check page and the DirectRoles Trustpilot
  page could not be retrieved, so this search was limited and does not show that
  complaints do not exist. The [December 8 investigation](https://stringers.io/en/news/revenue-directroles.html)
  also says it found no off-site user reviews and describes homepage testimonials
  as fixed site copy; that is a journalist's report, not customer evidence.
  The candidate interview log records a consented general candidate cohort, not
  DirectRoles customer interviews. Do not treat it or the investigation as
  competitor-specific complaints or evidence of prevalence; further interviews
  require consent and anonymization.
- Confirm current Kazakhstan prices and actual signup and application flows
  before a purchasing or implementation decision. Interview agreement is not
  payment or an employer commitment.
