"""Focused tests for the synthetic Kazakhstan IT demo vacancy dataset (#162)."""

from datetime import timedelta
from io import BytesIO
import io
import json
from unittest.mock import patch

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.cv_assessment import DOCX_TYPE
from domain.demo_dataset import DEMO_DESCRIPTION_NOTICE, DEMO_DOMAIN, DEMO_TITLE_PREFIX
from domain.models import (
    Application,
    CandidateDocument,
    CandidateFavorite,
    Company,
    EmailDelivery,
    User,
    Vacancy,
    VacancyModerationDecision,
    VacancySource,
)
from domain.tasks import queue_vacancy_deadline_reminders


class SeedDemoCommandTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def _create_real_records(self):
        real_admin = User.objects.create_user(
            email="real-admin@example.org",
            password="RealAdminPassword123!",
            role=User.Role.ADMINISTRATOR,
            email_verified=True,
        )
        real_employer = User.objects.create_user(
            email="real-employer@example.org",
            password="RealEmployerPassword123!",
            role=User.Role.EMPLOYER,
            email_verified=True,
        )
        real_candidate = User.objects.create_user(
            email="real-candidate@example.org",
            password="RealCandidatePassword123!",
            role=User.Role.CANDIDATE,
            email_verified=True,
        )
        real_company = Company.objects.create(
            name="Real Production Tech LLP",
            description="Production employer record.",
            website="https://real-prod-tech.example.org",
            headquarters_city="Almaty",
            headquarters_country="Kazakhstan",
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )
        real_vacancy = Vacancy.objects.create(
            company=real_company,
            created_by=real_employer,
            title="Real Junior Systems Engineer",
            description="Production vacancy listing.",
            required_skills=["Python", "Linux"],
            opportunity_type=Vacancy.OpportunityType.JUNIOR,
            experience_required=False,
            city="Almaty",
            country="Kazakhstan",
            work_format=Vacancy.WorkFormat.HYBRID,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            application_deadline=timezone.localdate() + timedelta(days=20),
            english_requirement=Vacancy.EnglishRequirement.INTERMEDIATE,
            status=Vacancy.Status.APPROVED,
        )
        return real_admin, real_employer, real_candidate, real_company, real_vacancy

    @override_settings(DEBUG=True, DEMO_VACANCIES_ENABLED=True)
    def test_seed_demo_is_diverse_clearly_labeled_idempotent_and_clears_cleanly(self):
        real_admin, _, real_candidate, real_company, real_vacancy = self._create_real_records()

        first_out = io.StringIO()
        call_command("seed_demo", stdout=first_out)
        first_manifest = json.loads(first_out.getvalue())

        self.assertEqual(first_manifest["domain"], DEMO_DOMAIN)
        self.assertGreaterEqual(first_manifest["total_vacancies"], 10)
        self.assertLessEqual(first_manifest["total_vacancies"], 15)
        self.assertEqual(first_manifest["vacancies_created"], first_manifest["total_vacancies"])
        self.assertEqual(first_manifest["vacancies_updated"], 0)

        demo_vacancies = list(Vacancy.objects.filter(is_demo=True).select_related("company"))
        self.assertEqual(len(demo_vacancies), first_manifest["total_vacancies"])

        # Every synthetic vacancy is clearly labeled and has no external ATS/Jooble source.
        for vacancy in demo_vacancies:
            self.assertTrue(vacancy.is_demo)
            self.assertTrue(vacancy.title.startswith(DEMO_TITLE_PREFIX))
            self.assertIn(DEMO_DESCRIPTION_NOTICE, vacancy.description)
            self.assertEqual(vacancy.country, "Kazakhstan")
            self.assertEqual(vacancy.status, Vacancy.Status.APPROVED)
            self.assertIsNone(vacancy.source_id)
            self.assertIsNone(vacancy.source_url)
            self.assertIn("(Demo)", vacancy.company.name)
            self.assertTrue(vacancy.company.website.endswith(DEMO_DOMAIN))

        # Dataset diversity checks.
        self.assertGreaterEqual(len({v.city for v in demo_vacancies}), 4)
        self.assertEqual(
            {v.opportunity_type for v in demo_vacancies},
            {
                Vacancy.OpportunityType.INTERNSHIP,
                Vacancy.OpportunityType.TRAINEE,
                Vacancy.OpportunityType.JUNIOR,
            },
        )
        self.assertEqual(
            {v.work_format for v in demo_vacancies},
            {
                Vacancy.WorkFormat.REMOTE,
                Vacancy.WorkFormat.HYBRID,
                Vacancy.WorkFormat.ONSITE,
            },
        )
        self.assertEqual({v.experience_required for v in demo_vacancies}, {True, False})
        self.assertTrue(any(v.salary_min is None for v in demo_vacancies))
        self.assertTrue(any(v.salary_min is not None for v in demo_vacancies))
        distinct_skills = {skill for v in demo_vacancies for skill in v.required_skills}
        self.assertGreaterEqual(len(distinct_skills), 18)

        # Idempotency: second run updates in place and keeps primary keys stable.
        initial_ids = sorted(v.pk for v in demo_vacancies)
        second_out = io.StringIO()
        call_command("seed_demo", stdout=second_out)
        second_manifest = json.loads(second_out.getvalue())
        self.assertEqual(second_manifest["vacancies_created"], 0)
        self.assertEqual(second_manifest["vacancies_updated"], first_manifest["total_vacancies"])
        self.assertEqual(
            sorted(Vacancy.objects.filter(is_demo=True).values_list("pk", flat=True)),
            initial_ids,
        )

        # Attach protected relations to a demo vacancy and verify --clear removes only demo data.
        sample_demo = demo_vacancies[0]
        cv = CandidateDocument.objects.create(
            user=real_candidate,
            object_key="candidate-documents/demo-clear-test",
            filename="cv.docx",
            content_type=DOCX_TYPE,
            size=128,
        )
        Application.objects.create(candidate=real_candidate, vacancy=sample_demo, cv_document=cv)
        CandidateFavorite.objects.create(user=real_candidate, vacancy=sample_demo)
        VacancyModerationDecision.objects.create(
            vacancy=sample_demo,
            actor=real_admin,
            action=VacancyModerationDecision.Action.APPROVED,
            reason="",
        )

        clear_out = io.StringIO()
        call_command("seed_demo", "--clear", stdout=clear_out)
        cleared = json.loads(clear_out.getvalue())
        self.assertTrue(cleared["cleared"])
        self.assertEqual(Vacancy.objects.filter(is_demo=True).count(), 0)
        self.assertFalse(User.objects.filter(email__iendswith=f"@{DEMO_DOMAIN}").exists())
        self.assertFalse(Company.objects.filter(website__iendswith=DEMO_DOMAIN).exists())
        # Real records remain untouched.
        self.assertTrue(User.objects.filter(pk=real_candidate.pk).exists())
        self.assertTrue(Company.objects.filter(pk=real_company.pk).exists())
        self.assertTrue(Vacancy.objects.filter(pk=real_vacancy.pk).exists())

    @override_settings(DEBUG=False, DEMO_VACANCIES_ENABLED=False)
    def test_refuses_non_debug_without_explicit_flag(self):
        with self.assertRaisesMessage(CommandError, "DEBUG is off"):
            call_command("seed_demo")

    @override_settings(DEBUG=True, DEMO_VACANCIES_ENABLED=True)
    def test_isolation_from_production_listings_and_admin_analytics(self):
        real_admin, _, real_candidate, real_company, real_vacancy = self._create_real_records()
        call_command("seed_demo", stdout=io.StringIO())

        demo_vacancy = Vacancy.objects.filter(is_demo=True).first()
        cv = CandidateDocument.objects.create(
            user=real_candidate,
            object_key="candidate-documents/analytics-test",
            filename="cv.docx",
            content_type=DOCX_TYPE,
            size=128,
        )
        Application.objects.create(candidate=real_candidate, vacancy=demo_vacancy, cv_document=cv)
        Application.objects.create(candidate=real_candidate, vacancy=real_vacancy, cv_document=cv)

        # Public API labels demo vacancies when enabled and omits is_demo on real listings.
        demo_detail = self.client.get(reverse("public-vacancy-detail", args=[demo_vacancy.pk]))
        self.assertEqual(demo_detail.status_code, 200)
        self.assertTrue(demo_detail.data["is_demo"])

        real_detail = self.client.get(reverse("public-vacancy-detail", args=[real_vacancy.pk]))
        self.assertEqual(real_detail.status_code, 200)
        self.assertNotIn("is_demo", real_detail.data)

        # Admin analytics always exclude demo users, companies, vacancies, and demo applications.
        self.client.force_authenticate(real_admin)
        summary = self.client.get(reverse("admin-dashboard-summary"))
        self.assertEqual(summary.status_code, 200)
        self.assertEqual(summary.data["users"], 3)
        self.assertEqual(summary.data["employers"], 1)
        self.assertEqual(summary.data["vacancies"][Vacancy.Status.APPROVED], 1)
        self.assertEqual(summary.data["applications"][Application.Status.APPLIED], 1)

        admin_vacancies = self.client.get(reverse("admin-dashboard-vacancies"))
        self.assertEqual(admin_vacancies.data["count"], 1)
        self.assertEqual(admin_vacancies.data["results"][0]["id"], real_vacancy.pk)

        admin_employers = self.client.get(reverse("admin-dashboard-employers"))
        self.assertEqual(admin_employers.data["count"], 1)
        self.assertEqual(admin_employers.data["results"][0]["id"], real_company.pk)

        admin_users = self.client.get(reverse("admin-dashboard-users"))
        self.assertEqual(admin_users.data["count"], 3)

        # Deadline reminder task never queues emails for demo vacancies.
        demo_vacancy.application_deadline = timezone.localdate() + timedelta(days=7)
        demo_vacancy.save(update_fields=("application_deadline",))
        queued = queue_vacancy_deadline_reminders(today=timezone.localdate())
        self.assertEqual(queued, 0)
        self.assertFalse(EmailDelivery.objects.filter(recipient_email__iendswith=f"@{DEMO_DOMAIN}").exists())

        # In production (DEMO_VACANCIES_ENABLED=False), demo vacancies & companies are hidden.
        with override_settings(DEMO_VACANCIES_ENABLED=False):
            self.client.force_authenticate(None)
            public_list = self.client.get(reverse("public-vacancies"))
            self.assertEqual(public_list.status_code, 200)
            self.assertEqual(public_list.data["count"], 1)
            self.assertEqual(public_list.data["results"][0]["id"], real_vacancy.pk)
            self.assertEqual(
                self.client.get(reverse("public-vacancy-detail", args=[demo_vacancy.pk])).status_code,
                404,
            )
            companies_resp = self.client.get(reverse("public-companies"))
            self.assertEqual([c["id"] for c in companies_resp.data], [real_company.pk])
            self.assertEqual(
                self.client.get(reverse("public-company", args=[demo_vacancy.company_id])).status_code,
                404,
            )

    @override_settings(DEBUG=True, DEMO_VACANCIES_ENABLED=True, OPENAI_API_KEY="")
    def test_cv_ranking_skill_gaps_and_evidence_assessment_work_meaningfully(self):
        _, _, candidate, _, _ = self._create_real_records()
        call_command("seed_demo", stdout=io.StringIO())
        cv = CandidateDocument.objects.create(
            user=candidate,
            object_key="candidate-documents/demo-ranking-cv",
            filename="python-intern-cv.docx",
            content_type=DOCX_TYPE,
            size=256,
        )
        cv_text = (
            "Education: BSc Computer Science, Almaty.\n"
            "Skills: Python, Django, PostgreSQL, SQL, Git.\n"
            "Projects: Built a REST API payment ledger in Python and Django backed by PostgreSQL."
        )
        self.client.force_authenticate(candidate)

        with (
            patch("domain.skill_gap_api.open_object", return_value=BytesIO(b"cv")),
            patch("domain.skill_gap_api.extract_cv_text", return_value=(cv_text, [])),
        ):
            gap_response = self.client.post(
                reverse("candidate-skill-gaps"),
                {"cv_document_id": cv.pk, "consent": True, "include_vacancies": True},
                format="json",
            )

        self.assertEqual(gap_response.status_code, 200)
        self.assertEqual(gap_response.data["assessment_status"], "complete")
        ranked = gap_response.data["ranked_vacancies"]
        self.assertGreaterEqual(len(ranked), 5)
        self.assertGreater(ranked[0]["match_percent"], ranked[-1]["match_percent"])
        self.assertIn("Backend Python Intern", ranked[0]["title"])
        self.assertTrue(len(gap_response.data["missing_skills"]) > 0)
        # Missing skills are sorted by descending active_vacancies_unlocked.
        unlock_counts = [item["active_vacancies_unlocked"] for item in gap_response.data["missing_skills"]]
        self.assertEqual(unlock_counts, sorted(unlock_counts, reverse=True))

        # Evidence-based assessment on the top demo vacancy returns both matched and gap citations.
        top_vacancy_id = ranked[0]["id"]
        with (
            patch("domain.matching_api.open_object", return_value=BytesIO(b"cv")),
            patch("domain.matching_api.extract_cv_text", return_value=(cv_text, [])),
        ):
            match_response = self.client.post(
                reverse("candidate-vacancy-match", args=[top_vacancy_id]),
                {"cv_document_id": cv.pk, "consent": True},
                format="json",
            )

        self.assertEqual(match_response.status_code, 200)
        self.assertEqual(match_response.data["assessment_mode"], "cv_evidence")
        self.assertIn("Python", match_response.data["matched_skills"])
        self.assertIn("Django", match_response.data["matched_skills"])
        self.assertIn("Docker", match_response.data["skill_gaps"])
        statuses = {item["status"] for item in match_response.data["evidence_items"]}
        self.assertEqual(statuses, {"matched", "gap"})

    @override_settings(DEBUG=True, DEMO_VACANCIES_ENABLED=True, JOOBLE_SEARCH_ENABLED=False)
    def test_preserves_jooble_discovery_only_restrictions(self):
        call_command("seed_demo", stdout=io.StringIO())
        self.assertEqual(VacancySource.objects.count(), 0)
        self.assertFalse(Vacancy.objects.filter(source__isnull=False).exists())

        list_response = self.client.get(reverse("public-vacancies"))
        self.assertEqual(list_response.status_code, 200)
        self.assertNotIn("jooble_available", list_response.data)

        jooble_response = self.client.get(reverse("public-jooble-search"))
        self.assertEqual(jooble_response.status_code, 404)
        self.assertEqual(jooble_response["Cache-Control"], "no-store")
