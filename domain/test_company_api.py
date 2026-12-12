from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from domain.models import Company, EmployerMembership, User


def create_company(**overrides):
    values = {"name": "Example Labs", "approval_status": Company.ApprovalStatus.APPROVED}
    values.update(overrides)
    return Company.objects.create(**values)


class CompanyAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = User.objects.create_user("owner@example.com", role=User.Role.EMPLOYER)
        self.admin = User.objects.create_user("admin@example.com", role=User.Role.EMPLOYER)
        self.recruiter = User.objects.create_user("recruiter@example.com", role=User.Role.EMPLOYER)
        self.other = User.objects.create_user("other@example.com", role=User.Role.EMPLOYER)
        self.candidate = User.objects.create_user("candidate@example.com", role=User.Role.CANDIDATE)
        self.company = create_company(
            description="A private description", website="https://example.com",
            size=Company.Size.SMALL_1_10, headquarters_city="Almaty",
            headquarters_country="Kazakhstan", locations=[{"city": "Astana", "country": "Kazakhstan"}],
        )
        self.owner_membership = EmployerMembership.objects.create(
            user=self.owner, company=self.company, role=EmployerMembership.PermissionRole.OWNER,
        )
        self.admin_membership = EmployerMembership.objects.create(
            user=self.admin, company=self.company, role=EmployerMembership.PermissionRole.ADMIN,
        )
        self.recruiter_membership = EmployerMembership.objects.create(
            user=self.recruiter, company=self.company, role=EmployerMembership.PermissionRole.RECRUITER,
        )

    def test_company_creation_creates_owner_membership_and_validates_profile_fields(self):
        self.client.force_authenticate(self.owner)
        response = self.client.post(reverse("employer-companies"), {
            "name": "New Company", "description": "Description", "website": "https://new.example",
            "size": "11-50", "headquarters_city": "Bishkek", "headquarters_country": "Kyrgyzstan",
            "locations": [{"city": "Osh", "country": "Kyrgyzstan"}],
        }, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        company = Company.objects.get(name="New Company")
        membership = EmployerMembership.objects.get(company=company)
        self.assertEqual(membership.user, self.owner)
        self.assertEqual(membership.role, EmployerMembership.PermissionRole.OWNER)
        self.assertTrue(membership.is_active)
        self.assertEqual(company.locations, [{"city": "Osh", "country": "Kyrgyzstan"}])

        invalid = self.client.post(reverse("employer-companies"), {
            "name": " ", "website": "javascript:alert(1)", "size": "huge",
            "locations": [{"city": "", "country": "Kazakhstan"}],
        }, format="json")
        self.assertEqual(invalid.status_code, 400)
        for field in ("name", "website", "size", "locations"):
            self.assertIn(field, invalid.data)
        self.assertFalse(Company.objects.filter(name="").exists())

        malformed_url = self.client.post(reverse("employer-companies"), {
            "name": "Malformed URL Company", "website": "https://exa mple.com",
        }, format="json")
        self.assertEqual(malformed_url.status_code, 400)
        self.assertIn("website", malformed_url.data)
        self.assertFalse(Company.objects.filter(name="Malformed URL Company").exists())

    def test_website_length_boundary_is_consistent_on_create_and_update(self):
        self.client.force_authenticate(self.owner)
        prefix = "https://example.com/"
        website_200 = prefix + "a" * (200 - len(prefix))
        website_201 = prefix + "a" * (201 - len(prefix))

        created = self.client.post(reverse("employer-companies"), {
            "name": "Boundary Website Company", "website": website_200,
        }, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(len(created.data["website"]), 200)

        url = reverse("employer-company", args=[self.company.pk])
        updated = self.client.patch(url, {"website": website_200}, format="json")
        self.assertEqual(updated.status_code, 200, updated.data)
        self.assertEqual(len(updated.data["website"]), 200)

        rejected_create = self.client.post(reverse("employer-companies"), {
            "name": "Overlong Website Company", "website": website_201,
        }, format="json")
        self.assertEqual(rejected_create.status_code, 400)
        self.assertIn("website", rejected_create.data)
        self.assertFalse(Company.objects.filter(name="Overlong Website Company").exists())

        rejected_update = self.client.patch(url, {"website": website_201}, format="json")
        self.assertEqual(rejected_update.status_code, 400)
        self.assertIn("website", rejected_update.data)
        self.company.refresh_from_db()
        self.assertEqual(self.company.website, website_200)

    def test_company_management_read_requires_active_membership_and_updates_are_manager_only(self):
        url = reverse("employer-company", args=[self.company.pk])
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(url).status_code, 403)
        self.assertEqual(self.client.patch(url, {"description": "stolen"}, format="json").status_code, 403)

        self.client.force_authenticate(self.recruiter)
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(self.client.patch(url, {"description": "no"}, format="json").status_code, 403)
        self.recruiter_membership.is_active = False
        self.recruiter_membership.save(update_fields=("is_active",))
        self.assertEqual(self.client.get(url).status_code, 403)

        self.client.force_authenticate(self.admin)
        response = self.client.patch(url, {
            "website": "https://updated.example", "headquarters_city": "Shymkent",
            "locations": [{"city": "Taraz", "country": "Kazakhstan"}],
        }, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.company.refresh_from_db()
        self.assertEqual(self.company.headquarters_city, "Shymkent")
        self.assertEqual(self.company.locations[0]["city"], "Taraz")
        invalid = self.client.patch(url, {"website": "file:///secret", "locations": [{"city": "x", "country": 5}]}, format="json")
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("website", invalid.data)
        self.assertIn("locations", invalid.data)
        malformed_url = self.client.patch(url, {"website": "https://exa mple.com"}, format="json")
        self.assertEqual(malformed_url.status_code, 400)
        self.assertIn("website", malformed_url.data)
        self.company.refresh_from_db()
        self.assertEqual(self.company.website, "https://updated.example")
        http_url = self.client.patch(url, {"website": "http://example.org"}, format="json")
        self.assertEqual(http_url.status_code, 200, http_url.data)
        self.company.refresh_from_db()
        self.assertEqual(self.company.website, "http://example.org")

    def test_membership_management_enforces_roles_and_last_active_owner(self):
        url = reverse("employer-company-memberships", args=[self.company.pk])
        self.client.force_authenticate(self.admin)
        forbidden = self.client.post(url, {"email": self.other.email, "role": "admin"}, format="json")
        self.assertEqual(forbidden.status_code, 400)
        self.assertIn("role", forbidden.data)
        malformed_role = self.client.post(url, {"email": self.other.email, "role": []}, format="json")
        self.assertEqual(malformed_role.status_code, 400)
        forbidden_downgrade = self.client.post(url, {"email": self.admin.email, "role": "recruiter"}, format="json")
        self.assertEqual(forbidden_downgrade.status_code, 400)
        self.assertIn("role", forbidden_downgrade.data)
        created = self.client.post(url, {"email": self.other.email, "role": "recruiter"}, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data["role"], "recruiter")
        self.assertIn("created_at", created.data)
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(len(self.client.get(url).data), 4)

        self.client.force_authenticate(self.owner)
        owner_url = reverse("employer-company-membership", args=[self.company.pk, self.owner_membership.pk])
        self.assertEqual(self.client.delete(owner_url).status_code, 409)
        demote_last_owner = self.client.post(
            url, {"email": self.owner.email, "role": "recruiter"}, format="json"
        )
        self.assertEqual(demote_last_owner.status_code, 409)
        self.owner_membership.refresh_from_db()
        self.assertEqual(self.owner_membership.role, EmployerMembership.PermissionRole.OWNER)
        admin_url = reverse("employer-company-membership", args=[self.company.pk, self.admin_membership.pk])
        self.assertEqual(self.client.delete(admin_url).status_code, 204)
        self.admin_membership.refresh_from_db()
        self.assertFalse(self.admin_membership.is_active)

        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get(reverse("employer-company", args=[self.company.pk])).status_code, 403)
        self.assertEqual(self.client.post(url, {"email": self.other.email, "role": "recruiter"}, format="json").status_code, 403)

    def test_admin_can_manage_recruiters_but_cannot_revoke_admin_and_owner_can_grant_roles(self):
        memberships_url = reverse("employer-company-memberships", args=[self.company.pk])
        recruiter_url = reverse("employer-company-membership", args=[self.company.pk, self.recruiter_membership.pk])
        admin_url = reverse("employer-company-membership", args=[self.company.pk, self.admin_membership.pk])
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.delete(recruiter_url).status_code, 204)
        forbidden = self.client.delete(admin_url)
        self.assertEqual(forbidden.status_code, 403)
        self.admin_membership.refresh_from_db()
        self.assertTrue(self.admin_membership.is_active)

        self.client.force_authenticate(self.owner)
        owner_grant = self.client.post(memberships_url, {"email": self.other.email, "role": "owner"}, format="json")
        self.assertEqual(owner_grant.status_code, 201, owner_grant.data)
        admin_grant = self.client.post(memberships_url, {"email": self.recruiter.email, "role": "admin"}, format="json")
        self.assertEqual(admin_grant.status_code, 200, admin_grant.data)
        self.recruiter_membership.refresh_from_db()
        self.assertEqual(self.recruiter_membership.role, EmployerMembership.PermissionRole.ADMIN)
        self.assertTrue(self.recruiter_membership.is_active)

    def test_only_employer_users_can_be_added_as_members(self):
        self.client.force_authenticate(self.owner)
        response = self.client.post(
            reverse("employer-company-memberships", args=[self.company.pk]),
            {"email": self.candidate.email, "role": "recruiter"}, format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("email", response.data)

    def test_anonymous_and_wrong_role_users_cannot_manage_companies(self):
        company_url = reverse("employer-company", args=[self.company.pk])
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(company_url).status_code, (401, 403))
        self.client.force_authenticate(self.candidate)
        self.assertEqual(self.client.get(company_url).status_code, 403)
        self.assertEqual(self.client.patch(company_url, {"name": "No"}, format="json").status_code, 403)
        self.assertEqual(self.client.post(reverse("employer-companies"), {"name": "No"}, format="json").status_code, 403)

    def test_public_company_endpoints_expose_only_approved_public_fields(self):
        hidden = create_company(name="Pending Company", approval_status=Company.ApprovalStatus.PENDING)
        approved = create_company(name="Public Company", verification_status=Company.VerificationStatus.REJECTED)
        rows = self.client.get(reverse("public-companies")).data
        self.assertEqual([row["name"] for row in rows], ["Example Labs", "Public Company"])
        self.assertNotIn("Pending Company", [row["name"] for row in rows])
        self.assertEqual(set(rows[0]), {
            "id", "name", "description", "website", "size", "headquarters_city",
            "headquarters_country", "locations",
        })
        self.assertEqual(self.client.get(reverse("public-company", args=[approved.pk])).status_code, 200)
        self.assertEqual(self.client.get(reverse("public-company", args=[hidden.pk])).status_code, 404)
