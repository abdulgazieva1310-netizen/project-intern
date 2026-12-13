from datetime import timedelta
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

from cryptography.fernet import Fernet
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.microsoft_calendar import MICROSOFT_OAUTH_SESSION_KEY, _encrypt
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
    MICROSOFT_GRAPH_CLIENT_ID="microsoft-client-id",
    MICROSOFT_GRAPH_CLIENT_SECRET="microsoft-client-secret",
    MICROSOFT_GRAPH_TENANT="common",
    MICROSOFT_GRAPH_REDIRECT_URI="https://api.example.test/api/calendar/microsoft/callback/",
    CALENDAR_CREDENTIALS_ENCRYPTION_KEY=Fernet.generate_key().decode("ascii"),
    CELERY_TASK_ALWAYS_EAGER=False,
)
class MicrosoftCalendarTests(TestCase):
    def setUp(self):
        self.candidate = User.objects.create_user(
            "microsoft-candidate@example.test", role=User.Role.CANDIDATE
        )
        self.employer = User.objects.create_user(
            "microsoft-employer@example.test", role=User.Role.EMPLOYER
        )
        self.company = Company.objects.create(name="Microsoft Calendar Company")
        EmployerMembership.objects.create(
            user=self.employer,
            company=self.company,
            role=EmployerMembership.PermissionRole.OWNER,
        )
        vacancy = Vacancy.objects.create(
            company=self.company,
            created_by=self.employer,
            title="Platform Intern",
            description="Build a platform.",
            opportunity_type=Vacancy.OpportunityType.INTERNSHIP,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            status=Vacancy.Status.APPROVED,
        )
        document = CandidateDocument.objects.create(
            user=self.candidate,
            object_key="microsoft/test-resume",
            filename="resume.pdf",
            content_type="application/pdf",
            size=100,
        )
        application = Application.objects.create(
            candidate=self.candidate,
            vacancy=vacancy,
            cv_document=document,
        )
        start = timezone.now() + timedelta(days=4)
        self.interview = Interview.objects.create(
            application=application,
            created_by=self.employer,
            start_at=start,
            end_at=start + timedelta(hours=1),
            timezone_name="Asia/Almaty",
            notes="Discuss the project",
            meeting_url="https://meet.example.test/room",
            location="Main office",
        )
        self.connection = CalendarConnection.objects.create(
            user=self.candidate,
            provider=CalendarConnection.Provider.MICROSOFT,
            provider_account_id="microsoft-user-id",
            encrypted_credentials=_encrypt({
                "access_token": "access-token",
                "refresh_token": "refresh-token",
                "expires_at": 9999999999,
            }),
        )
        self.client = APIClient()

    def test_connect_uses_state_and_only_delegated_calendar_scopes(self):
        self.client.force_authenticate(self.candidate)
        response = self.client.get(reverse("microsoft-calendar-connect"))

        self.assertEqual(response.status_code, 302)
        parsed = urlparse(response["Location"])
        params = parse_qs(parsed.query)
        self.assertEqual(parsed.netloc, "login.microsoftonline.com")
        self.assertIn("Calendars.ReadWrite", params["scope"][0])
        self.assertIn("offline_access", params["scope"][0])
        self.assertNotIn("Mail.Read", params["scope"][0])
        self.assertTrue(self.client.session[MICROSOFT_OAUTH_SESSION_KEY])

    def test_callback_requires_matching_state_and_stores_ciphertext(self):
        self.client.force_authenticate(self.candidate)
        session = self.client.session
        session[MICROSOFT_OAUTH_SESSION_KEY] = "state-token"
        session.save()
        with patch(
            "domain.calendar_api.complete_microsoft_authorization",
            return_value=("microsoft-user-id", b"encrypted-microsoft-tokens"),
        ), patch("domain.calendar_api.sync_microsoft_calendar_interview.delay") as queued:
            invalid = self.client.get(reverse("microsoft-calendar-callback"), {
                "state": "wrong", "code": "authorization-code",
            })
            self.assertIn("microsoft-error", invalid["Location"])
            queued.assert_not_called()

            session = self.client.session
            session[MICROSOFT_OAUTH_SESSION_KEY] = "state-token"
            session.save()
            valid = self.client.get(reverse("microsoft-calendar-callback"), {
                "state": "state-token", "code": "authorization-code",
            })

        self.assertIn("microsoft-connected", valid["Location"])
        self.assertEqual(queued.call_count, 1)
        self.connection.refresh_from_db()
        self.assertEqual(self.connection.encrypted_credentials, b"encrypted-microsoft-tokens")
        self.assertEqual(self.connection.state, CalendarConnection.State.ACTIVE)

    def test_connection_list_is_user_scoped_and_identifies_the_provider(self):
        self.client.force_authenticate(self.candidate)
        response = self.client.get(reverse("calendar-connections"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["results"][0]["provider"], CalendarConnection.Provider.MICROSOFT)
        self.client.force_authenticate(self.employer)
        self.assertEqual(self.client.get(reverse("calendar-connections")).data["results"], [])

    def test_disconnect_clears_local_credentials_and_stops_future_syncs(self):
        self.client.force_authenticate(self.candidate)
        response = self.client.delete(reverse("microsoft-calendar-disconnect"))

        self.assertEqual(response.status_code, 204)
        self.connection.refresh_from_db()
        self.assertEqual(self.connection.state, CalendarConnection.State.REVOKED)
        self.assertEqual(bytes(self.connection.encrypted_credentials), b"")

    def test_sync_creates_updates_and_deletes_the_same_linked_event(self):
        calls = []

        def graph_request(connection, method, url, *, data=None):
            calls.append((method, url, data))
            if method == "POST":
                return 201, {"id": "immutable-graph-event-id"}
            return (204 if method == "DELETE" else 200), {}

        with patch("domain.microsoft_calendar._graph_request", side_effect=graph_request):
            from domain.microsoft_calendar import sync_interview

            sync_interview(self.connection.pk, self.interview.pk)
            sync_interview(self.connection.pk, self.interview.pk)
            self.assertEqual(CalendarEventLink.objects.filter(connection=self.connection).count(), 1)
            self.assertEqual([call[0] for call in calls], ["POST", "PATCH"])
            self.assertIn("transactionId", calls[0][2])
            self.assertNotIn("transactionId", calls[1][2])
            self.assertEqual(calls[0][2]["start"]["timeZone"], "UTC")
            self.assertIn("Platform Intern", calls[0][2]["subject"])

            self.interview.is_cancelled = True
            self.interview.cancelled_at = timezone.now()
            self.interview.save(update_fields=("is_cancelled", "cancelled_at"))
            sync_interview(self.connection.pk, self.interview.pk)

        self.assertEqual(calls[-1][0], "DELETE")
        self.assertFalse(CalendarEventLink.objects.filter(connection=self.connection).exists())

    def test_provider_failure_keeps_interview_and_sets_recoverable_sync_error(self):
        from domain.microsoft_calendar import sync_interview

        with patch("domain.microsoft_calendar._graph_request", return_value=(503, {})):
            with self.assertRaisesRegex(Exception, "event_create_failed"):
                sync_interview(self.connection.pk, self.interview.pk)

        self.assertTrue(Interview.objects.filter(pk=self.interview.pk).exists())
        self.connection.refresh_from_db()
        self.assertEqual(self.connection.sync_status, "error")
        self.assertEqual(self.connection.last_sync_error, "event_create_failed")

    def test_interview_update_queues_sync_for_active_microsoft_connections(self):
        self.interview.notes = "Updated interview notes"
        with patch("domain.microsoft_calendar.sync_microsoft_calendar_interview.delay") as queued:
            with self.captureOnCommitCallbacks(execute=True):
                self.interview.save(update_fields=("notes", "updated_at"))

        queued.assert_called_once_with(self.connection.pk, self.interview.pk)

    def test_revoked_refresh_token_marks_connection_revoked_without_losing_interview(self):
        self.connection.encrypted_credentials = _encrypt({
            "access_token": "expired-token",
            "refresh_token": "revoked-refresh-token",
            "expires_at": 0,
        })
        self.connection.save(update_fields=("encrypted_credentials",))
        from domain.microsoft_calendar import sync_interview

        with patch("domain.microsoft_calendar._form_post", return_value=(400, {"error": "invalid_grant"})):
            sync_interview(self.connection.pk, self.interview.pk)

        self.connection.refresh_from_db()
        self.assertEqual(self.connection.state, CalendarConnection.State.REVOKED)
        self.assertEqual(self.connection.last_sync_error, "authorization_revoked")
        self.assertTrue(Interview.objects.filter(pk=self.interview.pk).exists())

    def test_retry_only_queues_the_signed_in_candidates_interviews(self):
        self.client.force_authenticate(self.candidate)
        with patch("domain.calendar_api.sync_microsoft_calendar_interview.delay") as queued:
            response = self.client.post(reverse("microsoft-calendar-retry"), {}, format="json")

        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.data["queued"], 1)
        queued.assert_called_once_with(self.connection.pk, self.interview.pk)
