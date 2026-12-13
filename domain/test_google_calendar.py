from datetime import timedelta
from unittest.mock import patch

from cryptography.fernet import Fernet
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.google_calendar import OAUTH_SESSION_KEY, _encrypt_credentials, sync_interview
from domain.models import (
    Application,
    CalendarConnection,
    CalendarEventLink,
    CandidateDocument,
    Company,
    EmployerMembership,
    Interview,
    User,
    Vacancy,
)


@override_settings(
    GOOGLE_CALENDAR_CLIENT_ID="client-id",
    GOOGLE_CALENDAR_CLIENT_SECRET="client-secret",
    GOOGLE_CALENDAR_REDIRECT_URI="https://app.example.test/api/calendar/google/callback/",
    CALENDAR_CREDENTIALS_ENCRYPTION_KEY=Fernet.generate_key().decode("ascii"),
    CELERY_TASK_ALWAYS_EAGER=False,
)
class GoogleCalendarTests(TestCase):
    def setUp(self):
        self.candidate = User.objects.create_user("calendar-candidate@example.com", role=User.Role.CANDIDATE)
        self.employer = User.objects.create_user("calendar-employer@example.com", role=User.Role.EMPLOYER)
        self.company = Company.objects.create(name="Calendar Company")
        EmployerMembership.objects.create(
            user=self.employer, company=self.company, role=EmployerMembership.PermissionRole.OWNER,
        )
        vacancy = Vacancy.objects.create(
            company=self.company, created_by=self.employer, title="Product Intern",
            description="Learn and build.", opportunity_type=Vacancy.OpportunityType.INTERNSHIP,
            work_format=Vacancy.WorkFormat.REMOTE, employment_type=Vacancy.EmploymentType.FULL_TIME,
            status=Vacancy.Status.APPROVED,
        )
        document = CandidateDocument.objects.create(
            user=self.candidate, object_key="calendar/test-resume", filename="resume.pdf",
            content_type="application/pdf", size=100,
        )
        application = Application.objects.create(candidate=self.candidate, vacancy=vacancy, cv_document=document)
        start = timezone.now() + timedelta(days=3)
        self.interview = Interview.objects.create(
            application=application, created_by=self.employer,
            start_at=start, end_at=start + timedelta(hours=1), timezone_name="Asia/Almaty",
            notes="Discuss the project", meeting_url="https://meet.example.test/room",
        )
        self.connection = CalendarConnection.objects.create(
            user=self.candidate, provider=CalendarConnection.Provider.GOOGLE,
            provider_account_id="google-subject", encrypted_credentials=_encrypt_credentials({
                "access_token": "access-token",
                "refresh_token": "refresh-token",
                "expires_at": 9999999999,
            }),
        )
        self.client = APIClient()

    def test_oauth_connect_uses_state_and_requested_limited_scopes(self):
        self.client.force_authenticate(self.candidate)
        response = self.client.get(reverse("google-calendar-connect"))
        self.assertEqual(response.status_code, 302)
        self.assertIn("calendar.events", response["Location"])
        self.assertNotIn("auth/calendar", response["Location"])
        self.assertIn("offline", response["Location"])
        self.assertTrue(self.client.session[OAUTH_SESSION_KEY])

    def test_callback_requires_matching_session_state_and_stores_only_ciphertext(self):
        self.client.force_authenticate(self.candidate)
        session = self.client.session
        session[OAUTH_SESSION_KEY] = "expected-state"
        session.save()
        with patch("domain.calendar_api.complete_authorization", return_value=("google-subject", b"encrypted-refresh-token")), \
             patch("domain.calendar_api.sync_google_calendar_interview.delay") as queued:
            response = self.client.get(reverse("google-calendar-callback"), {"state": "wrong", "code": "code"})
            self.assertEqual(response.status_code, 302)
            self.assertEqual(queued.call_count, 0)

            session = self.client.session
            session[OAUTH_SESSION_KEY] = "expected-state"
            session.save()
            response = self.client.get(reverse("google-calendar-callback"), {"state": "expected-state", "code": "code"})
        self.assertEqual(response.status_code, 302)
        self.assertIn("calendar=connected", response["Location"])
        self.assertEqual(queued.call_count, 1)
        self.connection.refresh_from_db()
        self.assertEqual(self.connection.encrypted_credentials, b"encrypted-refresh-token")
        self.assertEqual(self.connection.state, CalendarConnection.State.ACTIVE)

    def test_connections_are_private_to_the_signed_in_user(self):
        self.client.force_authenticate(self.employer)
        response = self.client.get(reverse("calendar-connections"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["results"], [])

    def test_disconnect_revokes_and_erases_server_side_credentials(self):
        self.client.force_authenticate(self.candidate)
        with patch("domain.google_calendar._form_post", return_value=(200, {})) as revoke:
            response = self.client.delete(reverse("google-calendar-disconnect"))
        self.assertEqual(response.status_code, 204)
        revoke.assert_called_once()
        self.connection.refresh_from_db()
        self.assertEqual(self.connection.state, CalendarConnection.State.REVOKED)
        self.assertEqual(bytes(self.connection.encrypted_credentials), b"")

    def test_sync_uses_one_provider_event_for_retries_and_deletes_on_cancellation(self):
        calls = []

        def provider_request(connection, method, url, *, data=None):
            calls.append((method, url, data))
            return (204 if method == "DELETE" else 200), {}

        with patch("domain.google_calendar._google_request", side_effect=provider_request):
            sync_interview(self.connection.pk, self.interview.pk)
            sync_interview(self.connection.pk, self.interview.pk)
            self.assertEqual(CalendarEventLink.objects.filter(connection=self.connection).count(), 1)
            self.assertEqual(calls[0][0], "POST")
            self.assertEqual(calls[1][0], "PUT")
            self.assertIn("Asia/Almaty", calls[0][2]["start"]["timeZone"])

            self.interview.is_cancelled = True
            self.interview.cancelled_at = timezone.now()
            self.interview.save(update_fields=("is_cancelled", "cancelled_at"))
            sync_interview(self.connection.pk, self.interview.pk)

        self.assertEqual(calls[-1][0], "DELETE")
        self.assertFalse(CalendarEventLink.objects.filter(connection=self.connection).exists())

    def test_retry_endpoint_only_queues_the_users_internal_interviews(self):
        self.client.force_authenticate(self.candidate)
        with patch("domain.calendar_api.sync_google_calendar_interview.delay") as queued:
            response = self.client.post(reverse("google-calendar-retry"), {}, format="json")
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.data["queued"], 1)
        queued.assert_called_once_with(self.connection.pk, self.interview.pk)

    def test_provider_failure_keeps_interview_and_exposes_recoverable_sync_error(self):
        with patch("domain.google_calendar._google_request", return_value=(503, {})):
            with self.assertRaisesRegex(Exception, "event_upsert_failed"):
                sync_interview(self.connection.pk, self.interview.pk)
        self.assertTrue(Interview.objects.filter(pk=self.interview.pk).exists())
        self.connection.refresh_from_db()
        self.assertEqual(self.connection.sync_status, "error")
        self.assertEqual(self.connection.last_sync_error, "event_upsert_failed")
        self.client.force_authenticate(self.candidate)
        status = self.client.get(reverse("calendar-connections"))
        self.assertEqual(status.data["results"][0]["sync_status"], "error")

    def test_expired_refresh_token_marks_connection_revoked_without_interview_changes(self):
        self.connection.encrypted_credentials = _encrypt_credentials({
            "access_token": "expired-access-token",
            "refresh_token": "refresh-token",
            "expires_at": 0,
        })
        self.connection.save(update_fields=("encrypted_credentials",))
        with patch("domain.google_calendar._form_post", return_value=(400, {"error": "invalid_grant"})):
            sync_interview(self.connection.pk, self.interview.pk)
        self.connection.refresh_from_db()
        self.assertEqual(self.connection.state, CalendarConnection.State.REVOKED)
        self.assertEqual(self.connection.last_sync_error, "authorization_revoked")
        self.assertTrue(Interview.objects.filter(pk=self.interview.pk).exists())
