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

The transition table is in `orchestrator/graph.py`. QA retries are capped at three (the initial QA attempt plus up to three Dev retries). Agent execution is selected with `ORCHESTRATOR_BACKEND=claude` (default) or `ORCHESTRATOR_BACKEND=codex`. Claude uses `claude -p --output-format json`; Codex uses `codex exec --json --ephemeral` in the isolated `git worktree` on `agent/<issue>`. Codex runs read-only for planning/review/QA and workspace-write only for Dev; `sandbox_workspace_write.network_access=false` is forced. The Codex child process receives only platform/path variables needed to run the local CLI, not application or GitHub credential environment variables. The orchestrator keeps GitHub, git push, tests, and deployments outside the model session.

Codex's JSONL stream is normalized into the final assistant message, token totals from `turn.completed.usage`, and a redacted event trace containing event/item types and statuses. Raw event text, thread IDs, prompts, credentials, and agent summaries/errors are not recorded in persisted traces. The only summary exception is an engineering review `BLOCK`: its trace keeps up to three concise findings (500 characters maximum) after credential, personal-data, URL, and local-path redaction. Codex reports subscription token usage, not a per-run subscription charge. Its `cost_usd` is therefore an **estimated API-equivalent** using the configured per-million token rates below; `actual_charge_usd` remains `null`. This estimate is a budget proxy and does not represent or predict subscription charges.

QA and security QA share a retry budget capped at three Dev retries. Every orchestrator-generated PR passes through security QA after normal QA and before development deployment and PR creation. The node runs the role-access-reviewer permission scanner and asks a security reviewer to inspect changed code and adjacent access-control paths. A confirmed finding requires a new or changed Django regression test and a failing assertion before Dev fixes it. A missing scanner, incomplete review, untested finding, or review error escalates without publishing a PR. Both Claude and Codex run inside the isolated worktree; git push, GitHub, tests, and deployment commands remain under orchestrator control.

## Run

From an issue branch containing the orchestrator code (PowerShell on Windows):

```powershell
uv sync
codex login
gh auth status
$env:ORCHESTRATOR_BACKEND = "codex"
uv run python -m orchestrator run 53 --base-ref HEAD --max-qa-retries 3 --max-tokens 100000 --max-node-tokens 150000 --max-usd 5
```

Install Codex CLI and GitHub CLI first, then authenticate them locally with `codex login` and `gh auth login`. Authentication remains in each tool's local credential store; never copy credentials into issue text, prompts, repository files, traces, or environment dumps. `ORCHESTRATOR_CODEX_MODEL` optionally selects a model supported by the installed Codex CLI. To create a labeled issue and run it:

```powershell
$env:ORCHESTRATOR_BACKEND = "codex"
uv run python -m orchestrator create-and-run `
  --title "Short task title" --body "Acceptance criteria" --label ai-agent
```

The run requires an open issue. It creates `agent/<issue>`, never pushes to `main`, and creates a PR whose body contains `Closes #N`. The run stops at `awaiting_human`; the PR must be reviewed and merged before production can be considered.

## Preserved Dev BLOCK worktrees

When Dev returns `DECISION: BLOCK` and no PR exists, the orchestrator keeps the local worktree and `agent/<issue>` branch for seven days. It records the local path, branch, preservation time, expiry, and status in the run trace. These artifacts stay on the machine running the orchestrator and are never pushed. Other no-PR outcomes retain the existing cleanup behavior.

Run the explicit cleanup command to remove expired retained worktrees and their local branches:

```powershell
uv run python -m orchestrator cleanup-blocked --dry-run
uv run python -m orchestrator cleanup-blocked
```

To clean one retained run immediately, pass its full run ID with `--run-id`; this still removes only the local worktree and local branch. Cleanup validates the trace path and expected `agent/<issue>` branch before acting. It never deletes remote branches. The trace is marked `cleaned` and retains the path and timestamps for audit.

## Budgets and release safety

