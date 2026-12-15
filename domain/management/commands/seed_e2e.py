"""Seed isolated synthetic actors and vacancies for Playwright E2E tests (#63, #31, #32).

All generated records use `@e2e.internradar.invalid` (RFC 2606 reserved domain) so
`--clear` removes only E2E fixtures without touching any other data. Refuses to run
when DEBUG is off unless `--allow-non-debug` is passed.
"""

from datetime import timedelta
import json
import os
import re

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from domain.models import (
    Application,
    ApplicationStatusEvent,
    CandidateDocument,
    CandidateFavorite,
    CandidateSavedSearch,
    Company,
    EmailDelivery,
    EmployerMembership,
    EmployerVerificationDecision,
    EmployerVerificationSubmission,
    Interview,
    Notification,
    User,
    Vacancy,
    VacancyModerationDecision,
    VacancySource,
)

E2E_DOMAIN = "e2e.internradar.invalid"


def _sanitize_run_id(raw):
    slug = re.sub(r"[^a-z0-9-]+", "-", (raw or "e2e").lower()).strip("-")
    if not slug or len(slug) > 24:
        raise CommandError("--run-id must be 1-24 lowercase alphanumeric/hyphen characters.")
    return slug


class Command(BaseCommand):
    help = "Seed isolated synthetic users, companies, and vacancies for browser E2E tests."

    def add_arguments(self, parser):
        parser.add_argument(
            "--run-id",
            default="e2e",
            help="Short slug isolating synthetic names and emails for a test run.",
        )
        parser.add_argument(
            "--clear",
            action="store_true",
            help="Remove previously seeded E2E data and exit.",
        )
        parser.add_argument(
            "--allow-non-debug",
            action="store_true",
            help="Allow running in a dedicated non-DEBUG E2E environment.",
        )

    def handle(self, *args, **options):
        if not settings.DEBUG and not options["allow_non_debug"]:
            raise CommandError("DEBUG is off. Pass --allow-non-debug for a dedicated E2E stack.")

        run_id = _sanitize_run_id(options["run_id"])
        password = os.environ.get("E2E_PASSWORD", "")
        if not options["clear"] and len(password) < 8:
            raise CommandError("Set E2E_PASSWORD (at least 8 characters) before seeding E2E data.")

        with transaction.atomic():
            self._clear()
            if options["clear"]:
                self.stdout.write(json.dumps({"cleared": True}))
                return
            manifest = self._seed(run_id, password)

        self.stdout.write(json.dumps(manifest, indent=2))

    def _clear(self):
        users = User.objects.filter(email__iendswith=f"@{E2E_DOMAIN}")
        companies = Company.objects.filter(
            Q(website__iendswith=E2E_DOMAIN) | Q(memberships__user__in=users)
        )
        company_ids = list(companies.values_list("pk", flat=True).distinct())

        Notification.objects.filter(
            Q(recipient__in=users)
            | Q(application__candidate__in=users)
            | Q(application__vacancy__company_id__in=company_ids)
            | Q(interview__application__candidate__in=users)
            | Q(interview__application__vacancy__company_id__in=company_ids)
        ).delete()
        EmailDelivery.objects.filter(recipient_email__iendswith=f"@{E2E_DOMAIN}").delete()
        Interview.objects.filter(
            Q(application__candidate__in=users)
            | Q(application__vacancy__company_id__in=company_ids)
            | Q(created_by__in=users)
        ).delete()
        ApplicationStatusEvent.objects.filter(
            Q(application__candidate__in=users)
            | Q(application__vacancy__company_id__in=company_ids)
            | Q(actor__in=users)
        ).delete()
        Application.objects.filter(
            Q(candidate__in=users) | Q(vacancy__company_id__in=company_ids)
        ).delete()
        CandidateDocument.objects.filter(user__in=users).delete()
        CandidateFavorite.objects.filter(
            Q(user__in=users) | Q(vacancy__company_id__in=company_ids)
        ).delete()
        CandidateSavedSearch.objects.filter(user__in=users).delete()
        VacancyModerationDecision.objects.filter(
            Q(vacancy__company_id__in=company_ids)
            | Q(vacancy__created_by__in=users)
            | Q(actor__in=users)
        ).delete()
        Vacancy.objects.filter(Q(company_id__in=company_ids) | Q(created_by__in=users)).delete()
        VacancySource.objects.filter(
            Q(company_id__in=company_ids) | Q(created_by__in=users)
        ).delete()
        EmployerVerificationDecision.objects.filter(
            Q(company_id__in=company_ids) | Q(actor__in=users)
        ).delete()
        EmployerVerificationSubmission.objects.filter(
            Q(company_id__in=company_ids) | Q(submitted_by__in=users)
        ).delete()
        Company.objects.filter(pk__in=company_ids).delete()
        users.delete()

    def _seed(self, run_id, password):
        today = timezone.localdate()

        admin_user = User.objects.create_user(
            email=f"admin-{run_id}@{E2E_DOMAIN}",
            password=password,
            role=User.Role.ADMINISTRATOR,
            email_verified=True,
        )
        candidate_other = User.objects.create_user(
            email=f"candidate-other-{run_id}@{E2E_DOMAIN}",
            password=password,
            role=User.Role.CANDIDATE,
            email_verified=True,
        )
        employer_primary = User.objects.create_user(
            email=f"employer-primary-{run_id}@{E2E_DOMAIN}",
            password=password,
            role=User.Role.EMPLOYER,
            email_verified=True,
        )
        employer_unrelated = User.objects.create_user(
            email=f"employer-unrelated-{run_id}@{E2E_DOMAIN}",
            password=password,
            role=User.Role.EMPLOYER,
            email_verified=True,
        )
        employer_baseline = User.objects.create_user(
            email=f"employer-baseline-{run_id}@{E2E_DOMAIN}",
            password=password,
            role=User.Role.EMPLOYER,
            email_verified=True,
        )

        baseline_company = Company.objects.create(
            name=f"Almaty Cloud Labs ({run_id})",
            description="Synthetic verified IT employer for candidate discovery E2E tests.",
            industry="Software",
            website=f"https://baseline-{run_id}.{E2E_DOMAIN}",
            size="51-200",
            headquarters_city="Almaty",
            headquarters_country="Kazakhstan",
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )
        EmployerMembership.objects.create(
            user=employer_baseline,
            company=baseline_company,
            role=EmployerMembership.PermissionRole.OWNER,
            is_active=True,
        )

        unrelated_company = Company.objects.create(
            name=f"Rival Systems ({run_id})",
            description="Synthetic unrelated employer for cross-company isolation tests.",
            industry="Fintech",
            website=f"https://rival-{run_id}.{E2E_DOMAIN}",
            size="11-50",
            headquarters_city="Astana",
            headquarters_country="Kazakhstan",
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )
        EmployerMembership.objects.create(
            user=employer_unrelated,
            company=unrelated_company,
            role=EmployerMembership.PermissionRole.OWNER,
            is_active=True,
        )

        primary_vacancy = Vacancy.objects.create(
            company=baseline_company,
            created_by=employer_baseline,
            title=f"Backend Python Intern [{run_id}]",
            description="Build Django REST APIs, PostgreSQL queries, and automated tests with senior mentors.",
            required_skills=["Python", "Django", "SQL"],
            opportunity_type=Vacancy.OpportunityType.INTERNSHIP,
            experience_required=False,
            salary_min="220000.00",
            salary_max="320000.00",
            salary_currency="KZT",
            city="Almaty",
            country="Kazakhstan",
            work_format=Vacancy.WorkFormat.ONSITE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            application_deadline=today + timedelta(days=30),
            english_requirement=Vacancy.EnglishRequirement.INTERMEDIATE,
            position_count=2,
            status=Vacancy.Status.APPROVED,
        )
        secondary_vacancy = Vacancy.objects.create(
            company=baseline_company,
            created_by=employer_baseline,
            title=f"Frontend React Junior [{run_id}]",
            description="Build accessible TypeScript and React interfaces for early-career talent workflows.",
            required_skills=["TypeScript", "React", "CSS"],
            opportunity_type=Vacancy.OpportunityType.JUNIOR,
            experience_required=True,
            salary_min="350000.00",
            salary_max="480000.00",
            salary_currency="KZT",
            city="Astana",
            country="Kazakhstan",
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            application_deadline=today + timedelta(days=45),
            english_requirement=Vacancy.EnglishRequirement.ADVANCED,
            position_count=1,
            status=Vacancy.Status.APPROVED,
        )

        # Synthetic offline ATS listing for discovery-only browser verification (#58, #60).
        # Never triggers live ATS ingestion; ATS_IMPORT_ENABLED remains off.
        now = timezone.now()
        ats_source = VacancySource.objects.create(
            company=baseline_company,
            created_by=employer_baseline,
            provider=VacancySource.Provider.GREENHOUSE,
            url=f"https://boards-api.greenhouse.io/v1/boards/e2e-{run_id}/jobs?content=true",
            permission_verified_at=now,
            last_fetched_at=now,
        )
        ats_external_vacancy = Vacancy.objects.create(
            company=baseline_company,
            created_by=employer_baseline,
            source=ats_source,
            source_url=f"https://job-boards.greenhouse.io/e2e-{run_id}/jobs/9001",
            source_active=True,
            title=f"QA Automation Intern (ATS) [{run_id}]",
            description="Synthetic ATS-attributed discovery-only listing for browser E2E verification.",
            required_skills=["Python", "Playwright", "SQL"],
            opportunity_type=Vacancy.OpportunityType.INTERNSHIP,
            experience_required=False,
            city="Almaty",
            country="Kazakhstan",
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            application_deadline=today + timedelta(days=30),
            english_requirement=Vacancy.EnglishRequirement.INTERMEDIATE,
            position_count=1,
            status=Vacancy.Status.APPROVED,
        )

        return {
            "run_id": run_id,
            "domain": E2E_DOMAIN,
            "users": {
                "admin": {"id": admin_user.pk, "email": admin_user.email},
                "candidate_other": {"id": candidate_other.pk, "email": candidate_other.email},
                "employer_primary": {"id": employer_primary.pk, "email": employer_primary.email},
                "employer_unrelated": {"id": employer_unrelated.pk, "email": employer_unrelated.email},
                "employer_baseline": {"id": employer_baseline.pk, "email": employer_baseline.email},
            },
            "companies": {
                "baseline": {"id": baseline_company.pk, "name": baseline_company.name},
                "unrelated": {"id": unrelated_company.pk, "name": unrelated_company.name},
            },
            "vacancies": {
                "primary": {"id": primary_vacancy.pk, "title": primary_vacancy.title},
                "secondary": {"id": secondary_vacancy.pk, "title": secondary_vacancy.title},
                "ats_external": {
                    "id": ats_external_vacancy.pk,
                    "title": ats_external_vacancy.title,
                    "source_name": ats_source.get_provider_display(),
                    "source_url": ats_external_vacancy.source_url,
                },
            },
        }
