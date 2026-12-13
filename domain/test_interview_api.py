from datetime import timedelta

from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.models import (
    Application,
    CandidateDocument,
    Company,
    EmailDelivery,
    EmployerMembership,
    Interview,
    Notification,
    User,
    Vacancy,
)


class InterviewAPITests(TestCase):
    def setUp(self):
        self.candidate = User.objects.create_user(
            "interview-api-candidate@example.com", role=User.Role.CANDIDATE
        )
        self.other_candidate = User.objects.create_user(
            "interview-api-other@example.com", role=User.Role.CANDIDATE
        )
        self.employer = User.objects.create_user(
            "interview-api-employer@example.com", role=User.Role.EMPLOYER
        )
        self.inactive_employer = User.objects.create_user(
            "interview-api-inactive@example.com", role=User.Role.EMPLOYER
        )
        self.unrelated_employer = User.objects.create_user(
            "interview-api-unrelated@example.com", role=User.Role.EMPLOYER
        )
        self.admin = User.objects.create_superuser(
            "interview-api-admin@example.com", password="test-password-110!"
        )
        self.company = Company.objects.create(name="Interview API Company")
        self.other_company = Company.objects.create(name="Other Interview Company")
        self.membership = EmployerMembership.objects.create(
            user=self.employer,
            company=self.company,
            role=EmployerMembership.PermissionRole.RECRUITER,
        )
        EmployerMembership.objects.create(
            user=self.inactive_employer,
            company=self.company,
            role=EmployerMembership.PermissionRole.RECRUITER,
            is_active=False,
        )
        EmployerMembership.objects.create(
            user=self.unrelated_employer,
            company=self.other_company,
            role=EmployerMembership.PermissionRole.RECRUITER,
        )
        self.vacancy = self.make_vacancy(self.company, "Interview role")
        self.other_vacancy = self.make_vacancy(self.other_company, "Other role")
        document = CandidateDocument.objects.create(
            user=self.candidate,
            object_key="candidate-documents/interview-api-resume",
            filename="resume.pdf",
            content_type="application/pdf",
            size=128,
        )
        self.application = Application.objects.create(
            candidate=self.candidate,
            vacancy=self.vacancy,
            cv_document=document,
            status=Application.Status.UNDER_REVIEW,
        )
        self.other_application = Application.objects.create(
            candidate=self.candidate,
            vacancy=self.other_vacancy,
            cv_document=document,
            status=Application.Status.UNDER_REVIEW,
        )
        self.client = APIClient()

    def make_vacancy(self, company, title):
        return Vacancy.objects.create(
            company=company,
            created_by=self.employer,
            title=title,
            description="Build useful software.",
            opportunity_type=Vacancy.OpportunityType.JUNIOR,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            status=Vacancy.Status.APPROVED,
        )

    def proposal(self, **overrides):
        start = timezone.now() + timedelta(days=2)
        payload = {
            "start_at": start.isoformat(),
            "end_at": (start + timedelta(hours=1)).isoformat(),
            "timezone_name": "Asia/Almaty",
            "meeting_url": "https://meet.example.test/room-1",
            "location": "",
            "notes": "Bring questions about the role.",
        }
        payload.update(overrides)
        return payload

    @property
    def list_url(self):
        return reverse("interviews")

    def create_url(self, application=None, company=None):
        return reverse("employer-create-interview", args=[
            (company or self.company).pk, (application or self.application).pk,
        ])

    def detail_url(self, interview):
        return reverse("interview-detail", args=[interview.pk])

    def update_url(self, interview, company=None):
        return reverse("employer-update-interview", args=[(company or self.company).pk, interview.pk])

    def response_url(self, interview):
        return reverse("candidate-interview-response", args=[interview.pk])

    def make_interview(self):
        response = self.client.post(self.create_url(), self.proposal(), format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return Interview.objects.get(pk=response.data["id"])

    def test_employer_creates_interview_with_timezone_aware_schedule_and_event_messages(self):
        self.client.force_authenticate(self.employer)
        response = self.client.post(self.create_url(), self.proposal(), format="json")
        self.assertEqual(response.status_code, 201, response.data)
        interview = Interview.objects.get(pk=response.data["id"])
        self.assertEqual(interview.application_id, self.application.pk)
        self.assertEqual(interview.created_by, self.employer)
        self.assertEqual(interview.response_status, Interview.ResponseStatus.PENDING)
        self.assertTrue(timezone.is_aware(interview.start_at))
        self.assertTrue(timezone.is_aware(interview.end_at))
        self.assertEqual(response.data["timezone_name"], "Asia/Almaty")
        self.assertEqual(response.data["meeting_url"], "https://meet.example.test/room-1")
        self.assertTrue(Notification.objects.filter(
            recipient=self.candidate,
            interview=interview,
            event_type=Notification.EventType.INTERVIEW_INVITATION,
        ).exists())
        self.assertTrue(EmailDelivery.objects.filter(
            recipient_email=self.candidate.email,
            event_type=EmailDelivery.EventType.INTERVIEW_INVITATION,
        ).exists())

    def test_schedule_requires_aware_future_timestamps_valid_timezone_and_meeting_details(self):
        self.client.force_authenticate(self.employer)
        start = timezone.now() + timedelta(days=1)
        invalid_payloads = (
            self.proposal(start_at=(start.replace(tzinfo=None)).isoformat()),
            self.proposal(start_at=(timezone.now() - timedelta(hours=1)).isoformat()),
            self.proposal(timezone_name="Mars/Olympus"),
            self.proposal(timezone_name="\x00"),
            self.proposal(meeting_url="", location=""),
            self.proposal(meeting_url="not-a-url"),
            self.proposal(end_at=(start - timedelta(minutes=1)).isoformat()),
            {**self.proposal(), "actor_id": self.employer.pk},
        )
        for payload in invalid_payloads:
            with self.subTest(payload=payload):
                response = self.client.post(self.create_url(), payload, format="json")
                self.assertEqual(response.status_code, 400)
        self.assertEqual(Interview.objects.count(), 0)

    def test_candidate_and_active_employer_can_read_but_unrelated_roles_cannot(self):
        self.client.force_authenticate(self.employer)
        interview = self.make_interview()
        self.assertEqual(self.client.get(self.detail_url(interview)).status_code, 200)

        self.client.force_authenticate(self.candidate)
        self.assertEqual(self.client.get(self.detail_url(interview)).status_code, 200)
        self.assertEqual(self.client.get(self.list_url).data["count"], 1)

        for user, expected in (
            (self.other_candidate, 404),
            (self.inactive_employer, 404),
            (self.unrelated_employer, 404),
            (self.admin, 404),
        ):
            self.client.force_authenticate(user)
            self.assertEqual(self.client.get(self.detail_url(interview)).status_code, expected)

    def test_candidate_accepts_or_declines_once_and_employer_update_resets_response(self):
        self.client.force_authenticate(self.employer)
        interview = self.make_interview()
        self.client.force_authenticate(self.candidate)
        accepted = self.client.post(
            self.response_url(interview), {"response_status": Interview.ResponseStatus.ACCEPTED}, format="json"
        )
        self.assertEqual(accepted.status_code, 200)
        self.assertEqual(accepted.data["response_status"], Interview.ResponseStatus.ACCEPTED)
        repeated = self.client.post(
            self.response_url(interview), {"response_status": Interview.ResponseStatus.DECLINED}, format="json"
        )
        self.assertEqual(repeated.status_code, 409)

        self.client.force_authenticate(self.employer)
        no_change = self.client.patch(
            self.update_url(interview), {"notes": interview.notes}, format="json"
        )
        self.assertEqual(no_change.status_code, 200)
        self.assertEqual(no_change.data["response_status"], Interview.ResponseStatus.ACCEPTED)
        updated = self.client.patch(
            self.update_url(interview),
            {"notes": "Please join five minutes early."},
            format="json",
        )
        self.assertEqual(updated.status_code, 200, updated.data)
        interview.refresh_from_db()
        self.assertEqual(interview.response_status, Interview.ResponseStatus.PENDING)
        self.assertEqual(interview.notes, "Please join five minutes early.")
        self.assertTrue(Notification.objects.filter(
            interview=interview, event_type=Notification.EventType.INTERVIEW_UPDATED
        ).exists())
        self.client.force_authenticate(self.candidate)
        declined = self.client.post(
            self.response_url(interview), {"response_status": Interview.ResponseStatus.DECLINED}, format="json"
        )
        self.assertEqual(declined.status_code, 200)
        self.assertEqual(declined.data["response_status"], Interview.ResponseStatus.DECLINED)

    def test_employer_can_update_and_cancel_only_for_an_active_company_membership(self):
        self.client.force_authenticate(self.employer)
        interview = self.make_interview()
        wrong_company = self.client.patch(
            self.update_url(interview, company=self.other_company), {"notes": "Unauthorized"}, format="json"
        )
        self.assertEqual(wrong_company.status_code, 403)

        for user in (self.inactive_employer, self.unrelated_employer, self.candidate, self.admin):
            self.client.force_authenticate(user)
            self.assertEqual(
                self.client.patch(self.update_url(interview), {"notes": "Unauthorized"}, format="json").status_code,
                403,
            )

        self.client.force_authenticate(self.employer)
        cancelled = self.client.post(reverse("employer-cancel-interview", args=[self.company.pk, interview.pk]), {}, format="json")
        self.assertEqual(cancelled.status_code, 200)
        self.assertTrue(cancelled.data["is_cancelled"])
        self.assertIsNotNone(cancelled.data["cancelled_at"])
        self.client.force_authenticate(self.candidate)
        self.assertEqual(
            self.client.post(
                self.response_url(interview), {"response_status": Interview.ResponseStatus.ACCEPTED}, format="json"
            ).status_code,
            409,
        )

    def test_candidate_cannot_propose_and_closed_applications_cannot_receive_interviews(self):
        self.client.force_authenticate(self.candidate)
        self.assertEqual(self.client.post(self.create_url(), self.proposal(), format="json").status_code, 403)
        self.client.force_authenticate(self.employer)
        for status in (Application.Status.ACCEPTED, Application.Status.REJECTED):
            self.application.status = status
            self.application.save(update_fields=("status",))
            response = self.client.post(self.create_url(), self.proposal(), format="json")
            self.assertEqual(response.status_code, 409)


    def test_interview_list_filters_by_timezone_aware_start_window(self):
        self.client.force_authenticate(self.employer)
        base = timezone.now() + timedelta(days=4)
        first = self.client.post(self.create_url(), self.proposal(
            start_at=base.isoformat(), end_at=(base + timedelta(hours=1)).isoformat(),
        ), format="json")
        second_start = base + timedelta(days=1)
        second = self.client.post(self.create_url(), self.proposal(
            start_at=second_start.isoformat(), end_at=(second_start + timedelta(hours=1)).isoformat(),
        ), format="json")
        self.assertEqual((first.status_code, second.status_code), (201, 201))
        self.client.force_authenticate(self.candidate)
        filtered = self.client.get(self.list_url, {
            "start_after": (base - timedelta(hours=1)).isoformat(),
            "start_before": (base + timedelta(hours=12)).isoformat(),
        })
        self.assertEqual(filtered.status_code, 200)
        self.assertEqual([row["id"] for row in filtered.data["results"]], [first.data["id"]])
        invalid = self.client.get(self.list_url, {"start_after": "2030-01-01T00:00:00"})
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("start_after", invalid.data)
