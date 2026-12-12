from datetime import timedelta

from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from domain.models import CandidateFavorite, Company, User, Vacancy


class CandidateFavoriteAPITests(TestCase):
    def setUp(self):
        self.candidate = User.objects.create_user(
            "favorite-candidate@example.com", role=User.Role.CANDIDATE
        )
        self.other_candidate = User.objects.create_user(
            "other-candidate@example.com", role=User.Role.CANDIDATE
        )
        self.employer = User.objects.create_user(
            "favorite-employer@example.com", role=User.Role.EMPLOYER
        )
        self.admin = User.objects.create_superuser(
            "favorite-admin@example.com", password="safe-test-password"
        )
        company = Company.objects.create(
            name="Approved Systems",
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )
        self.vacancy = Vacancy.objects.create(
            company=company,
            created_by=self.employer,
            title="Junior Developer",
            description="Build software.",
            opportunity_type=Vacancy.OpportunityType.JUNIOR,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            status=Vacancy.Status.APPROVED,
            application_deadline=timezone.localdate() + timedelta(days=4),
        )
        self.draft = Vacancy.objects.create(
            company=company,
            created_by=self.employer,
            title="Private draft",
            description="Not public.",
            opportunity_type=Vacancy.OpportunityType.JUNIOR,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            status=Vacancy.Status.DRAFT,
        )
        self.client = APIClient()

    def test_candidate_can_create_list_and_remove_favorite_idempotently(self):
        url = reverse("candidate-favorites")
        self.client.force_authenticate(self.candidate)

        created = self.client.post(url, {"vacancy_id": self.vacancy.pk}, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data["vacancy"]["id"], self.vacancy.pk)
        duplicate = self.client.post(url, {"vacancy_id": str(self.vacancy.pk)}, format="json")
        self.assertEqual(duplicate.status_code, 200, duplicate.data)
        self.assertEqual(CandidateFavorite.objects.filter(user=self.candidate).count(), 1)

        listed = self.client.get(url)
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.data["count"], 1)
        self.assertEqual(listed.data["results"][0]["vacancy"]["id"], self.vacancy.pk)

        removed = self.client.delete(reverse("candidate-favorite", args=[self.vacancy.pk]))
        self.assertEqual(removed.status_code, 204)
        self.assertFalse(CandidateFavorite.objects.filter(user=self.candidate).exists())
        self.assertEqual(self.client.get(url).data["results"], [])

    def test_favorite_records_are_private_and_another_candidate_cannot_delete(self):
        favorite = CandidateFavorite.objects.create(user=self.candidate, vacancy=self.vacancy)
        url = reverse("candidate-favorites")
        other_client = APIClient()
        other_client.force_authenticate(self.other_candidate)

        self.assertEqual(other_client.get(url).data["results"], [])
        denied_delete = other_client.delete(
            reverse("candidate-favorite", args=[self.vacancy.pk])
        )
        self.assertEqual(denied_delete.status_code, 404)
        self.assertTrue(CandidateFavorite.objects.filter(pk=favorite.pk).exists())

    def test_only_candidates_can_access_favorites_and_anonymous_users_are_denied(self):
        url = reverse("candidate-favorites")
        for method, path, data in (
            ("get", url, None),
            ("post", url, {"vacancy_id": self.vacancy.pk}),
            ("delete", reverse("candidate-favorite", args=[self.vacancy.pk]), None),
        ):
            with self.subTest(method=method, authenticated=False):
                response = getattr(self.client, method)(path, data, format="json") if data else getattr(self.client, method)(path)
                self.assertGreaterEqual(response.status_code, 400)

        for user in (self.employer, self.admin):
            self.client.force_authenticate(user)
            with self.subTest(user=user.role):
                self.assertEqual(self.client.get(url).status_code, 403)
                self.assertEqual(
                    self.client.post(url, {"vacancy_id": self.vacancy.pk}, format="json").status_code,
                    403,
                )
        self.assertFalse(CandidateFavorite.objects.exists())

    def test_invalid_and_nonpublic_vacancies_cannot_be_favorited(self):
        self.client.force_authenticate(self.candidate)
        url = reverse("candidate-favorites")
        for payload in ({}, {"vacancy_id": True}, {"vacancy_id": "1.5"}, {"vacancy_id": self.vacancy.pk, "extra": 1}):
            with self.subTest(payload=payload):
                response = self.client.post(url, payload, format="json")
                self.assertEqual(response.status_code, 400)
        self.assertEqual(
            self.client.post(url, {"vacancy_id": self.draft.pk}, format="json").status_code,
            404,
        )
        self.assertFalse(CandidateFavorite.objects.exists())
