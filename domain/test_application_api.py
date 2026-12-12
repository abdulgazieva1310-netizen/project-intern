from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.models import (
    Application,
    ApplicationStatusEvent,
    CandidateDocument,
    Company,
    User,
    Vacancy,
)


class CandidateApplicationAPITests(TestCase):
    def setUp(self):
        self.candidate = User.objects.create_user(
            "apply-candidate@example.com", role=User.Role.CANDIDATE, email_verified=True
        )
        self.other_candidate = User.objects.create_user(
            "apply-other@example.com", role=User.Role.CANDIDATE, email_verified=True
        )
        self.employer = User.objects.create_user(
            "apply-employer@example.com", role=User.Role.EMPLOYER
        )
        self.company = Company.objects.create(
            name="Approved Company",
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )
        self.vacancy = self.make_vacancy("Open role")
        self.cv = self.make_document(self.candidate, "candidate-documents/cv")
        self.supporting = self.make_document(self.candidate, "candidate-documents/cert")
        self.other_cv = self.make_document(self.other_candidate, "candidate-documents/other")
        self.client = APIClient()
        self.client.force_authenticate(self.candidate)

    def make_vacancy(self, title, **overrides):
        fields = {
            "company": self.company,
            "created_by": self.employer,
            "title": title,
            "description": "Build useful software.",
            "opportunity_type": Vacancy.OpportunityType.JUNIOR,
            "work_format": Vacancy.WorkFormat.REMOTE,
            "employment_type": Vacancy.EmploymentType.FULL_TIME,
            "status": Vacancy.Status.APPROVED,
            "application_deadline": timezone.localdate(),
        }
        fields.update(overrides)
        return Vacancy.objects.create(**fields)

    @staticmethod
    def make_document(owner, key):
        return CandidateDocument.objects.create(
            user=owner, object_key=key, filename="resume.pdf",
            content_type="application/pdf", size=100,
        )

    @property
    def url(self):
        return reverse("candidate-applications")

    def payload(self, **overrides):
        data = {
            "vacancy_id": self.vacancy.pk,
            "cv_document_id": self.cv.pk,
        }
        data.update(overrides)
        return data

    def test_candidate_submits_with_optional_materials_and_sees_application_in_list(self):
        response = self.client.post(self.url, self.payload(
            portfolio_links=["https://portfolio.example", "https://github.com/candidate"],
            supporting_document_ids=[self.supporting.pk],
        ), format="json")
        self.assertEqual(response.status_code, 201, response.data)
        application = Application.objects.get(pk=response.data["id"])
        self.assertEqual(application.status, Application.Status.APPLIED)
        self.assertEqual(application.cv_document, self.cv)
        self.assertEqual(application.portfolio_links, [
            "https://portfolio.example", "https://github.com/candidate",
        ])
        self.assertEqual(list(application.supporting_documents.all()), [self.supporting])
        self.assertLessEqual(application.submitted_at, timezone.now())
        event = ApplicationStatusEvent.objects.get(application=application)
        self.assertEqual(event.previous_status, "")
        self.assertEqual(event.new_status, Application.Status.APPLIED)
        self.assertEqual(event.actor, self.candidate)

        listed = self.client.get(self.url)
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.data["count"], 1)
        self.assertEqual(listed.data["results"][0]["id"], application.pk)
        self.assertEqual(listed.data["results"][0]["vacancy"]["title"], "Open role")
        self.assertNotIn("object_key", listed.data["results"][0]["cv_document"])
        self.client.force_authenticate(self.other_candidate)
        self.assertEqual(self.client.get(self.url).data["results"], [])

    def test_duplicate_application_returns_clear_conflict(self):
        first = self.client.post(self.url, self.payload(), format="json")
        duplicate = self.client.post(self.url, self.payload(), format="json")
        self.assertEqual(first.status_code, 201)
        self.assertEqual(duplicate.status_code, 409)
        self.assertIn("already applied", duplicate.data["detail"])
        self.assertEqual(Application.objects.count(), 1)

    def test_pending_rejected_closed_expired_past_deadline_and_unapproved_are_rejected(self):
        unavailable = [
            self.make_vacancy(f"{status}-role", status=status)
            for status in (
                Vacancy.Status.DRAFT, Vacancy.Status.PENDING_REVIEW,
                Vacancy.Status.REJECTED, Vacancy.Status.CLOSED, Vacancy.Status.EXPIRED,
            )
        ]
        unavailable.append(self.make_vacancy(
            "past-deadline", application_deadline=timezone.localdate() - timedelta(days=1)
        ))
        unapproved_company = Company.objects.create(
            name="Pending company",
            verification_status=Company.VerificationStatus.PENDING,
            approval_status=Company.ApprovalStatus.PENDING,
        )
        unavailable.append(self.make_vacancy("unapproved", company=unapproved_company))
        for vacancy in unavailable:
            with self.subTest(vacancy=vacancy.title):
                response = self.client.post(self.url, self.payload(vacancy_id=vacancy.pk), format="json")
                self.assertEqual(response.status_code, 400)
                self.assertIn("vacancy_id", response.data)
        self.assertFalse(Application.objects.exists())

    def test_candidate_cannot_attach_another_users_cv_or_supporting_document(self):
        for data in (
            self.payload(cv_document_id=self.other_cv.pk),
            self.payload(supporting_document_ids=[self.other_cv.pk]),
        ):
            with self.subTest(data=data):
                response = self.client.post(self.url, data, format="json")
                self.assertEqual(response.status_code, 400)
        self.assertFalse(Application.objects.exists())

    def test_attached_cv_delete_conflicts_without_deleting_record_or_object(self):
        created = self.client.post(self.url, self.payload(), format="json")
        self.assertEqual(created.status_code, 201)
        with patch("domain.document_api.delete_object") as delete_object:
            response = self.client.delete(reverse("candidate-document", args=[self.cv.pk]))
        self.assertEqual(response.status_code, 409)
        self.assertIn("cannot be removed", response.data["detail"])
        self.assertTrue(CandidateDocument.objects.filter(pk=self.cv.pk).exists())
        delete_object.assert_not_called()

    def test_anonymous_and_wrong_role_users_cannot_submit_or_list_applications(self):
        anonymous = APIClient()
        self.assertGreaterEqual(anonymous.get(self.url).status_code, 400)
        self.assertGreaterEqual(
            anonymous.post(self.url, self.payload(), format="json").status_code, 400
        )
        self.client.force_authenticate(self.employer)
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertEqual(self.client.post(self.url, self.payload(), format="json").status_code, 403)
