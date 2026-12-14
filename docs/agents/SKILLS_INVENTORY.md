# Open-source agent skills

Ten reusable engineering skills are installed under `.claude/skills/`. They come from the same reviewed upstream repository revision; each installed directory includes its original `LICENSE`, a `SOURCE.md` pinning that revision, the complete skill directory, and its `SKILL.md`.

| Name | Source URL | Purpose | Evidence of use on issue #51 |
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

## Source and license

All ten entries are pinned to upstream commit [`522986dabe61efd8bee711a6ffe30df679cf6195`](https://github.com/obra/superpowers/commit/522986dabe61efd8bee711a6ffe30df679cf6195) from [obra/superpowers](https://github.com/obra/superpowers). The repository's original MIT license is copied into every skill directory as `LICENSE`. Each `SOURCE.md` links to the corresponding `SKILL.md` at the pinned commit.

## Structural verification

Verified against the installed files and this inventory:

- 10 skill directories are present, matching the 10 inventory rows.
- Every directory contains `SKILL.md`, the upstream `LICENSE`, and a `SOURCE.md` with the pinned revision and skill path.
- All 10 inventory evidence links point to an existing section anchor in [`skills-use.md`](evidence/issue-51/skills-use.md).
- The pinned commit page, MIT license, and all 10 pinned `SKILL.md` source URLs resolve on GitHub.
