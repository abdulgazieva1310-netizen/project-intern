"""Employer vacancy authoring and minimal public visibility endpoints."""

from datetime import date
from decimal import Decimal, InvalidOperation
import re

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from domain.models import (
    Company,
    EmployerMembership,
    User,
    Vacancy,
    VacancyModerationDecision,
)


EDITABLE_FIELDS = {
    "title", "description", "required_skills", "opportunity_type",
    "experience_required", "salary_min", "salary_max", "salary_currency",
    "city", "country", "work_format", "employment_type",
    "application_deadline", "english_requirement", "position_count",
}
CHOICES = {
    "opportunity_type": {value for value, _label in Vacancy.OpportunityType.choices},
    "work_format": {value for value, _label in Vacancy.WorkFormat.choices},
    "employment_type": {value for value, _label in Vacancy.EmploymentType.choices},
    "english_requirement": {value for value, _label in Vacancy.EnglishRequirement.choices},
}
REQUIRED_FIELDS = (
    "title", "description", "opportunity_type", "work_format", "employment_type",
)
TEXT_LIMITS = {"title": 200, "city": 120, "country": 120, "salary_currency": 3}
MAX_POSITION_COUNT = 2_147_483_647
PUBLIC_FIELDS = (
    "id", "company_id", "title", "description", "required_skills",
    "opportunity_type", "experience_required", "salary_min", "salary_max",
    "salary_currency", "city", "country", "work_format", "employment_type",
    "application_deadline", "english_requirement", "position_count",
)


def _vacancy_payload(vacancy, *, public=False):
    fields = PUBLIC_FIELDS if public else ("id", *PUBLIC_FIELDS[2:], "status", "created_at", "updated_at")
    payload = {field: getattr(vacancy, field) for field in fields}
    if not public:
        latest_decision = vacancy.moderation_decisions.first()
        payload["moderation_reason"] = (
            latest_decision.reason
            if latest_decision is not None
            and latest_decision.action == VacancyModerationDecision.Action.REJECTED
            else ""
        )
    return payload


def _parse_money(value):
    if value is None or value == "":
        return None, None
    if isinstance(value, bool) or not isinstance(value, (str, int, float, Decimal)):
        return None, "Enter a valid amount."
    try:
        amount = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None, "Enter a valid amount."
    if not amount.is_finite():
        return None, "Enter a valid amount."
    try:
        rounded = amount.quantize(Decimal("0.01"))
    except InvalidOperation:
        return None, "Ensure the amount has at most 10 digits before the decimal point."
    if amount != rounded:
        return None, "Ensure the amount has no more than 2 decimal places."
    if amount < 0:
        return None, "Ensure this amount is greater than or equal to 0."
    if amount >= Decimal("10000000000"):
        return None, "Ensure this amount has no more than 10 digits before the decimal point."
    return rounded, None


