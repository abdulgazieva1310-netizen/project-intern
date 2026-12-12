from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.test import TestCase

from domain.models import CandidateProfile, Company, EmployerMembership, User, Vacancy


class UserModelTests(TestCase):
    def test_custom_user_uses_email_and_keeps_authentication_flags(self):
        user = User.objects.create_user(
            "Candidate@Example.com", "secret", role=User.Role.CANDIDATE
        )

        self.assertEqual(User.USERNAME_FIELD, "email")
        self.assertEqual(user.email, "candidate@example.com")
        self.assertTrue(user.check_password("secret"))
        self.assertTrue(hasattr(user, "is_active"))
        self.assertTrue(hasattr(user, "is_staff"))
        self.assertTrue(hasattr(user, "is_superuser"))

    def test_email_is_unique_without_case_sensitivity(self):
        User.objects.create_user("first@example.com", role=User.Role.CANDIDATE)

        with self.assertRaises(IntegrityError), transaction.atomic():
            User.objects.create_user("FIRST@example.com", role=User.Role.EMPLOYER)

    def test_role_choices_are_validated_and_role_is_required(self):
        user = User(email="role@example.com", role="unknown")
        with self.assertRaises(ValidationError):
            user.full_clean()

        with self.assertRaisesRegex(ValueError, "primary role"):
            User.objects.create_user("missing-role@example.com")


class CandidateProfileModelTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user("candidate@example.com", role=User.Role.CANDIDATE)

    def test_profile_relationship_defaults_and_json_fields(self):
        profile = CandidateProfile.objects.create(user=self.user)

        self.assertEqual(profile.user, self.user)
        self.assertFalse(profile.visible_to_employers)
        for field in ("skills", "education", "experience", "links"):
            self.assertEqual(getattr(profile, field), [])

    def test_profile_is_one_to_one_with_user(self):
        CandidateProfile.objects.create(user=self.user)

        with self.assertRaises(IntegrityError), transaction.atomic():
            CandidateProfile.objects.create(user=self.user)

    def test_profile_structured_fields_require_json_lists(self):
        profile = CandidateProfile(user=self.user, skills={"Python": "advanced"})
        with self.assertRaises(ValidationError):
            profile.full_clean()


class CompanyModelTests(TestCase):
    def test_company_required_name_and_review_defaults(self):
        company = Company.objects.create(name="Example Labs")

        self.assertEqual(company.verification_status, Company.VerificationStatus.UNVERIFIED)
        self.assertEqual(company.approval_status, Company.ApprovalStatus.PENDING)
        self.assertEqual(company.social_links, [])
        self.assertEqual(company.benefits, [])
        with self.assertRaises(ValidationError):
            Company(name="").full_clean()

    def test_verification_and_approval_choices_are_validated(self):
        company = Company(
            name="Example Labs",
            verification_status="approved",
            approval_status="verified",
        )
        with self.assertRaises(ValidationError) as error:
            company.full_clean()
        self.assertIn("verification_status", error.exception.message_dict)
        self.assertIn("approval_status", error.exception.message_dict)

    def test_company_social_links_and_benefits_require_json_lists(self):
        company = Company(name="Example Labs", social_links={"linkedin": "url"})
        with self.assertRaises(ValidationError) as error:
            company.full_clean()
        self.assertIn("social_links", error.exception.message_dict)

        company.social_links = []
        company.benefits = {"health": True}
        with self.assertRaises(ValidationError) as error:
            company.full_clean()
        self.assertIn("benefits", error.exception.message_dict)


