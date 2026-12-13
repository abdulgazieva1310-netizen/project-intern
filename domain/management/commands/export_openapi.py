"""Write the OpenAPI contract to openapi.yaml, or check that the file is current.

`config/api_schema.py` is the source the API serves at /api/openapi.json.
`openapi.yaml` at the repository root is the committed copy that clients and
reviewers read. CI runs `export_openapi --check` so the two never drift.
"""

import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from config.api_schema import OPENAPI_SCHEMA

REPO_ROOT = Path(__file__).resolve().parents[3]

HEADER = (
    "# InternRadar API contract (OpenAPI 3.1).\n"
    "# Generated from config/api_schema.py by `python manage.py export_openapi`.\n"
    "# Do not edit by hand: CI fails when this file and the served schema differ.\n"
    "# JSON is valid YAML, so the body below is plain JSON.\n"
)


def render_contract() -> str:
    return HEADER + json.dumps(OPENAPI_SCHEMA, indent=2, ensure_ascii=False, sort_keys=False) + "\n"


class Command(BaseCommand):
    help = "Export the OpenAPI contract to openapi.yaml (or --check it is up to date)."

    def add_arguments(self, parser):
        parser.add_argument("--check", action="store_true", help="Fail if openapi.yaml is out of date.")
        parser.add_argument("--path", default=str(REPO_ROOT / "openapi.yaml"))

    def handle(self, *args, **options):
        path = Path(options["path"])
        expected = render_contract()
        if options["check"]:
            current = path.read_text(encoding="utf-8") if path.exists() else ""
            if current != expected:
                raise CommandError(
                    f"{path.name} is out of date with config/api_schema.py. "
                    "Run `uv run python manage.py export_openapi` and commit the result."
                )
            self.stdout.write(f"{path.name} matches the served schema.")
            return
        path.write_text(expected, encoding="utf-8")
        self.stdout.write(f"Wrote {path}")
