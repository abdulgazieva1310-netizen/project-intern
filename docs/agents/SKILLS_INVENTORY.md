# Open-source agent skills

Ten reusable engineering skills from a reviewed upstream repository revision and three original InternRadar skills are installed under `.claude/skills/`. Each upstream skill includes its original `LICENSE`, a `SOURCE.md` pinning that revision, the complete skill directory, and its `SKILL.md`.

| Name | Source URL | Purpose | Evidence |
|---|---|---|---|
| `brainstorming` | [obra/superpowers `brainstorming` at `522986d`](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/brainstorming/SKILL.md) | Clarify goals and constraints before choosing an implementation approach. | [Grooming the evidence requirement into checkable criteria](evidence/issue-51/skills-use.md#brainstorming) |
| `writing-plans` | [obra/superpowers `writing-plans` at `522986d`](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/writing-plans/SKILL.md) | Turn a multi-step task into an actionable file-level plan. | [Issue #51 plan and its remaining steps](evidence/issue-51/skills-use.md#writing-plans) |
| `executing-plans` | [obra/superpowers `executing-plans` at `522986d`](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/executing-plans/SKILL.md) | Track implementation against a plan and its completion contract. | [Plan ledger used to track the skill install and documentation](evidence/issue-51/skills-use.md#executing-plans) |
| `dispatching-parallel-agents` | [obra/superpowers `dispatching-parallel-agents` at `522986d`](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/dispatching-parallel-agents/SKILL.md) | Decide whether tasks are independent enough to delegate concurrently. | [Applied the independence check to the PM → engineer → QA workflow](evidence/issue-51/skills-use.md#dispatching-parallel-agents) |
| `subagent-driven-development` | [obra/superpowers `subagent-driven-development` at `522986d`](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/subagent-driven-development/SKILL.md) | Delegate scoped implementation work with explicit review handoffs. | [Role handoffs used for issue #51](evidence/issue-51/skills-use.md#subagent-driven-development) |
| `verification-before-completion` | [obra/superpowers `verification-before-completion` at `522986d`](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/verification-before-completion/SKILL.md) | Require fresh evidence for completion claims. | [Directory and metadata checks for this installation](evidence/issue-51/skills-use.md#verification-before-completion) |
| `requesting-code-review` | [obra/superpowers `requesting-code-review` at `522986d`](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/requesting-code-review/SKILL.md) | Request a focused independent review against requirements. | [Focused review request for source, licensing, and evidence](evidence/issue-51/skills-use.md#requesting-code-review) |
| `receiving-code-review` | [obra/superpowers `receiving-code-review` at `522986d`](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/receiving-code-review/SKILL.md) | Evaluate review feedback against repository facts before acting. | [Issue #51 review response record](evidence/issue-51/skills-use.md#receiving-code-review) |
| `writing-skills` | [obra/superpowers `writing-skills` at `522986d`](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/writing-skills/SKILL.md) | Create and maintain reusable skill documents and supporting files. | [Selected reusable workflows and retained their supporting files](evidence/issue-51/skills-use.md#writing-skills) |
| `using-superpowers` | [obra/superpowers `using-superpowers` at `522986d`](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/using-superpowers/SKILL.md) | Select and invoke relevant skills before matching task work. | [Skill triggers applied during grooming, implementation, and verification](evidence/issue-51/skills-use.md#using-superpowers) |
| `role-access-reviewer` | Original InternRadar skill in `.claude/skills/role-access-reviewer/`. | Review DRF role permissions, ownership scoping, and IDOR risks. | [Scanner baseline and PR #86 application record](evidence/issue-52/role-access-reviewer.md) |
| `openapi-drift-auditor` | Original InternRadar skill in `.claude/skills/openapi-drift-auditor/`. | Compare routed API paths with the maintained OpenAPI contract and generated file. | [Route/schema findings and PR #86 application record](evidence/issue-52/openapi-drift-auditor.md) |
| `incident-triage` | Original InternRadar skill in `.claude/skills/incident-triage/`. | Correlate alert, trace/log evidence, dependencies, and recent deploys into a diagnosis. | [Runbook-based tabletop drill and PR #86 application record](evidence/issue-52/incident-triage.md) |

## Source and license

The ten upstream entries are pinned to commit [`522986dabe61efd8bee711a6ffe30df679cf6195`](https://github.com/obra/superpowers/commit/522986dabe61efd8bee711a6ffe30df679cf6195) from [obra/superpowers](https://github.com/obra/superpowers). The repository's original MIT license is copied into each upstream skill directory as `LICENSE`. Each upstream `SOURCE.md` links to the corresponding `SKILL.md` at the pinned commit. The three InternRadar skills are original and have their own use records under `evidence/issue-52/`.

## Structural verification

Verified against the installed files and this inventory:

- 13 skill directories are present, matching the 13 inventory rows (10 upstream and 3 original).
- Each upstream directory contains `SKILL.md`, the upstream `LICENSE`, and a `SOURCE.md` with the pinned revision and skill path. Each original InternRadar directory contains its `SKILL.md` and required helper script(s).
- All 13 inventory evidence links point to an existing issue #51 record or issue #52 evidence file.
- The pinned commit page, MIT license, and all 10 pinned `SKILL.md` source URLs resolve on GitHub.
