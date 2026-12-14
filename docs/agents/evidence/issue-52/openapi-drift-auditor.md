# OpenAPI drift auditor — issue #52

## Baseline skill application

Ran `python3 .claude/skills/openapi-drift-auditor/scripts/check_route_schema_drift.py` against `config/urls.py` and `config/api_schema.py`. It reported 38 route-only paths and 0 schema-only paths. The route-only output includes admin moderation, calendar, employer, notification, and other endpoints. This is path-level drift evidence; it does not claim that those operations are intentionally undocumented or that methods/security details were checked.

Also ran the repository's authoritative generation check:

```text
$ uv --cache-dir /tmp/internradar-uv-cache run python manage.py export_openapi --check
openapi.yaml matches the served schema.
```

This confirms the checked-in `openapi.yaml` matches `config/api_schema.py`; it does not resolve route-to-schema drift.

## PR #52 application

Pending PR creation. On the PR, rerun both commands, inspect route/schema changes and HTTP methods/security declarations, and append the exact result and disposition. If it is a skills-only PR, say so and document the no-route-change result while retaining the baseline findings separately.
