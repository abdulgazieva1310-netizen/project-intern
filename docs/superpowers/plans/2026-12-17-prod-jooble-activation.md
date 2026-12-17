# PROD Jooble Activation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task after plan approval.

**Goal:** Activate the Jooble Kazakhstan discovery pilot only in PROD with issue #226 evidence, secure secret handling, Redis fail-closed behavior, rollback documentation, and green targeted validation.

**Architecture:** Keep the runtime unchanged. Set the existing Helm config flag to `"1"` only in `values-prod.yaml`; preserve `JOOBLE_API_KEY` and `REDIS_CACHE_URL` as namespace Secret references, update Helm assertions and static regressions, and document approved promotion and rollback in the ATS checklist and runbook.

**Tech Stack:** Django, Helm, Kubernetes, GitHub Actions, pytest/Django test runner, shell/JQ.

**Spec:** `docs/specs/ATS.md` and issue `#226`

## Global Constraints

- No deployment, Terraform apply, credential creation, or live cluster mutation.
- Keep Jooble discovery-only: no database vacancy writes, AI content, CV/application submission, or employer delivery claims.
- Keep `JOOBLE_API_KEY` and `REDIS_CACHE_URL` only in Kubernetes Secrets; never put them in values or rendered manifests.
- Keep the 90-attempt UTC daily limit, Redis-backed shared budget/pause behavior, 15-minute 403 pause, and 24-hour 429 pause unchanged.
- Keep DEV and PROD namespace/Secret/ConfigMap state isolated.
- Production activation requires PR approval and green CI before deployment.
- No dependency or dependency-manifest changes.

## Review Focus

- Redis unavailable in PROD must keep Jooble unavailable/fail closed; task-owned test: `domain/test_jooble.py::JoobleSearchTests::test_production_without_redis_and_cache_failure_fail_closed`.
- A malformed or missing PROD Secret/key must not enable Jooble; task-owned test: static Secret assertions plus rendered Helm checks.
- A PROD rollback must disable discovery without affecting core vacancy search/apply; task-owned test: existing Jooble disabled test plus rollback documentation.
- DEV and PROD values must never be conflated; task-owned test: update static assertion to require DEV `"1"` and PROD `"1"` only after explicit activation approval.
- 401/403/429 provider pauses and no credential leakage must remain unchanged; task-owned tests in `domain/test_jooble.py`.

---

### Task 1: Activate and assert PROD Helm configuration

**Files:**
- Modify: `infra/helm/internradar/values-prod.yaml`
- Modify: `.github/workflows/helm.yml`
- Modify: `config/test_helm_jooble.py`
- Test: `config.test_helm_jooble`
- Test: `domain.test_jooble`

**Interfaces:**
- Consumes: existing Helm `config.JOOBLE_SEARCH_ENABLED` ConfigMap rendering and existing `internradar-secrets` Secret reference.
- Produces: PROD rendered ConfigMap contains exactly `JOOBLE_SEARCH_ENABLED: "1"`; DEV remains `"1"`; no key or Redis URL appears in Helm output.

- [ ] **Step 1: Update the static regression test first so it requires PROD `"1"` and DEV `"1"`**

Change `_test_prod_keeps...` in `config/test_helm_jooble.py` to assert both DEV and PROD enablement. Rename it to `test_prod_and_dev_enable_jooble_after_signoff`.

- [ ] **Step 2: Run the targeted test and verify it fails before implementation**

Run: `uv run python manage.py test config.test_helm_jooble`
Expected: FAIL because PROD currently contains `"0"`.

- [ ] **Step 3: Flip the PROD Helm flag under `config` only**

In `infra/helm/internradar/values-prod.yaml`, replace `JOOBLE_SEARCH_ENABLED: "0"` with `JOOBLE_SEARCH_ENABLED: "1"` and update the adjacent comment to record issue #226 sign-off.

- [ ] **Step 4: Update the Helm CI assertion for explicit PROD activation**

In `.github/workflows/helm.yml`, replace the PROD `"0"` assertion with `JOOBLE_SEARCH_ENABLED: "1"`.

