import json
from io import BytesIO
from types import SimpleNamespace
import zipfile
from unittest.mock import patch

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.cv_assessment import (
    DOCX_TYPE,
    PDF_TYPE,
    CVExtractionError,
    _validate_result,
    assess_cv_against_vacancy,
    extract_cv_text,
    redact_and_bound_cv_text,
)
from domain.models import CandidateDocument, Company, User, Vacancy
from domain.skills_matching import SkillsMatchError


def synthetic_docx(text):
    buffer = BytesIO()
    safe = (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )
    xml = (
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body><w:p><w:r><w:t>{safe}</w:t></w:r></w:p></w:body></w:document>"
    )
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("word/document.xml", xml)
    return buffer.getvalue()


def vacancy(*, skills=("Python",), description="Python is required."):
    return SimpleNamespace(
        title="Synthetic Intern",
        description=description,
        required_skills=list(skills),
    )


class CVExtractionTests(TestCase):
    def test_docx_extracts_text_and_redacts_contact_details(self):
        content = synthetic_docx("Email: candidate@example.test\nPython and Django projects")

        text, notes = extract_cv_text(content, DOCX_TYPE)

        self.assertIn("Python and Django projects", text)
        self.assertNotIn("candidate@example.test", text)
        self.assertIn("[PERSONAL DETAILS REDACTED]", text)
        self.assertTrue(notes)

    def test_encrypted_or_unreadable_cv_is_reported_without_content(self):
        with self.assertRaises(CVExtractionError):
            extract_cv_text(b"not a pdf", PDF_TYPE)

    def test_contact_only_cv_has_no_assessable_text(self):
        with self.assertRaises(CVExtractionError):
            extract_cv_text(synthetic_docx("Email: candidate@example.test"), DOCX_TYPE)

    def test_contact_data_and_text_length_are_bounded(self):
        text, notes = redact_and_bound_cv_text(
            "Email: person@example.test\nPhone: +1 555 222 1234\n" + ("Python work. " * 2000)
        )

        self.assertNotIn("person@example.test", text)
        self.assertNotIn("+1 555 222 1234", text)
        self.assertLessEqual(len(text), 14_000)
        self.assertGreaterEqual(len(notes), 1)


class CVEvidenceValidationTests(TestCase):
    def test_only_verbatim_citations_are_accepted_and_priority_is_derived(self):
        cv_text = "Built an API using Python."
        job = vacancy(
            skills=("Python",),
            description="Required: Python. Nice to have: Docker.",
        )
        vacancy_text = (
            "Title: Synthetic Intern\nStructured required skills:\n"
            "Required skill: Python\nVacancy description:\nRequired: Python. Nice to have: Docker."
        )
        response = {"requirements": [
            {
                "requirement": "Python",
                "status": "matched",
                "cv_evidence": "using Python",
                "vacancy_evidence": "Required skill: Python",
            },
            {
                "requirement": "Docker",
                "status": "gap",
                "cv_evidence": None,
                "vacancy_evidence": "Nice to have: Docker",
            },
        ]}

        items = _validate_result(response, cv_text, vacancy_text, job.required_skills)

        self.assertEqual(items[0]["priority"], "mandatory")
        self.assertEqual(items[0]["status"], "matched")
        self.assertEqual(items[1]["priority"], "preferred")
        self.assertEqual(items[1]["status"], "gap")

    def test_misleading_negative_evidence_falls_back_to_uncertain(self):
        cv_text = "No production experience with Python."
        payload = {
            "requirements": [{
                "requirement": "Python",
                "status": "matched",
                "cv_evidence": cv_text,
                "vacancy_evidence": "Required skill: Python",
            }]
        }
        with override_settings(OPENAI_API_KEY="test-key"):
            with patch("domain.cv_assessment.request_structured_output", return_value=payload):
                result = assess_cv_against_vacancy(cv_text, vacancy())

        self.assertEqual(result["source"], "rule_based")
        self.assertEqual(result["assessment_status"], "provider_fallback")
        self.assertEqual(result["evidence_items"][0]["status"], "uncertain")
        self.assertIn("negative or unclear", result["evidence_items"][0]["note"])

    def test_hallucinated_citations_are_rejected_and_use_text_only_fallback(self):
        cv_text = "Built a small Python project."
        payload = {
            "requirements": [{
                "requirement": "Python",
                "status": "matched",
                "cv_evidence": "Led a production Python platform",
                "vacancy_evidence": "Required skill: Python",
            }]
        }
        with override_settings(OPENAI_API_KEY="test-key"):
            with patch("domain.cv_assessment.request_structured_output", return_value=payload):
                result = assess_cv_against_vacancy(cv_text, vacancy())

        self.assertEqual(result["source"], "rule_based")
        self.assertEqual(result["evidence_items"][0]["cv_evidence"], "Python")
        self.assertIn("unsupported citations", result["uncertainty_notes"][-1])

    def test_provider_failure_returns_rule_based_evidence_and_clear_uncertainty(self):
        with override_settings(OPENAI_API_KEY="test-key"):
            with patch(
                "domain.cv_assessment.request_structured_output",
                side_effect=SkillsMatchError("provider_unavailable"),
            ):
                result = assess_cv_against_vacancy("Built a Python service.", vacancy())

        self.assertEqual(result["source"], "rule_based")
        self.assertEqual(result["assessment_status"], "provider_fallback")
        self.assertEqual(result["evidence_items"][0]["status"], "matched")
        self.assertTrue(any("AI evidence review was unavailable" in note for note in result["uncertainty_notes"]))

    def test_unreadable_cv_returns_insufficient_evidence_not_a_negative_match(self):
        result = assess_cv_against_vacancy("", vacancy(), cv_notes=["PDF text was unreadable."])

        self.assertEqual(result["assessment_status"], "insufficient_evidence")
        self.assertEqual(result["match_level"], "insufficient_data")
        self.assertEqual(result["evidence_items"][0]["status"], "uncertain")
        self.assertIsNone(result["evidence_items"][0]["cv_evidence"])
        self.assertIn("PDF text was unreadable.", result["uncertainty_notes"])


