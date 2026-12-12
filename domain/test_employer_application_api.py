from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.http import StreamingHttpResponse
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.models import (
    Application,
    CandidateDocument,
    CandidateProfile,
    Company,
    EmployerMembership,
    User,
    Vacancy,
)


class EmployerApplicationAPITests(TestCase):
    def setUp(self):
        self.candidate = User.objects.create_user(
            "review-candidate@example.com", role=User.Role.CANDIDATE
        )
        self.other_candidate = User.objects.create_user(
            "review-other-candidate@example.com", role=User.Role.CANDIDATE
        )
        self.reviewer = User.objects.create_user(
            "review-recruiter@example.com", role=User.Role.EMPLOYER
        )
        self.inactive_reviewer = User.objects.create_user(
            "inactive-reviewer@example.com", role=User.Role.EMPLOYER
        )
        self.unrelated_reviewer = User.objects.create_user(
            "unrelated-reviewer@example.com", role=User.Role.EMPLOYER
        )
        self.admin = User.objects.create_superuser(
            "review-admin@example.com", password="safe-test-password"
        )
        self.company = Company.objects.create(name="Reviewer Company")
        self.other_company = Company.objects.create(name="Other Reviewer Company")
        self.membership = EmployerMembership.objects.create(
            user=self.reviewer, company=self.company,
            role=EmployerMembership.PermissionRole.RECRUITER,
        )
        self.inactive_membership = EmployerMembership.objects.create(
            user=self.inactive_reviewer, company=self.company,
            role=EmployerMembership.PermissionRole.ADMIN, is_active=False,
        )
        EmployerMembership.objects.create(
            user=self.unrelated_reviewer, company=self.other_company,
            role=EmployerMembership.PermissionRole.RECRUITER,
        )
        self.vacancy = self.make_vacancy(self.company, "Company A role")
        self.other_vacancy = self.make_vacancy(self.other_company, "Company B role")
        self.cv = self.make_document(self.candidate, "candidate-documents/private-cv")
        self.supporting = self.make_document(self.candidate, "candidate-documents/supporting")
        self.application = self.make_application(self.vacancy, self.cv)
        self.application.supporting_documents.add(self.supporting)
        self.other_application = self.make_application(self.other_vacancy, self.cv)
        self.client = APIClient()

    def make_vacancy(self, company, title):
        return Vacancy.objects.create(
            company=company, created_by=self.reviewer, title=title,
            description="Build useful software.",
            opportunity_type=Vacancy.OpportunityType.JUNIOR,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            status=Vacancy.Status.APPROVED,
            application_deadline=timezone.localdate() + timedelta(days=5),
        )

    @staticmethod
    def make_document(owner, key):
        return CandidateDocument.objects.create(
            user=owner, object_key=key, filename="resume.pdf",
            content_type="application/pdf", size=128,
        )

    def make_application(self, vacancy, document):
        return Application.objects.create(
            candidate=self.candidate, vacancy=vacancy, cv_document=document,
        )

    @property
    def list_url(self):
        return reverse("employer-applications", args=[self.company.pk])

    def cv_url(self, application=None):
        return reverse("employer-application-cv", args=[
            self.company.pk, (application or self.application).pk,
        ])

    def test_active_company_member_lists_only_company_applications_and_private_profile_fields(self):
        self.client.force_authenticate(self.reviewer)
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["count"], 1)
        row = response.data["results"][0]
        self.assertEqual(row["id"], self.application.pk)
        self.assertEqual(row["vacancy"]["title"], self.vacancy.title)
        self.assertEqual(row["candidate_profile"], {})
        self.assertEqual(row["cv_document"]["filename"], self.cv.filename)
        serialized = str(response.data)
        self.assertNotIn(self.cv.object_key, serialized)
        self.assertNotIn(self.supporting.object_key, serialized)
        self.assertNotIn("download_url", serialized)
        self.assertNotIn("signed_url", serialized)

    def test_list_filters_by_company_vacancy_and_status(self):
        self.client.force_authenticate(self.reviewer)
        filtered = self.client.get(self.list_url, {
            "vacancy_id": self.vacancy.pk,
            "status": Application.Status.APPLIED,
        })
        self.assertEqual(filtered.status_code, 200)
        self.assertEqual([row["id"] for row in filtered.data["results"]], [self.application.pk])
        other_vacancy = self.client.get(self.list_url, {"vacancy_id": self.other_vacancy.pk})
        self.assertEqual(other_vacancy.data["results"], [])
        invalid = self.client.get(self.list_url, {"status": "unknown"})
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("status", invalid.data)

    def test_candidate_profile_exposes_only_explicitly_visible_sections(self):
        profile = CandidateProfile.objects.create(
            user=self.candidate,
            first_name="Private First",
            last_name="Private Last",
            biography="Hidden biography",
            skills=["Python"],
            visible_to_employers=True,
            employer_visible_sections=["skills"],
        )
        self.client.force_authenticate(self.reviewer)
        payload = self.client.get(self.list_url).data["results"][0]["candidate_profile"]
        self.assertEqual(payload, {"skills": ["Python"]})
        self.assertNotIn(profile.first_name, str(payload))
        self.assertNotIn(profile.biography, str(payload))

    @patch("domain.employer_application_api.open_object")
    def test_active_company_member_streams_only_the_application_selected_cv(self, open_object):
        source = MagicMock()
        source.read.side_effect = (b"private CV bytes", b"")
        open_object.return_value = source
        self.client.force_authenticate(self.reviewer)
        response = self.client.get(self.cv_url())
        self.assertEqual(response.status_code, 200)
        self.assertIsInstance(response, StreamingHttpResponse)
        self.assertEqual(b"".join(response.streaming_content), b"private CV bytes")
        self.assertEqual(response["Cache-Control"], "private, no-store")
        self.assertEqual(response["X-Content-Type-Options"], "nosniff")
        open_object.assert_called_once_with(self.cv.object_key)

    def test_only_company_member_can_download_cv_attached_to_an_application_in_the_company(self):
        self.client.force_authenticate(self.reviewer)
        wrong_company = self.client.get(reverse("employer-application-cv", args=[
            self.company.pk, self.other_application.pk,
        ]))
        self.assertEqual(wrong_company.status_code, 404)
        unknown_application = self.client.get(reverse("employer-application-cv", args=[
            self.company.pk, 999999,
        ]))
        self.assertEqual(unknown_application.status_code, 404)

    @patch("domain.employer_application_api.open_object")
    def test_unrelated_inactive_nonmember_candidate_and_admin_reviewers_are_denied(self, open_object):
        cases = (
            (self.unrelated_reviewer, 403),
            (self.inactive_reviewer, 403),
            (self.other_candidate, 403),
            (self.candidate, 403),
            (self.admin, 403),
        )
        for user, expected in cases:
            self.client.force_authenticate(user)
            with self.subTest(user=user.role, expected=expected):
                self.assertEqual(self.client.get(self.list_url).status_code, expected)
                self.assertEqual(self.client.get(self.cv_url()).status_code, expected)

        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(self.list_url).status_code, 401)
        self.assertEqual(self.client.get(self.cv_url()).status_code, 401)
        open_object.assert_not_called()
