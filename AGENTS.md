Commands

- `uv sync` - install dependencies
- `uv run python manage.py test` - the whole suite (SQLite by default; set `DB_ENGINE` and `DB_*` for PostgreSQL)
- `uv run python manage.py test domain.test_vacancy_api` - one test module
- `uv run python manage.py makemigrations --check --dry-run` - CI fails if a model change has no migration
- `uv run python manage.py export_openapi` - rewrite `openapi.yaml` from `config/api_schema.py`;
  `--check` fails if they differ (CI runs it)
- `LOAD_TEST_PASSWORD=... uv run python manage.py seed_load_test` - synthetic data for load tests;
  `k6 run -e TIER=10k load-testing/k6/protocol.js` - one load tier (see `load-testing/README.md`)

Rules

- Dependencies are added in `pyproject.toml`. Do not add one without
  asking
- Every change starts from a labeled GitHub issue; the PR says `Closes #N`
  and commit messages reference it, e.g. `Add CI (#41)`. No direct pushes to `main`
- `config/api_schema.py` is the API contract. When an endpoint changes, update it,
  run `export_openapi` and commit `openapi.yaml` in the same PR
- A new filter or ordering on a large table needs an index; check it with `EXPLAIN ANALYZE`
  on the seeded load-test data (`docs/load-testing/REPORT.md` has examples)

Specs

- `docs/specs/PRD.md` - product requirements, MVP vs. post-MVP status, and acceptance criteria
- `docs/specs/ARCHITECTURE.md` - technical architecture, modules, workflows, and open decisions
- `docs/specs/DATA_MODEL.md` - relational schema, constraints, and ER diagram from `domain/models.py`
- `docs/adr/README.md` - Architecture Decision Records (`docs/adr/0001-*.md` …)
- `docs/product/review-changes.md` - approved gstack review decisions (#40)
