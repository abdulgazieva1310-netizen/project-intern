import uuid

from django.contrib.auth.base_user import BaseUserManager
from django.contrib.auth.models import AbstractUser
from django.core.exceptions import ValidationError
from django.db import models, transaction
from django.db.models import F, Q
from django.db.models.functions import Lower
from django.utils import timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def validate_json_list(value):
    if not isinstance(value, list):
        raise ValidationError("This field must contain a JSON list.")


class UserManager(BaseUserManager):
    use_in_migrations = True

    def get_by_natural_key(self, username):
        return self.get(email__iexact=username)

    def create_user(self, email, password=None, role=None, **extra_fields):
        if not email:
            raise ValueError("An email address is required.")
        if role is None:
            raise ValueError("A primary role is required.")
        user = self.model(email=email.casefold(), role=role, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("role", User.Role.ADMINISTRATOR)
        if extra_fields.get("is_staff") is not True:
            raise ValueError("A superuser must have is_staff=True.")
        if extra_fields.get("is_superuser") is not True:
            raise ValueError("A superuser must have is_superuser=True.")
        return self.create_user(email, password, **extra_fields)


class User(AbstractUser):
    class Role(models.TextChoices):
        CANDIDATE = "candidate", "Candidate"
        EMPLOYER = "employer", "Employer"
        ADMINISTRATOR = "administrator", "Administrator"

    username = None
    email = models.EmailField("email address", unique=True)
    email_verified = models.BooleanField(default=False)
    role = models.CharField(max_length=20, choices=Role.choices)

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []

    objects = UserManager()

    class Meta:
        constraints = [
            models.UniqueConstraint(Lower("email"), name="domain_user_email_ci_uniq"),
        ]

    def save(self, *args, **kwargs):
        self.email = self.email.casefold()
        super().save(*args, **kwargs)

    def __str__(self):
        return self.email


class AccountActionToken(models.Model):
    class Purpose(models.TextChoices):
        VERIFY_EMAIL = "verify_email", "Verify email"
        RESET_PASSWORD = "reset_password", "Reset password"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="account_tokens")
    purpose = models.CharField(max_length=20, choices=Purpose.choices)
    token_digest = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)

    @property
    def is_usable(self):
        return self.used_at is None and self.expires_at > timezone.now()


