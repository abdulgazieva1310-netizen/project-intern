"""Contract and regression tests reconciling OpenAPI 3.1 with Django endpoints (#79)."""

from datetime import timedelta
import json
import re
from unittest.mock import patch

from django.conf import settings
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import resolve
from django.utils import timezone
from rest_framework.test import APIClient

from domain.management.commands.export_openapi import REPO_ROOT
from domain.models import (
    Application,
    CandidateProfile,
    Company,
    EmployerMembership,
    Interview,
    Notification,
    User,
    Vacancy,
)
from domain.skills_matching import MATCH_LEVELS
from config.urls import urlpatterns


class OpenApiContractRegressionTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.candidate = User.objects.create_user(
            "contract-candidate@example.test",
            password="A-unique-password-947!",
            role=User.Role.CANDIDATE,
            email_verified=True,
        )
        self.employer = User.objects.create_user(
            "contract-employer@example.test",
            password="A-unique-password-947!",
            role=User.Role.EMPLOYER,
            email_verified=True,
        )
        self.company = Company.objects.create(
            name="Contract Systems",
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )

    def _served_schema(self):
        response = self.client.get("/api/openapi.json")
        self.assertEqual(response.status_code, 200)
        return response.json()

    def _make_vacancy(self, **overrides):
        fields = {
            "company": self.company,
            "created_by": self.employer,
            "title": "Junior Backend Engineer",
            "description": "Build and maintain API services.",
            "required_skills": ["Python", "Django"],
            "opportunity_type": Vacancy.OpportunityType.JUNIOR,
            "experience_required": False,
            "city": "Almaty",
            "country": "Kazakhstan",
            "work_format": Vacancy.WorkFormat.ONSITE,
            "employment_type": Vacancy.EmploymentType.FULL_TIME,
            "application_deadline": timezone.localdate() + timedelta(days=14),
            "english_requirement": Vacancy.EnglishRequirement.INTERMEDIATE,
            "status": Vacancy.Status.APPROVED,
        }
        fields.update(overrides)
        return Vacancy.objects.create(**fields)

    def test_committed_openapi_yaml_agrees_with_served_schema_and_all_routes_resolve(self):
        served = self._served_schema()
        raw_yaml = (REPO_ROOT / "openapi.yaml").read_text(encoding="utf-8")
        json_body = "\n".join(
            line for line in raw_yaml.splitlines() if not line.startswith("#")
        )
        committed = json.loads(json_body)

        self.assertEqual(committed, served)
        self.assertEqual(served["openapi"], "3.1.0")
        registration_responses = served["paths"]["/api/auth/register/"]["post"]["responses"]
        self.assertIn("202", registration_responses)
        self.assertNotIn("201", registration_responses)
        self.assertEqual(
            registration_responses["202"]["content"]["application/json"]["example"],
            {
                "detail": (
                    "If this email address can be registered, "
                    "check your inbox for next steps."
                )
            },
        )

        for template in served["paths"]:
            concrete = re.sub(r"\{[^}]+\}", "1", template)
            with self.subTest(path=template):
                match = resolve(concrete)
                self.assertIsNotNone(match.func)

        routed_api_paths = {}
        for entry in urlpatterns:
            pattern = str(entry.pattern)
            if not pattern.startswith("api/"):
                continue
            oa_path = "/" + re.sub(
                r"<(?:(?:[A-Za-z_]\w*):)?([A-Za-z_]\w*)>", r"{\1}", pattern
            ).lstrip("/")
            cls = getattr(entry.callback, "cls", None)
            if cls is not None and hasattr(cls, "http_method_names"):
                view_methods = {
                    method
                    for method in cls.http_method_names
                    if method in {"get", "post", "put", "patch", "delete"}
                    and hasattr(cls, method)
                }
            else:
                view_methods = {"get"}
            routed_api_paths[oa_path] = view_methods

        self.assertEqual(set(served["paths"].keys()), set(routed_api_paths.keys()))
        for oa_path, expected_methods in routed_api_paths.items():
            documented_methods = {
                method
                for method in served["paths"][oa_path]
                if method in {"get", "post", "put", "patch", "delete"}
            }
            with self.subTest(path=oa_path):
                self.assertEqual(documented_methods, expected_methods)

        schemas = served["components"]["schemas"]
        self.assertEqual(schemas["UserRole"]["enum"], list(User.Role.values))
        self.assertEqual(schemas["CompanySize"]["enum"], list(Company.Size.values))
        self.assertEqual(
            schemas["CompanyVerificationStatus"]["enum"],
            list(Company.VerificationStatus.values),
        )
        self.assertEqual(
            schemas["CompanyApprovalStatus"]["enum"],
            list(Company.ApprovalStatus.values),
        )
        self.assertEqual(
            schemas["EmployerMembershipRole"]["enum"],
            list(EmployerMembership.PermissionRole.values),
        )
        self.assertEqual(schemas["VacancyStatus"]["enum"], list(Vacancy.Status.values))
        self.assertEqual(schemas["ApplicationStatus"]["enum"], list(Application.Status.values))
        self.assertEqual(
            schemas["InterviewResponseStatus"]["enum"],
            list(Interview.ResponseStatus.values),
        )
        self.assertEqual(
            schemas["NotificationEventType"]["enum"],
            list(Notification.EventType.values),
        )

        # Authenticated unsafe methods must require BOTH sessionCookie AND csrfCookie.
        for template, path_item in served["paths"].items():
            for method, operation in path_item.items():
                if method not in {"post", "put", "patch", "delete"}:
                    continue
                security = operation.get("security", [])
                if any("sessionCookie" in requirement for requirement in security):
                    with self.subTest(path=template, method=method):
                        self.assertEqual(
                            security,
                            [{"sessionCookie": [], "csrfCookie": []}],
                        )

        serialized = json.dumps(served)
        for sensitive in (
            "object_key",
            "encrypted_credentials",
            "token_digest",
            "OPENAI_API_KEY",
            "RESEND_API_KEY",
            "biography",
        ):
            self.assertNotIn(sensitive, serialized)

    def test_candidate_profile_update_method_agrees_between_schema_and_runtime(self):
        served = self._served_schema()
        profile_path = served["paths"]["/api/candidate/profile/"]

        self.assertIn("patch", profile_path)
        self.assertNotIn("put", profile_path)
        patch_op = profile_path["patch"]
        self.assertEqual(patch_op["security"], [{"sessionCookie": [], "csrfCookie": []}])
        for status_code in ("200", "400", "401", "403"):
            self.assertIn(status_code, patch_op["responses"])

        documented_example = patch_op["requestBody"]["content"]["application/json"]["example"]
        csrf_client = APIClient(enforce_csrf_checks=True)
        csrf_client.force_login(self.candidate)
        csrf_token = csrf_client.get("/api/auth/csrf/").json()["csrfToken"]

        # Exercise the exact documented method and payload against Django.
        documented_response = csrf_client.patch(
            "/api/candidate/profile/",
            documented_example,
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(documented_response.status_code, 200, documented_response.content)
        for key, value in documented_example.items():
            self.assertEqual(documented_response.json()[key], value)

        # Confirm the old undocumented PUT method is rejected by the backend.
        put_response = csrf_client.put(
            "/api/candidate/profile/",
            documented_example,
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(put_response.status_code, 405)

    def test_public_onsite_work_format_agrees_across_schema_validation_and_responses(self):
        served = self._served_schema()
        params = {
            param["name"]: param
            for param in served["paths"]["/api/vacancies/"]["get"]["parameters"]
            if "name" in param
        }
        work_format_enum = params["work_format"]["schema"]["enum"]
        self.assertEqual(work_format_enum, list(Vacancy.WorkFormat.values))
        self.assertIn("on_site", work_format_enum)
        self.assertNotIn("onsite", work_format_enum)
        self.assertEqual(
            params["opportunity_type"]["schema"]["enum"],
            list(Vacancy.OpportunityType.values),
        )
        self.assertEqual(
            params["employment_type"]["schema"]["enum"],
            list(Vacancy.EmploymentType.values),
        )
        self.assertEqual(
            params["english_requirement"]["schema"]["enum"],
            list(Vacancy.EnglishRequirement.values),
        )

        onsite_vacancy = self._make_vacancy(
            title="On-site Intern", work_format=Vacancy.WorkFormat.ONSITE
        )
        self._make_vacancy(title="Remote Intern", work_format=Vacancy.WorkFormat.REMOTE)

        # Documented value succeeds and matches serialized list and detail responses.
        listed = self.client.get("/api/vacancies/", {"work_format": "on_site"})
        self.assertEqual(listed.status_code, 200, listed.data)
        self.assertEqual([row["id"] for row in listed.data["results"]], [onsite_vacancy.pk])
        self.assertEqual(listed.data["results"][0]["work_format"], "on_site")

        detail = self.client.get(f"/api/vacancies/{onsite_vacancy.pk}/")
        self.assertEqual(detail.status_code, 200, detail.data)
        self.assertEqual(detail.data["work_format"], "on_site")

        # Legacy mistyped schema value is rejected by validation.
        rejected = self.client.get("/api/vacancies/", {"work_format": "onsite"})
        self.assertEqual(rejected.status_code, 400)
        self.assertIn("work_format", rejected.data)

    @override_settings(OPENAI_API_KEY="")
    def test_candidate_vacancy_matching_contract_matches_runtime_and_errors(self):
        served = self._served_schema()
        match_path = served["paths"]["/api/candidate/vacancies/{vacancy_id}/match/"]
        self.assertIn("post", match_path)
        op = match_path["post"]

        self.assertEqual(op["security"], [{"sessionCookie": [], "csrfCookie": []}])
        self.assertIn({"$ref": "#/components/parameters/VacancyId"}, op["parameters"])
        self.assertFalse(op["requestBody"]["required"])
        for status_code in ("200", "401", "403", "404", "429"):
            self.assertIn(status_code, op["responses"])

        response_schema = op["responses"]["200"]["content"]["application/json"]["schema"]
        self.assertEqual(
            set(response_schema["required"]),
            {"match_level", "matched_skills", "skill_gaps", "explanation", "source", "notice"},
        )
        self.assertEqual(
            response_schema["properties"]["match_level"]["enum"], list(MATCH_LEVELS)
        )
        self.assertEqual(
            response_schema["properties"]["source"]["enum"], ["ai", "rule_based"]
        )

        vacancy = self._make_vacancy(required_skills=["Python", "Django"])
        CandidateProfile.objects.create(
            user=self.candidate,
            first_name="PrivateName",
            biography="Private biography that must never appear in match responses.",
            skills=["Python"],
        )
        url = f"/api/candidate/vacancies/{vacancy.pk}/match/"
        example_body = op["requestBody"]["content"]["application/json"]["examples"][
            "profileSkillsOnly"
        ]["value"]

        # 401 Unauthenticated
        self.assertEqual(self.client.post(url, example_body, format="json").status_code, 401)

        # 403 Missing CSRF on cookie-authenticated POST
        csrf_client = APIClient(enforce_csrf_checks=True)
        csrf_client.force_login(self.candidate)
        self.assertEqual(csrf_client.post(url, example_body, format="json").status_code, 403)

        # 403 Wrong role (employer) even with valid CSRF
        employer_client = APIClient(enforce_csrf_checks=True)
        employer_client.force_login(self.employer)
        employer_csrf = employer_client.get("/api/auth/csrf/").json()["csrfToken"]
        self.assertEqual(
            employer_client.post(
                url, example_body, format="json", HTTP_X_CSRFTOKEN=employer_csrf
            ).status_code,
            403,
        )

        # 200 Valid candidate session + CSRF
        candidate_csrf = csrf_client.get("/api/auth/csrf/").json()["csrfToken"]
        ok = csrf_client.post(
            url, example_body, format="json", HTTP_X_CSRFTOKEN=candidate_csrf
        )
        self.assertEqual(ok.status_code, 200, ok.content)
        payload = ok.json()
        self.assertTrue(set(response_schema["required"]).issubset(payload.keys()))
        self.assertIn(payload["match_level"], response_schema["properties"]["match_level"]["enum"])
        self.assertIn(payload["source"], response_schema["properties"]["source"]["enum"])
        self.assertEqual(payload["matched_skills"], ["Python"])
        self.assertEqual(payload["skill_gaps"], ["Django"])
        self.assertNotIn("PrivateName", json.dumps(payload))
        self.assertNotIn("Private biography", json.dumps(payload))

        # 404 Non-public vacancy
        draft = self._make_vacancy(title="Hidden Draft", status=Vacancy.Status.DRAFT)
        not_found = csrf_client.post(
            f"/api/candidate/vacancies/{draft.pk}/match/",
            example_body,
            format="json",
            HTTP_X_CSRFTOKEN=candidate_csrf,
        )
        self.assertEqual(not_found.status_code, 404)

    @override_settings(
        OPENAI_API_KEY="",
        REST_FRAMEWORK={
            **settings.REST_FRAMEWORK,
            "DEFAULT_THROTTLE_RATES": {
                **settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"],
                "matching": "1/minute",
            },
        },
    )
    def test_matching_contract_429_rate_limit_behavior(self):
        vacancy = self._make_vacancy()
        csrf_client = APIClient(enforce_csrf_checks=True)
        csrf_client.force_login(self.candidate)
        csrf_token = csrf_client.get("/api/auth/csrf/").json()["csrfToken"]
        url = f"/api/candidate/vacancies/{vacancy.pk}/match/"

        with patch(
            "rest_framework.throttling.ScopedRateThrottle.THROTTLE_RATES",
            settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"],
        ):
            first = csrf_client.post(url, {}, format="json", HTTP_X_CSRFTOKEN=csrf_token)
            second = csrf_client.post(url, {}, format="json", HTTP_X_CSRFTOKEN=csrf_token)

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 429)
