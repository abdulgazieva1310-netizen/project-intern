"""Employer vacancy authoring and minimal public visibility endpoints."""

from datetime import date
import json
from decimal import Decimal, InvalidOperation
import re

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import connection, transaction
from django.db.models import F, JSONField, Q, TextField
from django.db.models.functions import Cast, Lower
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes, throttle_scope
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from domain import jooble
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
PUBLIC_LIST_FIELDS = (
    "id", "title", "opportunity_type", "experience_required", "salary_min",
    "salary_max", "salary_currency", "city", "country", "work_format",
    "employment_type", "application_deadline", "english_requirement",
    "position_count",
)
PUBLIC_COMPANY_PROFILE_FIELDS = (
    "id", "name", "description", "website", "size", "headquarters_city",
    "headquarters_country", "locations",
)
PUBLIC_FILTER_CHOICES = {
    "work_format": {value for value, _label in Vacancy.WorkFormat.choices},
    "opportunity_type": {value for value, _label in Vacancy.OpportunityType.choices},
    "employment_type": {value for value, _label in Vacancy.EmploymentType.choices},
    "english_requirement": {value for value, _label in Vacancy.EnglishRequirement.choices},
}
DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100


def _public_visibility_queryset():
    today = timezone.localdate()
    queryset = Vacancy.objects.filter(
        status=Vacancy.Status.APPROVED,
        company__verification_status=Company.VerificationStatus.VERIFIED,
        company__approval_status=Company.ApprovalStatus.APPROVED,
    ).filter(
        Q(application_deadline__isnull=True) | Q(application_deadline__gte=today)
    ).filter(
        Q(source__isnull=True)
        | Q(source_active=True, source__permission_verified_at__isnull=False,
            source__company_id=F("company_id"))
    )
    if not settings.DEMO_VACANCIES_ENABLED:
        queryset = queryset.filter(is_demo=False)
    return queryset.select_related("company", "source")


def _public_company_summary(company):
    return {"id": company.pk, "name": company.name}


def _attribution(vacancy):
    if not vacancy.source_id:
        return {}
    source = vacancy.source
    fields = {
        "source_type": "ats",
        "source_name": source.get_provider_display(),
        "source_url": vacancy.source_url,
        "application_delivery_verified": False,
    }
    if source.last_fetched_at:
        fields["last_fetched_at"] = source.last_fetched_at.isoformat()
    return fields


def _public_list_payload(vacancy):
    payload = {field: getattr(vacancy, field) for field in PUBLIC_LIST_FIELDS}
    payload.update(_attribution(vacancy))
    if vacancy.is_demo:
        payload["is_demo"] = True
    payload["company"] = _public_company_summary(vacancy.company)
    return payload


def _public_detail_payload(vacancy):
    payload = {field: getattr(vacancy, field) for field in PUBLIC_FIELDS}
    payload.update(_attribution(vacancy))
    if vacancy.is_demo:
        payload["is_demo"] = True
    payload["company"] = {
        field: getattr(vacancy.company, field)
        for field in PUBLIC_COMPANY_PROFILE_FIELDS
    }
    return payload


def _page_integer(query, key, default, *, minimum=1, maximum=None):
    raw = query.get(key)
    if raw is None or raw == "":
        return default, None
    try:
        number = int(raw)
    except (TypeError, ValueError):
        return None, ["Enter a whole number."]
    if number < minimum or (maximum is not None and number > maximum):
        if maximum is None:
            return None, [f"Ensure this value is at least {minimum}."]
        return None, [f"Ensure this value is between {minimum} and {maximum}."]
    return number, None


def _public_vacancy_filters(query):
    errors = {}
    parsed = {}
    text_limits = {"q": 100, "country": 120, "city": 120}
    for field, limit in text_limits.items():
        value = (query.get(field) or "").strip()
        if len(value) > limit:
            errors[field] = [f"Ensure this value has no more than {limit} characters."]
        elif value:
            parsed[field] = value

    for field, choices in PUBLIC_FILTER_CHOICES.items():
        value = (query.get(field) or "").strip()
        if value and value not in choices:
            errors[field] = ["Select a valid choice."]
        elif value:
            parsed[field] = value

    experience = (query.get("experience_required") or "").strip().lower()
    if experience and experience not in ("true", "false"):
        errors["experience_required"] = ["Enter either true or false."]
    elif experience:
        parsed["experience_required"] = experience == "true"

    for field in ("salary_min", "salary_max"):
        raw = (query.get(field) or "").strip()
        if not raw:
            continue
        try:
            parsed[field] = serializers.DecimalField(
                max_digits=12, decimal_places=2, min_value=Decimal("0")
            ).run_validation(raw)
        except serializers.ValidationError as error:
            errors[field] = list(error.detail)

    currency = (query.get("salary_currency") or "").strip()
    if currency:
        if not re.fullmatch(r"[A-Za-z]{3}", currency):
            errors["salary_currency"] = ["Enter a three-letter currency code."]
        else:
            parsed["salary_currency"] = currency.upper()
    if ("salary_min" in parsed or "salary_max" in parsed) and "salary_currency" not in parsed:
        errors["salary_currency"] = ["Specify the currency when filtering by salary."]
    if (
        "salary_min" in parsed and "salary_max" in parsed
        and parsed["salary_min"] > parsed["salary_max"]
    ):
        errors["salary_min"] = ["The minimum salary must not exceed the maximum salary."]

    raw_skills = query.getlist("skills")
    skills = [skill.strip() for value in raw_skills for skill in value.split(",") if skill.strip()]
    unique_skills = list(dict.fromkeys(skill.casefold() for skill in skills))
    if len(skills) > 20 or any(len(skill) > 100 for skill in skills):
        errors["skills"] = ["Provide up to 20 skill names, each no longer than 100 characters."]
    elif len(unique_skills) != len(skills):
        errors["skills"] = ["Do not repeat a skill name."]
    elif skills:
        parsed["skills"] = skills

    for field in ("deadline_from", "deadline_to"):
        raw = (query.get(field) or "").strip()
        if not raw:
            continue
        try:
            parsed[field] = date.fromisoformat(raw)
        except ValueError:
            errors[field] = ["Enter a date in YYYY-MM-DD format."]
    if (
        "deadline_from" in parsed and "deadline_to" in parsed
        and parsed["deadline_from"] > parsed["deadline_to"]
    ):
        errors["deadline_from"] = ["The start date must not be after the end date."]

    return parsed, errors