class EmployerMembershipModelTests(TestCase):
    def setUp(self):
        self.company = Company.objects.create(name="Example Labs")
        self.employer = User.objects.create_user(
            "employer@example.com", role=User.Role.EMPLOYER
        )

    def test_membership_relationship_role_and_active_default(self):
        membership = EmployerMembership.objects.create(
            user=self.employer,
            company=self.company,
            role=EmployerMembership.PermissionRole.OWNER,
        )

        self.assertEqual(membership.user, self.employer)
        self.assertEqual(membership.company, self.company)
        self.assertTrue(membership.is_active)

    def test_user_company_pair_is_unique(self):
        EmployerMembership.objects.create(
            user=self.employer, company=self.company, role=EmployerMembership.PermissionRole.ADMIN
        )

        with self.assertRaises(IntegrityError), transaction.atomic():
            EmployerMembership.objects.create(
                user=self.employer,
                company=self.company,
                role=EmployerMembership.PermissionRole.RECRUITER,
            )

    def test_non_employer_user_cannot_be_validated_as_member(self):
        candidate = User.objects.create_user(
            "candidate@example.com", role=User.Role.CANDIDATE
        )
        membership = EmployerMembership(
            user=candidate,
            company=self.company,
            role=EmployerMembership.PermissionRole.RECRUITER,
        )

        with self.assertRaises(ValidationError):
            membership.full_clean()

    def test_membership_role_choices_are_validated(self):
        membership = EmployerMembership(
            user=self.employer, company=self.company, role="ownerish"
        )
        with self.assertRaises(ValidationError):
            membership.full_clean()


class VacancyModelTests(TestCase):
    def setUp(self):
        self.company = Company.objects.create(name="Example Labs")
        self.employer = User.objects.create_user(
            "employer@example.com", role=User.Role.EMPLOYER
        )

    def make_vacancy(self, **overrides):
        fields = {
            "company": self.company,
            "created_by": self.employer,
            "title": "Junior Developer",
            "description": "Build useful software.",
            "opportunity_type": Vacancy.OpportunityType.JUNIOR,
            "work_format": Vacancy.WorkFormat.HYBRID,
            "employment_type": Vacancy.EmploymentType.FULL_TIME,
        }
        fields.update(overrides)
        return Vacancy(**fields)

    def test_vacancy_relationships_and_optional_salary_defaults(self):
        vacancy = self.make_vacancy()
        vacancy.full_clean()
        vacancy.save()

        self.assertEqual(vacancy.company, self.company)
        self.assertEqual(vacancy.created_by, self.employer)
        self.assertEqual(vacancy.status, Vacancy.Status.DRAFT)
        self.assertEqual(vacancy.english_requirement, Vacancy.EnglishRequirement.NONE)
        self.assertEqual(vacancy.position_count, 1)
        self.assertEqual(vacancy.required_skills, [])
        self.assertIsNone(vacancy.salary_min)
        self.assertIsNone(vacancy.salary_max)

    def test_vacancy_choices_are_validated(self):
        vacancy = self.make_vacancy(
            opportunity_type="contract",
            work_format="office",
            employment_type="temporary",
            english_requirement="native",
            status="published",
        )
        with self.assertRaises(ValidationError) as error:
            vacancy.full_clean()
        for field in (
            "opportunity_type",
            "work_format",
            "employment_type",
            "english_requirement",
            "status",
        ):
            self.assertIn(field, error.exception.message_dict)

    def test_salary_bounds_and_positive_position_count_are_database_constraints(self):
        invalid_values = (
            {"salary_min": Decimal("-1")},
            {"salary_max": Decimal("-1")},
            {"salary_min": Decimal("100"), "salary_max": Decimal("99")},
            {"position_count": 0},
        )
        for values in invalid_values:
            with self.subTest(values=values):
                with self.assertRaises(IntegrityError), transaction.atomic():
                    self.make_vacancy(**values).save(force_insert=True)

    def test_valid_salary_range_and_undisclosed_salary_are_allowed(self):
        disclosed = self.make_vacancy(
            salary_min=Decimal("500.00"),
            salary_max=Decimal("1200.00"),
            salary_currency="USD",
        )
        disclosed.full_clean()
        disclosed.save()

        undisclosed = self.make_vacancy()
        undisclosed.full_clean()
        undisclosed.save()
        self.assertIsNone(undisclosed.salary_min)
        self.assertIsNone(undisclosed.salary_max)

    def test_required_skills_must_be_a_json_list(self):
        vacancy = self.make_vacancy(required_skills={"Python": "required"})
        with self.assertRaises(ValidationError) as error:
            vacancy.full_clean()
        self.assertIn("required_skills", error.exception.message_dict)