class CandidateCVAssessmentAPITests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.candidate = User.objects.create_user(
            "cv-candidate@example.test", role=User.Role.CANDIDATE
        )
        self.other_candidate = User.objects.create_user(
            "other-candidate@example.test", role=User.Role.CANDIDATE
        )
        employer = User.objects.create_user("cv-employer@example.test", role=User.Role.EMPLOYER)
        company = Company.objects.create(
            name="CV Assessment Company",
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )
        self.vacancy = Vacancy.objects.create(
            company=company,
            created_by=employer,
            title="Synthetic Python Intern",
            description="Required: Python. Nice to have: Docker.",
            required_skills=["Python"],
            opportunity_type=Vacancy.OpportunityType.INTERNSHIP,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            application_deadline=timezone.localdate(),
            status=Vacancy.Status.APPROVED,
        )
        self.url = reverse("candidate-vacancy-match", args=(self.vacancy.pk,))
        self.document = CandidateDocument.objects.create(
            user=self.candidate,
            object_key="candidate-documents/synthetic-cv",
            filename="synthetic-cv.docx",
            content_type=DOCX_TYPE,
            size=100,
        )
        self.foreign_document = CandidateDocument.objects.create(
            user=self.other_candidate,
            object_key="candidate-documents/foreign-cv",
            filename="foreign-cv.docx",
            content_type=DOCX_TYPE,
            size=100,
        )
        self.client.force_authenticate(self.candidate)

    def test_cv_request_requires_explicit_consent_and_owned_document(self):
        no_consent = self.client.post(
            self.url, {"cv_document_id": self.document.pk, "consent": False}, format="json"
        )
        foreign = self.client.post(
            self.url, {"cv_document_id": self.foreign_document.pk, "consent": True}, format="json"
        )

        self.assertEqual(no_consent.status_code, 400)
        self.assertEqual(foreign.status_code, 404)

    def test_consent_reads_only_the_candidates_own_document(self):
        result = {
            "match_level": "moderate",
            "matched_skills": ["Python"],
            "skill_gaps": [],
            "explanation": "Cited synthetic evidence.",
            "source": "rule_based",
            "notice": "Advisory.",
            "assessment_mode": "cv_evidence",
            "assessment_status": "provider_fallback",
            "evidence_items": [],
            "uncertainty_notes": [],
        }
        with (
            patch("domain.matching_api.open_object", return_value=BytesIO(b"private bytes")) as open_object,
            patch("domain.matching_api.extract_cv_text", return_value=("Python project evidence", [])) as extract,
            patch("domain.matching_api.assess_cv_against_vacancy", return_value=result) as assess,
        ):
            response = self.client.post(
                self.url,
                {"cv_document_id": self.document.pk, "consent": True},
                format="json",
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["assessment_mode"], "cv_evidence")
        open_object.assert_called_once_with(self.document.object_key)
        extract.assert_called_once_with(b"private bytes", DOCX_TYPE)
        assess.assert_called_once_with("Python project evidence", self.vacancy, cv_notes=[])

    def test_profile_skills_mode_does_not_read_a_cv(self):
        with (
            patch("domain.matching_api.open_object") as open_object,
            patch("domain.matching_api.match_candidate_to_vacancy") as matcher,
        ):
            matcher.return_value = {
                "match_level": "insufficient_data",
                "matched_skills": [],
                "skill_gaps": ["Python"],
                "explanation": "No profile skills.",
                "source": "rule_based",
            }
            response = self.client.post(self.url, {}, format="json")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["assessment_mode"], "profile_skills")
        open_object.assert_not_called()
