# Internship search and competitor pain mining

The [dataset](pain-mining.csv) contains **100 distinct source records**: 15 explicitly describe internship searches (P001–P015), and 85 describe job-platform or competitor experiences more broadly (P016–P100). The broader records answer the competitor-research request, but do **not** fulfill [#48](https://github.com/abdulgazieva1310-netizen/project-intern/issues/48)'s target of 100 complaints about internship search. At least 85 further internship-specific records are needed; the issue remains incomplete.

## Method and limitations

On 2026-12-15, search Reddit and public review pages on Trustpilot, Google Play and Apple's App Store for specific complaints about searching, applying, vacancies or competing job platforms. Include one record per distinct post, comment or review and paraphrase its reported problem. Reddit and Trustpilot permalinks identify individual records where available. App Store and Google Play page links may show several reviews; use the title, reviewer and/or date in `locator` to find the relevant review. Store pages can change which reviews they display. When an individual Reddit or Trustpilot permalink is inaccessible, the parent discussion or review listing may still show the text.

We checked the public source text, not the authors' identities or the truth of their experiences. A report of a scam or stale listing is a claim by the reviewer, not a verified finding about the listing. Record selection was convenience-based and deliberately sought complaints; it excludes generic agreement and positive reviews without a specific issue. Several records come from the same discussions, and some public reviewers have commercial interests. We did not establish whether different accounts belong to different people. The sample is not random, representative, or a basis for estimating prevalence. Most locations are unknown or outside Kazakhstan; Google Play reviews of the hh app do not establish that their authors used hh.kz. These accounts do not establish willingness to pay or demand for InternRadar.

Each record has one primary theme, chosen for its main described problem; a review may mention several. Counts are about **records**, not unique people, and comparisons across samples would be misleading.

## Internship-search accounts: 15

| Primary theme | Records |
|---|---:|
| Few interviews or responses | 9 |
| High application volume or duration | 4 |
| Application effort | 2 |

For broader context only, [Handshake's 2025 internship index](https://joinhandshake.com/network-trends/handshake-internships-index-2025/) reports declining internship postings and rising applications on its own platform. Its population and period differ from this sample and from Kazakhstan.

## Broader competitor accounts: 85

| Primary theme | Records |
|---|---:|
| Filters and search relevance | 35 |
| Listing trust, freshness and clarity | 17 |
| Application effort | 6 |
| Alerts | 6 |
| Interface | 6 |
| Reliability | 6 |
| Few interviews or responses | 5 |
| Account access or privacy | 2 |
| Pricing and promotions | 1 |
| Employer workflow | 1 |

The most common coded competitor concern in this selected sample is search and filtering. Stale or suspect listings are another recurring concern, but a product cannot guarantee that employers will respond or that every external listing is genuine. Sources for the 85 records are Reddit (42), App Store (27), Trustpilot (14), and Google Play (2). The employer-workflow record concerns a reviewer of a competing service, not participation in an InternRadar pilot.

## Remaining work

- Collect at least 85 more distinct, source-checkable internship-search complaints, prioritize Kazakhstan-relevant accounts, and document selection and deduplication. Do not infer nationality from language or platform.
- Test candidate needs and proposed capabilities with eligible participants. Employer participation and LOI gaps are recorded separately in [lois.md](lois.md).
