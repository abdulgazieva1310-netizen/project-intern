import json
from datetime import timedelta
from unittest.mock import patch

from django.conf import settings
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.models import CandidateProfile, Company, User, Vacancy
from domain.skills_matching import SkillsMatchError, match_candidate_to_vacancy


class SkillsMatchingServiceTests(TestCase):
    def test_rule_based_fallback_returns_explainable_skill_comparison(self):
        result = match_candidate_to_vacancy([" Python ", "SQL", "python"], ["Python", "Django"])

        self.assertEqual(result, {
            "match_level": "moderate",
            "matched_skills": ["Python"],
            "skill_gaps": ["Django"],
            "explanation": "Your listed skills match 1 of 2 requirements; 1 listed skill gaps remain.",
            "source": "rule_based",
        })

    @override_settings(OPENAI_API_KEY="server-side-test-key")
    def test_ai_result_is_accepted_only_when_lists_cover_known_requirements(self):
        with patch("domain.skills_matching._call_openai", return_value={
            "match_level": "strong",
            "matched_skills": ["python"],
            "skill_gaps": ["Django"],
            "explanation": "The candidate has excellent leadership and communication skills.",
        }) as provider:
            result = match_candidate_to_vacancy(["Python"], ["Python", "Django"])

        provider.assert_called_once_with(["Python"], ["Python", "Django"])
        self.assertEqual(result["source"], "ai")
        self.assertEqual(result["matched_skills"], ["Python"])
        self.assertEqual(
            result["explanation"],
            "Your listed skills match 1 of 2 requirements; 1 listed skill gaps remain.",
        )

    @override_settings(OPENAI_API_KEY="server-side-test-key")
    def test_malformed_ai_output_uses_rule_based_fallback(self):
        with patch("domain.skills_matching._call_openai", return_value={
            "match_level": "excellent",
            "matched_skills": ["Invented skill"],
            "skill_gaps": [],
            "explanation": "Unsupported response.",
        }):
            result = match_candidate_to_vacancy(["Python"], ["Python", "Django"])

        self.assertEqual(result["source"], "rule_based")
        self.assertEqual(result["matched_skills"], ["Python"])
        self.assertEqual(result["skill_gaps"], ["Django"])

    @override_settings(OPENAI_API_KEY="server-side-test-key")
    def test_provider_outage_uses_rule_based_fallback(self):
        with patch(
            "domain.skills_matching._call_openai",
            side_effect=SkillsMatchError("provider_unavailable"),
        ):
            result = match_candidate_to_vacancy(["Python"], ["Python", "Django"])

        self.assertEqual(result["source"], "rule_based")
        self.assertEqual(result["match_level"], "moderate")

    @override_settings(OPENAI_API_KEY="server-side-test-key")
    def test_provider_request_contains_only_skill_inputs_and_schema(self):
        provider_response = {
            "output": [{"type": "message", "content": [{
                "type": "output_text",
                "text": json.dumps({
                    "match_level": "strong", "matched_skills": ["Python"],
                    "skill_gaps": [], "explanation": "All listed requirements match.",
                }),
            }]}],
        }

        class Response:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self):
                return json.dumps(provider_response).encode("utf-8")

        with patch("domain.skills_matching.urlopen", return_value=Response()) as urlopen:
            result = match_candidate_to_vacancy(["Python"], ["Python"])

        sent = json.loads(urlopen.call_args.args[0].data)
        self.assertEqual(json.loads(sent["input"][1]["content"][0]["text"]), {
            "candidate_skills": ["Python"], "required_skills": ["Python"],
        })
        self.assertEqual(sent["store"], False)
        self.assertEqual(sent["text"]["format"]["type"], "json_schema")
        self.assertEqual(result["source"], "ai")


    @override_settings(OPENAI_API_KEY="groq-test", OPENAI_BASE_URL="https://api.groq.com/openai/v1")
    def test_compatible_provider_gets_a_user_agent_and_no_store_field(self):
        with patch("domain.skills_matching.urlopen", side_effect=OSError("refused")) as urlopen:
            match_candidate_to_vacancy(["Python"], ["Python", "SQL"])

        request = urlopen.call_args.args[0]
        self.assertEqual(request.get_header("User-agent"), "InternRadar/1.0 (+https://internradar.kz)")
        self.assertNotIn("store", json.loads(request.data))

    @override_settings(OPENAI_API_KEY="chaos-drill", OPENAI_BASE_URL="http://127.0.0.1:9500/v1/")
    def test_base_url_setting_points_the_client_at_another_endpoint(self):
        with patch("domain.skills_matching.urlopen", side_effect=OSError("refused")) as urlopen:
            result = match_candidate_to_vacancy(["Python"], ["Python", "SQL"])

        self.assertEqual(urlopen.call_args.args[0].full_url, "http://127.0.0.1:9500/v1/responses")
        self.assertEqual(result["source"], "rule_based")


class CandidateVacancyMatchingAPITests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.candidate = User.objects.create_user(
            "match-candidate@example.test", role=User.Role.CANDIDATE
        )
        self.employer = User.objects.create_user(
            "match-employer@example.test", role=User.Role.EMPLOYER
        )
        self.company = Company.objects.create(
            name="Match Company",
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )
        self.vacancy = Vacancy.objects.create(
            company=self.company,
            created_by=self.employer,
            title="Python Intern",
            description="Build software.",
            required_skills=["Python", "Django"],
            opportunity_type=Vacancy.OpportunityType.INTERNSHIP,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            application_deadline=timezone.localdate() + timedelta(days=7),
            status=Vacancy.Status.APPROVED,
        )
        self.url = reverse("candidate-vacancy-match", args=(self.vacancy.pk,))

    @override_settings(OPENAI_API_KEY="")
    def test_candidate_receives_advisory_match_without_private_profile_fields(self):
        CandidateProfile.objects.create(
            user=self.candidate,
            skills=["Python"],
            biography="This private biography must not enter the matching service.",
        )
        self.client.force_authenticate(self.candidate)
        with patch("domain.matching_api.match_candidate_to_vacancy", wraps=match_candidate_to_vacancy) as service:
            response = self.client.post(self.url, {}, format="json")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["source"], "rule_based")
        self.assertEqual(response.data["skill_gaps"], ["Django"])
        self.assertIn("advisory", response.data["notice"])
        service.assert_called_once_with(["Python"], ["Python", "Django"])

    def test_only_candidates_can_request_a_match_and_hidden_vacancies_are_not_found(self):
        self.assertEqual(self.client.post(self.url, {}, format="json").status_code, 401)
        self.client.force_authenticate(self.employer)
        self.assertEqual(self.client.post(self.url, {}, format="json").status_code, 403)
        self.client.force_authenticate(self.candidate)
        self.vacancy.status = Vacancy.Status.DRAFT
        self.vacancy.save(update_fields=("status",))
        self.assertEqual(self.client.post(self.url, {}, format="json").status_code, 404)

    @override_settings(REST_FRAMEWORK={
        **settings.REST_FRAMEWORK,
        "DEFAULT_THROTTLE_RATES": {
            **settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"],
            "matching": "1/minute",
        },
    })
    @override_settings(OPENAI_API_KEY="")
    def test_matching_endpoint_uses_its_scoped_rate_limit(self):
        self.client.force_authenticate(self.candidate)
        rates_patch = patch(
            "rest_framework.throttling.ScopedRateThrottle.THROTTLE_RATES",
            settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"],
        )
        rates_patch.start()
        self.addCleanup(rates_patch.stop)

        first = self.client.post(self.url, {}, format="json")
        second = self.client.post(self.url, {}, format="json")
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 429)
