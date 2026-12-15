# Red-team QA report

## Baseline review

- Date: 2026-12-15
- Scope: direct DRF API routes in `config/urls.py`, the role-access-reviewer scanner result, and existing focused API tests searched for cross-user and cross-company denial cases.
- Skill: `.claude/skills/role-access-reviewer/SKILL.md`
- Scanner: `python3 .claude/skills/role-access-reviewer/scripts/scan_drf_permissions.py`
- Result: `findings=0`; the helper found no directly routed DRF view without a recognizable view-level permission declaration.
- Existing test examples include cross-user CV/document rejection in `domain/test_application_api.py`, active employer membership checks in `domain/test_profile_api.py` and `domain/test_vacancy_api.py`, and admin-route role checks in `domain/test_admin_dashboard_api.py`.
- Confirmed vulnerabilities: none in this limited baseline review.

## Limits

The scanner only checks for recognizable permission declarations on direct routes. It does not verify permission correctness, object-level scoping, inherited/global policies, included URLconfs, rate limits, XSS/SQL injection, or exploitability. The test search was a coverage lead, not a complete route-by-route audit; no live requests or penetration tests were run. The result is not a general security certification.

For every orchestrator-generated PR, the `qa_security` node runs this scanner in the isolated worktree, then reviews changed code and adjacent authorization paths. A confirmed issue must be recorded as a failing Django regression test before the run returns to Dev. See `docs/agents/orchestrator.md` for its fail-closed and retry behavior.
