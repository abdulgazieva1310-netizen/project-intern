from datetime import timedelta

from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.models import Company, EmployerMembership, User, Vacancy


class EmployerVacancyAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = User.objects.create_user("owner-vacancy@example.com", role=User.Role.EMPLOYER)
        self.other = User.objects.create_user("other-vacancy@example.com", role=User.Role.EMPLOYER)
        self.candidate = User.objects.create_user("candidate-vacancy@example.com", role=User.Role.CANDIDATE)
        self.company = Company.objects.create(
            name="Approved Labs",
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )
        self.membership = EmployerMembership.objects.create(
            user=self.owner, company=self.company, role=EmployerMembership.PermissionRole.OWNER,
        )
        self.other_company = Company.objects.create(
            name="Other Approved Labs",
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )
        self.other_membership = EmployerMembership.objects.create(
            user=self.other, company=self.other_company, role=EmployerMembership.PermissionRole.OWNER,
        )
        self.client.force_authenticate(self.owner)

    @property
    def collection_url(self):
        return reverse("employer-vacancies", args=[self.company.pk])

    def full_payload(self, **overrides):
        values = {
            "title": "Junior Python Developer",
            "description": "Work with our platform team.",
            "required_skills": ["Python", "Django"],
            "opportunity_type": Vacancy.OpportunityType.JUNIOR,
            "experience_required": False,
            "salary_min": "1000.00",
            "salary_max": "2000.00",
            "salary_currency": "usd",
            "city": "Almaty",
            "country": "Kazakhstan",
            "work_format": Vacancy.WorkFormat.HYBRID,
            "employment_type": Vacancy.EmploymentType.FULL_TIME,
            "application_deadline": (timezone.localdate() + timedelta(days=14)).isoformat(),
            "english_requirement": Vacancy.EnglishRequirement.INTERMEDIATE,
            "position_count": 2,
        }
        values.update(overrides)
        return values

    def make_vacancy(self, **overrides):
        fields = {
            "company": self.company,
            "created_by": self.owner,
            "title": "Junior Python Developer",
            "description": "Work with our platform team.",
            "required_skills": ["Python"],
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
        }
        fields.update(overrides)
        return Vacancy.objects.create(**fields)

    def test_create_draft_submit_and_employer_cannot_set_status(self):
        created = self.client.post(self.collection_url, {"title": "Draft"}, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data["status"], Vacancy.Status.DRAFT)
        self.assertEqual(created.data["title"], "Draft")
        self.assertEqual(created.data["salary_currency"], "")

        spoof = self.client.post(self.collection_url, {**self.full_payload(), "status": "approved"}, format="json")
        self.assertEqual(spoof.status_code, 400)
        self.assertIn("status", spoof.data)
        spoof_company = self.client.post(self.collection_url, {"title": "Wrong company", "company": self.other_company.pk}, format="json")
        self.assertEqual(spoof_company.status_code, 400)
        self.assertIn("company", spoof_company.data)

        submit_url = reverse("submit-employer-vacancy", args=[self.company.pk, created.data["id"]])
        incomplete = self.client.post(submit_url, {}, format="json")
        self.assertEqual(incomplete.status_code, 400)
        self.assertIn("description", incomplete.data)
        self.assertEqual(Vacancy.objects.get(pk=created.data["id"]).status, Vacancy.Status.DRAFT)

        updated = self.client.patch(
            reverse("employer-vacancy", args=[self.company.pk, created.data["id"]]),
            self.full_payload(), format="json",
        )
        self.assertEqual(updated.status_code, 200, updated.data)
        self.assertEqual(updated.data["status"], Vacancy.Status.DRAFT)
        submitted = self.client.post(submit_url, {}, format="json")
        self.assertEqual(submitted.status_code, 200, submitted.data)
        self.assertEqual(submitted.data["status"], Vacancy.Status.PENDING_REVIEW)

        forbidden = self.client.patch(
            reverse("employer-vacancy", args=[self.company.pk, created.data["id"]]),
            {"status": "approved"}, format="json",
        )
        self.assertEqual(forbidden.status_code, 400)
        self.assertEqual(Vacancy.objects.get(pk=created.data["id"]).status, Vacancy.Status.PENDING_REVIEW)

    def test_company_eligibility_is_required_on_every_write_for_all_state_pairs(self):
        url = self.collection_url
        for verification, _verification_label in Company.VerificationStatus.choices:
            for approval, _approval_label in Company.ApprovalStatus.choices:
                with self.subTest(verification=verification, approval=approval):
                    self.company.verification_status = verification
                    self.company.approval_status = approval
                    self.company.save(update_fields=("verification_status", "approval_status"))
                    eligible = (
                        verification == Company.VerificationStatus.VERIFIED
                        and approval == Company.ApprovalStatus.APPROVED
                    )
                    baseline = Vacancy.objects.filter(company=self.company).count()
                    create = self.client.post(
                        url,
                        self.full_payload() if eligible else {"title": "Draft"},
                        format="json",
                    )
                    self.assertEqual(create.status_code, 201 if eligible else 403, create.data)
                    if eligible:
                        vacancy_id = create.data["id"]
                        edit = self.client.patch(
                            reverse("employer-vacancy", args=[self.company.pk, vacancy_id]),
                            {"title": "Updated"}, format="json",
                        )
                        submit = self.client.post(
                            reverse("submit-employer-vacancy", args=[self.company.pk, vacancy_id]),
                            {}, format="json",
                        )
                        self.assertEqual(edit.status_code, 200, edit.data)
                        self.assertEqual(submit.status_code, 200, submit.data)
                    else:
                        self.assertEqual(Vacancy.objects.filter(company=self.company).count(), baseline)
                        existing = self.make_vacancy(status=Vacancy.Status.DRAFT)
                        edit = self.client.patch(
                            reverse("employer-vacancy", args=[self.company.pk, existing.pk]),
                            {"title": "Must remain blocked"}, format="json",
                        )
                        submit = self.client.post(
                            reverse("submit-employer-vacancy", args=[self.company.pk, existing.pk]),
                            {}, format="json",
                        )
                        self.assertEqual(edit.status_code, 403, edit.data)
                        self.assertEqual(submit.status_code, 403, submit.data)
                        self.assertEqual(Vacancy.objects.get(pk=existing.pk).title, "Junior Python Developer")

    def test_field_validation_covers_types_salary_deadline_location_and_choices(self):
        invalid_cases = (
            ({"required_skills": ["Python", "  "]}, "required_skills"),
            ({"required_skills": "Python"}, "required_skills"),
            ({"experience_required": "false"}, "experience_required"),
            ({"salary_min": "-1.00"}, "salary_min"),
            ({"salary_min": "1.001"}, "salary_min"),
            ({"salary_min": "3000", "salary_max": "2000"}, "salary_max"),
            ({"salary_currency": "US"}, "salary_currency"),
            ({"position_count": 0}, "position_count"),
            ({"position_count": True}, "position_count"),
            ({"position_count": 2_147_483_648}, "position_count"),
            ({"application_deadline": "not-a-date"}, "application_deadline"),
            ({"application_deadline": (timezone.localdate() - timedelta(days=1)).isoformat()}, "application_deadline"),
            ({"opportunity_type": "contract"}, "opportunity_type"),
            ({"work_format": "office"}, "work_format"),
            ({"employment_type": "contract"}, "employment_type"),
            ({"english_requirement": "native"}, "english_requirement"),
        )
        for payload, field in invalid_cases:
            with self.subTest(payload=payload):
                response = self.client.post(self.collection_url, payload, format="json")
                self.assertEqual(response.status_code, 400, response.data)
                self.assertIn(field, response.data)
        self.assertEqual(Vacancy.objects.count(), 0)

        salary_boundary = self.client.post(
            self.collection_url,
            self.full_payload(salary_min="0.00", salary_max="9999999999.99"),
            format="json",
        )
        self.assertEqual(salary_boundary.status_code, 201, salary_boundary.data)
        self.assertEqual(str(salary_boundary.data["salary_min"]), "0.00")
        self.assertEqual(str(salary_boundary.data["salary_max"]), "9999999999.99")

        no_currency = self.client.post(self.collection_url, {"salary_min": "100"}, format="json")
        self.assertEqual(no_currency.status_code, 201, no_currency.data)  # Drafts may be incomplete.
        submit_url = reverse("submit-employer-vacancy", args=[self.company.pk, no_currency.data["id"]])
        missing_currency = self.client.post(submit_url, {}, format="json")
        self.assertEqual(missing_currency.status_code, 400)
        self.assertIn("salary_currency", missing_currency.data)

        onsite = self.client.post(self.collection_url, self.full_payload(work_format="on_site", city="", country=""), format="json")
        self.assertEqual(onsite.status_code, 201)
        response = self.client.post(
            reverse("submit-employer-vacancy", args=[self.company.pk, onsite.data["id"]]), {}, format="json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("city", response.data)
        self.assertIn("country", response.data)

        remote = self.client.post(
            self.collection_url,
            self.full_payload(work_format=Vacancy.WorkFormat.REMOTE, city="", country=""),
            format="json",
        )
        self.assertEqual(remote.status_code, 201, remote.data)
        submitted_remote = self.client.post(
            reverse("submit-employer-vacancy", args=[self.company.pk, remote.data["id"]]), {}, format="json"
        )
        self.assertEqual(submitted_remote.status_code, 200, submitted_remote.data)
        self.assertEqual(submitted_remote.data["status"], Vacancy.Status.PENDING_REVIEW)

        deadline_today = self.client.post(
            self.collection_url,
            self.full_payload(application_deadline=timezone.localdate().isoformat()),
            format="json",
        )
        self.assertEqual(deadline_today.status_code, 201, deadline_today.data)
        past_deadline = self.make_vacancy(
            status=Vacancy.Status.DRAFT,
            application_deadline=timezone.localdate() - timedelta(days=1),
        )
        past_submit = self.client.post(
            reverse("submit-employer-vacancy", args=[self.company.pk, past_deadline.pk]), {}, format="json"
        )
        self.assertEqual(past_submit.status_code, 400)
        self.assertIn("application_deadline", past_submit.data)

    def test_pending_edits_stay_pending_approved_and_rejected_edits_return_for_review(self):
        pending = self.make_vacancy(status=Vacancy.Status.PENDING_REVIEW)
        response = self.client.patch(
            reverse("employer-vacancy", args=[self.company.pk, pending.pk]),
            {"description": "Edited while awaiting review."}, format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["status"], Vacancy.Status.PENDING_REVIEW)

        for old_status in (Vacancy.Status.REJECTED, Vacancy.Status.APPROVED):
            with self.subTest(old_status=old_status):
                vacancy = self.make_vacancy(status=old_status)
                response = self.client.patch(
                    reverse("employer-vacancy", args=[self.company.pk, vacancy.pk]),
                    {"description": f"Edited from {old_status}."}, format="json",
                )
                self.assertEqual(response.status_code, 200, response.data)
                self.assertEqual(response.data["status"], Vacancy.Status.PENDING_REVIEW)

        for old_status in (Vacancy.Status.CLOSED, Vacancy.Status.EXPIRED):
            with self.subTest(old_status=old_status):
                vacancy = self.make_vacancy(status=old_status)
                response = self.client.patch(
                    reverse("employer-vacancy", args=[self.company.pk, vacancy.pk]),
                    {"title": "Cannot edit"}, format="json",
                )
                self.assertEqual(response.status_code, 409)
                self.assertEqual(Vacancy.objects.get(pk=vacancy.pk).status, old_status)
                submit = self.client.post(
                    reverse("submit-employer-vacancy", args=[self.company.pk, vacancy.pk]), {}, format="json"
                )
                self.assertEqual(submit.status_code, 409)

    def test_membership_and_company_ownership_are_enforced(self):
        vacancy = self.make_vacancy()
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(self.collection_url).status_code, 403)
        self.client.force_authenticate(self.owner)
        self.assertEqual(
            self.client.get(reverse("employer-vacancy", args=[self.company.pk, vacancy.pk])).status_code,
            200,
        )
        self.assertEqual(
            self.client.patch(
                reverse("employer-vacancy", args=[self.other_company.pk, vacancy.pk]),
                {"title": "Wrong company"}, format="json",
            ).status_code,
            403,
        )
        self.client.force_authenticate(self.other)
        self.assertEqual(
            self.client.get(reverse("employer-vacancy", args=[self.other_company.pk, vacancy.pk])).status_code,
            404,
        )
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(self.collection_url).status_code, 401)
        self.client.force_authenticate(self.owner)
        self.membership.is_active = False
        self.membership.save(update_fields=("is_active",))
        response = self.client.patch(
            reverse("employer-vacancy", args=[self.company.pk, vacancy.pk]),
            {"title": "Inactive"}, format="json",
        )
        self.assertEqual(response.status_code, 403)

    def test_public_list_contains_only_approved_nonexpired_vacancies_and_public_fields(self):
        approved = self.make_vacancy(status=Vacancy.Status.APPROVED)
        self.make_vacancy(status=Vacancy.Status.PENDING_REVIEW)
        self.make_vacancy(status=Vacancy.Status.REJECTED)
        self.make_vacancy(status=Vacancy.Status.CLOSED)
        self.make_vacancy(status=Vacancy.Status.EXPIRED)
        unapproved_company = Company.objects.create(
            name="No Longer Approved",
            verification_status=Company.VerificationStatus.REJECTED,
            approval_status=Company.ApprovalStatus.REJECTED,
        )
        self.make_vacancy(company=unapproved_company, status=Vacancy.Status.APPROVED)
        self.make_vacancy(
            status=Vacancy.Status.APPROVED,
            application_deadline=timezone.localdate() - timedelta(days=1),
        )
        response = APIClient().get(reverse("public-vacancies"))
        self.assertEqual(response.status_code, 200)
        public_rows = response.data["results"]
        self.assertEqual([item["id"] for item in public_rows], [approved.pk])
        self.assertNotIn("status", public_rows[0])
        self.assertNotIn("created_by_id", public_rows[0])
        self.assertIn("company", public_rows[0])
