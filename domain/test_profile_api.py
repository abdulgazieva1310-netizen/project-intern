from django.test import TestCase
from rest_framework.test import APIClient

from domain.models import CandidateProfile, Company, EmployerMembership, User


class CandidateProfileApiTests(TestCase):
    def setUp(self):
        self.candidate = User.objects.create_user(
            "candidate@example.com", role=User.Role.CANDIDATE, email_verified=True
        )
        self.other = User.objects.create_user(
            "other@example.com", role=User.Role.CANDIDATE, email_verified=True
        )
        self.employer = User.objects.create_user(
            "employer@example.com", role=User.Role.EMPLOYER, email_verified=True
        )
        self.admin = User.objects.create_user("admin@example.com", role=User.Role.ADMINISTRATOR)
        self.client = APIClient()

    def test_profile_is_created_with_empty_values_and_private_default(self):
        self.client.force_authenticate(self.candidate)
        response = self.client.get("/api/candidate/profile/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["skills"], [])
        self.assertEqual(response.json()["education"], [])
        self.assertEqual(response.json()["experience"], [])
        self.assertEqual(response.json()["links"], [])
        self.assertFalse(response.json()["visible_to_employers"])
        self.assertTrue(CandidateProfile.objects.filter(user=self.candidate).exists())

    def test_patch_saves_valid_profile_and_partial_update_preserves_omitted_fields(self):
        self.client.force_authenticate(self.candidate)
        created = self.client.patch("/api/candidate/profile/", {
            "headline": "Junior developer", "skills": ["Python"],
            "education": [{"institution": "A University", "qualification": "BSc", "field_of_study": "IT", "start_date": "2022-09-01", "end_date": ""}],
            "links": [{"label": "Portfolio", "url": "https://example.com/me"}],
        }, format="json")
        self.assertEqual(created.status_code, 200, created.content)
        partial = self.client.patch("/api/candidate/profile/", {"city": "Almaty"}, format="json")
        self.assertEqual(partial.status_code, 200)
        self.assertEqual(partial.json()["headline"], "Junior developer")
        self.assertEqual(partial.json()["skills"], ["Python"])
        self.assertEqual(partial.json()["city"], "Almaty")

    def test_invalid_payload_returns_field_errors_without_partial_save(self):
        self.client.force_authenticate(self.candidate)
        self.client.patch("/api/candidate/profile/", {"headline": "Saved"}, format="json")
        response = self.client.patch("/api/candidate/profile/", {
            "headline": "Would be overwritten", "skills": ["   "],
            "links": [{"label": "bad", "url": "/relative"}],
        }, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("skills", response.json())
        self.assertIn("links", response.json())
        self.assertEqual(CandidateProfile.objects.get(user=self.candidate).headline, "Saved")

    def test_malformed_absolute_url_returns_field_error_without_partial_save(self):
        self.client.force_authenticate(self.candidate)
        profile = CandidateProfile.objects.create(user=self.candidate, headline="Saved")
        response = self.client.patch("/api/candidate/profile/", {
            "headline": "Would be overwritten",
            "links": [{"label": "Broken", "url": "http://[::1"}],
        }, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("links", response.json())
        self.assertIn("url", str(response.json()["links"]))
        profile.refresh_from_db()
        self.assertEqual(profile.headline, "Saved")
        self.assertEqual(profile.links, [])

    def test_wrong_role_anonymous_and_unverified_access_are_rejected(self):
        self.assertEqual(self.client.get("/api/candidate/profile/").status_code, 401)
        for user in (self.employer, self.admin):
            self.client.force_authenticate(user)
            self.assertEqual(self.client.get("/api/candidate/profile/").status_code, 403)
        unverified = User.objects.create_user("pending@example.com", role=User.Role.CANDIDATE)
        self.client.force_authenticate(unverified)
        self.assertEqual(self.client.get("/api/candidate/profile/").status_code, 403)

    def test_employer_read_requires_active_membership_and_returns_selected_fields_only(self):
        profile = CandidateProfile.objects.create(
            user=self.candidate, headline="Developer", biography="Bio", city="Astana",
            skills=["Python"], visible_to_employers=True,
            employer_visible_sections=["headline", "skills"],
        )
        company = Company.objects.create(name="Example")
        url = f"/api/employer/companies/{company.pk}/candidates/{self.candidate.pk}/profile/"
        self.client.force_authenticate(self.employer)
        self.assertEqual(self.client.get(url).status_code, 403)
        membership = EmployerMembership.objects.create(
            user=self.employer, company=company, role=EmployerMembership.PermissionRole.RECRUITER
        )
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"headline": "Developer", "skills": ["Python"]})
        membership.is_active = False
        membership.save(update_fields=["is_active"])
        self.assertEqual(self.client.get(url).status_code, 403)
        membership.is_active = True
        membership.save(update_fields=["is_active"])
        profile.visible_to_employers = False
        profile.save(update_fields=["visible_to_employers"])
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_profile_cannot_be_read_by_other_candidate_or_administrator(self):
        CandidateProfile.objects.create(user=self.candidate)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get("/api/candidate/profile/").status_code, 200)
        # The self-service endpoint always resolves the authenticated user's own record.
        self.assertEqual(CandidateProfile.objects.get(user=self.other).user_id, self.other.pk)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.patch("/api/candidate/profile/", {"city": "X"}, format="json").status_code, 403)

    def test_profile_write_requires_session_csrf_token(self):
        client = APIClient(enforce_csrf_checks=True)
        client.force_login(self.candidate)
        missing = client.patch("/api/candidate/profile/", {"city": "Astana"}, format="json")
        self.assertEqual(missing.status_code, 403)
        csrf = client.get("/api/auth/csrf/").json()["csrfToken"]
        accepted = client.patch("/api/candidate/profile/", {"city": "Astana"}, format="json", HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(accepted.status_code, 200)
