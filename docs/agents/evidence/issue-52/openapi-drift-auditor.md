# OpenAPI drift auditor — issue #52

## Baseline skill application

Ran `python3 .claude/skills/openapi-drift-auditor/scripts/check_route_schema_drift.py` against `config/urls.py` and `config/api_schema.py`. It reported 38 route-only paths and 0 schema-only paths. The route-only output includes admin moderation, calendar, employer, notification, and other endpoints. This is path-level drift evidence; it does not claim that those operations are intentionally undocumented or that methods/security details were checked.

Also ran the repository's authoritative generation check:

```text
$ uv --cache-dir /tmp/internradar-uv-cache run python manage.py export_openapi --check
openapi.yaml matches the served schema.
```

This confirms the checked-in `openapi.yaml` matches `config/api_schema.py`; it does not resolve route-to-schema drift.

## PR #86 application

Applied this skill to [PR #86](https://github.com/abdulgazieva1310-netizen/project-intern/pull/86). Its diff changed no route, API view, schema, or generated OpenAPI file. Reran the path audit against the merged PR tree: 38 route-only paths and 0 schema-only paths, the same baseline findings recorded above. The helper exits 1 when path drift exists. Also reran the authoritative generated-file check:

```text
openapi.yaml matches the served schema.
```

The route-only paths remain documented findings; the successful export check confirms only that the generated file matches the maintained schema.