def _filter_by_skill(rows, skill):
    """Keep vacancies that list `skill` as a whole value, ignoring case."""
    if connection.vendor == "postgresql":
        # Uses the GIN index domain_vac_skills_ci_gin (migration 0017). The text
        # search below cost 120 ms per query on 20,000 vacancies under load (#70).
        return rows.alias(
            skills_ci=Cast(Lower(Cast("required_skills", TextField())), JSONField())
        ).filter(skills_ci__contains=[skill.lower()])
    # SQLite: the quoted JSON scalar bounds the match to a complete skill value.
    return rows.filter(required_skills__icontains=json.dumps(skill, ensure_ascii=False))


def _filter_public_vacancies(rows, filters):
    if "q" in filters:
        value = filters["q"]
        rows = rows.filter(
            Q(title__icontains=value)
            | Q(description__icontains=value)
            | Q(company__name__icontains=value)
        )
    if "country" in filters:
        rows = rows.filter(country__icontains=filters["country"])
    if "city" in filters:
        rows = rows.filter(city__icontains=filters["city"])
    if "work_format" in filters:
        rows = rows.filter(work_format=filters["work_format"])
    if "opportunity_type" in filters:
        rows = rows.filter(opportunity_type=filters["opportunity_type"])
    if "experience_required" in filters:
        rows = rows.filter(experience_required=filters["experience_required"])
    if "salary_min" in filters:
        rows = rows.filter(Q(salary_max__gte=filters["salary_min"]) | Q(salary_max__isnull=True))
    if "salary_max" in filters:
        rows = rows.filter(Q(salary_min__lte=filters["salary_max"]) | Q(salary_min__isnull=True))
    if "salary_currency" in filters:
        rows = rows.filter(salary_currency__iexact=filters["salary_currency"])
    for skill in filters.get("skills", ()):
        rows = _filter_by_skill(rows, skill)
    if "deadline_from" in filters:
        rows = rows.filter(application_deadline__gte=filters["deadline_from"])
    if "deadline_to" in filters:
        rows = rows.filter(application_deadline__lte=filters["deadline_to"])
    if "employment_type" in filters:
        rows = rows.filter(employment_type=filters["employment_type"])
    if "english_requirement" in filters:
        rows = rows.filter(english_requirement=filters["english_requirement"])
    return rows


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
    if vacancy.source_id:
        return Response({"detail": "Imported listings are managed by the source."}, status=409)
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
@throttle_scope("public_search")
@permission_classes([AllowAny])
def public_vacancies(request):
    page, page_error = _page_integer(request.query_params, "page", 1)
    page_size, size_error = _page_integer(
        request.query_params, "page_size", DEFAULT_PAGE_SIZE, maximum=MAX_PAGE_SIZE
    )
    errors = {}
    if page_error:
        errors["page"] = page_error
    if size_error:
        errors["page_size"] = size_error
    filters, filter_errors = _public_vacancy_filters(request.query_params)
    errors.update(filter_errors)
    if errors:
        return Response(errors, status=400)

    rows = _filter_public_vacancies(
        _public_visibility_queryset(), filters
    ).order_by("-created_at", "-pk")
    count = rows.count()
    start = (page - 1) * page_size
    results = list(rows[start:start + page_size]) if start < count else []
    return Response({
        "count": count,
        "page": page,
        "page_size": page_size,
        "next": page + 1 if start + page_size < count else None,
        "previous": page - 1 if page > 1 else None,
        "results": [_public_list_payload(row) for row in results],
        **({"jooble_available": True} if jooble.enabled() else {}),
    })


@api_view(["GET"])
@throttle_scope("public_search")
@permission_classes([AllowAny])
def public_jooble_search(request):
    headers = {"Cache-Control": "no-store"}
    if not jooble.enabled():
        return Response({"detail": "Not found."}, status=404, headers=headers)
    if request.query_params.keys() - {"q", "country", "city", "opportunity_type"}:
        return Response({"detail": "Unsupported Jooble search filter."}, status=400, headers=headers)
    filters, errors = _public_vacancy_filters(request.query_params)
    if errors:
        return Response(errors, status=400, headers=headers)
    if filters.get("country", "Kazakhstan").casefold() not in jooble.COUNTRIES:
        return Response({"results": []}, headers=headers)
    if "city" in filters and filters["city"].casefold() not in jooble.CITY_ALIASES:
        return Response({"results": []}, headers=headers)
    try:
        results = jooble.search(filters)
    except jooble.JoobleUnavailable:
        return Response({"detail": "Jooble search is temporarily unavailable."}, status=503, headers=headers)
    return Response({"results": results}, headers=headers)


@api_view(["GET"])
@throttle_scope("public_search")
@permission_classes([AllowAny])
def public_vacancy_detail(request, vacancy_id):
    vacancy = _public_visibility_queryset().filter(pk=vacancy_id).first()
    if vacancy is None:
        return Response({"detail": "Not found."}, status=404)
    return Response(_public_detail_payload(vacancy))
