from datetime import timedelta

from django.db import IntegrityError, transaction
from django.test import TestCase
from django.utils import timezone

from domain.models import (
    Application,
    CandidateDocument,
    Company,
    EmailDelivery,
    Interview,
    Notification,
    User,
    Vacancy,
)


class NotificationModelTests(TestCase):
    def setUp(self):
        self.candidate = User.objects.create_user(
            "notification-candidate@example.com", role=User.Role.CANDIDATE
        )
        self.other_candidate = User.objects.create_user(
            "notification-other@example.com", role=User.Role.CANDIDATE
        )
        self.employer = User.objects.create_user(
            "notification-employer@example.com", role=User.Role.EMPLOYER
        )
        company = Company.objects.create(name="Notification Company")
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
            object_key="candidate-documents/notification-resume",
            filename="resume.pdf",
            content_type="application/pdf",
            size=100,
        )
        self.application = Application.objects.create(
            candidate=self.candidate, vacancy=vacancy, cv_document=document,
        )
        start_at = timezone.now() + timedelta(days=1)
        self.interview = Interview.objects.create(
            application=self.application,
            created_by=self.employer,
            start_at=start_at,
            end_at=start_at + timedelta(hours=1),
            timezone_name="UTC",
        )

    def test_application_notifications_are_recipient_specific_and_can_repeat_for_same_event(self):
        first = Notification.objects.create(
            recipient=self.candidate,
            event_type=Notification.EventType.APPLICATION_SUBMITTED,
            application=self.application,
        )
        duplicate = Notification.objects.create(
            recipient=self.candidate,
            event_type=Notification.EventType.APPLICATION_SUBMITTED,
            application=self.application,
        )
        other_recipient = Notification.objects.create(
            recipient=self.other_candidate,
            event_type=Notification.EventType.APPLICATION_STATUS_CHANGED,
            application=self.application,
        )
        self.assertNotEqual(first.pk, duplicate.pk)
        self.assertEqual(
            Notification.objects.filter(
                recipient=self.candidate,
                event_type=Notification.EventType.APPLICATION_SUBMITTED,
            ).count(), 2
        )
        self.assertEqual(
            Notification.objects.filter(recipient=self.other_candidate).count(), 1
        )
        self.assertNotIn(other_recipient, Notification.objects.filter(recipient=self.candidate))
        self.assertFalse(first.is_read)
        self.assertIsNone(first.read_at)

    def test_interview_creation_update_and_cancellation_create_candidate_notifications(self):
        self.assertTrue(Notification.objects.filter(
            recipient=self.candidate,
            interview=self.interview,
            event_type=Notification.EventType.INTERVIEW_INVITATION,
        ).exists())
        self.assertTrue(EmailDelivery.objects.filter(
            event_type=EmailDelivery.EventType.INTERVIEW_INVITATION,
            recipient_email=self.candidate.email,
        ).exists())
        self.interview.start_at += timedelta(hours=1)
        self.interview.end_at += timedelta(hours=1)
        self.interview.save(update_fields=("start_at", "end_at"))
        self.assertTrue(Notification.objects.filter(
            recipient=self.candidate,
            interview=self.interview,
            event_type=Notification.EventType.INTERVIEW_UPDATED,
        ).exists())
        self.assertTrue(EmailDelivery.objects.filter(
            event_type=EmailDelivery.EventType.INTERVIEW_UPDATED,
            recipient_email=self.candidate.email,
        ).exists())
        self.interview.is_cancelled = True
        self.interview.cancelled_at = timezone.now()
        self.interview.save(update_fields=("is_cancelled", "cancelled_at"))
        self.assertTrue(Notification.objects.filter(
            recipient=self.candidate,
            interview=self.interview,
            event_type=Notification.EventType.INTERVIEW_CANCELLED,
        ).exists())
        self.assertTrue(EmailDelivery.objects.filter(
            event_type=EmailDelivery.EventType.INTERVIEW_CANCELLED,
            recipient_email=self.candidate.email,
        ).exists())

    def test_read_and_unread_helpers_keep_timestamp_in_sync_with_state(self):
        notification = Notification.objects.create(
            recipient=self.candidate,
            event_type=Notification.EventType.INTERVIEW_INVITATION,
            interview=self.interview,
        )
        read_at = timezone.now()
        notification.mark_read(at=read_at)
        notification.refresh_from_db()
        self.assertTrue(notification.is_read)
        self.assertEqual(notification.read_at, read_at)
        notification.mark_unread()
        notification.refresh_from_db()
        self.assertFalse(notification.is_read)
        self.assertIsNone(notification.read_at)

    def test_event_type_requires_its_matching_product_reference(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Notification.objects.create(
                recipient=self.candidate,
                event_type=Notification.EventType.INTERVIEW_CANCELLED,
                application=self.application,
            )
        with self.assertRaises(IntegrityError), transaction.atomic():
            Notification.objects.create(
                recipient=self.candidate,
                event_type=Notification.EventType.APPLICATION_STATUS_CHANGED,
                interview=self.interview,
            )

    def test_read_state_requires_a_timestamp_only_when_read(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Notification.objects.create(
                recipient=self.candidate,
                event_type=Notification.EventType.APPLICATION_SUBMITTED,
                application=self.application,
                is_read=True,
            )
