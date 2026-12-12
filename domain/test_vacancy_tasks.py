from datetime import date, timedelta
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.models import (
    Application,
    ApplicationStatusEvent,
    CandidateDocument,
    Company,
    EmailDelivery,
    User,
    Vacancy,
)
from domain.tasks import expire_vacancies, queue_vacancy_deadline_reminders
from domain.tasks import send_email_delivery


class VacancyScheduledTaskTests(TestCase):
    def setUp(self):
        self.candidate = User.objects.create_user(
            "expiry-candidate@example.com", role=User.Role.CANDIDATE
        )
        self.employer = User.objects.create_user(
            "expiry-owner@example.com", role=User.Role.EMPLOYER
        )
        self.company = Company.objects.create(
            name="Deadline Company",
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )
        self.today = timezone.localdate()
        self.client = APIClient()

    def make_vacancy(self, *, title, deadline, status=Vacancy.Status.APPROVED):
        return Vacancy.objects.create(
            company=self.company,
            created_by=self.employer,
            title=title,
            description="Build reliable software.",
            opportunity_type=Vacancy.OpportunityType.JUNIOR,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            status=status,
            application_deadline=deadline,
        )

    def test_expiry_is_idempotent_and_preserves_application_history_and_hides_vacancy(self):
        vacancy = self.make_vacancy(title="Closing role", deadline=self.today)
        document = CandidateDocument.objects.create(
            user=self.candidate,
            object_key="candidate-documents/expiry-resume",
            filename="resume.pdf",
            content_type="application/pdf",
            size=100,
        )
        application = Application.objects.create(
            candidate=self.candidate, vacancy=vacancy, cv_document=document,
        )
        event = ApplicationStatusEvent.objects.create(
            application=application,
            previous_status="",
            new_status=Application.Status.APPLIED,
            actor=self.candidate,
        )
        self.assertIn(vacancy.pk, {
            row["id"] for row in self.client.get(reverse("public-vacancies")).data["results"]
        })

        self.assertEqual(expire_vacancies.run(self.today + timedelta(days=1)), 1)
        self.assertEqual(expire_vacancies.run(self.today + timedelta(days=1)), 0)
        vacancy.refresh_from_db()
        self.assertEqual(vacancy.status, Vacancy.Status.EXPIRED)
        self.assertEqual(Application.objects.get(pk=application.pk).vacancy_id, vacancy.pk)
        self.assertEqual(ApplicationStatusEvent.objects.get(pk=event.pk).application_id, application.pk)
        self.assertNotIn(vacancy.pk, {
            row["id"] for row in self.client.get(reverse("public-vacancies")).data["results"]
        })

    def test_expiry_uses_local_calendar_date_and_leaves_today_and_nonapproved_vacancies_active(self):
        today_vacancy = self.make_vacancy(title="Deadline today", deadline=self.today)
        future = self.make_vacancy(title="Future role", deadline=self.today + timedelta(days=1))
        closed = self.make_vacancy(
            title="Already closed", deadline=self.today - timedelta(days=1), status=Vacancy.Status.CLOSED
        )
        with patch("domain.tasks.timezone.localdate", return_value=self.today):
            self.assertEqual(expire_vacancies.run(), 0)
        today_vacancy.refresh_from_db()
        future.refresh_from_db()
        closed.refresh_from_db()
        self.assertEqual(today_vacancy.status, Vacancy.Status.APPROVED)
        self.assertEqual(future.status, Vacancy.Status.APPROVED)
        self.assertEqual(closed.status, Vacancy.Status.CLOSED)

    @override_settings(VACANCY_REMINDER_DAYS=(7, 3, 1))
    def test_deadline_reminders_are_owner_scoped_configured_and_idempotent(self):
        deadlines = (7, 3, 1)
        vacancies = [
            self.make_vacancy(
                title=f"Deadline {days} days",
                deadline=self.today + timedelta(days=days),
            )
            for days in deadlines
        ]
        self.make_vacancy(
            title="Pending role", deadline=self.today + timedelta(days=3),
            status=Vacancy.Status.PENDING_REVIEW,
        )
        with patch("domain.tasks.send_email_delivery.apply_async") as dispatch:
            with self.captureOnCommitCallbacks(execute=True):
                queued_first = queue_vacancy_deadline_reminders.run(self.today)
                queued_second = queue_vacancy_deadline_reminders.run(self.today)
            self.assertEqual(dispatch.call_count, 3)
        self.assertEqual((queued_first, queued_second), (3, 3))
        deliveries = EmailDelivery.objects.filter(event_type=EmailDelivery.EventType.VACANCY_REMINDER)
        self.assertEqual(deliveries.count(), 3)
        self.assertTrue(all(item.recipient_email == self.employer.email for item in deliveries))
        self.assertEqual(len({item.event_key for item in deliveries}), 3)
        self.assertTrue(all(
            any(f"vacancy:{vacancy.pk}:" in item.event_key for vacancy in vacancies)
            for item in deliveries
        ))

    @override_settings(VACANCY_REMINDER_DAYS=(1,))
    def test_reminder_task_failure_logs_only_generic_task_context(self):
        self.make_vacancy(title="Private owner context", deadline=self.today + timedelta(days=1))
        with (
            patch("domain.tasks.queue_vacancy_reminder_email", side_effect=RuntimeError("queue unavailable")),
            self.assertLogs("domain.tasks", level="ERROR") as captured,
        ):
            with self.assertRaises(RuntimeError):
                queue_vacancy_deadline_reminders.run(self.today)
        self.assertIn("Vacancy deadline reminder task failed", captured.output[0])
        self.assertNotIn(self.employer.email, " ".join(captured.output))
