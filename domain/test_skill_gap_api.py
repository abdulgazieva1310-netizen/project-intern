from io import BytesIO
from unittest.mock import patch

from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from domain.cv_assessment import DOCX_TYPE
from domain.models import CandidateDocument, Company, User, Vacancy


class CandidateSkillGapAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.candidate = User.objects.create_user("skills-candidate@example.test", role=User.Role.CANDIDATE)
        self.other_candidate = User.objects.create_user("skills-other@example.test", role=User.Role.CANDIDATE)
        employer = User.objects.create_user("skills-employer@example.test", role=User.Role.EMPLOYER)
        self.company = Company.objects.create(
            name="Skill Gap Company",
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )
        self.document = CandidateDocument.objects.create(
            user=self.candidate,
            object_key="candidate-documents/skills-cv",
            filename="skills-cv.docx",
            content_type=DOCX_TYPE,
            size=100,
        )
        self.foreign_document = CandidateDocument.objects.create(
            user=self.other_candidate,
            object_key="candidate-documents/other-cv",
            filename="other-cv.docx",
            content_type=DOCX_TYPE,
            size=100,
        )
        self.employer = employer
        self.url = reverse("candidate-skill-gaps")
        self.client.force_authenticate(self.candidate)

    def make_vacancy(self, title, skills, *, status=Vacancy.Status.APPROVED, company=None):
        return Vacancy.objects.create(
            company=company or self.company,
            created_by=self.employer,
            title=title,
            description="Synthetic vacancy",
            required_skills=skills,
            opportunity_type=Vacancy.OpportunityType.INTERNSHIP,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            status=status,
        )

    def test_ranks_real_public_vacancy_counts_and_includes_free_learning_links(self):
        self.make_vacancy("First", ["Python", "Django", "Django"])
        self.make_vacancy("Second", ["Docker", "Django"])
        self.make_vacancy("Closed", ["Django", "Kubernetes"], status=Vacancy.Status.CLOSED)
        unverified = Company.objects.create(name="Unverified")
        self.make_vacancy("Private", ["Django", "Linux"], company=unverified)

        with (
            patch("domain.skill_gap_api.open_object", return_value=BytesIO(b"private cv bytes")),
            patch("domain.skill_gap_api.extract_cv_text", return_value=("Python developer experience", ["contacts redacted"])),
        ):
            response = self.client.post(
                self.url,
                {"cv_document_id": self.document.pk, "consent": True},
                format="json",
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["assessment_status"], "complete")
        self.assertEqual(response.data["active_vacancy_count"], 2)
        self.assertEqual(
            [(item["skill"], item["active_vacancies_unlocked"]) for item in response.data["missing_skills"]],
            [("Django", 2), ("Docker", 1)],
        )
        self.assertTrue(all(item["resources"][0]["free"] for item in response.data["missing_skills"]))
        self.assertEqual(response.data["cv_notes"], ["contacts redacted"])
        self.assertIn("missing phrase does not prove", response.data["uncertainty"])
        self.assertNotIn("ranked_vacancies", response.data)

    def test_optional_map_ranks_all_public_rows_with_distinct_skills_and_verbatim_evidence(self):
        cv = "Built a PYTHON service at Google.\nNo Django experience."
        low = self.make_vacancy("Partial", ["Python", "python", "Django", "Go"])
        for index in range(12):
            self.make_vacancy(f"No overlap {index}", ["CSS"])
        high = self.make_vacancy("Supported", ["Python"])
        self.make_vacancy("Empty", [])
        self.make_vacancy("Closed", ["Python"], status=Vacancy.Status.CLOSED)
        with (
            patch("domain.skill_gap_api.open_object", return_value=BytesIO(b"cv")) as read,
            patch("domain.skill_gap_api.extract_cv_text", return_value=(cv, [])) as extract,
        ):
            response = self.client.post(self.url, {
                "cv_document_id": self.document.pk, "consent": True, "include_vacancies": True,
            }, format="json")

        read.assert_called_once_with(self.document.object_key)
        extract.assert_called_once()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Cache-Control"], "private, no-store")
        ranked = response.data["ranked_vacancies"]
        self.assertEqual(len(ranked), 10)
        self.assertEqual([(r["id"], r["match_percent"]) for r in ranked[:2]], [(high.pk, 100), (low.pk, 33)])
        self.assertEqual([r["title"] for r in ranked[2:]], [f"No overlap {i}" for i in range(8)])
        self.assertEqual(ranked[1]["requirements"], [
            {"skill": "Python", "status": "matched", "cv_quote": "Built a PYTHON service at Google."},
            {"skill": "Django", "status": "uncertain", "cv_quote": "No Django experience."},
            {"skill": "Go", "status": "gap", "cv_quote": None},
        ])
        self.assertEqual(response.data["active_vacancy_count"], 15)

    def test_requires_explicit_consent_and_an_owned_document(self):
        no_consent = self.client.post(
            self.url, {"cv_document_id": self.document.pk, "consent": False, "include_vacancies": True}, format="json"
        )
        foreign = self.client.post(
            self.url, {"cv_document_id": self.foreign_document.pk, "consent": True, "include_vacancies": True}, format="json"
        )

        self.assertEqual(no_consent.status_code, 400)
        self.assertEqual(foreign.status_code, 404)

    def test_unreadable_cv_does_not_infer_missing_skills(self):
        from domain.cv_assessment import CVExtractionError

        with (
            patch("domain.skill_gap_api.open_object", return_value=BytesIO(b"private cv bytes")),
            patch("domain.skill_gap_api.extract_cv_text", side_effect=CVExtractionError("unreadable_docx")),
        ):
            response = self.client.post(
                self.url, {"cv_document_id": self.document.pk, "consent": True, "include_vacancies": True}, format="json"
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["assessment_status"], "insufficient_evidence")
        self.assertEqual(response.data["missing_skills"], [])
        self.assertEqual(response.data["ranked_vacancies"], [])
