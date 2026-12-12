from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from domain.models import CandidateProfile, Company, EmployerMembership, User, Vacancy


@override_settings(ROOT_URLCONF="domain.access_test_urls")
class RoleAccessPermissionTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.candidate = User.objects.create_user(
            "candidate@example.com", role=User.Role.CANDIDATE
        )
        self.other_candidate = User.objects.create_user(
            "other@example.com", role=User.Role.CANDIDATE
        )
        self.employer = User.objects.create_user(
            "employer@example.com", role=User.Role.EMPLOYER
        )
        self.other_employer = User.objects.create_user(
            "other-employer@example.com", role=User.Role.EMPLOYER
        )
        self.admin = User.objects.create_user(
            "admin@example.com", role=User.Role.ADMINISTRATOR
        )
        self.company = Company.objects.create(name="Member company")
        self.other_company = Company.objects.create(name="Other company")
        self.profile = CandidateProfile.objects.create(user=self.candidate)

    def authenticate_as(self, user):
        self.client.force_authenticate(user=user)

    def test_protected_endpoint_returns_401_without_authentication(self):
        self.assertEqual(self.client.get("/candidate/").status_code, 401)

    def test_candidate_role_allows_candidate_and_rejects_other_roles(self):
        self.authenticate_as(self.candidate)
        self.assertEqual(self.client.get("/candidate/").status_code, 200)
        for user in (self.employer, self.admin):
            self.authenticate_as(user)
            self.assertEqual(self.client.get("/candidate/").status_code, 403)

    def test_administrator_role_allows_only_administrator(self):
        self.authenticate_as(self.admin)
        self.assertEqual(self.client.get("/administrator/").status_code, 200)
        for user in (self.candidate, self.employer):
            self.authenticate_as(user)
            self.assertEqual(self.client.get("/administrator/").status_code, 403)

    def test_company_access_requires_active_membership_in_target_company(self):
        url = f"/companies/{self.company.pk}/"
        self.authenticate_as(self.employer)
        self.assertEqual(self.client.get(url).status_code, 403)

        membership = EmployerMembership.objects.create(
            user=self.employer,
            company=self.company,
            role=EmployerMembership.PermissionRole.RECRUITER,
        )
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(
            self.client.get(f"/companies/{self.other_company.pk}/").status_code,
            403,
        )

        membership.is_active = False
        membership.save(update_fields=("is_active",))
        self.assertEqual(self.client.get(url).status_code, 403)

    def test_company_access_rejects_membership_only_in_another_company(self):
        EmployerMembership.objects.create(
            user=self.employer,
            company=self.other_company,
            role=EmployerMembership.PermissionRole.OWNER,
        )
        self.authenticate_as(self.employer)
        self.assertEqual(
            self.client.get(f"/companies/{self.company.pk}/").status_code,
            403,
        )

    def test_candidate_can_access_own_profile_but_not_another_profile(self):
        self.authenticate_as(self.candidate)
        self.assertEqual(self.client.get(f"/profiles/{self.profile.pk}/").status_code, 200)
        other_profile = CandidateProfile.objects.create(user=self.other_candidate)
        self.assertEqual(
            self.client.get(f"/profiles/{other_profile.pk}/").status_code, 403
        )

    def test_administrator_role_does_not_grant_private_profile_access(self):
        self.authenticate_as(self.admin)
        self.assertEqual(self.client.get("/administrator/").status_code, 200)
        self.assertEqual(self.client.get(f"/profiles/{self.profile.pk}/").status_code, 403)

    def test_private_company_record_requires_active_employer_membership(self):
        vacancy = Vacancy.objects.create(
            company=self.company,
            created_by=self.employer,
            title="Private vacancy",
            description="For authorization regression coverage.",
            opportunity_type=Vacancy.OpportunityType.INTERNSHIP,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
        )
        url = f"/private-vacancies/{vacancy.pk}/"
        membership = EmployerMembership.objects.create(
            user=self.employer,
            company=self.company,
            role=EmployerMembership.PermissionRole.RECRUITER,
        )

        self.authenticate_as(self.employer)
        self.assertEqual(self.client.get(url).status_code, 200)

        membership.is_active = False
        membership.save(update_fields=("is_active",))
        self.assertEqual(self.client.get(url).status_code, 403)

        self.authenticate_as(self.admin)
        self.assertEqual(self.client.get(url).status_code, 403)
