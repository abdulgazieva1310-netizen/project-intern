import io
import json
import os
from unittest.mock import patch

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings

from domain.models import Company, User, Vacancy


class SeedE2ECommandTests(TestCase):
    @override_settings(DEBUG=True)
    def test_seed_e2e_creates_isolated_synthetic_records_and_clears_them(self):
        real_user = User.objects.create_user(
            email="keep@example.org",
            password="RealUserPass123!",
            role=User.Role.CANDIDATE,
            email_verified=True,
        )
        out = io.StringIO()
        with patch.dict(os.environ, {"E2E_PASSWORD": "SyntheticE2EPass123!"}):
            call_command("seed_e2e", "--run-id", "smoke1", stdout=out)

        manifest = json.loads(out.getvalue())
        self.assertEqual(manifest["run_id"], "smoke1")
        self.assertEqual(manifest["domain"], "e2e.internradar.invalid")
        self.assertTrue(User.objects.filter(email=manifest["users"]["admin"]["email"]).exists())
        self.assertTrue(Vacancy.objects.filter(pk=manifest["vacancies"]["primary"]["id"]).exists())
        self.assertTrue(Company.objects.filter(pk=manifest["companies"]["unrelated"]["id"]).exists())

        clear_out = io.StringIO()
        call_command("seed_e2e", "--clear", stdout=clear_out)
        self.assertEqual(json.loads(clear_out.getvalue()), {"cleared": True})
        self.assertFalse(User.objects.filter(email__endswith="@e2e.internradar.invalid").exists())
        self.assertTrue(User.objects.filter(pk=real_user.pk).exists())

    @override_settings(DEBUG=False)
    def test_seed_e2e_refuses_non_debug_without_explicit_flag(self):
        with patch.dict(os.environ, {"E2E_PASSWORD": "SyntheticE2EPass123!"}):
            with self.assertRaises(CommandError):
                call_command("seed_e2e")
