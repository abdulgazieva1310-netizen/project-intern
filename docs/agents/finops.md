# Agent FinOps

Generated from `7 orchestrator/runs/*.json` record(s) at 2026-12-17 10:44 UTC.

## Totals

| Metric | Value |
| --- | ---: |
| Runs | 7 |
| Input tokens | 1,251,231 |
| Output tokens | 12,735 |
| Total tokens | 1,263,966 |
| QA retries | 0 |
| Failed runs | 4 |
| Failed node attempts | 5 |
| Estimated API-equivalent total | $0.814022 |
| Measured API cost total | $0.000000 |
| Actual subscription charges reported | Not reported |
| Average recorded amount per run (mixed basis) | $0.116289 |
| Merged features with linked run records | 2 |
| Average cost per merged feature | $0.168791 |

## Runs

| Run | Issue | Status | Input tokens | Output tokens | Retries | Failed nodes | Cost | Basis | PR merge state |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| 176-20261216T190147Z-a110e8f3 — [title omitted from persisted trace] | [#176](https://github.com/abdulgazieva1310-netizen/project-intern/issues/176) | awaiting_human | 285,601 | 1,789 | 0 | 0 | $0.162798 | estimated_api_equivalent | merged |
| 192-20261217T073532Z-d5f7c94e — [title omitted from persisted trace] | [#192](https://github.com/abdulgazieva1310-netizen/project-intern/issues/192) | awaiting_human | 283,980 | 2,318 | 0 | 0 | $0.174784 | estimated_api_equivalent | merged |
| 214-20261217T103349Z-8f14ba17 — [title omitted from persisted trace] | [#214](https://github.com/abdulgazieva1310-netizen/project-intern/issues/214) | awaiting_human | 231,716 | 1,547 | 0 | 1 | $0.123956 | estimated_api_equivalent | not merged |
| 53-20261214T173334Z-21613a6f — Build the multi-agent orchestrator (state graph) | [#53](https://github.com/abdulgazieva1310-netizen/project-intern/issues/53) | escalated | 0 | 0 | 0 | 1 | $0.000000 | actual | unknown / no PR |
| 53-20261216T162410Z-f445238d — [title omitted from persisted trace] | [#53](https://github.com/abdulgazieva1310-netizen/project-intern/issues/53) | escalated | 151,848 | 2,121 | 0 | 1 | $0.107452 | estimated_api_equivalent | unknown / no PR |
| 53-20261216T162546Z-eb01edaf — [title omitted from persisted trace] | [#53](https://github.com/abdulgazieva1310-netizen/project-intern/issues/53) | escalated | 148,509 | 2,596 | 0 | 1 | $0.122719 | estimated_api_equivalent | unknown / no PR |
| 53-20261216T163203Z-1f710fa2 — [title omitted from persisted trace] | [#53](https://github.com/abdulgazieva1310-netizen/project-intern/issues/53) | escalated | 149,577 | 2,364 | 0 | 1 | $0.122314 | estimated_api_equivalent | unknown / no PR |

## Definitions and limits

- `estimated_api_equivalent` is a token-rate estimate, not a subscription charge. `actual` is the provider cost returned by the backend. Subscription charges are listed only when a backend reports them; Codex CLI does not report per-run subscription charges.
- Average recorded amount per run combines measured costs and estimates and should not be treated as a like-for-like price comparison.
- Average cost per merged feature is spend from records linked to confirmed merged PRs divided by the number of distinct confirmed merged PRs. It is `N/A` when no merged feature is linked.
- PR merge state comes from `gh pr view`. If GitHub cannot be queried or a record has no valid PR URL, its merge state is unknown and it is excluded from the merged-feature denominator. Unknown linked PRs: 0.
- Failed runs are records with a failed/escalated run status; failed node attempts are node logs marked `fail` or `failed`. A run can contain more than one failed node attempt.