class CandidateProfile(models.Model):
    user = models.OneToOneField(
        User, on_delete=models.CASCADE, related_name="candidate_profile"
    )
    first_name = models.CharField(max_length=150, blank=True)
    last_name = models.CharField(max_length=150, blank=True)
    headline = models.CharField(max_length=200, blank=True)
    biography = models.TextField(blank=True)
    city = models.CharField(max_length=120, blank=True)
    country = models.CharField(max_length=120, blank=True)
    skills = models.JSONField(default=list, blank=True, validators=[validate_json_list])
    education = models.JSONField(default=list, blank=True, validators=[validate_json_list])
    experience = models.JSONField(default=list, blank=True, validators=[validate_json_list])
    links = models.JSONField(default=list, blank=True, validators=[validate_json_list])
    visible_to_employers = models.BooleanField(default=False)
    employer_visible_sections = models.JSONField(
        default=list, blank=True, validators=[validate_json_list]
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Candidate profile: {self.user.email}"


class CandidateDocument(models.Model):
    """Metadata for a candidate-owned private document stored outside the DB."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="documents")
    object_key = models.CharField(max_length=512, unique=True)
    filename = models.CharField(max_length=255)
    content_type = models.CharField(max_length=128)
    size = models.PositiveBigIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "-pk")


class Company(models.Model):
    class VerificationStatus(models.TextChoices):
        UNVERIFIED = "unverified", "Unverified"
        PENDING = "pending", "Pending"
        VERIFIED = "verified", "Verified"
        REJECTED = "rejected", "Rejected"

    class ApprovalStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    class Size(models.TextChoices):
        SMALL_1_10 = "1-10", "1–10"
        SMALL_11_50 = "11-50", "11–50"
        MEDIUM_51_200 = "51-200", "51–200"
        LARGE_201_500 = "201-500", "201–500"
        LARGE_501_1000 = "501-1000", "501–1,000"
        ENTERPRISE = "1001+", "1,001+"

    name = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    industry = models.CharField(max_length=120, blank=True)
    website = models.URLField(blank=True)
    social_links = models.JSONField(
        default=list, blank=True, validators=[validate_json_list]
    )
    size = models.CharField(max_length=20, choices=Size.choices, blank=True)
    headquarters_city = models.CharField(max_length=120, blank=True)
    headquarters_country = models.CharField(max_length=120, blank=True)
    locations = models.JSONField(default=list, blank=True, validators=[validate_json_list])
    benefits = models.JSONField(default=list, blank=True, validators=[validate_json_list])
    verification_status = models.CharField(
        max_length=20,
        choices=VerificationStatus.choices,
        default=VerificationStatus.UNVERIFIED,
    )
    approval_status = models.CharField(
        max_length=20,
        choices=ApprovalStatus.choices,
        default=ApprovalStatus.PENDING,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.name

    @property
    def is_vacancy_submission_eligible(self):
        return (
            self.verification_status == self.VerificationStatus.VERIFIED
            and self.approval_status == self.ApprovalStatus.APPROVED
        )


class EmployerVerificationSubmission(models.Model):
    """Immutable record of the evidence submitted for one company review."""

    company = models.ForeignKey(
        Company, on_delete=models.PROTECT, related_name="verification_submissions"
    )
    submitted_by = models.ForeignKey(
        User, on_delete=models.PROTECT, related_name="company_verification_submissions"
    )
    email = models.EmailField(blank=True)
    domain = models.CharField(max_length=253, blank=True)
    submitted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-submitted_at", "-pk")
        constraints = [
            models.CheckConstraint(
                condition=(Q(email="", domain__gt="") | Q(email__gt="", domain="")),
                name="domain_verification_submission_one_evidence",
            ),
        ]


class EmployerVerificationDecision(models.Model):
    class Action(models.TextChoices):
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    company = models.ForeignKey(
        Company, on_delete=models.PROTECT, related_name="verification_decisions"
    )
    submission = models.ForeignKey(
        EmployerVerificationSubmission,
        on_delete=models.PROTECT,
        related_name="decisions",
    )
    action = models.CharField(max_length=10, choices=Action.choices)
    actor = models.ForeignKey(
        User, on_delete=models.PROTECT, related_name="employer_verification_decisions"
    )
    decided_at = models.DateTimeField(auto_now_add=True)
    reason = models.CharField(max_length=2000, blank=True)

    class Meta:
        ordering = ("-decided_at", "-pk")
        constraints = [
            models.UniqueConstraint(fields=("submission",), name="domain_one_decision_per_verification_submission"),
        ]


class EmployerMembership(models.Model):
    class PermissionRole(models.TextChoices):
        OWNER = "owner", "Owner"
        ADMIN = "admin", "Admin"
        RECRUITER = "recruiter", "Recruiter"

    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="employer_memberships"
    )
    company = models.ForeignKey(
        Company, on_delete=models.CASCADE, related_name="memberships"
    )
    role = models.CharField(max_length=20, choices=PermissionRole.choices)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("user", "company"), name="domain_membership_user_company_uniq"
            ),
        ]

    def clean(self):
        super().clean()
        if self.user_id and self.user.role != User.Role.EMPLOYER:
            raise ValidationError({"user": "Only employer-role users can join a company."})


class VacancySource(models.Model):
    class Provider(models.TextChoices):
        GREENHOUSE = "greenhouse", "Greenhouse"
        LEVER = "lever", "Lever"

    company = models.ForeignKey(Company, on_delete=models.PROTECT)
    created_by = models.ForeignKey(User, on_delete=models.PROTECT)
    provider = models.CharField(max_length=16, choices=Provider.choices)
    url = models.URLField(unique=True)
    permission_verified_at = models.DateTimeField(null=True, blank=True)
    last_fetched_at = models.DateTimeField(null=True, blank=True)


class Vacancy(models.Model):
    source = models.ForeignKey(VacancySource, null=True, blank=True, on_delete=models.PROTECT)
    source_url = models.URLField(max_length=500, null=True, blank=True, unique=True)
    source_active = models.BooleanField(default=True)


    class OpportunityType(models.TextChoices):
        INTERNSHIP = "internship", "Internship"
        TRAINEE = "trainee", "Trainee"
        JUNIOR = "junior", "Junior"

    class WorkFormat(models.TextChoices):
        REMOTE = "remote", "Remote"
        HYBRID = "hybrid", "Hybrid"
        ONSITE = "on_site", "On-site"

    class EmploymentType(models.TextChoices):
        FULL_TIME = "full_time", "Full-time"
        PART_TIME = "part_time", "Part-time"

    class EnglishRequirement(models.TextChoices):
        NONE = "none", "Not required"
        BASIC = "basic", "Basic"
        INTERMEDIATE = "intermediate", "Intermediate"
        ADVANCED = "advanced", "Advanced"
        FLUENT = "fluent", "Fluent"

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PENDING_REVIEW = "pending_review", "Pending review"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        CLOSED = "closed", "Closed"
        EXPIRED = "expired", "Expired"

    company = models.ForeignKey(
        Company, on_delete=models.PROTECT, related_name="vacancies"
    )
    created_by = models.ForeignKey(
        User, on_delete=models.PROTECT, related_name="created_vacancies"
    )
    title = models.CharField(max_length=200)
    description = models.TextField()
    opportunity_type = models.CharField(max_length=20, choices=OpportunityType.choices)
    required_skills = models.JSONField(
        default=list, blank=True, validators=[validate_json_list]
    )
    experience_required = models.BooleanField(default=False)
    salary_min = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    salary_max = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    salary_currency = models.CharField(max_length=3, blank=True)
    city = models.CharField(max_length=120, blank=True)
    country = models.CharField(max_length=120, blank=True)
    work_format = models.CharField(max_length=20, choices=WorkFormat.choices)
    employment_type = models.CharField(max_length=20, choices=EmploymentType.choices)
    application_deadline = models.DateField(null=True, blank=True)
    english_requirement = models.CharField(
        max_length=20,
        choices=EnglishRequirement.choices,
        default=EnglishRequirement.NONE,
    )
    position_count = models.PositiveIntegerField(default=1)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT)
    is_demo = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(
                    Q(source__isnull=True, source_url__isnull=True)
                    | (Q(source__isnull=False, source_url__isnull=False) & ~Q(source_url=""))
                ),
                name="vacancy_source_link_pair",
            ),
            models.CheckConstraint(
                condition=Q(salary_min__isnull=True) | Q(salary_min__gte=0),
                name="domain_vacancy_salary_min_nonnegative",
            ),
            models.CheckConstraint(
                condition=Q(salary_max__isnull=True) | Q(salary_max__gte=0),
                name="domain_vacancy_salary_max_nonnegative",
            ),
            models.CheckConstraint(
                condition=(
                    Q(salary_min__isnull=True)
                    | Q(salary_max__isnull=True)
                    | Q(salary_min__lte=F("salary_max"))
                ),
                name="domain_vacancy_salary_ordered",
            ),
            models.CheckConstraint(
                condition=Q(position_count__gt=0),
                name="domain_vacancy_position_count_positive",
            ),
        ]
        indexes = [
            models.Index(fields=("status",), name="domain_vac_status_idx"),
            models.Index(fields=("opportunity_type",), name="domain_vac_opp_type_idx"),
            models.Index(fields=("work_format",), name="domain_vac_work_format_idx"),
            models.Index(fields=("employment_type",), name="domain_vac_emp_type_idx"),
            models.Index(fields=("country",), name="domain_vac_country_idx"),
            models.Index(fields=("city",), name="domain_vac_city_idx"),
            models.Index(fields=("application_deadline",), name="domain_vac_deadline_idx"),
            models.Index(fields=("is_demo",), name="domain_vac_is_demo_idx"),
            # The public feed orders by newest first (#70); PostgreSQL also gets a GIN
            # index for the skills filter in migration 0017.
            models.Index(fields=("-created_at", "-id"), name="domain_vac_newest_idx"),
        ]


class CandidateFavorite(models.Model):
    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="favorite_vacancies"
    )
    vacancy = models.ForeignKey(
        Vacancy, on_delete=models.CASCADE, related_name="favorites"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at", "-pk")
        constraints = [
            models.UniqueConstraint(
                fields=("user", "vacancy"), name="domain_favorite_user_vacancy_uniq"
            ),
        ]


class CandidateSavedSearch(models.Model):
    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="saved_searches"
    )
    name = models.CharField(max_length=120)
    criteria = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("name", "pk")
        constraints = [
            models.UniqueConstraint(
                fields=("user", "name"), name="domain_saved_search_user_name_uniq"
            ),
        ]


class Application(models.Model):
    class Status(models.TextChoices):
        APPLIED = "applied", "Applied"
        UNDER_REVIEW = "under_review", "Under Review"
        INTERVIEW = "interview", "Interview"
        REJECTED = "rejected", "Rejected"
        ACCEPTED = "accepted", "Accepted"

    candidate = models.ForeignKey(
        User, on_delete=models.PROTECT, related_name="applications"
    )
    vacancy = models.ForeignKey(
        Vacancy, on_delete=models.PROTECT, related_name="applications"
    )
    cv_document = models.ForeignKey(
        CandidateDocument, on_delete=models.PROTECT, related_name="applications"
    )
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.APPLIED
    )
    portfolio_links = models.JSONField(default=list, blank=True, validators=[validate_json_list])
    supporting_documents = models.ManyToManyField(
        CandidateDocument, blank=True, related_name="supporting_applications"
    )
    submitted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-submitted_at", "-pk")
        constraints = [
            models.UniqueConstraint(
                fields=("candidate", "vacancy"), name="domain_application_candidate_vacancy_uniq"
            ),
        ]
        indexes = [
            models.Index(fields=("candidate", "submitted_at"), name="domain_app_candidate_time_idx"),
            models.Index(fields=("vacancy", "submitted_at"), name="domain_app_vacancy_time_idx"),
        ]


class ApplicationStatusEvent(models.Model):
    application = models.ForeignKey(
        Application, on_delete=models.CASCADE, related_name="status_events"
    )
    previous_status = models.CharField(
        max_length=20, choices=Application.Status.choices, blank=True
    )
    new_status = models.CharField(max_length=20, choices=Application.Status.choices)
    actor = models.ForeignKey(
        User, on_delete=models.PROTECT, related_name="application_status_events"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at", "pk")
        indexes = [
            models.Index(fields=("application", "created_at"), name="domain_app_event_time_idx"),
        ]

    def save(self, *args, **kwargs):
        if self.pk and type(self).objects.filter(pk=self.pk).exists():
            raise ValidationError("Application status events are immutable.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError("Application status events are immutable.")


class Interview(models.Model):
    class ResponseStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        ACCEPTED = "accepted", "Accepted"
        DECLINED = "declined", "Declined"

    application = models.ForeignKey(
        Application, on_delete=models.PROTECT, related_name="interviews"
    )
    created_by = models.ForeignKey(
        User, on_delete=models.PROTECT, related_name="interviews_created"
    )
    start_at = models.DateTimeField()
    end_at = models.DateTimeField()
    timezone_name = models.CharField(max_length=64)
    response_status = models.CharField(
        max_length=10, choices=ResponseStatus.choices, default=ResponseStatus.PENDING
    )
    meeting_url = models.URLField(blank=True)
    location = models.CharField(max_length=500, blank=True)
    notes = models.TextField(blank=True)
    is_cancelled = models.BooleanField(default=False)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("start_at", "pk")
        constraints = [
            models.CheckConstraint(
                condition=Q(end_at__gt=F("start_at")), name="domain_interview_end_after_start"
            ),
        ]
        indexes = [models.Index(fields=("application", "start_at"), name="domain_interview_app_start_idx")]

    def clean(self):
        super().clean()
        errors = {}
        if self.start_at and not timezone.is_aware(self.start_at):
            errors["start_at"] = "Interview start must be timezone-aware."
        if self.end_at and not timezone.is_aware(self.end_at):
            errors["end_at"] = "Interview end must be timezone-aware."
        if (
            self.start_at and self.end_at
            and timezone.is_aware(self.start_at) and timezone.is_aware(self.end_at)
            and self.end_at <= self.start_at
        ):
            errors["end_at"] = "Interview end must be after start."
        try:
            ZoneInfo(self.timezone_name)
        except (ZoneInfoNotFoundError, TypeError, ValueError):
            errors["timezone_name"] = "Enter a valid IANA timezone name."
        if self.is_cancelled and self.cancelled_at is None:
            errors["cancelled_at"] = "A cancelled interview must record when it was cancelled."
        if not self.is_cancelled and self.cancelled_at is not None:
            errors["cancelled_at"] = "Only cancelled interviews may have a cancellation time."
        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        if kwargs.get("raw"):
            return super().save(*args, **kwargs)
        using = kwargs.get("using")
        event_fields = (
            "start_at", "end_at", "timezone_name", "meeting_url", "location", "notes",
            "is_cancelled", "cancelled_at",
        )
        previous = None
        if self.pk:
            previous = type(self).objects.using(using).filter(pk=self.pk).values(*event_fields).first()
        update_fields = kwargs.get("update_fields")
        fields_to_check = set(event_fields) if update_fields is None else set(update_fields)
        changed = previous is not None and any(
            field in fields_to_check and previous[field] != getattr(self, field)
            for field in event_fields
        )
        with transaction.atomic(using=using):
            super().save(*args, **kwargs)
            if previous is None:
                event_type = (
                    Notification.EventType.INTERVIEW_CANCELLED
                    if self.is_cancelled
                    else Notification.EventType.INTERVIEW_INVITATION
                )
            elif changed and self.is_cancelled and not previous["is_cancelled"]:
                event_type = Notification.EventType.INTERVIEW_CANCELLED
            elif changed and not self.is_cancelled:
                event_type = Notification.EventType.INTERVIEW_UPDATED
            else:
                event_type = None
            if event_type:
                notification = Notification.objects.using(using).create(
                    recipient_id=self.application.candidate_id,
                    event_type=event_type,
                    interview_id=self.pk,
                )
                from config.emailing import queue_transactional_email

                email_event_types = {
                    Notification.EventType.INTERVIEW_INVITATION: EmailDelivery.EventType.INTERVIEW_INVITATION,
                    Notification.EventType.INTERVIEW_UPDATED: EmailDelivery.EventType.INTERVIEW_UPDATED,
                    Notification.EventType.INTERVIEW_CANCELLED: EmailDelivery.EventType.INTERVIEW_CANCELLED,
                }
                email_event_type = email_event_types[event_type]
                title = self.application.vacancy.title
                queue_transactional_email(
                    recipient=self.application.candidate.email,
                    event_type=email_event_type,
                    event_key=notification.pk,
                    subject=dict(EmailDelivery.EventType.choices)[email_event_type],
                    body=(
                        f"{dict(EmailDelivery.EventType.choices)[email_event_type]} for {title}. "
                        f"Scheduled start: {self.start_at.isoformat()} ({self.timezone_name})."
                    ),
                )
                from domain.google_calendar import schedule_interview_sync

                schedule_interview_sync(
                    self.pk,
                    (self.application.candidate_id, self.created_by_id),
                    using=self._state.db or "default",
                )

    def __str__(self):
        return f"Interview for application {self.application_id}"


class CalendarConnection(models.Model):
    class Provider(models.TextChoices):
        GOOGLE = "google", "Google Calendar"
        MICROSOFT = "microsoft", "Microsoft Outlook"

    class State(models.TextChoices):
        ACTIVE = "active", "Active"
        REVOKED = "revoked", "Revoked"

    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="calendar_connections"
    )
    provider = models.CharField(max_length=12, choices=Provider.choices)
    provider_account_id = models.CharField(max_length=255)
    state = models.CharField(max_length=10, choices=State.choices, default=State.ACTIVE)
    # This binary field is reserved for encrypted ciphertext. OAuth secrets must
    # be encrypted before persistence; plaintext credential fields are omitted.
    encrypted_credentials = models.BinaryField(blank=True, default=bytes)
    sync_status = models.CharField(max_length=10, default="pending")
    last_sync_error = models.CharField(max_length=80, blank=True)
    last_synced_at = models.DateTimeField(null=True, blank=True)
    connected_at = models.DateTimeField(auto_now_add=True)
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("user", "provider", "provider_account_id"),
                name="domain_calendar_user_provider_account_uniq",
            ),
        ]


class CalendarEventLink(models.Model):
    connection = models.ForeignKey(
        CalendarConnection, on_delete=models.CASCADE, related_name="event_links"
    )
    interview = models.ForeignKey(
        Interview, on_delete=models.CASCADE, related_name="calendar_event_links"
    )
    provider_event_id = models.CharField(max_length=512)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("connection", "provider_event_id"),
                name="domain_calendar_provider_event_uniq",
            ),
            models.UniqueConstraint(
                fields=("connection", "interview"),
                name="domain_calendar_interview_connection_uniq",
            ),
        ]


class Notification(models.Model):
    class EventType(models.TextChoices):
        APPLICATION_SUBMITTED = "application_submitted", "Application submitted"
        APPLICATION_STATUS_CHANGED = "application_status_changed", "Application status changed"
        INTERVIEW_INVITATION = "interview_invitation", "Interview invitation"
        INTERVIEW_UPDATED = "interview_updated", "Interview updated"
        INTERVIEW_CANCELLED = "interview_cancelled", "Interview cancelled"

    recipient = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="notifications"
    )
    event_type = models.CharField(max_length=32, choices=EventType.choices)
    application = models.ForeignKey(
        Application, null=True, blank=True, on_delete=models.CASCADE,
        related_name="notifications",
    )
    interview = models.ForeignKey(
        Interview, null=True, blank=True, on_delete=models.CASCADE,
        related_name="notifications",
    )
    is_read = models.BooleanField(default=False)
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at", "-pk")
        constraints = [
            models.CheckConstraint(
                condition=(
                    Q(
                        event_type__in=(
                            "application_submitted",
                            "application_status_changed",
                        ),
                        application__isnull=False,
                        interview__isnull=True,
                    )
                    | Q(
                        event_type__in=(
                            "interview_invitation",
                            "interview_updated",
                            "interview_cancelled",
                        ),
                        application__isnull=True,
                        interview__isnull=False,
                    )
                ),
                name="domain_notification_event_reference_valid",
            ),
            models.CheckConstraint(
                condition=(
                    Q(is_read=False, read_at__isnull=True)
                    | Q(is_read=True, read_at__isnull=False)
                ),
                name="domain_notification_read_state_valid",
            ),
        ]
        indexes = [
            models.Index(
                fields=("recipient", "is_read", "created_at"),
                name="domain_notif_read_time_idx",
            ),
        ]

    def mark_read(self, *, at=None):
        self.is_read = True
        self.read_at = at or timezone.now()
        self.save(update_fields=("is_read", "read_at"))

    def mark_unread(self):
        self.is_read = False
        self.read_at = None
        self.save(update_fields=("is_read", "read_at"))


class EmailDelivery(models.Model):
    class EventType(models.TextChoices):
        ACCOUNT_VERIFICATION = "account_verification", "Account verification"
        ACCOUNT_RECOVERY = "account_recovery", "Account recovery"
        APPLICATION_SUBMITTED = "application_submitted", "Application submitted"
        APPLICATION_STATUS_CHANGED = "application_status_changed", "Application status changed"
        INTERVIEW_INVITATION = "interview_invitation", "Interview invitation"
        INTERVIEW_UPDATED = "interview_updated", "Interview updated"
        INTERVIEW_CANCELLED = "interview_cancelled", "Interview cancelled"
        VACANCY_REMINDER = "vacancy_reminder", "Vacancy reminder"
        JOB_ALERT = "job_alert", "Job alert"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        RETRYING = "retrying", "Retrying"
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"

    recipient_email = models.EmailField()
    event_type = models.CharField(max_length=40, choices=EventType.choices)
    event_key = models.CharField(max_length=255)
    idempotency_key = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    attempt_count = models.PositiveSmallIntegerField(default=0)
    provider_message_id = models.CharField(max_length=255, blank=True)
    last_error_code = models.CharField(max_length=80, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    sent_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at", "-pk")
        constraints = [
            models.UniqueConstraint(
                fields=("recipient_email", "event_type", "event_key"),
                name="domain_email_delivery_event_recipient_uniq",
            ),
        ]
        indexes = [
            models.Index(fields=("status", "created_at"), name="domain_email_state_time_idx"),
        ]


class VacancyModerationDecision(models.Model):
    """Immutable audit record for one administrator vacancy decision."""

    class Action(models.TextChoices):
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    vacancy = models.ForeignKey(
        Vacancy, on_delete=models.PROTECT, related_name="moderation_decisions"
    )
    action = models.CharField(max_length=10, choices=Action.choices)
    actor = models.ForeignKey(
        User, on_delete=models.PROTECT, related_name="vacancy_moderation_decisions"
    )
    decided_at = models.DateTimeField(auto_now_add=True)
    reason = models.CharField(max_length=2000, blank=True)

    class Meta:
        ordering = ("-decided_at", "-pk")

    def save(self, *args, **kwargs):
        if self.pk and type(self).objects.filter(pk=self.pk).exists():
            raise ValidationError("Vacancy moderation decisions are immutable.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError("Vacancy moderation decisions are immutable.")
