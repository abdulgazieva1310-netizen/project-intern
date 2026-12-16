# ATS ingestion and release checklist (#60)

## What has been verified

Greenhouse and Lever parsing, scheduling gates, synchronization, moderation, source links and application rejection have offline tests. The synthetic fixture suite passes (29 tests). The full Django suite passes (242 tests); frontend tests pass (34 tests), and the frontend production build, generated API type check, migration check and OpenAPI check pass.

The JSON files in `domain/testdata/ats/` are synthetic. Tests mock HTTP reads and model responses. They create no production records and establish no live permission. No live ATS requests or employer delivery checks were performed.

## Live blockers

### Jooble Kazakhstan pilot

The partner API documents on-site display of search responses, a Kazakhstan-specific key, and a 100-request daily quota on the free plan. InternRadar shows only factual vacancy metadata and the returned Jooble link in a separate, on-demand search section. [Kazakhstan partner API](https://kz.jooble.org/api/about) · [REST API and limits](https://help.jooble.org/en/support/solutions/articles/60001448238-rest-api-documentation)

On 2026-12-16, two credentialed first-page probes returned 20 rows each. One row per query matched the probe's screening criteria for QA internships and junior development. A third probe returned HTTP 403. A later isolated request through the new backend endpoint returned HTTP 200 and two eligible metadata rows for a QA internship query. These are per-query observations. Keep the pilot disabled until credential stability and recurring supply are confirmed.

- Set `JOOBLE_API_KEY` in backend secrets. The feature needs shared Redis in production and activates only when `JOOBLE_SEARCH_ENABLED=1`. The app budgets at most 90 outbound attempts per UTC day, including retries, and pauses on upstream authentication or rate-limit failures. No credentials belong in application logs, traces or frontend configuration.
- The backend accepts Kazakhstan-based results whose titles establish an early-career IT role and whose original links use the Kazakhstan Jooble listing origin. It omits external search when the UI's work format or experience filters are selected because those criteria cannot be reliably inferred. Results are a filtered first page without an extrapolated total.
- Jooble has no snapshot schedule, vacancy writes, description retention, AI, direct CV submission or verified delivery. The original ATS blockers below still apply.

- No ATS board, Kazakhstan company or participating employer has been authorized or confirmed for #60. Coverage of the requested 10+ company career pages remains unverified. No HTML crawler, live board list or automatic enrollment is included. Keep `ATS_IMPORT_ENABLED=0` and issue #60 open until permission and a participating employer are confirmed.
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
