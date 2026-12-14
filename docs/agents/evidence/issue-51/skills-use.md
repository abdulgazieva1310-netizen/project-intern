# Skill use on InternRadar issue #51

These notes tie each copied workflow to a concrete action on the #51 task and this repository. The install is documentation-only; this report does not claim that application code or tests were changed.

## <a id="brainstorming"></a>brainstorming

Applied the skill's “look before you ask” approach by reading #51, the project process, and the stack docs before choosing skills. The PM grooming pass then made the vague “evidence of use” requirement checkable: each row needs a direct artifact link. The resulting scope and file layout are recorded in the [implementation plan](implementation-plan.md).

## <a id="writing-plans"></a>writing-plans

Used the skill's file-and-task planning format to separate the install, inventory, evidence, and verification work. The plan names the exact output locations and constraints, and its final two steps guide the remaining work: [implementation plan](implementation-plan.md#steps).

## <a id="executing-plans"></a>executing-plans

Used the plan as a task ledger on the feature branch: the source selection and skill copy are checked off, while the inventory, evidence, and structural verification remain explicit. This keeps the work tied to the issue's deliverables instead of treating the copied files as completion by themselves: [implementation plan](implementation-plan.md#steps).

## <a id="dispatching-parallel-agents"></a>dispatching-parallel-agents

Applied the skill's independence check to the repo workflow. PM grooming must precede implementation, and QA must inspect finished implementation, so those tasks have dependent outputs; the work followed the required PM → engineer → QA order instead of parallelizing them. The installed PM and QA instructions are in [`_docs/team/pm.md`](../../../../_docs/team/pm.md) and [`_docs/team/qa-engineer.md`](../../../../_docs/team/qa-engineer.md).

## <a id="subagent-driven-development"></a>subagent-driven-development

The issue used the repository's role handoffs: a PM agent returned groomed acceptance criteria, the engineer agent installed the skills and prepared evidence, and the parent orchestrator owns the QA handoff. This split kept grooming and verification outside the implementation role, as required by [`_docs/process.md`](../../../../_docs/process.md).

## <a id="verification-before-completion"></a>verification-before-completion

Applied the “evidence before claims” gate to the install by checking the exact directory count, every `SKILL.md`/`LICENSE`/`SOURCE.md`, and the pinned source metadata before reporting status. The checked results are recorded in the inventory verification section once those checks are complete.

## <a id="requesting-code-review"></a>requesting-code-review

Requested a focused review from the parent orchestrator for the source selection, license/source metadata, and evidence mapping before the QA handoff. The review checked the source/license layout and found two documentation issues: doubled slashes in two relative `_docs` links and a placeholder verification section. Both were corrected; the inventory now records the checked counts and links.

## <a id="receiving-code-review"></a>receiving-code-review

Checked the review feedback against the report and repository paths. The relative links now resolve from `docs/agents/evidence/issue-51/`, and the structural verification section records the actual 10-directory, 10-file-set, and 10-anchor results. No additional review changes were requested.

## <a id="writing-skills"></a>writing-skills

Applied the skill's distinction between reusable workflows and one-off narratives while selecting candidates: the installed entries are repeatable engineering methods (planning, delegated implementation, verification, and review), rather than descriptions of this single issue. Complete upstream skill directories were copied so their referenced supporting files remain present; each retains the original license and pinned source record.

## <a id="using-superpowers"></a>using-superpowers

Used this skill's trigger-first rule to inspect relevant workflow skills before their matching task steps: brainstorming/planning before implementation, execution during installation, and verification/review before completion. Its own platform reference was also retained in the copied skill so future users can adapt the workflow to Codex.
