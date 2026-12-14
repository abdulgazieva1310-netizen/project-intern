# Issue #51 Implementation Plan

**Goal:** Install a pinned set of reusable open-source skills and document their use on this repository task.

**Architecture:** Copy complete skill directories from one reviewed upstream commit, add the upstream license and revision link to each, and keep the inventory separate from the per-skill evidence report.

**Spec:** GitHub issue #51 and the PM-groomed criteria for #51.

## Constraints

- Install at least 10 skills under `.claude/skills/`.
- Preserve original `SKILL.md` and `LICENSE`; identify the exact upstream commit.
- Add name, source URL, purpose, and a direct application-evidence link for each skill.
- Add no project dependencies and do not change `AGENTS.md`.

## Steps

- [x] Review the issue criteria and select reusable workflows applicable to issue grooming, implementation, and review.
- [x] Pin upstream `obra/superpowers` at `522986dabe61efd8bee711a6ffe30df679cf6195` and copy 10 complete skill directories with license and source metadata.
- [x] Add the inventory and evidence report with per-skill anchors.
- [x] Verify directory count, required files, metadata, and evidence links.
