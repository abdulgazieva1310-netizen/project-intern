---
name: openapi-drift-auditor
description: Use when changing `config/urls.py`, `config/api_schema.py`, endpoint methods, or the generated `openapi.yaml`, and before reviewing an API-contract change in InternRadar.
---

# OpenAPI Drift Auditor

Compare the paths the Django URLconf routes with the paths maintained in the API schema, then verify that the committed `openapi.yaml` matches the served schema. These checks detect path drift; they do not prove that request/response details, authorization, or semantics are correct.

## Workflow

1. Read the route and view in `config/urls.py` and the corresponding entry in `config/api_schema.py`. Confirm path parameters are expressed consistently (`<int:vacancy_id>` in Django becomes `{vacancy_id}` in OpenAPI).
2. Run the path comparison from the repository root:

   ```sh
   python3 .claude/skills/openapi-drift-auditor/scripts/check_route_schema_drift.py
   ```

3. Interpret `ROUTE_ONLY` findings as routed paths not present in the schema; determine whether they are public API routes that need documenting or intentionally excluded routes. Interpret `SCHEMA_ONLY` findings as schema paths without a matching route; check for a stale contract, spelling difference, converter mismatch, or route include the helper does not understand. Do not add or remove schema paths mechanically.
4. Review HTTP methods, parameters, response shapes, status codes, security declarations, examples, and privacy constraints against the actual view behavior. Path equality alone does not check these.
5. Run the authoritative generated-file check:

   ```sh
   uv run python manage.py export_openapi --check
   ```

   A matching result means only that `openapi.yaml` equals the serialized `OPENAPI_SCHEMA` in `config/api_schema.py`. If it is stale, review the schema change and then run `uv run python manage.py export_openapi` to regenerate the committed copy. Never use export to conceal an incorrect schema.

## Checklist

- [ ] Every routed API path is represented in the schema, or its exclusion has a documented reason.
- [ ] Every schema path corresponds to a current route.
- [ ] Django path converters and OpenAPI parameter names/types agree.
- [ ] Methods, request fields, response fields, and status codes match the view.
- [ ] Security declarations reflect actual authentication and role/ownership checks.
- [ ] Private candidate fields and CV contents are not exposed in public responses or examples.
- [ ] The generated `openapi.yaml` check passes after intentional schema edits.
- [ ] Route/schema comparison findings and their disposition are recorded in the PR evidence.

## Helper limits

The path helper reads `config/urls.py` and the literal `OPENAPI_SCHEMA["paths"]` mapping with Python's standard library. It supports direct `path()`/`re_path()` declarations and common Django converters. It compares paths only; dynamic route construction, URL includes, regular-expression semantics, HTTP methods, parameter schemas, security, response details, and the generated file are handled by manual review or `export_openapi --check`.
