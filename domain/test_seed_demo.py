"""Focused tests for the synthetic Kazakhstan IT demo vacancy dataset (#162)."""

from datetime import datetime, timedelta, timezone as dt_timezone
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
    ApplicationStatusEvent,
    CandidateDocument,
    CandidateFavorite,
    Company,
    EmailDelivery,
    Interview,
    Notification,
    User,
    Vacancy,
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

        # Clean --clear removes only demo data when no real-user dependencies exist.
        clear_out = io.StringIO()
        call_command("seed_demo", "--clear", stdout=clear_out)
        cleared = json.loads(clear_out.getvalue())
        self.assertTrue(cleared["cleared"])
        self.assertEqual(cleared["emails_suppressed"], 0)
        self.assertEqual(Vacancy.objects.filter(is_demo=True).count(), 0)
        self.assertFalse(User.objects.filter(email__iendswith=f"@{DEMO_DOMAIN}").exists())
        self.assertFalse(Company.objects.filter(website__iendswith=DEMO_DOMAIN).exists())
        # Real records remain untouched.
        self.assertTrue(User.objects.filter(pk=real_candidate.pk).exists())
        self.assertTrue(Company.objects.filter(pk=real_company.pk).exists())
        self.assertTrue(Vacancy.objects.filter(pk=real_vacancy.pk).exists())

    @override_settings(DEBUG=True, DEMO_VACANCIES_ENABLED=True)
    def test_demo_vacancies_block_direct_applications_emails_and_notifications(self):
        _, _, candidate, _, real_vacancy = self._create_real_records()
        call_command("seed_demo", stdout=io.StringIO())
        demo_vacancy = Vacancy.objects.filter(is_demo=True).first()
        cv = CandidateDocument.objects.create(
            user=candidate,
            object_key="candidate-documents/demo-apply-block-cv",
            filename="cv.docx",
            content_type=DOCX_TYPE,
            size=256,
        )
        self.client.force_authenticate(candidate)

        with patch("domain.application_api.queue_transactional_email") as queue_email:
            blocked = self.client.post(
                reverse("candidate-applications"),
                {"vacancy_id": demo_vacancy.pk, "cv_document_id": cv.pk},
                format="json",
            )

        self.assertEqual(blocked.status_code, 400)
        self.assertIn("vacancy_id", blocked.data)
        self.assertIn("assessment only", blocked.data["vacancy_id"][0].lower())
        self.assertFalse(Application.objects.filter(vacancy=demo_vacancy).exists())
        self.assertFalse(ApplicationStatusEvent.objects.filter(application__vacancy=demo_vacancy).exists())
        self.assertFalse(Notification.objects.filter(recipient=candidate).exists())
        self.assertFalse(EmailDelivery.objects.exists())
        queue_email.assert_not_called()

        # Real vacancies still accept applications normally.
        with patch("domain.application_api.queue_transactional_email") as queue_email:
            allowed = self.client.post(
                reverse("candidate-applications"),
                {"vacancy_id": real_vacancy.pk, "cv_document_id": cv.pk},
                format="json",
            )
        self.assertEqual(allowed.status_code, 201)
        queue_email.assert_called_once()

    @override_settings(DEBUG=True, DEMO_VACANCIES_ENABLED=True)
    def test_clear_refuses_when_real_user_dependencies_exist_and_preserves_them(self):
        _, _, real_candidate, real_company, real_vacancy = self._create_real_records()
        call_command("seed_demo", stdout=io.StringIO())
        demo_vacancy = Vacancy.objects.filter(is_demo=True).first()
        demo_employer = demo_vacancy.created_by

        # 1. Real-user favorite blocks --clear and is never deleted.
        favorite = CandidateFavorite.objects.create(user=real_candidate, vacancy=demo_vacancy)
        with self.assertRaisesMessage(CommandError, "favorites=1"):
            call_command("seed_demo", "--clear", stdout=io.StringIO())
        self.assertTrue(CandidateFavorite.objects.filter(pk=favorite.pk).exists())
        self.assertTrue(Vacancy.objects.filter(pk=demo_vacancy.pk).exists())
        favorite.delete()

        # 2. Pre-existing real-user application, interview, and notification block --clear.
        cv = CandidateDocument.objects.create(
            user=real_candidate,
            object_key="candidate-documents/demo-dep-cv",
            filename="cv.docx",
            content_type=DOCX_TYPE,
            size=128,
        )
        application = Application.objects.create(
            candidate=real_candidate,
            vacancy=demo_vacancy,
            cv_document=cv,
        )
        notification = Notification.objects.create(
            recipient=real_candidate,
            event_type=Notification.EventType.APPLICATION_SUBMITTED,
            application=application,
        )
        with patch("config.emailing.queue_transactional_email"):
            interview = Interview.objects.create(
                application=application,
                created_by=demo_employer,
                start_at=datetime(2027, 2, 1, 10, 0, tzinfo=dt_timezone.utc),
                end_at=datetime(2027, 2, 1, 10, 45, tzinfo=dt_timezone.utc),
                timezone_name="Asia/Almaty",
                meeting_url="https://meet.demo.internradar.invalid/room",
            )

        with self.assertRaises(CommandError) as exc:
            call_command("seed_demo", "--clear", stdout=io.StringIO())
        message = str(exc.exception)
        self.assertIn("applications=1", message)
        self.assertIn("interviews=1", message)
        self.assertIn("notifications=2", message)

        # Nothing belonging to real users or demo data was destructively removed.
        self.assertTrue(Application.objects.filter(pk=application.pk).exists())
        self.assertTrue(Interview.objects.filter(pk=interview.pk).exists())
        self.assertTrue(Notification.objects.filter(pk=notification.pk).exists())
        self.assertTrue(Vacancy.objects.filter(pk=demo_vacancy.pk).exists())
        self.assertTrue(Company.objects.filter(pk=real_company.pk).exists())
        self.assertTrue(Vacancy.objects.filter(pk=real_vacancy.pk).exists())

    @override_settings(DEBUG=True, DEMO_VACANCIES_ENABLED=True)
    def test_clear_suppresses_pending_demo_emails_without_affecting_unrelated_emails(self):
        _, _, real_candidate, _, _ = self._create_real_records()
        call_command("seed_demo", stdout=io.StringIO())

        pending_demo = EmailDelivery.objects.create(
            recipient_email=f"demo-employer-steppepay@{DEMO_DOMAIN}",
            event_type=EmailDelivery.EventType.VACANCY_REMINDER,
            event_key="demo-pending-1",
            status=EmailDelivery.Status.PENDING,
        )
        retrying_demo = EmailDelivery.objects.create(
            recipient_email=f"demo-employer-qazaqcloud@{DEMO_DOMAIN}",
            event_type=EmailDelivery.EventType.VACANCY_REMINDER,
            event_key="demo-retrying-1",
            status=EmailDelivery.Status.RETRYING,
        )
        sent_demo = EmailDelivery.objects.create(
            recipient_email=f"demo-employer-nomadmart@{DEMO_DOMAIN}",
            event_type=EmailDelivery.EventType.VACANCY_REMINDER,
            event_key="demo-sent-1",
            status=EmailDelivery.Status.SENT,
        )
        unrelated_real = EmailDelivery.objects.create(
            recipient_email=real_candidate.email,
            event_type=EmailDelivery.EventType.APPLICATION_SUBMITTED,
            event_key="real-pending-1",
            status=EmailDelivery.Status.PENDING,
        )

        clear_out = io.StringIO()
        call_command("seed_demo", "--clear", stdout=clear_out)
        result = json.loads(clear_out.getvalue())
        self.assertTrue(result["cleared"])
        self.assertEqual(result["emails_suppressed"], 2)

        pending_demo.refresh_from_db()
        retrying_demo.refresh_from_db()
        sent_demo.refresh_from_db()
        unrelated_real.refresh_from_db()

        self.assertEqual(pending_demo.status, EmailDelivery.Status.FAILED)
        self.assertEqual(pending_demo.last_error_code, "demo_cleared_suppressed")
        self.assertEqual(retrying_demo.status, EmailDelivery.Status.FAILED)
        self.assertEqual(retrying_demo.last_error_code, "demo_cleared_suppressed")
        self.assertEqual(sent_demo.status, EmailDelivery.Status.SENT)
        self.assertEqual(unrelated_real.status, EmailDelivery.Status.PENDING)
        self.assertEqual(unrelated_real.last_error_code, "")

    @override_settings(DEBUG=True, DEMO_VACANCIES_ENABLED=True)
    def test_clear_suppresses_legacy_demo_emails_to_real_users_even_when_cleanup_refuses(self):
        _, real_employer, real_candidate, _, real_vacancy = self._create_real_records()
        call_command("seed_demo", stdout=io.StringIO())
        demo_vacancy = Vacancy.objects.filter(is_demo=True).first()
        demo_employer = demo_vacancy.created_by

        cv = CandidateDocument.objects.create(
            user=real_candidate,
            object_key="candidate-documents/legacy-email-cv",
            filename="cv.docx",
            content_type=DOCX_TYPE,
            size=128,
        )

        # Legacy real-user application, status events, and interview on a demo vacancy.
        demo_app = Application.objects.create(
            candidate=real_candidate,
            vacancy=demo_vacancy,
            cv_document=cv,
        )
        demo_submitted_event = ApplicationStatusEvent.objects.create(
            application=demo_app,
            previous_status="",
            new_status=Application.Status.APPLIED,
            actor=real_candidate,
        )
        demo_changed_event = ApplicationStatusEvent.objects.create(
            application=demo_app,
            previous_status=Application.Status.APPLIED,
            new_status=Application.Status.UNDER_REVIEW,
            actor=demo_employer,
        )
        with patch("config.emailing.queue_transactional_email"):
            demo_interview = Interview.objects.create(
                application=demo_app,
                created_by=demo_employer,
                start_at=datetime(2027, 3, 1, 10, 0, tzinfo=dt_timezone.utc),
                end_at=datetime(2027, 3, 1, 10, 45, tzinfo=dt_timezone.utc),
                timezone_name="Asia/Almaty",
                meeting_url="https://meet.demo.internradar.invalid/legacy",
            )
        demo_interview_notif = Notification.objects.get(interview=demo_interview)

        # Positively identified demo-related deliveries addressed to REAL users.
        demo_submitted_email = EmailDelivery.objects.create(
            recipient_email=real_candidate.email,
            event_type=EmailDelivery.EventType.APPLICATION_SUBMITTED,
            event_key=str(demo_submitted_event.pk),
            status=EmailDelivery.Status.PENDING,
        )
        demo_changed_email = EmailDelivery.objects.create(
            recipient_email=real_candidate.email,
            event_type=EmailDelivery.EventType.APPLICATION_STATUS_CHANGED,
            event_key=str(demo_changed_event.pk),
            status=EmailDelivery.Status.RETRYING,
        )
        demo_interview_email = EmailDelivery.objects.create(
            recipient_email=real_candidate.email,
            event_type=EmailDelivery.EventType.INTERVIEW_INVITATION,
            event_key=str(demo_interview_notif.pk),
            status=EmailDelivery.Status.PENDING,
        )
        demo_reminder_email = EmailDelivery.objects.create(
            recipient_email=real_employer.email,
            event_type=EmailDelivery.EventType.VACANCY_REMINDER,
            event_key=f"vacancy:{demo_vacancy.pk}:deadline:2027-03-10:window:7",
            status=EmailDelivery.Status.PENDING,
        )

        # Unrelated real-user deliveries for the SAME real candidate on a real vacancy.
        real_app = Application.objects.create(
            candidate=real_candidate,
            vacancy=real_vacancy,
            cv_document=cv,
        )
        real_submitted_event = ApplicationStatusEvent.objects.create(
            application=real_app,
            previous_status="",
            new_status=Application.Status.APPLIED,
            actor=real_candidate,
        )
        with patch("config.emailing.queue_transactional_email"):
            real_interview = Interview.objects.create(
                application=real_app,
                created_by=real_employer,
                start_at=datetime(2027, 3, 2, 10, 0, tzinfo=dt_timezone.utc),
                end_at=datetime(2027, 3, 2, 10, 45, tzinfo=dt_timezone.utc),
                timezone_name="Asia/Almaty",
                meeting_url="https://meet.example.org/real",
            )
        real_interview_notif = Notification.objects.get(interview=real_interview)

        real_submitted_email = EmailDelivery.objects.create(
            recipient_email=real_candidate.email,
            event_type=EmailDelivery.EventType.APPLICATION_SUBMITTED,
            event_key=str(real_submitted_event.pk),
            status=EmailDelivery.Status.PENDING,
        )
        real_interview_email = EmailDelivery.objects.create(
            recipient_email=real_candidate.email,
            event_type=EmailDelivery.EventType.INTERVIEW_INVITATION,
            event_key=str(real_interview_notif.pk),
            status=EmailDelivery.Status.PENDING,
        )
        unrelated_account_email = EmailDelivery.objects.create(
            recipient_email=real_candidate.email,
            event_type=EmailDelivery.EventType.ACCOUNT_VERIFICATION,
            event_key="real-verify-token",
            status=EmailDelivery.Status.PENDING,
        )

        # Cleanup refuses because real-user dependencies exist, yet suppression commits.
        with self.assertRaises(CommandError) as exc:
            call_command("seed_demo", "--clear", stdout=io.StringIO())
        self.assertIn("applications=1", str(exc.exception))
        self.assertIn("emails_suppressed=4", str(exc.exception))

        # All 4 positively identified demo-related deliveries were suppressed (not rolled back).
        for delivery in (
            demo_submitted_email,
            demo_changed_email,
            demo_interview_email,
            demo_reminder_email,
        ):
            delivery.refresh_from_db()
            self.assertEqual(delivery.status, EmailDelivery.Status.FAILED)
            self.assertEqual(delivery.last_error_code, "demo_cleared_suppressed")

        # Unrelated real-user deliveries remain untouched.
        for delivery in (real_submitted_email, real_interview_email, unrelated_account_email):
            delivery.refresh_from_db()
            self.assertEqual(delivery.status, EmailDelivery.Status.PENDING)
            self.assertEqual(delivery.last_error_code, "")

        # Real-user data was not deleted.
        self.assertTrue(Application.objects.filter(pk=demo_app.pk).exists())
        self.assertTrue(Interview.objects.filter(pk=demo_interview.pk).exists())
        self.assertTrue(Notification.objects.filter(pk=demo_interview_notif.pk).exists())
        self.assertTrue(Application.objects.filter(pk=real_app.pk).exists())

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
