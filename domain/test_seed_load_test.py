import os
from unittest.mock import patch

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings

from domain.models import CandidateDocument, Company, User, Vacancy


@override_settings(DEBUG=True)
class SeedLoadTestCommandTests(TestCase):
    def test_seeds_visible_data_and_clear_removes_it(self):
        with patch.dict(os.environ, {"LOAD_TEST_PASSWORD": "a-long-load-test-password"}):
            call_command("seed_load_test", companies=2, vacancies=5, candidates=3, stdout=open(os.devnull, "w"))

        self.assertEqual(Vacancy.objects.filter(status=Vacancy.Status.APPROVED).count(), 5)
        self.assertEqual(CandidateDocument.objects.count(), 3)
        candidate = User.objects.get(email="candidate0@load.internradar.test")
        self.assertTrue(candidate.check_password("a-long-load-test-password"))
        self.assertEqual(self.client.get("/api/vacancies/").data["count"], 5)

        call_command("seed_load_test", clear=True, stdout=open(os.devnull, "w"))
        self.assertFalse(User.objects.filter(email__endswith="@load.internradar.test").exists())
        self.assertFalse(Company.objects.exists())

    @override_settings(DEBUG=False)
    def test_refuses_without_debug_unless_allowed(self):
        with self.assertRaisesMessage(CommandError, "DEBUG is off"):
            call_command("seed_load_test")

    def test_requires_password(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("LOAD_TEST_PASSWORD", None)
            with self.assertRaisesMessage(CommandError, "LOAD_TEST_PASSWORD"):
                call_command("seed_load_test")
