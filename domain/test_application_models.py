from django.db import IntegrityError, transaction
from django.test import TestCase
from django.utils import timezone

from domain.models import (
    Application,
    ApplicationStatusEvent,
    CandidateDocument,
    Company,
    User,
    Vacancy,
)


class ApplicationModelTests(TestCase):
    def setUp(self):
        self.candidate = User.objects.create_user(
            "application-candidate@example.com", role=User.Role.CANDIDATE
        )
        self.employer = User.objects.create_user(
            "application-employer@example.com", role=User.Role.EMPLOYER
        )
        company = Company.objects.create(name="Application Systems")
        self.vacancy = Vacancy.objects.create(
            company=company,
            created_by=self.employer,
            title="Junior role",
            description="Build useful software.",
            opportunity_type=Vacancy.OpportunityType.JUNIOR,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
        )
        self.document = CandidateDocument.objects.create(
            user=self.candidate,
            object_key="candidate-documents/opaque-key",
            filename="resume.pdf",
            content_type="application/pdf",
            size=512,
        )

    def test_application_records_candidate_vacancy_cv_initial_status_and_timestamp(self):
        application = Application.objects.create(
            candidate=self.candidate,
            vacancy=self.vacancy,
            cv_document=self.document,
        )
        self.assertEqual(application.status, Application.Status.APPLIED)
        self.assertEqual(application.candidate, self.candidate)
        self.assertEqual(application.vacancy, self.vacancy)
        self.assertEqual(application.cv_document, self.document)
        self.assertLessEqual(application.submitted_at, timezone.now())

    def test_database_rejects_duplicate_candidate_vacancy_application(self):
        Application.objects.create(
            candidate=self.candidate,
            vacancy=self.vacancy,
            cv_document=self.document,
        )
        with self.assertRaises(IntegrityError), transaction.atomic():
            Application.objects.create(
                candidate=self.candidate,
                vacancy=self.vacancy,
                cv_document=self.document,
            )

    def test_status_event_records_transition_actor_and_timestamp(self):
        application = Application.objects.create(
            candidate=self.candidate,
            vacancy=self.vacancy,
            cv_document=self.document,
        )
        event = ApplicationStatusEvent.objects.create(
            application=application,
            previous_status="",
            new_status=Application.Status.APPLIED,
            actor=self.candidate,
        )
        self.assertEqual(event.previous_status, "")
        self.assertEqual(event.new_status, Application.Status.APPLIED)
        self.assertEqual(event.actor, self.candidate)
        self.assertLessEqual(event.created_at, timezone.now())
