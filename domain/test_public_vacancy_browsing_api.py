from datetime import timedelta

from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.models import Company, User, Vacancy, VacancySource


class PublicVacancyBrowsingAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.employer = User.objects.create_user(
            "public-vacancies@example.com", role=User.Role.EMPLOYER
        )
        self.company = Company.objects.create(
            name="Northstar Systems",
            description="A public company profile.",
            website="https://northstar.example",
            size=Company.Size.SMALL_11_50,
            headquarters_city="Almaty",
            headquarters_country="Kazakhstan",
            locations=[{"city": "Astana", "country": "Kazakhstan"}],
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )

    def test_import_requires_permission_and_active_listing(self):
        source = VacancySource.objects.create(
            company=self.company, created_by=self.employer, provider="greenhouse",
            url="https://boards-api.greenhouse.io/v1/boards/demo/jobs?content=true",
        )
        row = self.make_vacancy(source=source, source_url="https://job-boards.greenhouse.io/demo/jobs/1")
        detail = f"/api/vacancies/{row.pk}/"
        self.assertEqual(self.client.get(detail).status_code, 404)
        source.permission_verified_at = source.last_fetched_at = timezone.now()
        source.save()
        for data in (self.client.get(detail).data, self.client.get("/api/vacancies/").data["results"][0]):
            self.assertEqual(data["source_type"], "ats")
            self.assertEqual(data["source_name"], "Greenhouse")
            self.assertEqual(data["source_url"], row.source_url)
            self.assertFalse(data["application_delivery_verified"])
            self.assertNotIn("created_by", data)
        row.source_active = False
        row.save()
        self.assertEqual(self.client.get(detail).status_code, 404)

    def make_vacancy(self, **overrides):
        fields = {
            "company": self.company,
            "created_by": self.employer,
            "title": "Junior Python Developer",
            "description": "Build applications for our platform team.",
            "required_skills": ["Python", "Django"],
            "opportunity_type": Vacancy.OpportunityType.JUNIOR,
            "experience_required": False,
            "salary_min": "1000.00",
            "salary_max": "2000.00",
            "salary_currency": "USD",
            "city": "Almaty",
            "country": "Kazakhstan",
            "work_format": Vacancy.WorkFormat.HYBRID,
            "employment_type": Vacancy.EmploymentType.FULL_TIME,
            "application_deadline": timezone.localdate() + timedelta(days=10),
            "english_requirement": Vacancy.EnglishRequirement.INTERMEDIATE,
            "position_count": 2,
            "status": Vacancy.Status.APPROVED,
        }
        fields.update(overrides)
        return Vacancy.objects.create(**fields)

    @property
    def list_url(self):
        return reverse("public-vacancies")

    def test_paginated_contract_defaults_stable_order_bounds_and_out_of_range(self):
        oldest = self.make_vacancy(title="Oldest")
        middle = self.make_vacancy(title="Middle")
        newest = self.make_vacancy(title="Newest")

        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(set(response.data), {"count", "page", "page_size", "next", "previous", "results"})
        self.assertEqual((response.data["count"], response.data["page"], response.data["page_size"]), (3, 1, 20))
        self.assertIsNone(response.data["previous"])
        self.assertIsNone(response.data["next"])
        self.assertEqual([item["title"] for item in response.data["results"]], [newest.title, middle.title, oldest.title])

        for param, value in (("page", "0"), ("page", "nope"), ("page_size", "0"), ("page_size", "101"), ("page_size", "2.5")):
            with self.subTest(param=param, value=value):
                invalid = self.client.get(self.list_url, {param: value})
                self.assertEqual(invalid.status_code, 400)
                self.assertIn(param, invalid.data)

        first = self.client.get(self.list_url, {"page_size": 2})
        self.assertEqual(first.data["next"], 2)
        self.assertIsNone(first.data["previous"])
        second = self.client.get(self.list_url, {"page": 2, "page_size": 2})
        self.assertEqual(second.data["previous"], 1)
        self.assertIsNone(second.data["next"])
        beyond = self.client.get(self.list_url, {"page": 4, "page_size": 1})
        self.assertEqual(beyond.data["results"], [])
        self.assertEqual(beyond.data["count"], 3)
        far_beyond = self.client.get(self.list_url, {"page": "9" * 100, "page_size": 1})
        self.assertEqual(far_beyond.status_code, 200)
        self.assertEqual(far_beyond.data["results"], [])

    def test_each_core_filter_and_combined_filters_use_and_semantics(self):
        match = self.make_vacancy(
            title="Platform Engineer",
            description="Build a service",
            opportunity_type=Vacancy.OpportunityType.INTERNSHIP,
            experience_required=True,
            work_format=Vacancy.WorkFormat.REMOTE,
            city="Astana",
            country="Kazakhstan",
        )
        other = self.make_vacancy(
            title="Platform Analyst", work_format=Vacancy.WorkFormat.ONSITE,
            city="Toronto", country="Canada",
        )
        filters = (
            ("q", "  NORTHSTAR ", [match, Vacancy.objects.get(title="Platform Analyst")]),
            ("q", "engineer", [match]),
            ("q", "build a service", [match]),
            ("country", " KAZAKH ", [match]),
            ("city", "asta", [match]),
            ("work_format", "remote", [match]),
            ("opportunity_type", "internship", [match]),
            ("experience_required", "TRUE", [match]),
        )
        for field, value, expected in filters:
            with self.subTest(field=field, value=value):
                response = self.client.get(self.list_url, {field: value})
                self.assertEqual(response.status_code, 200)
                self.assertEqual({row["id"] for row in response.data["results"]}, {item.pk for item in expected})

        combined = self.client.get(self.list_url, {
            "q": "platform", "country": "kaza", "city": "asta",
            "work_format": "remote", "opportunity_type": "internship",
            "experience_required": "true",
        })
        self.assertEqual([row["id"] for row in combined.data["results"]], [match.pk])
        no_match = self.client.get(self.list_url, {
            "q": "platform", "work_format": "hybrid", "experience_required": "true",
        })
        self.assertEqual(no_match.data["results"], [])
        blank = self.client.get(self.list_url, {"q": "   ", "city": " "})
        self.assertEqual(blank.data["count"], 2)

    def test_invalid_filter_values_return_field_errors(self):
        invalid_filters = (
            ("work_format", "remote-ish"),
            ("opportunity_type", "contract"),
            ("experience_required", "sometimes"),
            ("q", "x" * 101),
            ("city", "x" * 121),
            ("country", "x" * 121),
            ("salary_min", "-1"),
            ("salary_max", "1.001"),
            ("salary_currency", "US"),
            ("skills", "Python," + "x" * 101),
            ("deadline_from", "2026-02-30"),
            ("employment_type", "internship"),
            ("english_requirement", "native"),
        )
        for field, value in invalid_filters:
            with self.subTest(field=field):
                response = self.client.get(self.list_url, {field: value})
                self.assertEqual(response.status_code, 400)
                self.assertIn(field, response.data)

    def test_advanced_filters_use_inclusive_salary_and_deadline_boundaries(self):
        today = timezone.localdate()
        match = self.make_vacancy(
            title="Boundary match", salary_min="1000.00", salary_max="2000.00",
            application_deadline=today, employment_type=Vacancy.EmploymentType.PART_TIME,
            english_requirement=Vacancy.EnglishRequirement.BASIC,
        )
        self.make_vacancy(title="Below salary", salary_min="2000.01", salary_max="3000.00")
        self.make_vacancy(title="Past deadline", application_deadline=today - timedelta(days=1))

        response = self.client.get(self.list_url, {
            "salary_min": "2000.00", "salary_max": "2000.00", "salary_currency": "usd",
            "deadline_from": today.isoformat(), "deadline_to": today.isoformat(),
            "employment_type": "part_time", "english_requirement": "basic",
        })

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual([row["id"] for row in response.data["results"]], [match.pk])

    def test_skill_filter_ignores_case_but_not_partial_names(self):
        python = self.make_vacancy(title="Py", required_skills=["Python", "Django"])
        self.make_vacancy(title="Py3", required_skills=["Python3"])

        response = self.client.get(self.list_url, {"skills": "pYTHON,django"})

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual([row["id"] for row in response.data["results"]], [python.pk])

    def test_skill_filter_requires_each_exact_skill_and_optional_values_remain_safe(self):
        exact = self.make_vacancy(title="C skill", required_skills=["C"])
        self.make_vacancy(title="C plus plus", required_skills=["C++"])
        open_ended = self.make_vacancy(
            title="Unspecified salary", salary_min=None, salary_max=None,
            salary_currency="USD", application_deadline=None,
        )

        exact_response = self.client.get(self.list_url, {"skills": "C"})
        self.assertEqual([row["id"] for row in exact_response.data["results"]], [exact.pk])
        combined = self.client.get(self.list_url, {
            "skills": "Python,Django", "salary_min": "2000", "salary_currency": "USD",
        })
        self.assertEqual(combined.status_code, 200, combined.data)
        self.assertIn(open_ended.pk, [row["id"] for row in combined.data["results"]])
        unfiltered = self.client.get(self.list_url)
        self.assertIn(open_ended.pk, [row["id"] for row in unfiltered.data["results"]])

    def test_public_list_and_detail_use_allowlists_and_no_authentication(self):
        vacancy = self.make_vacancy()
        rows = self.client.get(self.list_url).data["results"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(set(rows[0]), {
            "id", "title", "opportunity_type", "experience_required", "salary_min",
            "salary_max", "salary_currency", "city", "country", "work_format",
            "employment_type", "application_deadline", "english_requirement",
            "position_count", "company",
        })
        self.assertEqual(rows[0]["company"], {"id": self.company.pk, "name": self.company.name})
        detail = self.client.get(reverse("public-vacancy-detail", args=[vacancy.pk]))
        self.assertEqual(detail.status_code, 200, detail.data)
        self.assertEqual(set(detail.data), {
            "id", "company_id", "title", "description", "required_skills",
            "opportunity_type", "experience_required", "salary_min", "salary_max",
            "salary_currency", "city", "country", "work_format", "employment_type",
            "application_deadline", "english_requirement", "position_count", "company",
        })
        self.assertEqual(set(detail.data["company"]), {
            "id", "name", "description", "website", "size", "headquarters_city",
            "headquarters_country", "locations",
        })
        for private in ("status", "moderation_reason", "created_by", "moderation_history", "object_key"):
            self.assertNotIn(private, detail.data)

    def test_unavailable_vacancy_and_company_states_are_excluded_from_list_and_detail(self):
        visible = self.make_vacancy(title="Visible")
        excluded = [
            self.make_vacancy(title=f"status-{status}", status=status)
            for status in (
                Vacancy.Status.DRAFT, Vacancy.Status.PENDING_REVIEW,
                Vacancy.Status.REJECTED, Vacancy.Status.CLOSED, Vacancy.Status.EXPIRED,
            )
        ]
        past_deadline = self.make_vacancy(
            title="Past deadline", application_deadline=timezone.localdate() - timedelta(days=1)
        )
        unapproved_company = Company.objects.create(
            name="Pending Corporation",
            verification_status=Company.VerificationStatus.PENDING,
            approval_status=Company.ApprovalStatus.PENDING,
        )
        unapproved = self.make_vacancy(company=unapproved_company, title="Pending company")
        unverified_company = Company.objects.create(
            name="Unverified Corporation",
            verification_status=Company.VerificationStatus.UNVERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )
        unverified = self.make_vacancy(company=unverified_company, title="Unverified company")
        list_response = self.client.get(self.list_url)
        self.assertEqual([row["id"] for row in list_response.data["results"]], [visible.pk])
        for vacancy in [*excluded, past_deadline, unapproved, unverified]:
            with self.subTest(vacancy=vacancy.title):
                self.assertEqual(
                    self.client.get(reverse("public-vacancy-detail", args=[vacancy.pk])).status_code,
                    404,
                )
        today_deadline = self.make_vacancy(
            title="Deadline today", application_deadline=timezone.localdate()
        )
        self.assertIn(today_deadline.pk, [row["id"] for row in self.client.get(self.list_url).data["results"]])
