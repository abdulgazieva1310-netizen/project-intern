from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from domain.models import (
    Company,
    EmployerMembership,
    EmployerVerificationDecision,
    EmployerVerificationSubmission,
    User,
)


class CompanyVerificationAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = User.objects.create_user("owner@example.com", role=User.Role.EMPLOYER)
        self.admin_member = User.objects.create_user("company-admin@example.com", role=User.Role.EMPLOYER)
        self.recruiter = User.objects.create_user("recruiter@example.com", role=User.Role.EMPLOYER)
        self.other = User.objects.create_user("other@example.com", role=User.Role.EMPLOYER)
        self.admin = User.objects.create_user("admin@example.com", role=User.Role.ADMINISTRATOR)
        self.candidate = User.objects.create_user("candidate@example.com", role=User.Role.CANDIDATE)
        self.company = Company.objects.create(name="Example Ltd")
        self.owner_membership = EmployerMembership.objects.create(
            user=self.owner, company=self.company, role=EmployerMembership.PermissionRole.OWNER
        )
        self.admin_membership = EmployerMembership.objects.create(
            user=self.admin_member, company=self.company, role=EmployerMembership.PermissionRole.ADMIN
        )
        self.recruiter_membership = EmployerMembership.objects.create(
            user=self.recruiter, company=self.company, role=EmployerMembership.PermissionRole.RECRUITER
        )
        self.submit_url = reverse("employer-company-verification", args=[self.company.pk])
        self.queue_url = reverse("admin-employer-verification-queue")
        self.approve_url = reverse("admin-approve-employer", args=[self.company.pk])
        self.reject_url = reverse("admin-reject-employer", args=[self.company.pk])

    def test_owner_or_admin_submits_normalized_email_or_domain_and_enters_pending(self):
        self.client.force_authenticate(self.owner)
        response = self.client.post(self.submit_url, {"email": "Hiring@EXAMPLE.COM "}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        submission = EmployerVerificationSubmission.objects.get(company=self.company)
        self.assertEqual(submission.email, "hiring@example.com")
        self.assertEqual(submission.domain, "")
        self.assertEqual(submission.submitted_by, self.owner)
        self.assertIsNotNone(submission.submitted_at)
        self.company.refresh_from_db()
        self.assertEqual(self.company.verification_status, Company.VerificationStatus.PENDING)
        self.assertEqual(self.company.approval_status, Company.ApprovalStatus.PENDING)

        self.client.force_authenticate(self.admin_member)
        other_company = Company.objects.create(name="Second Company")
        EmployerMembership.objects.create(
            user=self.admin_member, company=other_company, role=EmployerMembership.PermissionRole.ADMIN
        )
        domain_url = reverse("employer-company-verification", args=[other_company.pk])
        response = self.client.post(domain_url, {"domain": "  EXAMPLE.ORG. "}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        domain_submission = EmployerVerificationSubmission.objects.get(company=other_company)
        self.assertEqual(domain_submission.domain, "example.org")
        self.assertEqual(domain_submission.email, "")

    def test_invalid_or_privileged_evidence_fields_are_rejected_without_mutation(self):
        self.client.force_authenticate(self.owner)
        cases = (
            ({"email": "not-an-email"}, "email"),
            ({"domain": "https://example.com/path"}, "domain"),
            ({"email": "owner@example.com", "domain": "example.com"}, "email"),
            ({"domain": "-bad.example"}, "domain"),
            ({"domain": "example.com", "verification_status": "verified"}, "verification_status"),
            ({"email": "owner@example.com", "approval_status": "approved"}, "approval_status"),
            ({"email": "owner@example.com", "actor": self.admin.pk}, "actor"),
        )
        for payload, field in cases:
            with self.subTest(payload=payload):
                response = self.client.post(self.submit_url, payload, format="json")
                self.assertEqual(response.status_code, 400, response.data)
                self.assertIn(field, response.data)
        self.assertFalse(EmployerVerificationSubmission.objects.exists())
        self.company.refresh_from_db()
        self.assertEqual(self.company.verification_status, Company.VerificationStatus.UNVERIFIED)
        self.assertEqual(self.company.approval_status, Company.ApprovalStatus.PENDING)

    def test_only_active_owner_and_admin_can_submit_and_pending_cannot_resubmit(self):
        self.client.force_authenticate(self.recruiter)
        self.assertEqual(self.client.post(self.submit_url, {"domain": "example.com"}, format="json").status_code, 403)
        self.recruiter_membership.is_active = False
        self.recruiter_membership.save(update_fields=("is_active",))
        self.client.force_authenticate(self.recruiter)
        self.assertEqual(self.client.post(self.submit_url, {"domain": "example.com"}, format="json").status_code, 403)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.post(self.submit_url, {"domain": "example.com"}, format="json").status_code, 403)

        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.post(self.submit_url, {"domain": "example.com"}, format="json").status_code, 201)
        response = self.client.post(self.submit_url, {"domain": "corrected.com"}, format="json")
        self.assertEqual(response.status_code, 409)
        self.assertEqual(EmployerVerificationSubmission.objects.count(), 1)

    def test_admin_queue_is_role_restricted_and_lists_pending_evidence(self):
        self.client.force_authenticate(self.owner)
        self.client.post(self.submit_url, {"domain": "example.com"}, format="json")
        expected = {"id", "company_id", "company_name", "email", "domain", "submitted_by", "submitted_at"}
        self.client.force_authenticate(self.admin)
        response = self.client.get(self.queue_url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(set(response.data[0]), expected)
        self.assertEqual(response.data[0]["submitted_by"], self.owner.email)
        for user in (self.owner, self.candidate):
            self.client.force_authenticate(user)
            self.assertEqual(self.client.get(self.queue_url).status_code, 403)
            self.assertEqual(self.client.post(self.approve_url, {}, format="json").status_code, 403)

    def test_admin_approval_records_actor_and_timestamp_and_rejects_second_decision(self):
        self.client.force_authenticate(self.owner)
        self.client.post(self.submit_url, {"email": "hr@example.com"}, format="json")
        self.client.force_authenticate(self.admin)
        response = self.client.post(self.approve_url, {}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.company.refresh_from_db()
        self.assertEqual(self.company.verification_status, Company.VerificationStatus.VERIFIED)
        self.assertEqual(self.company.approval_status, Company.ApprovalStatus.APPROVED)
        decision = EmployerVerificationDecision.objects.get(company=self.company)
        self.assertEqual(decision.action, EmployerVerificationDecision.Action.APPROVED)
        self.assertEqual(decision.actor, self.admin)
        self.assertEqual(decision.reason, "")
        self.assertIsNotNone(decision.decided_at)
        repeated = self.client.post(self.approve_url, {}, format="json")
        self.assertEqual(repeated.status_code, 409)
        self.assertEqual(EmployerVerificationDecision.objects.count(), 1)

    def test_admin_rejection_requires_reason_and_rejected_company_can_resubmit(self):
        self.client.force_authenticate(self.owner)
        self.client.post(self.submit_url, {"domain": "example.com"}, format="json")
        self.client.force_authenticate(self.admin)
        invalid = self.client.post(self.reject_url, {"reason": "  "}, format="json")
        self.assertEqual(invalid.status_code, 400)
        self.assertFalse(EmployerVerificationDecision.objects.exists())
        response = self.client.post(self.reject_url, {"reason": "Could not confirm domain."}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.company.refresh_from_db()
        self.assertEqual(self.company.verification_status, Company.VerificationStatus.REJECTED)
        self.assertEqual(self.company.approval_status, Company.ApprovalStatus.REJECTED)
        decision = EmployerVerificationDecision.objects.get(company=self.company)
        self.assertEqual(decision.action, EmployerVerificationDecision.Action.REJECTED)
        self.assertEqual(decision.reason, "Could not confirm domain.")
        self.assertEqual(decision.actor, self.admin)

        self.client.force_authenticate(self.owner)
        response = self.client.post(self.submit_url, {"domain": "corrected.example.com"}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.company.refresh_from_db()
        self.assertEqual(self.company.verification_status, Company.VerificationStatus.PENDING)
        self.assertEqual(self.company.approval_status, Company.ApprovalStatus.PENDING)
        self.assertEqual(EmployerVerificationSubmission.objects.filter(company=self.company).count(), 2)
        self.assertEqual(EmployerVerificationDecision.objects.filter(company=self.company).count(), 1)

    def test_non_admin_and_non_pending_decisions_do_not_change_states_or_audit(self):
        self.client.force_authenticate(self.owner)
        self.client.post(self.submit_url, {"domain": "example.com"}, format="json")
        for user in (self.owner, self.candidate):
            self.client.force_authenticate(user)
            self.assertEqual(self.client.post(self.approve_url, {}, format="json").status_code, 403)
            self.assertEqual(self.client.post(self.reject_url, {"reason": "bad"}, format="json").status_code, 403)
        self.assertEqual(EmployerVerificationDecision.objects.count(), 0)
        self.company.refresh_from_db()
        self.assertEqual(self.company.verification_status, Company.VerificationStatus.PENDING)
        self.client.force_authenticate(self.admin)
        not_pending = reverse("admin-approve-employer", args=[self.company.pk + 10000])
        self.assertEqual(self.client.post(not_pending, {}, format="json").status_code, 404)
        self.client.post(self.approve_url, {}, format="json")
        decision_count = EmployerVerificationDecision.objects.count()
        self.assertEqual(self.client.post(self.reject_url, {"reason": "late"}, format="json").status_code, 409)
        self.assertEqual(EmployerVerificationDecision.objects.count(), decision_count)

    def test_vacancy_eligibility_requires_verified_and_approved_both(self):
        for verification in Company.VerificationStatus.values:
            for approval in Company.ApprovalStatus.values:
                with self.subTest(verification=verification, approval=approval):
                    self.company.verification_status = verification
                    self.company.approval_status = approval
                    self.assertEqual(
                        self.company.is_vacancy_submission_eligible,
                        verification == Company.VerificationStatus.VERIFIED
                        and approval == Company.ApprovalStatus.APPROVED,
                    )