def _validate_vacancy(data, *, partial, existing=None, for_submission=False):
    if not isinstance(data, dict):
        raise serializers.ValidationError({"detail": "Expected a JSON object."})
    errors = {key: ["This field cannot be set by the employer."] for key in (set(data) - EDITABLE_FIELDS)}
    values = {}

    def current(field, default=None):
        if field in values:
            return values[field]
        if field in data:
            return data[field]
        if existing is not None:
            return getattr(existing, field)
        return default

    for field in TEXT_LIMITS:
        if field not in data:
            continue
        value = data[field]
        if not isinstance(value, str):
            errors[field] = ["Expected a string."]
        elif len(value) > TEXT_LIMITS[field]:
            errors[field] = [f"Ensure this field has no more than {TEXT_LIMITS[field]} characters."]
        else:
            values[field] = value.strip() if field in ("title", "city", "country") else value

    if "description" in data:
        value = data["description"]
        if not isinstance(value, str):
            errors["description"] = ["Expected a string."]
        elif len(value) > 20000:
            errors["description"] = ["Ensure this field has no more than 20000 characters."]
        else:
            values["description"] = value

    for field, choices in CHOICES.items():
        if field in data:
            value = data[field]
            if not isinstance(value, str) or value not in choices:
                errors[field] = ["Select a valid choice."]
            else:
                values[field] = value

    if "required_skills" in data:
        skills = data["required_skills"]
        if not isinstance(skills, list) or any(
            not isinstance(skill, str) or not skill.strip() for skill in skills
        ):
            errors["required_skills"] = ["Provide a list of non-empty skill names."]
        else:
            values["required_skills"] = [skill.strip() for skill in skills]

    if "experience_required" in data:
        if not isinstance(data["experience_required"], bool):
            errors["experience_required"] = ["Expected a boolean."]
        else:
            values["experience_required"] = data["experience_required"]

    for field in ("salary_min", "salary_max"):
        if field in data:
            parsed, error = _parse_money(data[field])
            if error:
                errors[field] = [error]
            else:
                values[field] = parsed

    if "salary_currency" in data:
        value = data["salary_currency"]
        if not isinstance(value, str):
            errors["salary_currency"] = ["Enter a three-letter currency code."]
        elif value and not re.fullmatch(r"[A-Za-z]{3}", value.strip()):
            errors["salary_currency"] = ["Enter a three-letter currency code."]
        else:
            values["salary_currency"] = value.strip().upper()

    if "application_deadline" in data:
        raw = data["application_deadline"]
        if raw in (None, ""):
            values["application_deadline"] = None
        elif not isinstance(raw, str):
            errors["application_deadline"] = ["Enter a valid date in YYYY-MM-DD format."]
        else:
            try:
                deadline = date.fromisoformat(raw)
            except ValueError:
                errors["application_deadline"] = ["Enter a valid date in YYYY-MM-DD format."]
            else:
                if deadline < timezone.localdate():
                    errors["application_deadline"] = ["Deadline cannot be in the past."]
                else:
                    values["application_deadline"] = deadline

    if "position_count" in data:
        count = data["position_count"]
        if isinstance(count, bool) or not isinstance(count, int) or count < 1 or count > MAX_POSITION_COUNT:
            errors["position_count"] = [f"Ensure this value is an integer from 1 to {MAX_POSITION_COUNT}."]
        else:
            values["position_count"] = count

    if for_submission:
        for field in REQUIRED_FIELDS:
            value = current(field)
            if not isinstance(value, str) or not value.strip():
                errors.setdefault(field, ["This field is required."])
        skills = current("required_skills", [])
        if not isinstance(skills, list) or any(not isinstance(item, str) or not item.strip() for item in skills):
            errors.setdefault("required_skills", ["Provide a list of non-empty skill names."])
        if not isinstance(current("experience_required", False), bool):
            errors.setdefault("experience_required", ["Expected a boolean."])
        count = current("position_count", 1)
        if isinstance(count, bool) or not isinstance(count, int) or count < 1 or count > MAX_POSITION_COUNT:
            errors.setdefault("position_count", [f"Ensure this value is an integer from 1 to {MAX_POSITION_COUNT}."])
        deadline = current("application_deadline")
        if isinstance(deadline, date) and deadline < timezone.localdate():
            errors.setdefault("application_deadline", ["Deadline cannot be in the past."])
        work_format = current("work_format")
        if work_format in (Vacancy.WorkFormat.ONSITE, Vacancy.WorkFormat.HYBRID):
            for field in ("city", "country"):
                if not isinstance(current(field, ""), str) or not current(field, "").strip():
                    errors.setdefault(field, ["This field is required for on-site and hybrid vacancies."])
        minimum = current("salary_min")
        maximum = current("salary_max")
        currency = current("salary_currency", "")
        if minimum is not None or maximum is not None:
            if not currency:
                errors.setdefault("salary_currency", ["Currency is required when salary is supplied."])
        elif currency:
            errors.setdefault("salary_currency", ["Provide a salary amount with the currency."])

    minimum = current("salary_min")
    maximum = current("salary_max")
    if (
        "salary_min" not in errors
        and "salary_max" not in errors
        and minimum is not None
        and maximum is not None
        and minimum > maximum
    ):
        errors.setdefault("salary_max", ["Maximum salary must be greater than or equal to minimum salary."])

    if errors:
        raise serializers.ValidationError(errors)
    return values


def _get_company_access(request, company_id, *, write=False):
    if not request.user.is_authenticated:
        return None, Response({"detail": "Authentication credentials were not provided."}, status=401)
    if request.user.role != User.Role.EMPLOYER:
        return None, Response({"detail": "Employer access is required."}, status=403)
    company = Company.objects.filter(pk=company_id).first()
    if company is None:
        return None, Response({"detail": "Not found."}, status=404)
    membership = EmployerMembership.objects.filter(
        user=request.user, company=company, is_active=True
    ).first()
    if membership is None:
        return None, Response({"detail": "Active company membership is required."}, status=403)
    if write and not company.is_vacancy_submission_eligible:
        return None, Response(
            {"detail": "Company verification and administrator approval are required before vacancy changes."},
            status=403,
        )
    return company, None


def _locked_write_company(user, company_id):
    """Recheck membership and approval after serializing against membership changes."""
    company = Company.objects.select_for_update().filter(pk=company_id).first()
    if company is None:
        return None, Response({"detail": "Not found."}, status=404)
    membership = EmployerMembership.objects.select_for_update().filter(
        user=user, company=company, is_active=True
    ).first()
    if membership is None:
        return None, Response({"detail": "Active company membership is required."}, status=403)
    if not company.is_vacancy_submission_eligible:
        return None, Response(
            {"detail": "Company verification and administrator approval are required before vacancy changes."},
            status=403,
        )
    return company, None


def _vacancy_for_company(company, vacancy_id):
    return Vacancy.objects.filter(pk=vacancy_id, company=company).first()