- [ ] **Step 5: Run targeted static, Jooble behavior, and Helm validation**

Run: `uv run python manage.py test config.test_helm_jooble domain.test_jooble`
Expected: pass with no Jooble runtime behavior regressions.

Run: Helm lint DEV and PROD and render assertions:
- DEV: exactly `JOOBLE_SEARCH_ENABLED: "1"`
- PROD: exactly `JOOBLE_SEARCH_ENABLED: "1"`
- neither render contains `JOOBLE_API_KEY` or `REDIS_CACHE_URL`

- [ ] **Step 6: Commit the activation/configuration task**

Commit only issue-linked configuration and tests with a message referencing `#226`.

### Task 2: Record sign-off and deployment/rollback procedure

**Files:**
- Modify: `docs/specs/ATS.md`
- Modify: `docs/infra/RUNBOOKS.md`
- GitHub issue: `#226`

**Interfaces:**
- Consumes: approved DEV evidence and Full-Stack Lead sign-off supplied for this task.
- Produces: issue #226 contains the evidence/sign-off and ATS/runbook contain exact promotion and rollback procedures.

- [ ] **Step 1: Update ATS release posture and deployment instructions**

In `docs/specs/ATS.md`, replace the “keep production off” release posture with a 2026-12-17 sign-off/evidence section:
- Manual DEV verification: vacancy rendering, source attribution, and external vacancy navigation.
- Full-Stack Lead authorization for production activation preparation.
- `JOOBLE_API_KEY` and `REDIS_CACHE_URL` remain namespace Secrets.
- Redis fail-closed, 90/UTC-day quota, and 401/403/429 pause behavior remain.
- Discovery-only restrictions and DEV/PROD data isolation remain.
- Deployment is not authorized until PR approval and green CI.

Update production promotion instructions to use the PROD namespace and release only, and retain a feature-flag rollback command plus API/worker restart instructions if a secret changes.

- [ ] **Step 2: Add a focused Jooble incident section to the Redis/runbook coverage**

In `docs/infra/RUNBOOKS.md`, add a Jooble-specific rollback and Redis failure section that verifies `kubectl -n prod get secret internradar-secrets`, checks Redis connectivity/presence without printing secret values, verifies `JOOBLE_SEARCH_ENABLED=1`, and disables with `helm upgrade --install internradar-prod ... --set config.JOOBLE_SEARCH_ENABLED=0 --atomic --wait --timeout 15m`.

- [ ] **Step 3: Verify documentation and issue linkage**

Run: `rg -n "JOOBLE_SEARCH_ENABLED|JOOBLE_API_KEY|REDIS_CACHE_URL|#226" docs/specs/ATS.md docs/infra/RUNBOOKS.md`
Expected: issue/evidence and secure rollback procedure are present; no credential value is present.

Add a comment to issue #226 that records the DEV evidence, authorization, and PR commit once implementation is complete.

- [ ] **Step 4: Commit documentation and close-scope evidence**

Commit only the ATS/runbook documentation with `#226` in the commit message.

### Task 3: Final branch verification

**Files:**
- Review all files changed by Tasks 1-2.

- [ ] **Step 1: Run targeted tests and Helm validation**

Run: `uv run python manage.py test config.test_helm_jooble domain.test_jooble`

Run: Helm lint and DEV/PROD render assertions.

Expected: all targeted tests pass; DEV/PROD both render `"1"`; no secret values appear in rendered output.

- [ ] **Step 2: Verify no scope creep or credential exposure**

Check `git diff --stat`, `git diff --check`, and `git diff`; confirm only issue, PROD flag, Helm assertion, tests, and documentation changed.

- [ ] **Step 3: Open the PR**

Create a PR against `main` with title containing issue #226 and body `Closes #226`. Do not deploy, apply Terraform, or expose credentials.

- [ ] **Step 4: Report PR and CI state**

Do not merge or deploy. Report PR URL, commit SHAs, test results, Helm results, and current CI status.
