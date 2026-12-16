"""Seed an idempotent, clearly labeled Kazakhstan IT demo vacancy dataset (#162).

All generated accounts and companies use `@demo.internradar.invalid` (RFC 2606
reserved domain) and every vacancy sets `is_demo=True`, keeping demo data
isolated from real production listings and administrator analytics.

`--clear` suppresses pending/retrying `EmailDelivery` rows positively linked to
demo records (by `@demo.internradar.invalid` recipient, demo
`ApplicationStatusEvent.pk`, demo interview `Notification.pk`, or
`vacancy:<demo_vacancy_id>:` reminder key) in a committed pre-step before
checking for real-user dependencies. Legacy orphaned `EmailDelivery` rows whose
originating `ApplicationStatusEvent` or `Notification` row no longer exists
cannot be positively linked without a foreign key and are intentionally left
untouched rather than suppressed via unsafe heuristics.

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

        if options["clear"]:
            removed = self._clear()
            self.stdout.write(json.dumps({"cleared": True, **removed}, indent=2))
            return

        with transaction.atomic():
            summary = self._seed()

        self.stdout.write(json.dumps(summary, indent=2))

    def _suppress_demo_emails(self, demo_users, vacancy_ids):
        """Suppress pending/retrying EmailDelivery rows positively linked to demo records."""
        match_q = Q(recipient_email__iendswith=f"@{DEMO_DOMAIN}")

        if vacancy_ids:
            status_event_keys = [
                str(pk)
                for pk in ApplicationStatusEvent.objects.filter(
                    application__vacancy_id__in=vacancy_ids
                ).values_list("pk", flat=True)
            ]
            if status_event_keys:
                match_q |= Q(
                    event_type__in=(
                        EmailDelivery.EventType.APPLICATION_SUBMITTED,
                        EmailDelivery.EventType.APPLICATION_STATUS_CHANGED,
                    ),
                    event_key__in=status_event_keys,
                )

            reminder_q = Q()
            for vacancy_id in vacancy_ids:
                reminder_q |= Q(event_key__startswith=f"vacancy:{vacancy_id}:")
            match_q |= Q(event_type=EmailDelivery.EventType.VACANCY_REMINDER) & reminder_q

        interview_notification_q = Q(interview__created_by__in=demo_users)
        if vacancy_ids:
            interview_notification_q |= Q(interview__application__vacancy_id__in=vacancy_ids)
        interview_notification_keys = [
            str(pk)
            for pk in Notification.objects.filter(interview_notification_q).values_list(
                "pk", flat=True
            )
        ]
        if interview_notification_keys:
            match_q |= Q(
                event_type__in=(
                    EmailDelivery.EventType.INTERVIEW_INVITATION,
                    EmailDelivery.EventType.INTERVIEW_UPDATED,
                    EmailDelivery.EventType.INTERVIEW_CANCELLED,
                ),
                event_key__in=interview_notification_keys,
            )

        delivery_ids = list(
            EmailDelivery.objects.select_for_update()
            .filter(
                match_q,
                status__in=(EmailDelivery.Status.PENDING, EmailDelivery.Status.RETRYING),
            )
            .order_by("pk")
            .values_list("pk", flat=True)
        )
        if not delivery_ids:
            return 0
        return EmailDelivery.objects.filter(pk__in=delivery_ids).update(
            status=EmailDelivery.Status.FAILED,
            last_error_code="demo_cleared_suppressed",
        )

    def _clear(self):
        # Phase 1: commit positive-ID email suppression even if destructive cleanup is refused.
        with transaction.atomic():
            demo_users = User.objects.filter(email__iendswith=f"@{DEMO_DOMAIN}")
            demo_companies = Company.objects.filter(website__iendswith=DEMO_DOMAIN)
            company_ids = list(demo_companies.values_list("pk", flat=True).distinct())
            demo_vacancies = Vacancy.objects.filter(is_demo=True)
            vacancy_ids = list(demo_vacancies.values_list("pk", flat=True).distinct())
            emails_suppressed = self._suppress_demo_emails(demo_users, vacancy_ids)

        # Phase 2: refuse destructive cleanup if any real-user dependencies exist.
        with transaction.atomic():
            demo_users = User.objects.filter(email__iendswith=f"@{DEMO_DOMAIN}")
            demo_companies = Company.objects.filter(website__iendswith=DEMO_DOMAIN)
            company_ids = list(demo_companies.values_list("pk", flat=True).distinct())
            demo_vacancies = Vacancy.objects.filter(is_demo=True)
            vacancy_ids = list(demo_vacancies.values_list("pk", flat=True).distinct())

            non_demo_applications = Application.objects.filter(
                vacancy_id__in=vacancy_ids
            ).exclude(candidate__email__iendswith=f"@{DEMO_DOMAIN}").count()
            non_demo_favorites = CandidateFavorite.objects.filter(
                vacancy_id__in=vacancy_ids
            ).exclude(user__email__iendswith=f"@{DEMO_DOMAIN}").count()
            non_demo_interviews = Interview.objects.filter(
                Q(application__vacancy_id__in=vacancy_ids) | Q(created_by__in=demo_users)
            ).filter(
                ~Q(application__candidate__email__iendswith=f"@{DEMO_DOMAIN}")
                | ~Q(created_by__email__iendswith=f"@{DEMO_DOMAIN}")
            ).count()
            non_demo_notifications = Notification.objects.filter(
                Q(application__vacancy_id__in=vacancy_ids)
                | Q(interview__application__vacancy_id__in=vacancy_ids)
            ).exclude(recipient__email__iendswith=f"@{DEMO_DOMAIN}").count()
            non_demo_other = (
                VacancyModerationDecision.objects.filter(vacancy_id__in=vacancy_ids)
                .exclude(actor__email__iendswith=f"@{DEMO_DOMAIN}")
                .count()
                + EmployerVerificationDecision.objects.filter(company_id__in=company_ids)
                .exclude(actor__email__iendswith=f"@{DEMO_DOMAIN}")
                .count()
                + EmployerVerificationSubmission.objects.filter(company_id__in=company_ids)
                .exclude(submitted_by__email__iendswith=f"@{DEMO_DOMAIN}")
                .count()
                + EmployerMembership.objects.filter(company_id__in=company_ids)
                .exclude(user__email__iendswith=f"@{DEMO_DOMAIN}")
                .count()
                + Vacancy.objects.filter(company_id__in=company_ids, is_demo=False).count()
            )

            blockers = {
                name: count
                for name, count in (
                    ("applications", non_demo_applications),
                    ("favorites", non_demo_favorites),
                    ("interviews", non_demo_interviews),
                    ("notifications", non_demo_notifications),
                    ("other", non_demo_other),
                )
                if count > 0
            }
            if blockers:
                details = ", ".join(f"{name}={count}" for name, count in blockers.items())
                raise CommandError(
                    f"Refusing to clear demo data because real-user dependencies exist ({details}; "
                    f"emails_suppressed={emails_suppressed}). "
                    "Remove those references before clearing demo data."
                )

            # Delete only demo-user-scoped dependent rows before removing demo vacancies/companies/users.
            Notification.objects.filter(recipient__in=demo_users).delete()
            Interview.objects.filter(
                created_by__in=demo_users,
                application__candidate__in=demo_users,
            ).delete()
            ApplicationStatusEvent.objects.filter(
                actor__in=demo_users,
                application__candidate__in=demo_users,
            ).delete()
            Application.objects.filter(
                candidate__in=demo_users,
                vacancy_id__in=vacancy_ids,
            ).delete()
            CandidateFavorite.objects.filter(
                user__in=demo_users,
                vacancy_id__in=vacancy_ids,
            ).delete()
            VacancyModerationDecision.objects.filter(
                actor__in=demo_users,
                vacancy_id__in=vacancy_ids,
            ).delete()
            vacancies_deleted, _ = Vacancy.objects.filter(pk__in=vacancy_ids, is_demo=True).delete()
            VacancySource.objects.filter(
                company_id__in=company_ids,
                created_by__in=demo_users,
            ).delete()
            EmployerVerificationDecision.objects.filter(
                company_id__in=company_ids,
                actor__in=demo_users,
            ).delete()
            EmployerVerificationSubmission.objects.filter(
                company_id__in=company_ids,
                submitted_by__in=demo_users,
            ).delete()
            companies_deleted, _ = Company.objects.filter(pk__in=company_ids).delete()
            users_deleted, _ = demo_users.delete()

        return {
            "domain": DEMO_DOMAIN,
            "vacancies_removed": vacancies_deleted,
            "companies_removed": companies_deleted,
            "users_removed": users_deleted,
            "emails_suppressed": emails_suppressed,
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
