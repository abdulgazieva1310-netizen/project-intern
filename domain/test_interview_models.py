from datetime import timedelta

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.test import TestCase
from django.utils import timezone

from domain.models import (
    Application,
    CalendarConnection,
    CalendarEventLink,
    CandidateDocument,
    Company,
    Interview,
    User,
    Vacancy,
)


class InterviewModelTests(TestCase):
    def setUp(self):
        self.candidate = User.objects.create_user(
            "interview-candidate@example.com", role=User.Role.CANDIDATE
        )
        self.employer = User.objects.create_user(
            "interview-employer@example.com", role=User.Role.EMPLOYER
        )
        company = Company.objects.create(name="Interview Company")
        vacancy = Vacancy.objects.create(
            company=company,
            created_by=self.employer,
            title="Junior Developer",
            description="Build software.",
            opportunity_type=Vacancy.OpportunityType.JUNIOR,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            status=Vacancy.Status.APPROVED,
        )
        document = CandidateDocument.objects.create(
            user=self.candidate,
            object_key="candidate-documents/interview-resume",
            filename="resume.pdf",
            content_type="application/pdf",
            size=100,
        )
        self.application = Application.objects.create(
            candidate=self.candidate, vacancy=vacancy, cv_document=document,
        )
        self.start_at = timezone.now() + timedelta(days=2)

    def make_interview(self, **overrides):
        fields = {
            "application": self.application,
            "created_by": self.employer,
            "start_at": self.start_at,
            "end_at": self.start_at + timedelta(hours=1),
            "timezone_name": "Asia/Almaty",
        }
        fields.update(overrides)
        return Interview(**fields)

    def test_interview_stores_application_schedule_response_and_cancellation(self):
        interview = self.make_interview()
        interview.full_clean()
        interview.save()
        self.assertEqual(interview.application, self.application)
        self.assertEqual(interview.response_status, Interview.ResponseStatus.PENDING)
        self.assertTrue(timezone.is_aware(interview.start_at))
        self.assertTrue(timezone.is_aware(interview.end_at))
        self.assertEqual(interview.timezone_name, "Asia/Almaty")

        cancelled_at = timezone.now()
        cancelled = self.make_interview(is_cancelled=True, cancelled_at=cancelled_at)
        cancelled.full_clean()

    def test_interview_rejects_invalid_order_naive_instants_and_timezone(self):
        invalid = (
            self.make_interview(end_at=self.start_at),
            self.make_interview(start_at=self.start_at.replace(tzinfo=None)),
            self.make_interview(timezone_name="Mars/Olympus"),
            self.make_interview(is_cancelled=True),
            self.make_interview(cancelled_at=timezone.now()),
        )
        for interview in invalid:
            with self.subTest(interview=interview):
                with self.assertRaises(ValidationError):
                    interview.full_clean()

    def test_calendar_connection_is_user_and_provider_scoped_and_credentials_are_binary(self):
        connection = CalendarConnection.objects.create(
            user=self.employer,
            provider=CalendarConnection.Provider.GOOGLE,
            provider_account_id="provider-account-1",
            encrypted_credentials=b"ciphertext",
        )
        self.assertEqual(connection.encrypted_credentials, b"ciphertext")
        self.assertEqual(connection.state, CalendarConnection.State.ACTIVE)
        with self.assertRaises(IntegrityError), transaction.atomic():
            CalendarConnection.objects.create(
                user=self.employer,
                provider=CalendarConnection.Provider.GOOGLE,
                provider_account_id="provider-account-1",
            )

    def test_calendar_event_provider_ids_and_interview_mappings_are_unique(self):
        interview = self.make_interview()
        interview.save()
        connection = CalendarConnection.objects.create(
            user=self.employer,
            provider=CalendarConnection.Provider.MICROSOFT,
            provider_account_id="outlook-account-1",
        )
        CalendarEventLink.objects.create(
            connection=connection, interview=interview, provider_event_id="event-1"
        )
        with self.assertRaises(IntegrityError), transaction.atomic():
            CalendarEventLink.objects.create(
                connection=connection,
                interview=interview,
                provider_event_id="event-2",
            )

        second_start = self.start_at + timedelta(days=1)
        second_interview = self.make_interview(
            start_at=second_start, end_at=second_start + timedelta(hours=1)
        )
        second_interview.save()
        with self.assertRaises(IntegrityError), transaction.atomic():
            CalendarEventLink.objects.create(
                connection=connection,
                interview=second_interview,
                provider_event_id="event-1",
            )
