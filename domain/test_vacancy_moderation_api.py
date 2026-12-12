from datetime import timedelta

from django.core.exceptions import ValidationError
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.models import (
    Company,
    EmployerMembership,
    User,
    Vacancy,
    VacancyModerationDecision,
)


class VacancyModerationAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = User.objects.create_user("moderation-owner@example.com", role=User.Role.EMPLOYER)
        self.other_employer = User.objects.create_user("moderation-other@example.com", role=User.Role.EMPLOYER)
        self.candidate = User.objects.create_user("moderation-candidate@example.com", role=User.Role.CANDIDATE)
        self.admin = User.objects.create_user("moderation-admin@example.com", role=User.Role.ADMINISTRATOR)
        self.company = Company.objects.create(
            name="Moderation Labs",
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )
        self.membership = EmployerMembership.objects.create(
            user=self.owner,
            company=self.company,
            role=EmployerMembership.PermissionRole.OWNER,
        )
        self.vacancy = self.make_vacancy()

    def make_vacancy(self, **overrides):
        fields = {
            "company": self.company,
            "created_by": self.owner,
            "title": "Junior Engineer",
            "description": "Build reliable software.",
            "required_skills": ["Python", "Django"],
            "opportunity_type": Vacancy.OpportunityType.JUNIOR,
            "experience_required": False,
            "salary_min": 1000,
            "salary_max": 2000,
            "salary_currency": "USD",
            "city": "Almaty",
            "country": "Kazakhstan",
            "work_format": Vacancy.WorkFormat.HYBRID,
            "employment_type": Vacancy.EmploymentType.FULL_TIME,
            "application_deadline": timezone.localdate() + timedelta(days=14),
            "english_requirement": Vacancy.EnglishRequirement.INTERMEDIATE,
            "position_count": 2,
            "status": Vacancy.Status.PENDING_REVIEW,
        }
        fields.update(overrides)
        return Vacancy.objects.create(**fields)

    def test_pending_queue_and_detail_are_admin_only_and_include_full_submission(self):
        draft = self.make_vacancy(title="Draft", status=Vacancy.Status.DRAFT)
        approved = self.make_vacancy(title="Approved", status=Vacancy.Status.APPROVED)
        queue_url = reverse("admin-vacancy-queue")
        detail_url = reverse("admin-vacancy-detail", args=[self.vacancy.pk])

        for user in (self.owner, self.other_employer, self.candidate):
            with self.subTest(user=user.role):
                self.client.force_authenticate(user)
                self.assertEqual(self.client.get(queue_url).status_code, 403)
                self.assertEqual(self.client.get(detail_url).status_code, 403)
                self.assertEqual(self.client.post(reverse("admin-approve-vacancy", args=[self.vacancy.pk]), {}, format="json").status_code, 403)
                self.assertEqual(self.client.post(reverse("admin-reject-vacancy", args=[self.vacancy.pk]), {}, format="json").status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(queue_url).status_code, 401)

        self.client.force_authenticate(self.admin)
        result = self.client.get(queue_url)
        self.assertEqual(result.status_code, 200)
        self.assertEqual([item["id"] for item in result.data], [self.vacancy.pk])
        detail = self.client.get(detail_url)
        self.assertEqual(detail.status_code, 200)
        for field, expected in {
            "company_name": self.company.name,
            "description": self.vacancy.description,
            "required_skills": self.vacancy.required_skills,
            "salary_currency": "USD",
            "position_count": 2,
            "status": Vacancy.Status.PENDING_REVIEW,
            "moderation_history": [],
        }.items():
            self.assertEqual(detail.data[field], expected)
        public_rows = self.client.get(reverse("public-vacancies")).data["results"]
        self.assertNotIn("moderation_reason", public_rows[0] if public_rows else {})
        self.assertNotEqual(draft.pk, approved.pk)

    def test_admin_can_approve_and_history_is_immutable(self):
        self.client.force_authenticate(self.admin)
        response = self.client.post(reverse("admin-approve-vacancy", args=[self.vacancy.pk]), {}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.vacancy.refresh_from_db()
        self.assertEqual(self.vacancy.status, Vacancy.Status.APPROVED)
        decision = VacancyModerationDecision.objects.get(vacancy=self.vacancy)
        self.assertEqual(decision.action, VacancyModerationDecision.Action.APPROVED)
        self.assertEqual(decision.actor, self.admin)
        self.assertEqual(decision.reason, "")
        self.assertIsNotNone(decision.decided_at)

        repeated = self.client.post(reverse("admin-reject-vacancy", args=[self.vacancy.pk]), {"reason": "Changed"}, format="json")
        self.assertEqual(repeated.status_code, 409)
        self.assertEqual(VacancyModerationDecision.objects.filter(vacancy=self.vacancy).count(), 1)
        decision.reason = "mutated"
        with self.assertRaises(ValidationError):
            decision.save()
        with self.assertRaises(ValidationError):
            decision.delete()

    def test_optional_rejection_reason_is_saved_and_shown_to_employer(self):
        self.client.force_authenticate(self.admin)
        response = self.client.post(reverse("admin-reject-vacancy", args=[self.vacancy.pk]), {"reason": "  Missing salary details.  "}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.vacancy.refresh_from_db()
        self.assertEqual(self.vacancy.status, Vacancy.Status.REJECTED)
        decision = VacancyModerationDecision.objects.get(vacancy=self.vacancy)
        self.assertEqual(decision.reason, "Missing salary details.")

        self.client.force_authenticate(self.owner)
        employer_detail = self.client.get(reverse("employer-vacancy", args=[self.company.pk, self.vacancy.pk]))
        self.assertEqual(employer_detail.status_code, 200)
        self.assertEqual(employer_detail.data["moderation_reason"], "Missing salary details.")
        public_rows = APIClient().get(reverse("public-vacancies")).data["results"]
        self.assertEqual(public_rows, [])
        self.assertFalse(any("moderation_reason" in item for item in public_rows))

        second = self.make_vacancy(title="No reason")
        self.client.force_authenticate(self.admin)
        no_reason = self.client.post(reverse("admin-reject-vacancy", args=[second.pk]), {}, format="json")
        self.assertEqual(no_reason.status_code, 200, no_reason.data)
        self.assertEqual(VacancyModerationDecision.objects.get(vacancy=second).reason, "")

    def test_rejected_vacancy_can_be_resubmitted_and_new_decision_keeps_history(self):
        self.client.force_authenticate(self.admin)
        first = self.client.post(reverse("admin-reject-vacancy", args=[self.vacancy.pk]), {"reason": "Fix listing."}, format="json")
        self.assertEqual(first.status_code, 200)
        old_decision = VacancyModerationDecision.objects.get(vacancy=self.vacancy)

        self.client.force_authenticate(self.owner)
        update = self.client.patch(
            reverse("employer-vacancy", args=[self.company.pk, self.vacancy.pk]),
            {"description": "Updated listing."}, format="json",
        )
        self.assertEqual(update.status_code, 200, update.data)
        self.assertEqual(update.data["status"], Vacancy.Status.PENDING_REVIEW)
        self.assertEqual(update.data["moderation_reason"], "Fix listing.")

        self.client.force_authenticate(self.admin)
        second = self.client.post(reverse("admin-approve-vacancy", args=[self.vacancy.pk]), {}, format="json")
        self.assertEqual(second.status_code, 200, second.data)
        self.assertEqual(VacancyModerationDecision.objects.filter(vacancy=self.vacancy).count(), 2)
        old_decision.refresh_from_db()
        self.assertEqual(old_decision.reason, "Fix listing.")
        detail = self.client.get(reverse("admin-vacancy-detail", args=[self.vacancy.pk]))
        self.assertEqual(len(detail.data["moderation_history"]), 2)

    def test_only_pending_status_can_be_decided_and_invalid_requests_create_no_audit(self):
        self.client.force_authenticate(self.admin)
        invalid_statuses = (
            Vacancy.Status.DRAFT,
            Vacancy.Status.APPROVED,
            Vacancy.Status.REJECTED,
            Vacancy.Status.CLOSED,
            Vacancy.Status.EXPIRED,
        )
        for value in invalid_statuses:
            vacancy = self.make_vacancy(status=value)
            with self.subTest(status=value):
                response = self.client.post(reverse("admin-approve-vacancy", args=[vacancy.pk]), {}, format="json")
                self.assertEqual(response.status_code, 409)
                vacancy.refresh_from_db()
                self.assertEqual(vacancy.status, value)
                self.assertFalse(VacancyModerationDecision.objects.filter(vacancy=vacancy).exists())

        bad_reason = self.client.post(
            reverse("admin-reject-vacancy", args=[self.vacancy.pk]),
            {"reason": "x" * 2001}, format="json",
        )
        self.assertEqual(bad_reason.status_code, 400)
        self.assertFalse(VacancyModerationDecision.objects.filter(vacancy=self.vacancy).exists())

    def test_public_endpoint_filters_all_nonpublic_states_company_state_and_deadline(self):
        eligible = self.vacancy
        eligible.status = Vacancy.Status.APPROVED
        eligible.application_deadline = timezone.localdate()
        eligible.save(update_fields=("status", "application_deadline"))
        for value in (
            Vacancy.Status.DRAFT,
            Vacancy.Status.PENDING_REVIEW,
            Vacancy.Status.REJECTED,
            Vacancy.Status.CLOSED,
            Vacancy.Status.EXPIRED,
        ):
            self.make_vacancy(title=f"{value} vacancy", status=value)
        past = self.make_vacancy(
            title="Past deadline", status=Vacancy.Status.APPROVED,
            application_deadline=timezone.localdate() - timedelta(days=1),
        )
        unverified_company = Company.objects.create(
            name="Unverified", approval_status=Company.ApprovalStatus.APPROVED,
            verification_status=Company.VerificationStatus.UNVERIFIED,
        )
        unverified = self.make_vacancy(
            company=unverified_company, title="Unverified company",
            status=Vacancy.Status.APPROVED,
        )
        unapproved_company = Company.objects.create(
            name="Unapproved", approval_status=Company.ApprovalStatus.REJECTED,
            verification_status=Company.VerificationStatus.VERIFIED,
        )
        unapproved = self.make_vacancy(
            company=unapproved_company, title="Unapproved company",
            status=Vacancy.Status.APPROVED,
        )

        response = APIClient().get(reverse("public-vacancies"))
        self.assertEqual(response.status_code, 200)
        public_rows = response.data["results"]
        self.assertEqual([row["id"] for row in public_rows], [eligible.pk])
        self.assertNotIn("moderation_reason", public_rows[0])
        self.assertNotIn("moderation_history", public_rows[0])
        self.assertNotIn(past.pk, [row["id"] for row in public_rows])
        self.assertNotIn(unverified.pk, [row["id"] for row in public_rows])
        self.assertNotIn(unapproved.pk, [row["id"] for row in public_rows])
