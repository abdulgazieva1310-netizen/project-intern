# ATS ingestion and release checklist (#60)

## What has been verified

Greenhouse and Lever parsing, scheduling gates, synchronization, moderation, source links and application rejection have offline tests. The synthetic fixture suite passes (29 tests). The full Django suite passes (242 tests); frontend tests pass (34 tests), and the frontend production build, generated API type check, migration check and OpenAPI check pass.

The JSON files in `domain/testdata/ats/` are synthetic. Tests mock HTTP reads and model responses. They create no production records and establish no live permission. The separate [Kazakhstan employer source inventory](ATS_SOURCE_RESEARCH.md) records public-page research and one-off read-only API checks. Employer delivery remains unverified.

## Live blockers

### Jooble Kazakhstan pilot

The partner API documents on-site display of search responses, a Kazakhstan-specific key, and a 100-request daily quota on the free plan. InternRadar shows only factual vacancy metadata and the returned Jooble link in a separate, on-demand search section. [Kazakhstan partner API](https://kz.jooble.org/api/about) · [REST API and limits](https://help.jooble.org/en/support/solutions/articles/60001448238-rest-api-documentation)

On 2026-12-16, an initial set of three probes returned 20 rows on two queries (one qualifying row each) and HTTP 403 on a third, followed by one isolated backend endpoint call returning HTTP 200 and two eligible QA internship rows. A follow-up bounded verification run on 2026-12-16 executed 12 paced live requests (~1.2 s spacing: 11 direct API probes across Russian and English early-career IT queries in Kazakhstan plus 1 live call to `/api/vacancies/jooble/`):

- **Stability & intermittent HTTP 403**: All 12 paced requests returned HTTP 200 (471–1282 ms latency, within the `2.5 s` per-attempt / `5.0 s` total timeout policy). Every response was served behind Cloudflare (`Server: cloudflare`, `CF-RAY: *-FRA`). This confirms the credential is valid; the earlier single HTTP 403 is consistent with intermittent Cloudflare edge protection / burst throttling rather than an invalid key. InternRadar does not retry HTTP 403 and instead sets a 15-minute shared Redis pause (`jooble:provider-paused`, 900 s; 86400 s on HTTP 429) while returning HTTP 503 only for `/api/vacancies/jooble/` and leaving `/api/vacancies/` unaffected.
- **Unique eligible supply**: Across 11 distinct queries (220 raw first-page rows), only **4 unique eligible Kazakhstan early-career IT vacancies** qualified (`2` internship, `2` junior, `0` trainee, `0` graduate; cities: Алматы, Астана, Усть-Каменогорск). Russian and mixed queries (`стажер IT`, `стажер QA`, `junior разработчик`, `junior QA`, and the default multi-keyword query) produced all 4 unique roles; English-only queries with `location: "Kazakhstan"` returned 0 qualifying rows (raw rows were mostly non-IT, senior, or bare `"Удаленно"` without Kazakhstan confirmation). The live `/api/vacancies/jooble/` endpoint returned HTTP 200 with `Cache-Control: no-store`, no credential leakage, and zero database writes.
- **Release posture**: DEV was validated manually on 2026-12-17 for vacancy rendering, Jooble source attribution, and external vacancy navigation. The Full-Stack Lead authorized preparation of production activation. `JOOBLE_SEARCH_ENABLED=1` in PROD is controlled by issue #226; this remains an opt-in discovery supplement and does not close #60.

- Set `JOOBLE_API_KEY` in backend secrets. The feature needs shared Redis (`REDIS_CACHE_URL`) in production (`DJANGO_DEBUG=false`) and activates only when `JOOBLE_SEARCH_ENABLED=1`. The app budgets at most 90 outbound attempts per UTC day (`DAILY_ATTEMPT_LIMIT`), including retries, fails closed if Redis is unavailable, and pauses on upstream 401/403 (15 min) or 429 (24 h) failures. No credentials belong in application logs, traces, or frontend configuration (`suppress_http_instrumentation()` suppresses urllib spans).
- The backend accepts Kazakhstan-based results whose titles establish an early-career IT role and whose original links use the Kazakhstan Jooble listing origin (`https://kz.jooble.org/jdp/...`). It omits external search when the UI's work format or experience filters are selected because those criteria cannot be reliably inferred. Results are a filtered first page without an extrapolated total.
- Jooble has no snapshot schedule, vacancy writes, description retention, AI, direct CV submission or verified delivery. The original ATS blockers below still apply.

#### Deployment instructions for cluster rollout (Sabina)

1. **Required environment variables & secrets (backend API pods only; never expose to frontend)**:
   - `JOOBLE_API_KEY` (Secret, in Kubernetes `internradar-secrets`): Jooble Kazakhstan partner API key. Add it to GitHub repository secret `JOOBLE_API_KEY` before running `infra/cluster/bootstrap.sh` (or the `Terraform` workflow `bootstrap` action), or patch the namespace Secret with a permission-restricted temporary patch file. Never pass the key in `--patch/-p` process arguments or shell logs:
     ```sh
     umask 077
     patch_file="$(mktemp)"
     trap 'rm -f "$patch_file"' EXIT
     printf '%s' "$JOOBLE_API_KEY" \
       | jq -nR '{stringData:{JOOBLE_API_KEY:inputs}}' > "$patch_file"
     kubectl -n dev patch secret internradar-secrets --type merge --patch-file "$patch_file"
     rm -f "$patch_file"
     trap - EXIT
     ```
     (`infra/cluster/bootstrap.sh` preserves an existing `JOOBLE_API_KEY` in `internradar-secrets` if re-run without a new value.)
   - `REDIS_CACHE_URL` (Secret, already provisioned in `internradar-secrets` by `bootstrap.sh`): required when `DJANGO_DEBUG=false` so the 90/day attempt budget (`jooble:attempts:<YYYY-MM-DD>`), 401/403/429 pause flag (`jooble:provider-paused`), and `jooble` circuit breaker are shared across API replicas. Without `REDIS_CACHE_URL` in production, Jooble stays disabled even if the flag is set.
   - `JOOBLE_SEARCH_ENABLED` (ConfigMap via `infra/helm/internradar/values.yaml`, default `"0"`): feature flag. PROD is `"1"` after issue #226 sign-off and PR approval; DEV and PROD use separate namespace ConfigMaps and Secrets.
2. **Enable in `dev` first, with PROD controlled separately**:
   - After `JOOBLE_API_KEY` is in `dev/internradar-secrets`, roll out the `dev` release with the flag on:
     ```sh
     helm upgrade --install internradar-dev infra/helm/internradar -n dev \
       -f infra/helm/internradar/values-dev.yaml \
       --set image.tag=<release-tag> \
       --set config.JOOBLE_SEARCH_ENABLED=1 \
       --atomic --timeout 15m
     ```
     (If you patched `internradar-secrets` without changing ConfigMap values, run `kubectl -n dev rollout restart deploy/internradar-dev-api` so API pods pick up the secret.)
   - Verify in `dev`:
     - `GET https://api.dev.internradar.kz/api/vacancies/` returns `"jooble_available": true`.
     - Clicking **Search Jooble** on `/vacancies` calls `GET /api/vacancies/jooble/` with `Cache-Control: no-store`, returns only metadata + `https://kz.jooble.org/jdp/...` links, and shows a safe unavailable banner on 503 without breaking main search.
     - Confirm `JOOBLE_API_KEY` does not appear in API logs, OTel traces, or browser responses.
3. **Production promotion and rollback**: follow the [PROD-only procedure](../infra/RUNBOOKS.md#jooble-discovery). Keep #226 open through live verification.

   [Successful DEV workflow](https://github.com/abdulgazieva1310-netizen/project-intern/actions/runs/50046377053) deployed API/web SHA `79ef0edf60f4d1b80e16c822d714fcf337a4b9dc` and verified rollout, key presence and Redis. [Issue #226](https://github.com/abdulgazieva1310-netizen/project-intern/issues/226) records the separate manual checks of frontend rendering, attribution and external vacancy navigation.

   **PROD deployment and reported live observations (2026-12-17):**
   - Workflow evidence: [Bootstrap run 90](https://github.com/abdulgazieva1310-netizen/project-intern/actions/runs/50101077003) (`2b17f06`, `internradar-dev` revision `19`, which includes PR #230's atomic monotonic Redis cooldown) and [deploy-prod run 94](https://github.com/abdulgazieva1310-netizen/project-intern/actions/runs/50105783553) (`f448b75`, `internradar-prod` revision `17`, confirmed in [status run 96](https://github.com/abdulgazieva1310-netizen/project-intern/actions/runs/50107344168)) record successful deployment. The operator-reported counts were `dev` vacancy count `0` and `prod` internal vacancy count `1`; these counts are not shown in those workflow results.
   - The following read-only live PROD HTTP observations were manually reported on 2026-12-17; the HTTP outputs are not captured in the cited workflow runs:
     - `GET https://api.internradar.kz/api/vacancies/?page_size=1` and `GET https://internradar.kz/api/vacancies/?page_size=1` reportedly returned `"jooble_available": true` (`count: 1`, unchanged after Jooble queries).
     - `GET https://api.internradar.kz/api/vacancies/jooble/?q=QA&opportunity_type=internship` reportedly returned HTTP `200` with `Cache-Control: no-store` and Jooble metadata (`Стажер QA Engineer`, `qCloudy`, `Алматы`, `source: "Jooble"`, `source_url: "https://kz.jooble.org/jdp/3932779237586226367"`). This observation does not verify PROD-only secret placement or Redis DB 2 quota tracking; both remain unverified.
     - `GET https://api.internradar.kz/api/vacancies/jooble/?work_format=remote` and `https://internradar.kz/api/vacancies/jooble/?work_format=remote` reportedly returned HTTP `400` (`Unsupported Jooble search filter.`), and `GET https://api.internradar.kz/api/vacancies/3932779237586226367/` reportedly returned HTTP `404`. These reported responses alone do not verify zero database writes or applications.
     - The operator reported that deployed PROD frontend chunk `/assets/VacancySearchPage-DTuHhefQ.js` on `https://internradar.kz` contains the `"External opportunities · Jooble"`, `"Discover more opportunities"`, and `"Search external vacancies"` discovery UI from PR #253. This is not interactive browser verification.
   - **Pending #226 runtime criteria:**
     1. Interactive browser verification on `https://internradar.kz/vacancies`: run core search and a manual Jooble search, then verify rendered attribution and external navigation in a real browser per [runbook step 4](../infra/RUNBOOKS.md#jooble-discovery); tracked alongside `#240`.
     2. In-pod execution of [runbook step 3](../infra/RUNBOOKS.md#jooble-discovery): verify `DATABASES["default"]["NAME"] == "internradar_prod"` and ping `caches["default"]` and `caches["jooble"]`. These assertions were not run in status run 96 and remain pending.
     3. Directly verify `JOOBLE_API_KEY` is present only in the PROD secret and verify the configured Jooble Redis DB 2 quota path. Neither check is established by the reported HTTP response or cited workflow results; both remain pending.

- The employer source inventory covers 14 career channels. No employer ATS board has authorization for InternRadar ingestion, no participating employer has confirmed delivery, and runtime coverage of the requested 10+ company career pages remains unverified. Keep `ATS_IMPORT_ENABLED=0` and issue #60 open until permission and a participating employer are confirmed. Jooble remains a separate, opt-in discovery supplement and does not satisfy those ATS gates.
- For each source, record the employer, authorized contact, exact board URL, scope of republication, attribution requirements, refresh limits, permission evidence and review date in the team's approved record. Confirm that the provider terms and employer authorization allow this use. Public access alone is insufficient. Check any restrictions on sending descriptions to an AI provider separately.
- [Engineering Review R1](../product/eng-review.md) remains open under [ADR 0007](../adr/0007-employer-submitted-vacancies-and-hybrid-ats-supply.md). No employer-approved application destination or contact route has been confirmed. A source link proves only discovery. Before claiming delivery, agree on a route with a participating employer, verify receipt using authorized synthetic data and retain redacted evidence. Coordinate the browser check with #63.
- Until then, every imported vacancy returns `application_delivery_verified=false`. A direct application POST returns HTTP 400 before any CV, application, notification or email is sent. Employer edits and resubmissions return 409. No setting enables external submission.

## After permission is established

1. Apply migration 0018. Configure a `VacancySource` through trusted Django administration tooling for an existing verified, approved company and authorized creator. Use the exact approved endpoint below. No source management UI is included.
   - [Greenhouse](https://developers.greenhouse.io/job-board.html) uses `https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true`.
   - [Lever](https://github.com/lever/postings-api) uses `https://api.lever.co/v0/postings/{board}?mode=json`.
2. Keep `permission_verified_at` null until authorization is recorded. Set it to the verification time for that specific board only. Do not repurpose a source for a different employer. Clearing this field hides its listings and prevents future imports. Disabling scheduling alone preserves published records.
3. Only after approval, set `ATS_IMPORT_ENABLED=1` on workers and run Celery with Redis and one Beat scheduler. Beat queues one task per permitted source at 00:15, 06:15, 12:15 and 18:15 UTC. Check worker failures and `last_fetched_at` after each cycle. Confirm successful retrieval, completeness, expiry, attribution and withdrawal before launch.
4. Leave `ATS_OPENAI_ENABLED=0` unless every enabled source permits AI processing. Opting in also requires `OPENAI_API_KEY` and `OPENAI_MODEL`. At most ten changed descriptions per snapshot use the model. The rest, and provider failures, use deterministic extraction. No CV data is used.
5. Review pending vacancies before publication. Verify inferred skills, location, pay, deadline and experience against the original. The English-language filter requires explicit work format and employment type. Only explicit no-experience statements qualify for the no-experience filter. Other listings conservatively use the existing experience-required flag. Free-form pay and date formats may be omitted.

## Failure behavior

Requests use an eight-second socket timeout and route through `domain/http_resilience.py` (`ats` policy: 20s total budget, up to three jittered HTTP retries, and a shared Redis circuit breaker opening for 60s after five failures). Redirects, unreadable robots rules, disallowed paths, oversized payloads, and unsupported crawl schedules stop the import without retrying or tripping the circuit breaker. Transient network errors, truncation, HTTP 408/429/5xx, and open circuits raise `OSError` for up to three Celery retries with exponential backoff and jitter.

A failed snapshot preserves the last successful listings and timestamp. Investigate stale feeds manually and suspend permission if necessary. A valid complete empty response withdraws all listings from that source. A successful snapshot also withdraws postings that disappeared or no longer meet the filter. Reappearing or materially changed records return to moderation. No imported record automatically bypasses company verification, moderation or the deadline check.