def _vacancy_status_error(vacancy):
    if vacancy.status in (Vacancy.Status.CLOSED, Vacancy.Status.EXPIRED):
        return Response({"detail": "Closed or expired vacancies cannot be edited or resubmitted."}, status=409)
    return None


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def employer_vacancies(request, company_id):
    company, error = _get_company_access(request, company_id, write=request.method == "POST")
    if error:
        return error
    if request.method == "GET":
        rows = Vacancy.objects.filter(company=company).order_by("-updated_at", "-pk")
        return Response([_vacancy_payload(row) for row in rows])

    try:
        values = _validate_vacancy(request.data, partial=True)
    except serializers.ValidationError as validation_error:
        return Response(validation_error.detail, status=400)
    defaults = {
        "title": "", "description": "", "opportunity_type": "",
        "work_format": "", "employment_type": "", "required_skills": [],
        "experience_required": False, "salary_min": None, "salary_max": None,
        "salary_currency": "", "city": "", "country": "",
        "application_deadline": None, "english_requirement": Vacancy.EnglishRequirement.NONE,
        "position_count": 1,
    }
    defaults.update(values)
    with transaction.atomic():
        company, locked_error = _locked_write_company(request.user, company.pk)
        if locked_error:
            return locked_error
        vacancy = Vacancy.objects.create(
            company=company,
            created_by=request.user,
            **defaults,
        )
    return Response(_vacancy_payload(vacancy), status=201)


@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
def employer_vacancy(request, company_id, vacancy_id):
    company, error = _get_company_access(request, company_id, write=request.method == "PATCH")
    if error:
        return error
    if request.method == "GET":
        vacancy = _vacancy_for_company(company, vacancy_id)
        if vacancy is None:
            return Response({"detail": "Not found."}, status=404)
        return Response(_vacancy_payload(vacancy))
    with transaction.atomic():
        company, locked_error = _locked_write_company(request.user, company.pk)
        if locked_error:
            return locked_error
        vacancy = Vacancy.objects.select_for_update().filter(pk=vacancy_id, company=company).first()
        if vacancy is None:
            return Response({"detail": "Not found."}, status=404)
        status_error = _vacancy_status_error(vacancy)
        if status_error:
            return status_error
        try:
            values = _validate_vacancy(request.data, partial=True, existing=vacancy)
        except serializers.ValidationError as validation_error:
            return Response(validation_error.detail, status=400)
        for field, value in values.items():
            setattr(vacancy, field, value)
        if vacancy.status in (
            Vacancy.Status.PENDING_REVIEW,
            Vacancy.Status.APPROVED,
            Vacancy.Status.REJECTED,
        ):
            try:
                _validate_vacancy({}, partial=True, existing=vacancy, for_submission=True)
            except serializers.ValidationError as validation_error:
                return Response(validation_error.detail, status=400)
        if vacancy.status in (Vacancy.Status.APPROVED, Vacancy.Status.REJECTED):
            vacancy.status = Vacancy.Status.PENDING_REVIEW
        if vacancy.status != Vacancy.Status.DRAFT:
            try:
                vacancy.full_clean()
            except ValidationError as validation_error:
                if hasattr(validation_error, "message_dict"):
                    return Response(validation_error.message_dict, status=400)
                return Response({"detail": validation_error.messages}, status=400)
        vacancy.save()
        return Response(_vacancy_payload(vacancy))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def submit_employer_vacancy(request, company_id, vacancy_id):
    company, error = _get_company_access(request, company_id, write=True)
    if error:
        return error
    if request.data:
        return Response({"detail": "Submission does not accept vacancy or moderation fields."}, status=400)
    with transaction.atomic():
        company, locked_error = _locked_write_company(request.user, company.pk)
        if locked_error:
            return locked_error
        vacancy = _vacancy_for_company(company, vacancy_id)
        if vacancy is None:
            return Response({"detail": "Not found."}, status=404)
        status_error = _vacancy_status_error(vacancy)
        if status_error:
            return status_error
        if vacancy.status == Vacancy.Status.PENDING_REVIEW:
            return Response({"detail": "Vacancy is already pending review."}, status=409)
        if vacancy.status not in (Vacancy.Status.DRAFT, Vacancy.Status.APPROVED, Vacancy.Status.REJECTED):
            return Response({"detail": "Vacancy cannot be submitted in its current state."}, status=409)
        try:
            _validate_vacancy({}, partial=True, existing=vacancy, for_submission=True)
        except serializers.ValidationError as validation_error:
            return Response(validation_error.detail, status=400)
        vacancy.status = Vacancy.Status.PENDING_REVIEW
        vacancy.save(update_fields=("status", "updated_at"))
    return Response(_vacancy_payload(vacancy))


@api_view(["GET"])
@permission_classes([AllowAny])
def public_vacancies(request):
    today = timezone.localdate()
    rows = Vacancy.objects.filter(
        status=Vacancy.Status.APPROVED,
        company__verification_status=Company.VerificationStatus.VERIFIED,
        company__approval_status=Company.ApprovalStatus.APPROVED,
    ).filter(
        Q(application_deadline__isnull=True) | Q(application_deadline__gte=today)
    ).select_related("company").order_by("-created_at", "-pk")
    return Response([_vacancy_payload(row, public=True) for row in rows])
