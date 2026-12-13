from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.models import CandidateSavedSearch, Company, User, Vacancy


class CandidateSavedSearchAPITests(TestCase):
    def setUp(self):
        self.candidate = User.objects.create_user(
            "saved-search@example.test", role=User.Role.CANDIDATE
        )
        self.other_candidate = User.objects.create_user(
            "other-saved-search@example.test", role=User.Role.CANDIDATE
        )
        self.client = APIClient()
        self.client.force_authenticate(self.candidate)
        self.list_url = reverse("candidate-saved-searches")

    def test_candidate_can_create_list_update_and_delete_search(self):
        created = self.client.post(self.list_url, {
            "name": "Remote Python",
            "criteria": {"q": "python", "work_format": "remote", "skills": ["Python"]},
        }, format="json")
        self.assertEqual(created.status_code, 201)
        self.assertIn("/api/vacancies/?", created.data["search_url"])
        saved_search_id = created.data["id"]
        detail_url = reverse("candidate-saved-search", args=(saved_search_id,))

        listed = self.client.get(self.list_url)
        self.assertEqual(listed.data["count"], 1)
        self.assertEqual(listed.data["results"][0]["criteria"]["skills"], ["Python"])

        updated = self.client.patch(detail_url, {
            "name": "Remote Django", "criteria": {"work_format": "remote"},
        }, format="json")
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.data["name"], "Remote Django")
        self.assertEqual(updated.data["criteria"], {"work_format": "remote"})

        self.assertEqual(self.client.delete(detail_url).status_code, 204)
        self.assertFalse(CandidateSavedSearch.objects.filter(pk=saved_search_id).exists())

    def test_saved_search_is_private_and_invalid_criteria_are_rejected(self):
        created = self.client.post(self.list_url, {
            "name": "Remote", "criteria": {"work_format": "remote"},
        }, format="json")
        detail_url = reverse("candidate-saved-search", args=(created.data["id"],))

        invalid = self.client.post(self.list_url, {
            "name": "Invalid", "criteria": {"salary_min": "100"},
        }, format="json")
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("salary_currency", invalid.data)

        self.client.force_authenticate(self.other_candidate)
        self.assertEqual(self.client.get(self.list_url).data["count"], 0)
        self.assertEqual(self.client.patch(detail_url, {"name": "Stolen"}, format="json").status_code, 404)
        self.assertEqual(self.client.delete(detail_url).status_code, 404)

    def test_saved_search_url_reapplies_criteria_to_public_vacancies(self):
        employer = User.objects.create_user("saved-search-employer@example.test", role=User.Role.EMPLOYER)
        company = Company.objects.create(
            name="Searchable Company",
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )
        matching = Vacancy.objects.create(
            company=company,
            created_by=employer,
            title="Python Internship",
            description="Build services.",
            required_skills=["Python", "Django"],
            opportunity_type=Vacancy.OpportunityType.INTERNSHIP,
            experience_required=False,
            salary_min="1000.00",
            salary_max="2000.00",
            salary_currency="USD",
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            application_deadline=timezone.localdate() + timedelta(days=5),
            english_requirement=Vacancy.EnglishRequirement.INTERMEDIATE,
            status=Vacancy.Status.APPROVED,
        )
        Vacancy.objects.create(
            company=company,
            created_by=employer,
            title="Python Internship, onsite",
            description="Build services.",
            required_skills=["Python", "Django"],
            opportunity_type=Vacancy.OpportunityType.INTERNSHIP,
            experience_required=False,
            work_format=Vacancy.WorkFormat.ONSITE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            application_deadline=timezone.localdate() + timedelta(days=5),
            english_requirement=Vacancy.EnglishRequirement.INTERMEDIATE,
            status=Vacancy.Status.APPROVED,
        )

        saved = self.client.post(self.list_url, {
            "name": "Remote Python",
            "criteria": {
                "q": "Python",
                "work_format": "remote",
                "skills": ["Python", "Django"],
                "deadline_to": (timezone.localdate() + timedelta(days=10)).isoformat(),
            },
        }, format="json")
        self.assertEqual(saved.status_code, 201, saved.data)
        query = parse_qs(urlsplit(saved.data["search_url"]).query)
        results = self.client.get(reverse("public-vacancies"), query)
        self.assertEqual(results.status_code, 200, results.data)
        self.assertEqual([row["id"] for row in results.data["results"]], [matching.pk])
