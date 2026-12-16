# Agent FinOps

Generated from `3 orchestrator/runs/*.json` record(s) at 2026-12-16 13:02 UTC.

## Totals

| Metric | Value |
| --- | ---: |
| Runs | 3 |
| Input tokens | 0 |
| Output tokens | 0 |
| Total tokens | 0 |
| QA retries | 0 |
| Failed runs | 3 |
| Failed node attempts | 3 |
| Recorded spend | $0.000000 |
| Average cost per run | $0.000000 |
| Merged features with linked run records | 0 |
| Average cost per merged feature | N/A (no confirmed merged features) |

## Runs

| Run | Issue | Status | Input tokens | Output tokens | Retries | Failed nodes | Cost | PR merge state |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 150-20261216T130052Z-9b2eaf47 — Phone request: Add a feature: show application deadline countdown on vacancy cards | [#150](https://github.com/abdulgazieva1310-netizen/project-intern/issues/150) | escalated | 0 | 0 | 0 | 1 | $0.000000 | unknown / no PR |
| 152-20261216T130221Z-b11e7863 — Phone request: login | [#152](https://github.com/abdulgazieva1310-netizen/project-intern/issues/152) | escalated | 0 | 0 | 0 | 1 | $0.000000 | unknown / no PR |
| 53-20261214T173334Z-21613a6f — Build the multi-agent orchestrator (state graph) | [#53](https://github.com/abdulgazieva1310-netizen/project-intern/issues/53) | escalated | 0 | 0 | 0 | 1 | $0.000000 | unknown / no PR |

## Definitions and limits

- Costs and token counts are the values persisted by the orchestrator. They exclude spend not returned in a run record.
- Average cost per run is recorded orchestrator spend divided by all run records, including failed runs.
- Average cost per merged feature is spend from records linked to confirmed merged PRs divided by the number of distinct confirmed merged PRs. It is `N/A` when no merged feature is linked.
- PR merge state comes from `gh pr view`. If GitHub cannot be queried or a record has no valid PR URL, its merge state is unknown and it is excluded from the merged-feature denominator. Unknown linked PRs: 0.
- Failed runs are records with a failed/escalated run status; failed node attempts are node logs marked `fail` or `failed`. A run can contain more than one failed node attempt.
