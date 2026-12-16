import json
from pathlib import Path
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.ats import InvalidFeed, fetch, parse, synchronize
from domain.ats_extraction import extract
from domain.models import Company, EmployerMembership, User, Vacancy, VacancySource
from domain.skills_matching import SkillsMatchError
from domain.tasks import refresh_ats, schedule_ats


def fixture(provider):
    return json.loads((Path(__file__).parent / "testdata" / "ats" / f"{provider}.json").read_text())


@override_settings(ATS_IMPORT_ENABLED=True, ATS_OPENAI_ENABLED=False)
class ImportTests(TestCase):
    def setUp(self):
        self.source = VacancySource.objects.create(
            company=Company.objects.create(
                name="Synthetic", approval_status=Company.ApprovalStatus.APPROVED,
                verification_status=Company.VerificationStatus.VERIFIED,
            ),
            created_by=User.objects.create_user("ats@example.test", role=User.Role.EMPLOYER),
            permission_verified_at=timezone.now(), provider="greenhouse",
            url="https://boards-api.greenhouse.io/v1/boards/synthetic/jobs?content=true",
        )
        self.payload = fixture("greenhouse")

    def sync(self, payload):
        with patch("domain.ats._read", side_effect=["User-agent: *\nAllow: /", json.dumps(payload)]):
            return refresh_ats.run(self.source.pk)

    def test_moderation_deduplication_and_withdrawal(self):
        duplicate = dict(self.payload["jobs"][0])
        duplicate["absolute_url"] = duplicate["absolute_url"].split("?")[0] + "#copy"
        self.payload["jobs"].append(duplicate)
        self.payload["meta"]["total"] = 3
        self.assertEqual(self.sync(self.payload), 1)
        row = Vacancy.objects.get()
        self.assertEqual(row.status, Vacancy.Status.PENDING_REVIEW)
        self.assertEqual(row.required_skills, ["Python", "Django"])
        self.assertEqual(row.salary_min, 150000)
        self.assertEqual(str(row.application_deadline), "2099-11-01")
        self.assertFalse(row.experience_required)
        self.assertNotIn("<", row.description)
        self.assertEqual(self.client.get("/api/vacancies/").data["count"], 0)
        row.status = Vacancy.Status.APPROVED
        row.save()
        self.sync(self.payload)
        found = self.client.get("/api/vacancies/?q=Python").data["results"]
        self.assertEqual([r["source_url"] for r in found], ["https://job-boards.greenhouse.io/synthetic/jobs/42"])
        self.sync({"jobs": [], "meta": {"total": 0}})
        self.assertEqual(self.client.get("/api/vacancies/").data["count"], 0)
        self.sync(self.payload)
        self.assertEqual(Vacancy.objects.get().status, Vacancy.Status.PENDING_REVIEW)

    def test_lever_filter_and_change_requires_review(self):
        self.source.provider = "lever"
        self.source.url = "https://api.lever.co/v0/postings/synthetic?mode=json"
        self.source.save()
        data = fixture("lever")
        self.sync(data)
        row = Vacancy.objects.get()
        self.assertEqual((row.opportunity_type, row.work_format, row.employment_type),
                         ("trainee", "hybrid", "part_time"))
        row.status = Vacancy.Status.APPROVED
        row.save()
        data[0]["descriptionPlain"] = "Use Python"
        self.sync(data)
        row = Vacancy.objects.get()
        self.assertEqual(row.required_skills, ["Python"])
        self.assertEqual(row.status, Vacancy.Status.PENDING_REVIEW)

    def test_failure_preserves_last_success_and_listing(self):
        self.sync(self.payload)
        self.source.refresh_from_db()
        previous = self.source.last_fetched_at
        self.assertIsNotNone(previous)
        for bad in ({}, {"jobs": [{}]}, {"jobs": [], "meta": {"total": 2}}):
            with self.assertRaises(InvalidFeed):
                self.sync(bad)
        with patch("domain.ats._read", side_effect=TimeoutError), self.assertRaises(TimeoutError):
            synchronize(self.source.pk)
        self.source.refresh_from_db()
        self.assertEqual(previous, self.source.last_fetched_at)
        self.assertTrue(Vacancy.objects.get().source_active)

    def test_reject_unknown_hosts_and_disallowed_paths(self):
        with patch("domain.ats._read", return_value="User-agent: *\nDisallow: /") as read:
            with self.assertRaises(InvalidFeed):
                fetch(self.source)
            read.assert_called_once_with("https://boards-api.greenhouse.io/robots.txt", 512000)
        self.payload["jobs"][0]["absolute_url"] = "https://example.org/bad"
        with self.assertRaises(InvalidFeed):
            parse(self.source, self.payload)
        self.source.url = "https://example.org/feed"
        with patch("domain.ats._read") as read, self.assertRaises(InvalidFeed):
            fetch(self.source)
        read.assert_not_called()

    def test_disabled_and_unverified_sources_never_fetched(self):
        with patch("domain.ats._read") as read, patch.object(refresh_ats, "delay") as delay:
            with override_settings(ATS_IMPORT_ENABLED=False):
                schedule_ats.run()
                refresh_ats.run(self.source.pk)
            delay.assert_not_called()
            schedule_ats.run()
            delay.assert_called_once_with(self.source.pk)
            self.source.permission_verified_at = None
            self.source.save()
            refresh_ats.run(self.source.pk)
            read.assert_not_called()

    def test_company_cannot_override_provider_content(self):
        self.sync(self.payload)
        row = Vacancy.objects.get()
        EmployerMembership.objects.create(
            user=row.created_by, company=row.company, role=EmployerMembership.PermissionRole.OWNER,
        )
        client = APIClient()
        client.force_authenticate(row.created_by)
        url = reverse("employer-vacancy", args=[row.company_id, row.pk])
        self.assertEqual(client.patch(url, {"title": "Rewrite"}, format="json").status_code, 409)

    def test_transient_failure_is_retried_with_bounded_backoff(self):
        with patch("domain.ats._read", side_effect=TimeoutError), patch.object(
            refresh_ats, "retry", side_effect=TimeoutError
        ) as retry, self.assertRaises(TimeoutError):
            refresh_ats.run(self.source.pk)
        retry.assert_called_once()
        self.assertLessEqual(retry.call_args.kwargs["countdown"], 5)
        self.assertEqual(refresh_ats.max_retries, 3)

    def test_overlapping_newer_snapshot_wins(self):
        def outer_fetch(source):
            with patch("domain.ats.fetch", return_value={"jobs": [], "meta": {"total": 0}}):
                synchronize(source.pk)
            return self.payload

        with patch("domain.ats.fetch", side_effect=outer_fetch):
            self.assertEqual(synchronize(self.source.pk), 0)
        self.assertFalse(Vacancy.objects.exists())

    def test_permission_revoked_in_flight(self):
        def revoke(source):
            VacancySource.objects.filter(pk=source.pk).update(permission_verified_at=None)
            return self.payload

        with patch("domain.ats.fetch", side_effect=revoke):
            self.assertEqual(synchronize(self.source.pk), 0)
        self.assertFalse(Vacancy.objects.exists())

    @override_settings(ATS_OPENAI_ENABLED=True, OPENAI_API_KEY="fixture")
    def test_extraction_requires_evidence_and_survives_outage(self):
        with patch("domain.ats_extraction.request_structured_output") as ai:
            ai.return_value = {"skills": ["Rust", "Invented"], "salary": "10-100 USD",
                               "no_experience": "No experience required"}
            fields = extract("Rust developer")
            self.assertEqual(fields["required_skills"], ["Rust"])
            self.assertIsNone(fields["salary_min"])
            self.assertTrue(fields["experience_required"])
            ai.side_effect = SkillsMatchError("unavailable")
            self.assertEqual(extract("Python")["required_skills"], ["Python"])