- Defaults: at most 3 combined QA/security retries, 100,000 cumulative input-plus-output tokens per run, 150,000 input-plus-output tokens per node invocation, and USD 5.00 per run. Both token thresholds are checked after a node finishes; exceeding the per-node threshold fails that node, but does not interrupt an active Codex turn. Claude receives its remaining USD allowance with `--max-budget-usd`. Codex is checked against the same USD limit using an API-equivalent estimate.
- Codex estimate rates default to USD 1.75 per million uncached input tokens, USD 0.175 per million cached input tokens, and USD 14 per million output tokens (the published GPT-5.3-Codex API rates). Override with `ORCHESTRATOR_CODEX_INPUT_USD_PER_MILLION`, `ORCHESTRATOR_CODEX_CACHED_INPUT_USD_PER_MILLION`, and `ORCHESTRATOR_CODEX_OUTPUT_USD_PER_MILLION` when the selected model/rates differ. Verify current rates before relying on the estimate. These values do not measure subscription charges.
- The run escalates when measured usage exceeds a token threshold or the USD budget, or when cost cannot be measured. Codex `exec` exposes no hard per-invocation token limit in the CLI used by this workflow, so usage is checked only after the node finishes and one turn can exceed both thresholds. The 150,000 per-node default accommodates the 117,919 Dev tokens recorded in run #184 and the 110,622 recorded for #167. For a one-off recovery of #167, the operator can set `--max-tokens 200000`; later QA stages can still exceed the total. Keep the USD budget at its normal limit unless there is a separate reason to change it.
- Run `167-20261216T175720Z-3b358e35` recorded 109,900 Dev input tokens, 722 Dev output tokens, and 147,649 input tokens total across the run. Its event trace lists 6 tool calls, 5 command executions and 1 file change, but omits paths and command contents, so it cannot identify which reads drove the usage. The recorded USD `0.070794` (about `$0.071`) is `estimated_api_equivalent`; `actual_subscription_charge_usd` is `null`. This is not an actual subscription charge.
- After QA, the orchestrator dispatches `.github/workflows/terraform.yml` with `action=deploy-dev`, `ref=main`, and the trusted commit SHA resolved from `base_ref`. It waits for the uniquely correlated workflow run to complete successfully before setting `dev_url` to `https://dev.internradar.kz`. That workflow only upgrades the `internradar-dev` Helm release in namespace `dev`; it does not run Terraform apply or the dev+prod bootstrap loop. The bot's GitHub token therefore needs Actions dispatch/read permission. A failed or unobservable action run leaves the preview URL unset and is reported as a failed dev deployment.
- The final run trace carries a bounded, sanitized `qa_test_summary` field with the Django test count/result and QA reviewer verdict. Raw test output and other agent summaries remain redacted.
- Production requires a merged PR, a named operator, and `ORCHESTRATOR_PROD_DEPLOY_COMMAND`, followed by an explicit `resume-prod` command. No production action happens during `run`.
- Issue text is treated as untrusted prompt input. Raw model output, credentials, prompts, and test logs are not persisted in run traces. Traces store placeholders for issue/model text alongside timestamps, status, token counts, cost basis, and redacted event types.

## Red-team review

The security reviewer follows `.claude/skills/role-access-reviewer/SKILL.md`; its permission scanner runs in the isolated worktree before each security review. Scanner output is only a lead. The reviewer must inspect changed endpoints and neighboring object scoping, and must leave a confirmed finding as a failing regression test for Dev. The review uses no live production requests or credentials. See [the recorded baseline](red-team.md) for the initial scan result and its limits.

## Run records

The complete PM plan is redacted and passed to `eng_review` in memory with its checklist formatting intact; this handoff has no character cap. The PM plan remains omitted from persisted traces. Each JSON record includes issue number and URL, issue-body hash, branch, PR URL, budget totals, retry count, deployment status, and per-node start/end timestamps, pass/fail status, token counts, cost basis, estimated or actual cost, and redacted execution event types. Retained Dev BLOCK traces also record the local worktree path and expiry so the partial changes can be inspected. Summaries and raw exception messages are retained only in memory for the current workflow and replaced with placeholders in persisted traces, except that `eng_review BLOCK` logs keep up to three concise, sanitized findings (maximum 500 characters) so operators can diagnose a blocked plan. The reviewer is instructed not to copy issue text or include sensitive values; persistence redacts common credential, email, phone, URL, and local-path forms. Decision-required node logs retain only the recognized decision enum (`PASS`, `BLOCK`, `FAIL`, or `REVISE`) and a fixed failure category such as `eng_review BLOCK`, `eng_review parse error`, `eng_review timeout`, or `eng_review backend error`. Trace files are committed to the PR so reviewers can inspect the actual run. Keep any local, unreviewed traces out of commits; do not add secrets or raw candidate data to a trace.

Issue #53's three reviewed Codex attempts are retained as sanitized examples: [token-budget escalation](../../orchestrator/runs/53-20261216T162410Z-f445238d.json), [initial engineering review escalation](../../orchestrator/runs/53-20261216T162546Z-eb01edaf.json), and [engineering review after sandbox and trace safeguards](../../orchestrator/runs/53-20261216T163203Z-1f710fa2.json). All stopped before Dev; they are evidence of real backend execution and gate behavior, not a successful end-to-end PR run.
