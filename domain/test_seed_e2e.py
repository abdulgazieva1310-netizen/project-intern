from datetime import datetime, timezone
import io
import json
import os
from unittest.mock import patch

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings

from domain.models import (
    Application,
    ApplicationStatusEvent,
    CandidateDocument,
    CandidateFavorite,
    CandidateSavedSearch,
    Company,
    EmployerVerificationDecision,
    EmployerVerificationSubmission,
    Interview,
    Notification,
    User,
    Vacancy,
    VacancyModerationDecision,
    VacancySource,
)


class SeedE2ECommandTests(TestCase):
    @override_settings(DEBUG=True)
    def test_seed_e2e_creates_isolated_synthetic_records_and_clears_protected_relations(self):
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

        admin = User.objects.get(pk=manifest["users"]["admin"]["id"])
        candidate = User.objects.get(pk=manifest["users"]["candidate_other"]["id"])
        employer = User.objects.get(pk=manifest["users"]["employer_baseline"]["id"])
        company = Company.objects.get(pk=manifest["companies"]["baseline"]["id"])
        vacancy = Vacancy.objects.get(pk=manifest["vacancies"]["primary"]["id"])
        ats_vacancy = Vacancy.objects.get(pk=manifest["vacancies"]["ats_external"]["id"])
        self.assertIsNotNone(ats_vacancy.source_id)
        self.assertEqual(manifest["vacancies"]["ats_external"]["source_name"], "Greenhouse")
        self.assertEqual(
            manifest["vacancies"]["ats_external"]["source_url"],
            "https://job-boards.greenhouse.io/e2e-smoke1/jobs/9001",
        )
        CandidateFavorite.objects.create(user=candidate, vacancy=ats_vacancy)
        CandidateSavedSearch.objects.create(
            user=candidate,
            name="Remote Internships",
            criteria={"work_format": "remote"},
        )

        # Populate all PROTECT-referenced tables created during an E2E run.
        submission = EmployerVerificationSubmission.objects.create(
            company=company,
            submitted_by=employer,
            domain="baseline-smoke1.e2e.internradar.invalid",
        )
        EmployerVerificationDecision.objects.create(
            company=company,
            submission=submission,
            actor=admin,
            action=EmployerVerificationDecision.Action.APPROVED,
            reason="",
        )
        VacancyModerationDecision.objects.create(
            vacancy=vacancy,
            actor=admin,
            action=VacancyModerationDecision.Action.APPROVED,
            reason="",
        )
        cv = CandidateDocument.objects.create(
            user=candidate,
            object_key="candidate-documents/e2e-test-cv",
            filename="cv.pdf",
            content_type="application/pdf",
            size=128,
        )
        application = Application.objects.create(
            candidate=candidate,
            vacancy=vacancy,
            cv_document=cv,
        )
        ApplicationStatusEvent.objects.create(
            application=application,
            previous_status="",
            new_status=Application.Status.APPLIED,
            actor=candidate,
        )
        interview = Interview.objects.create(
            application=application,
            created_by=employer,
            start_at=datetime(2027, 1, 10, 21, 0, tzinfo=timezone.utc),
            end_at=datetime(2027, 1, 10, 21, 45, tzinfo=timezone.utc),
            timezone_name="Asia/Almaty",
            meeting_url="https://meet.e2e.internradar.invalid/room",
        )
        Notification.objects.create(
            recipient=candidate,
            event_type=Notification.EventType.APPLICATION_SUBMITTED,
            application=application,
        )
        self.assertTrue(Interview.objects.filter(pk=interview.pk).exists())

        clear_out = io.StringIO()
        call_command("seed_e2e", "--clear", stdout=clear_out)
        self.assertEqual(json.loads(clear_out.getvalue()), {"cleared": True})
        self.assertFalse(User.objects.filter(email__endswith="@e2e.internradar.invalid").exists())
        self.assertFalse(Company.objects.filter(pk=company.pk).exists())
        self.assertFalse(VacancySource.objects.filter(company_id=company.pk).exists())
        self.assertFalse(CandidateFavorite.objects.filter(user=candidate).exists())
        self.assertFalse(CandidateSavedSearch.objects.filter(user=candidate).exists())
        self.assertTrue(User.objects.filter(pk=real_user.pk).exists())

    @override_settings(DEBUG=False)
    def test_seed_e2e_refuses_non_debug_without_explicit_flag(self):
        with patch.dict(os.environ, {"E2E_PASSWORD": "SyntheticE2EPass123!"}):
            with self.assertRaises(CommandError):
                call_command("seed_e2e")
