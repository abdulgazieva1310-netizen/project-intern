from datetime import timedelta

from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.models import (
    Application,
    CandidateDocument,
    Company,
    EmployerMembership,
    Notification,
    User,
    Vacancy,
)


class NotificationAPITests(TestCase):
    def setUp(self):
        self.candidate = User.objects.create_user(
            "notification-api-candidate@example.com", role=User.Role.CANDIDATE
        )
        self.other_candidate = User.objects.create_user(
            "notification-api-other@example.com", role=User.Role.CANDIDATE
        )
        self.employer = User.objects.create_user(
            "notification-api-employer@example.com", role=User.Role.EMPLOYER
        )
        self.company = Company.objects.create(name="Notification API Company")
        EmployerMembership.objects.create(
            user=self.employer,
            company=self.company,
            role=EmployerMembership.PermissionRole.RECRUITER,
        )
        self.vacancy = Vacancy.objects.create(
            company=self.company,
            created_by=self.employer,
            title="Junior Developer",
            description="Build software.",
            opportunity_type=Vacancy.OpportunityType.JUNIOR,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            status=Vacancy.Status.APPROVED,
            application_deadline=timezone.localdate() + timedelta(days=5),
        )
        document = CandidateDocument.objects.create(
            user=self.candidate,
            object_key="candidate-documents/notification-api-resume",
            filename="resume.pdf",
            content_type="application/pdf",
            size=100,
        )
        self.application = Application.objects.create(
            candidate=self.candidate, vacancy=self.vacancy, cv_document=document,
        )
        self.first = Notification.objects.create(
            recipient=self.candidate,
            event_type=Notification.EventType.APPLICATION_SUBMITTED,
            application=self.application,
        )
        self.second = Notification.objects.create(
            recipient=self.candidate,
            event_type=Notification.EventType.APPLICATION_STATUS_CHANGED,
            application=self.application,
        )
        self.private = Notification.objects.create(
            recipient=self.other_candidate,
            event_type=Notification.EventType.APPLICATION_SUBMITTED,
            application=self.application,
        )
        self.client = APIClient()

    @property
    def list_url(self):
        return reverse("notifications")

    def state_url(self, notification=None):
        return reverse("notification-read-state", args=[(notification or self.first).pk])

    def test_authenticated_user_lists_only_their_notifications_and_authorized_target_link(self):
        self.client.force_authenticate(self.candidate)
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 2)
        self.assertEqual({row["id"] for row in response.data["results"]}, {self.first.pk, self.second.pk})
        self.assertTrue(all(row["href"] == f"/applications/{self.application.pk}/" for row in response.data["results"]))
        self.assertNotIn(self.private.pk, {row["id"] for row in response.data["results"]})
        self.assertNotIn(self.candidate.email, str(response.data))

    def test_recipient_can_mark_read_and_unread_and_filter_by_state(self):
        self.client.force_authenticate(self.candidate)
        marked_read = self.client.patch(self.state_url(), {"is_read": True}, format="json")
        self.assertEqual(marked_read.status_code, 200)
        self.assertTrue(marked_read.data["is_read"])
        self.assertTrue(marked_read.data["read_at"])
        unread = self.client.get(self.list_url, {"unread_only": "true"})
        self.assertEqual([row["id"] for row in unread.data["results"]], [self.second.pk])
        marked_unread = self.client.patch(self.state_url(), {"is_read": False}, format="json")
        self.assertEqual(marked_unread.status_code, 200)
        self.assertFalse(marked_unread.data["is_read"])
        self.assertIsNone(marked_unread.data["read_at"])

    def test_user_cannot_list_or_change_another_recipients_notifications(self):
        self.client.force_authenticate(self.other_candidate)
        own_feed = self.client.get(self.list_url)
        self.assertEqual(own_feed.data["count"], 1)
        self.assertIsNone(own_feed.data["results"][0]["href"])
        self.assertEqual(self.client.patch(self.state_url(), {"is_read": True}, format="json").status_code, 404)
        self.assertEqual(self.client.get(self.state_url()).status_code, 405)

    def test_employer_link_requires_active_membership_for_related_company(self):
        employer_notification = Notification.objects.create(
            recipient=self.employer,
            event_type=Notification.EventType.APPLICATION_STATUS_CHANGED,
            application=self.application,
        )
        self.client.force_authenticate(self.employer)
        response = self.client.get(self.list_url)
        self.assertEqual(response.data["results"][0]["href"], "/")
        EmployerMembership.objects.filter(user=self.employer, company=self.company).update(is_active=False)
        response = self.client.get(self.list_url)
        row = next(item for item in response.data["results"] if item["id"] == employer_notification.pk)
        self.assertIsNone(row["href"])

    def test_invalid_read_state_requests_and_anonymous_access_are_rejected(self):
        self.client.force_authenticate(self.candidate)
        for payload in ({}, {"is_read": "true"}, {"is_read": True, "event_type": "application_submitted"}):
            response = self.client.patch(self.state_url(), payload, format="json")
            self.assertEqual(response.status_code, 400)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(self.list_url).status_code, 401)
        self.assertEqual(self.client.patch(self.state_url(), {"is_read": True}, format="json").status_code, 401)
