# Issue orchestrator

`orchestrator/` runs an open GitHub issue through product planning, engineering review, implementation, QA, development deployment, and a human release gate. It writes `orchestrator/runs/<run-id>.json` after every node and commits a redacted run trace into the generated PR.

## State graph

```mermaid
stateDiagram-v2
    [*] --> Intake
    Intake --> PM: accepted
    Intake --> AwaitingClarification: question for requester
    Intake --> Rejected: unsafe or out of scope
    PM --> EngReview: plan
    EngReview --> Dev: approved
    EngReview --> Escalate: blocked
    Dev --> QA: implementation ready
    QA --> Dev: fail and retries remain
    QA --> Escalate: retry budget exhausted
    QA --> QASecurity: pass
    QASecurity --> Dev: confirmed finding with failing regression test
    QASecurity --> Escalate: retry budget exhausted or review blocked
    QASecurity --> Escalate: scanner or review error
    QASecurity --> DeployDev: pass
    DeployDev --> HumanGate: deployed or blocked
    HumanGate --> AwaitingHuman: PR created; no production action
    AwaitingHuman --> Prod: operator resumes after PR merge
    Prod --> Complete: configured deploy command succeeds
    Intake --> Escalate: error or budget breach
    PM --> Escalate: error or budget breach
    Dev --> Escalate: error or budget breach
    QA --> Escalate: error or budget breach
```

The transition table is in `orchestrator/graph.py`. QA and security QA share a retry budget capped at three Dev retries. Every orchestrator-generated PR passes through the security QA node after the normal test/review QA and before development deployment and PR creation. The node runs the role-access-reviewer permission scanner and asks a security reviewer to inspect the changed code and adjacent access-control paths. On a confirmed finding, it requires a new or changed Django regression test and verifies the test suite reports a failing assertion before Dev is allowed to fix it. A missing scanner, incomplete review, untested finding, or review error escalates the run without publishing a PR. Each agent stage runs `claude -p --output-format json` in the run's isolated `git worktree` on `agent/<issue>`. Claude receives file tools only; git, GitHub, test, and deployment commands remain under the orchestrator's control.

## Run

From an issue branch containing the orchestrator code:

```sh
uv run python -m orchestrator run 53 --base-ref HEAD --max-qa-retries 3 --max-tokens 100000 --max-usd 5
```

To create a labeled issue and run it:

```sh
uv run python -m orchestrator create-and-run \
  --title "Short task title" --body "Acceptance criteria" --label ai-agent
```

The run requires an open issue. It creates `agent/<issue>`, never pushes to `main`, and creates a PR whose body contains `Closes #N`. The run stops at `awaiting_human`; the PR must be reviewed and merged before production can be considered.

## Budgets and release safety

- Defaults: at most 3 combined QA/security retries, 100,000 cumulative input-plus-output tokens, and USD 5.00 per run. Each Claude invocation also receives its remaining USD allowance through `--max-budget-usd`.
- The run escalates when the token or cost budget is exceeded, or when Claude Code does not return a cost metric. Token totals are checked after each response; Claude Code has no token-limit flag, so a single response can cross the token cap before the orchestrator stops subsequent calls.
- `ORCHESTRATOR_DEV_DEPLOY_COMMAND` is optional. If unset, the dev-deploy stage is recorded as blocked and no deployment is attempted; the PR can still be created for human review.
- Production requires a merged PR, a named operator, and `ORCHESTRATOR_PROD_DEPLOY_COMMAND`, followed by an explicit `resume-prod` command. No production action happens during `run`.
- Issue text is treated as untrusted prompt input. Raw model output, credentials, prompts, and test logs are not persisted in run traces. Traces store bounded summaries, timestamps, status, token counts, and cost.

## Red-team review

The security reviewer follows `.claude/skills/role-access-reviewer/SKILL.md`; its permission scanner runs in the isolated worktree before each security review. Scanner output is only a lead. The reviewer must inspect changed endpoints and neighboring object scoping, and must leave a confirmed finding as a failing regression test for Dev. The review uses no live production requests or credentials. See [the recorded baseline](red-team.md) for the initial scan result and its limits.

## Run records

Each JSON record includes issue number and URL, issue-body hash, branch, PR URL, budget totals, retry count, deployment status, and per-node start/end timestamps, pass/fail status, token counts, and cost. Trace files are committed to the PR so reviewers can inspect the actual run. Keep any local, unreviewed traces out of commits; do not add secrets or raw candidate data to a trace.
