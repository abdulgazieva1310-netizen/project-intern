"""Seed a database with synthetic data for the k6 load tests (#70).

Creates verified companies with approved vacancies, employers, and candidates
that have a CV record, all with `@load.internradar.test` emails. Refuses to run
when DEBUG is off unless `--allow-production` is given, so it never touches a
real database by accident. Run `--clear` to remove everything it created.
"""
import os
import random
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from domain.models import (
    Application,
    CandidateDocument,
    CandidateProfile,
    Company,
    EmployerMembership,
    User,
    Vacancy,
)

DOMAIN = "load.internradar.test"
SKILLS = ["Python", "Django", "SQL", "JavaScript", "React", "TypeScript", "Go", "Java",
          "Docker", "Kubernetes", "Figma", "Excel", "Power BI", "Linux", "Git", "C#"]
CITIES = [("Almaty", "Kazakhstan"), ("Astana", "Kazakhstan"), ("Shymkent", "Kazakhstan"),
          ("Bishkek", "Kyrgyzstan"), ("Tashkent", "Uzbekistan"), ("Baku", "Azerbaijan")]
TITLES = ["Backend intern", "Frontend intern", "Junior Python developer", "QA trainee",
          "Data analyst intern", "Junior DevOps engineer", "UI/UX design intern",
          "Junior Java developer", "Mobile developer trainee", "Product analyst intern"]


class Command(BaseCommand):
    help = "Seed synthetic companies, vacancies and users for load tests."

    def add_arguments(self, parser):
        parser.add_argument("--companies", type=int, default=200)
        parser.add_argument("--vacancies", type=int, default=20000)
        parser.add_argument("--candidates", type=int, default=2000)
        parser.add_argument("--seed", type=int, default=70)
        parser.add_argument("--clear", action="store_true", help="Only delete seeded data.")
        parser.add_argument("--allow-production", action="store_true")

    def handle(self, *args, **options):
        if not settings.DEBUG and not options["allow_production"]:
            raise CommandError("DEBUG is off. Pass --allow-production for a load-test environment.")
        password = os.environ.get("LOAD_TEST_PASSWORD")
        if not options["clear"] and not password:
            raise CommandError("Set LOAD_TEST_PASSWORD (the k6 scripts sign in with it).")
        with transaction.atomic():
            self._clear()
            if options["clear"]:
                self.stdout.write("Removed seeded load-test data.")
                return
            self._seed(options, make_password(password))

    def _clear(self):
        users = User.objects.filter(email__endswith="@" + DOMAIN)
        Application.objects.filter(candidate__in=users).delete()
        Vacancy.objects.filter(created_by__in=users).delete()
        Company.objects.filter(website__endswith=DOMAIN).delete()
        users.delete()

    def _seed(self, options, password_hash):
        rng = random.Random(options["seed"])
        today = timezone.localdate()
        companies = Company.objects.bulk_create([
            Company(
                name=f"Load Company {i}",
                description="Synthetic company for load tests.",
                industry=rng.choice(["Fintech", "E-commerce", "Telecom", "EdTech", "GovTech"]),
                website=f"https://c{i}.{DOMAIN}",
                headquarters_city=rng.choice(CITIES)[0],
                headquarters_country="Kazakhstan",
                verification_status=Company.VerificationStatus.VERIFIED,
                approval_status=Company.ApprovalStatus.APPROVED,
            )
            for i in range(options["companies"])
        ])
        employers = User.objects.bulk_create([
            User(email=f"employer{i}@{DOMAIN}", role=User.Role.EMPLOYER,
                 email_verified=True, password=password_hash)
            for i in range(len(companies))
        ])
        EmployerMembership.objects.bulk_create([
            EmployerMembership(user=user, company=company, role=EmployerMembership.PermissionRole.OWNER)
            for user, company in zip(employers, companies)
        ])
        vacancies = []
        for i in range(options["vacancies"]):
            index = rng.randrange(len(companies))
            city, country = rng.choice(CITIES)
            salary = rng.choice([None, 150000, 250000, 350000, 500000])
            vacancies.append(Vacancy(
                company=companies[index],
                created_by=employers[index],
                title=rng.choice(TITLES),
                description="Synthetic vacancy for load tests. " * 8,
                opportunity_type=rng.choice(Vacancy.OpportunityType.values),
                required_skills=rng.sample(SKILLS, 3),
                experience_required=rng.random() < 0.2,
                salary_min=salary,
                salary_max=salary * 1.5 if salary else None,
                salary_currency="KZT" if salary else "",
                city=city,
                country=country,
                work_format=rng.choice(Vacancy.WorkFormat.values),
                employment_type=rng.choice(Vacancy.EmploymentType.values),
                application_deadline=rng.choice([None, today + timedelta(days=rng.randint(7, 90))]),
                english_requirement=rng.choice(Vacancy.EnglishRequirement.values),
                status=Vacancy.Status.APPROVED,
            ))
        Vacancy.objects.bulk_create(vacancies, batch_size=2000)
        candidates = User.objects.bulk_create([
            User(email=f"candidate{i}@{DOMAIN}", role=User.Role.CANDIDATE,
                 email_verified=True, password=password_hash)
            for i in range(options["candidates"])
        ], batch_size=2000)
        CandidateDocument.objects.bulk_create([
            CandidateDocument(user=user, object_key=f"load-test/{user.pk}/cv.pdf",
                              filename="cv.pdf", content_type="application/pdf", size=120_000)
            for user in candidates
        ], batch_size=2000)
        CandidateProfile.objects.bulk_create([
            CandidateProfile(user=user, city=rng.choice(CITIES)[0], skills=rng.sample(SKILLS, 3))
            for user in candidates
        ], batch_size=2000)
        self.stdout.write(
            f"Seeded {len(companies)} companies, {len(vacancies)} vacancies, "
            f"{len(candidates)} candidates, {len(employers)} employers."
        )
