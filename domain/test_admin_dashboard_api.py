from django.test import TestCase
from django.urls import reverse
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


class AdminDashboardAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user("dashboard-admin@example.com", role=User.Role.ADMINISTRATOR)
        self.candidate = User.objects.create_user("dashboard-candidate@example.com", role=User.Role.CANDIDATE)
        self.employer = User.objects.create_user("dashboard-employer@example.com", role=User.Role.EMPLOYER)
        self.company = Company.objects.create(name="Dashboard Company")
        EmployerMembership.objects.create(
            user=self.employer, company=self.company, role=EmployerMembership.PermissionRole.OWNER,
        )
        self.vacancy = Vacancy.objects.create(
            company=self.company,
            created_by=self.employer,
            title="Junior Engineer",
            description="Build software.",
            opportunity_type=Vacancy.OpportunityType.JUNIOR,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            status=Vacancy.Status.PENDING_REVIEW,
        )
        self.document = CandidateDocument.objects.create(
            user=self.candidate,
            object_key="private/dashboard-cv",
            filename="private-cv.pdf",
            content_type="application/pdf",
            size=123,
        )
        self.application = Application.objects.create(
            candidate=self.candidate,
            vacancy=self.vacancy,
            cv_document=self.document,
            status=Application.Status.INTERVIEW,
        )
        CandidateProfile.objects.create(
            user=self.candidate,
            first_name="Private",
            last_name="Candidate",
            biography="Private profile text",
            skills=["Secret skill"],
        )

    def test_dashboard_endpoints_are_administrator_only(self):
        names = (
            "admin-dashboard-summary",
            "admin-dashboard-users",
            "admin-dashboard-employers",
            "admin-dashboard-vacancies",
        )
        for name in names:
            with self.subTest(endpoint=name):
                self.client.force_authenticate(None)
                self.assertEqual(self.client.get(reverse(name)).status_code, 401)
                self.client.force_authenticate(self.candidate)
                self.assertEqual(self.client.get(reverse(name)).status_code, 403)
                self.client.force_authenticate(self.employer)
                self.assertEqual(self.client.get(reverse(name)).status_code, 403)

    def test_summary_counts_persisted_vacancy_and_application_statuses(self):
        self.client.force_authenticate(self.admin)
        response = self.client.get(reverse("admin-dashboard-summary"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["users"], User.objects.count())
        self.assertEqual(response.data["employers"], 1)
        self.assertEqual(
            set(response.data["vacancies"]),
            {value for value, _label in Vacancy.Status.choices},
        )
        self.assertEqual(
            set(response.data["applications"]),
            {value for value, _label in Application.Status.choices},
        )
        self.assertEqual(response.data["vacancies"][Vacancy.Status.PENDING_REVIEW], 1)
        self.assertEqual(response.data["applications"][Application.Status.INTERVIEW], 1)
        self.assertEqual(response.data["applications"][Application.Status.APPLIED], 0)

    def test_paginated_lists_include_moderation_state_and_exclude_private_profile_and_cv_data(self):
        self.client.force_authenticate(self.admin)
        second_company = Company.objects.create(name="Second Dashboard Company")
        Vacancy.objects.create(
            company=second_company,
            created_by=self.employer,
            title="Second Junior Engineer",
            description="Build more software.",
            opportunity_type=Vacancy.OpportunityType.JUNIOR,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            status=Vacancy.Status.PENDING_REVIEW,
        )
        users = self.client.get(reverse("admin-dashboard-users"), {"page_size": 1})
        employers = self.client.get(reverse("admin-dashboard-employers"), {"page_size": 1})
        vacancies = self.client.get(reverse("admin-dashboard-vacancies"), {"page_size": 1})
        users_page_two = self.client.get(
            reverse("admin-dashboard-users"), {"page": 2, "page_size": 1}
        )
        employers_page_two = self.client.get(
            reverse("admin-dashboard-employers"), {"page": 2, "page_size": 1}
        )
        vacancies_page_two = self.client.get(
            reverse("admin-dashboard-vacancies"), {"page": 2, "page_size": 1}
        )

        self.assertEqual(users.status_code, 200)
        self.assertEqual(users.data["count"], 3)
        self.assertEqual(users.data["page_size"], 1)
        self.assertIsNotNone(users.data["next"])
        self.assertEqual(users_page_two.data["page"], 2)
        self.assertEqual(len(users_page_two.data["results"]), 1)
        self.assertEqual(employers.data["count"], 2)
        self.assertIsNotNone(employers.data["next"])
        self.assertEqual(employers_page_two.data["page"], 2)
        self.assertEqual(len(employers_page_two.data["results"]), 1)
        self.assertEqual(vacancies.data["count"], 2)
        self.assertIsNotNone(vacancies.data["next"])
        self.assertEqual(vacancies_page_two.data["page"], 2)
        self.assertEqual(len(vacancies_page_two.data["results"]), 1)
        self.assertEqual(set(users.data["results"][0]), {
            "id", "email", "role", "is_active", "email_verified", "date_joined",
        })
        self.assertEqual(employers.data["results"][0]["active_member_count"], 1)
        self.assertEqual(set(employers.data["results"][0]), {
            "id", "name", "verification_status", "approval_status", "active_member_count", "created_at",
        })
        vacancy = vacancies.data["results"][0]
        self.assertEqual(vacancy["status"], Vacancy.Status.PENDING_REVIEW)
        self.assertEqual(set(vacancy), {"id", "title", "company", "status", "created_at", "updated_at"})
        serialized = repr((
            users.data, users_page_two.data,
            employers.data, employers_page_two.data,
            vacancies.data, vacancies_page_two.data,
        ))
        self.assertNotIn("Private profile text", serialized)
        self.assertNotIn("Secret skill", serialized)
        self.assertNotIn("private-cv.pdf", serialized)
        self.assertNotIn("private/dashboard-cv", serialized)

    def test_invalid_page_parameters_are_rejected(self):
        self.client.force_authenticate(self.admin)
        response = self.client.get(reverse("admin-dashboard-users"), {"page_size": 101})
        self.assertEqual(response.status_code, 400)
        self.assertIn("page_size", response.data)
