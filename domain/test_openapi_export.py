import tempfile
from pathlib import Path

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase

from domain.management.commands.export_openapi import REPO_ROOT, render_contract


class OpenApiExportTests(SimpleTestCase):
    def test_committed_contract_matches_served_schema(self):
        committed = (REPO_ROOT / "openapi.yaml").read_text(encoding="utf-8")
        self.assertEqual(committed, render_contract())

    def test_check_fails_when_file_drifts(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "openapi.yaml"
            path.write_text("stale", encoding="utf-8")
            with self.assertRaises(CommandError):
                call_command("export_openapi", "--check", "--path", str(path))

    def test_export_then_check_passes(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = str(Path(tmp) / "openapi.yaml")
            call_command("export_openapi", "--path", path)
            call_command("export_openapi", "--check", "--path", path)
