# Agent FinOps

Generated from `8 orchestrator/runs/*.json` record(s) at 2026-12-16 17:21 UTC.

## Totals

| Metric | Value |
| --- | ---: |
| Runs | 8 |
| Input tokens | 658,350 |
| Output tokens | 10,388 |
| Total tokens | 668,738 |
| QA retries | 0 |
| Failed runs | 8 |
| Failed node attempts | 8 |
| Estimated API-equivalent total | $0.516960 |
| Measured API cost total | $0.000000 |
| Actual subscription charges reported | Not reported |
| Average recorded amount per run (mixed basis) | $0.064620 |
| Merged features with linked run records | 0 |
| Average cost per merged feature | N/A (no confirmed merged features) |

## Runs

| Run | Issue | Status | Input tokens | Output tokens | Retries | Failed nodes | Cost | Basis | PR merge state |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| 150-20261216T130052Z-9b2eaf47 — Phone request: Add a feature: show application deadline countdown on vacancy cards | [#150](https://github.com/abdulgazieva1310-netizen/project-intern/issues/150) | escalated | 0 | 0 | 0 | 1 | $0.000000 | actual | unknown / no PR |
| 152-20261216T130221Z-b11e7863 — Phone request: login | [#152](https://github.com/abdulgazieva1310-netizen/project-intern/issues/152) | escalated | 0 | 0 | 0 | 1 | $0.000000 | actual | unknown / no PR |
| 164-20261216T172048Z-60ef7b6f — [title omitted from persisted trace] | [#164](https://github.com/abdulgazieva1310-netizen/project-intern/issues/164) | escalated | 36,413 | 585 | 0 | 1 | $0.028972 | estimated_api_equivalent | unknown / no PR |
| 53-20261214T173334Z-21613a6f — Build the multi-agent orchestrator (state graph) | [#53](https://github.com/abdulgazieva1310-netizen/project-intern/issues/53) | escalated | 0 | 0 | 0 | 1 | $0.000000 | actual | unknown / no PR |
| 53-20261216T162410Z-f445238d — [title omitted from persisted trace] | [#53](https://github.com/abdulgazieva1310-netizen/project-intern/issues/53) | escalated | 151,848 | 2,121 | 0 | 1 | $0.107452 | estimated_api_equivalent | unknown / no PR |
| 53-20261216T162546Z-eb01edaf — [title omitted from persisted trace] | [#53](https://github.com/abdulgazieva1310-netizen/project-intern/issues/53) | escalated | 148,509 | 2,596 | 0 | 1 | $0.122719 | estimated_api_equivalent | unknown / no PR |
| 53-20261216T162848Z-72b0d24b — [title omitted from persisted trace] | [#53](https://github.com/abdulgazieva1310-netizen/project-intern/issues/53) | escalated | 172,003 | 2,722 | 0 | 1 | $0.135504 | estimated_api_equivalent | unknown / no PR |
| 53-20261216T163203Z-1f710fa2 — [title omitted from persisted trace] | [#53](https://github.com/abdulgazieva1310-netizen/project-intern/issues/53) | escalated | 149,577 | 2,364 | 0 | 1 | $0.122314 | estimated_api_equivalent | unknown / no PR |

## Definitions and limits

- `estimated_api_equivalent` is a token-rate estimate, not a subscription charge. `actual` is the provider cost returned by the backend. Subscription charges are listed only when a backend reports them; Codex CLI does not report per-run subscription charges.
- Average recorded amount per run combines measured costs and estimates and should not be treated as a like-for-like price comparison.
- Average cost per merged feature is spend from records linked to confirmed merged PRs divided by the number of distinct confirmed merged PRs. It is `N/A` when no merged feature is linked.
- PR merge state comes from `gh pr view`. If GitHub cannot be queried or a record has no valid PR URL, its merge state is unknown and it is excluded from the merged-feature denominator. Unknown linked PRs: 0.
- Failed runs are records with a failed/escalated run status; failed node attempts are node logs marked `fail` or `failed`. A run can contain more than one failed node attempt.
