"""Seed an idempotent, clearly labeled Kazakhstan IT demo vacancy dataset (#162).

All generated accounts and companies use `@demo.internradar.invalid` (RFC 2606
reserved domain) and every vacancy sets `is_demo=True`, keeping demo data
isolated from real production listings and administrator analytics.

Refuses to run when DEBUG is off unless `--allow-non-debug` is passed.
"""

from datetime import timedelta
import json

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from domain.demo_dataset import DEMO_COMPANIES, DEMO_DOMAIN, DEMO_VACANCIES
from domain.models import (
    Application,
    ApplicationStatusEvent,
    CandidateFavorite,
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


class Command(BaseCommand):
    help = (
        "Idempotently seed clearly labeled synthetic Kazakhstan IT demo vacancies "
        "for CV-to-vacancy ranking and evidence-based AI assessment."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--clear",
            action="store_true",
            help="Remove previously seeded demo data without touching real records.",
        )
        parser.add_argument(
            "--allow-non-debug",
            action="store_true",
            help="Allow running in a dedicated non-DEBUG demo or staging environment.",
        )

    def handle(self, *args, **options):
        if not settings.DEBUG and not options["allow_non_debug"]:
            raise CommandError(
                "DEBUG is off. Pass --allow-non-debug only in a dedicated demo/staging stack."
            )

        with transaction.atomic():
            if options["clear"]:
                removed = self._clear()
                self.stdout.write(json.dumps({"cleared": True, **removed}, indent=2))
                return
            summary = self._seed()

        self.stdout.write(json.dumps(summary, indent=2))

    def _clear(self):
        demo_users = User.objects.filter(email__iendswith=f"@{DEMO_DOMAIN}")
        demo_companies = Company.objects.filter(
            Q(website__iendswith=DEMO_DOMAIN) | Q(memberships__user__in=demo_users)
        )
        company_ids = list(demo_companies.values_list("pk", flat=True).distinct())
        demo_vacancies = Vacancy.objects.filter(
            Q(is_demo=True) | Q(company_id__in=company_ids) | Q(created_by__in=demo_users)
        )
        vacancy_ids = list(demo_vacancies.values_list("pk", flat=True).distinct())

        Notification.objects.filter(
            Q(recipient__in=demo_users)
            | Q(application__vacancy_id__in=vacancy_ids)
            | Q(interview__application__vacancy_id__in=vacancy_ids)
        ).delete()
        EmailDelivery.objects.filter(recipient_email__iendswith=f"@{DEMO_DOMAIN}").delete()
        Interview.objects.filter(
            Q(application__vacancy_id__in=vacancy_ids) | Q(created_by__in=demo_users)
        ).delete()
        ApplicationStatusEvent.objects.filter(
            Q(application__vacancy_id__in=vacancy_ids) | Q(actor__in=demo_users)
        ).delete()
        Application.objects.filter(
            Q(vacancy_id__in=vacancy_ids) | Q(candidate__in=demo_users)
        ).delete()
        CandidateFavorite.objects.filter(
            Q(vacancy_id__in=vacancy_ids) | Q(user__in=demo_users)
        ).delete()
        VacancyModerationDecision.objects.filter(
            Q(vacancy_id__in=vacancy_ids) | Q(actor__in=demo_users)
        ).delete()
        vacancies_deleted, _ = Vacancy.objects.filter(pk__in=vacancy_ids).delete()
        VacancySource.objects.filter(
            Q(company_id__in=company_ids) | Q(created_by__in=demo_users)
        ).delete()
        EmployerVerificationDecision.objects.filter(
            Q(company_id__in=company_ids) | Q(actor__in=demo_users)
        ).delete()
        EmployerVerificationSubmission.objects.filter(
            Q(company_id__in=company_ids) | Q(submitted_by__in=demo_users)
        ).delete()
        companies_deleted, _ = Company.objects.filter(pk__in=company_ids).delete()
        users_deleted, _ = demo_users.delete()

        return {
            "domain": DEMO_DOMAIN,
            "vacancies_removed": vacancies_deleted,
            "companies_removed": companies_deleted,
            "users_removed": users_deleted,
        }

    def _seed(self):
        today = timezone.localdate()
        companies_by_slug = {}
        employers_by_slug = {}
        companies_created = 0
        companies_updated = 0

        for spec in DEMO_COMPANIES:
            email = spec["employer_email"].casefold()
            employer = User.objects.filter(email=email).first()
            if employer is None:
                employer = User(
                    email=email,
                    role=User.Role.EMPLOYER,
                    email_verified=True,
                    is_active=True,
                )
                employer.set_unusable_password()
                employer.save()
            elif employer.role != User.Role.EMPLOYER or not employer.email_verified:
                employer.role = User.Role.EMPLOYER
                employer.email_verified = True
                employer.save(update_fields=("role", "email_verified"))

            company, created = Company.objects.update_or_create(
                website=spec["website"],
                defaults={
                    "name": spec["name"],
                    "description": spec["description"],
                    "industry": spec["industry"],
                    "size": spec["size"],
                    "headquarters_city": spec["headquarters_city"],
                    "headquarters_country": spec["headquarters_country"],
                    "locations": spec["locations"],
                    "verification_status": Company.VerificationStatus.VERIFIED,
                    "approval_status": Company.ApprovalStatus.APPROVED,
                },
            )
            if created:
                companies_created += 1
            else:
                companies_updated += 1

            EmployerMembership.objects.update_or_create(
                user=employer,
                company=company,
                defaults={
                    "role": EmployerMembership.PermissionRole.OWNER,
                    "is_active": True,
                },
            )
            companies_by_slug[spec["slug"]] = company
            employers_by_slug[spec["slug"]] = employer

        vacancies_created = 0
        vacancies_updated = 0
        active_vacancy_ids = []

        for spec in DEMO_VACANCIES:
            company = companies_by_slug[spec["company_slug"]]
            employer = employers_by_slug[spec["company_slug"]]
            vacancy, created = Vacancy.objects.update_or_create(
                company=company,
                title=spec["title"],
                is_demo=True,
                defaults={
                    "created_by": employer,
                    "source": None,
                    "source_url": None,
                    "source_active": True,
                    "description": spec["description"],
                    "opportunity_type": spec["opportunity_type"],
                    "required_skills": list(spec["required_skills"]),
                    "experience_required": spec["experience_required"],
                    "salary_min": spec["salary_min"],
                    "salary_max": spec["salary_max"],
                    "salary_currency": spec["salary_currency"],
                    "city": spec["city"],
                    "country": spec["country"],
                    "work_format": spec["work_format"],
                    "employment_type": spec["employment_type"],
                    "application_deadline": today + timedelta(days=spec["deadline_days"]),
                    "english_requirement": spec["english_requirement"],
                    "position_count": spec["position_count"],
                    "status": Vacancy.Status.APPROVED,
                },
            )
            active_vacancy_ids.append(vacancy.pk)
            if created:
                vacancies_created += 1
            else:
                vacancies_updated += 1

        return {
            "domain": DEMO_DOMAIN,
            "demo_vacancies_enabled": settings.DEMO_VACANCIES_ENABLED,
            "companies_created": companies_created,
            "companies_updated": companies_updated,
            "vacancies_created": vacancies_created,
            "vacancies_updated": vacancies_updated,
            "total_companies": len(DEMO_COMPANIES),
            "total_vacancies": len(active_vacancy_ids),
        }
