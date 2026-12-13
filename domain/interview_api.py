"""Interview scheduling and candidate response API."""

from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.core.exceptions import ValidationError
from django.core.validators import URLValidator
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from domain.models import (
    Application,
    EmployerMembership,
    Interview,
    User,
)
from domain.vacancy_api import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, _page_integer


INTERVIEW_FIELDS = {"start_at", "end_at", "timezone_name", "meeting_url", "location", "notes"}


def _employer_membership(request, company_id, *, lock=False):
    if not request.user.is_authenticated:
        return None, Response({"detail": "Authentication credentials were not provided."}, status=401)
    if request.user.role != User.Role.EMPLOYER:
        return None, Response({"detail": "You do not have permission to perform this action."}, status=403)
    memberships = EmployerMembership.objects.filter(
        user=request.user, company_id=company_id, is_active=True
    )
    if lock:
        memberships = memberships.select_for_update()
    membership = memberships.first()
    if membership is None:
        return None, Response({"detail": "You do not have permission to perform this action."}, status=403)
    return membership, None


def _interview_payload(interview):
    return {
        "id": interview.pk,
        "application_id": interview.application_id,
        "vacancy": {"id": interview.application.vacancy_id, "title": interview.application.vacancy.title},
        "start_at": interview.start_at,
        "end_at": interview.end_at,
        "timezone_name": interview.timezone_name,
        "response_status": interview.response_status,
        "meeting_url": interview.meeting_url,
        "location": interview.location,
        "notes": interview.notes,
        "is_cancelled": interview.is_cancelled,
        "cancelled_at": interview.cancelled_at,
    }


def _can_access(user, interview):
    application = interview.application
    if user.role == User.Role.CANDIDATE:
        return application.candidate_id == user.pk
    if user.role == User.Role.EMPLOYER:
        return EmployerMembership.objects.filter(
            user=user,
            company_id=application.vacancy.company_id,
            is_active=True,
        ).exists()
    return False


def _validate_schedule(data, *, existing=None):
    if not isinstance(data, dict):
        return None, {"detail": ["Expected a JSON object."]}
    unknown = set(data) - INTERVIEW_FIELDS
    errors = {field: ["Unknown field."] for field in sorted(unknown)}
    values = {}
    required = {"start_at", "end_at", "timezone_name"}
    for field in ("start_at", "end_at"):
        raw = data.get(field)
        if raw is None and existing is not None:
            values[field] = getattr(existing, field)
        elif raw is None and field in required:
            errors[field] = ["This field is required."]
        else:
            try:
                parsed = parse_datetime(raw) if isinstance(raw, str) else None
            except ValueError:
                parsed = None
            if parsed is None or not timezone.is_aware(parsed):
                errors[field] = ["Enter an ISO 8601 timestamp with a timezone offset."]
            else:
                values[field] = parsed
    timezone_name = data.get("timezone_name")
    if timezone_name is None and existing is not None:
        values["timezone_name"] = existing.timezone_name
    elif not isinstance(timezone_name, str) or not timezone_name:
        errors["timezone_name"] = ["Enter an IANA timezone name."]
    else:
        try:
            ZoneInfo(timezone_name)
            values["timezone_name"] = timezone_name
        except (ZoneInfoNotFoundError, TypeError, ValueError):
            errors["timezone_name"] = ["Enter a valid IANA timezone name."]

    for field in ("meeting_url", "location", "notes"):
        raw = data.get(field, getattr(existing, field) if existing is not None else "")
        if not isinstance(raw, str):
            errors[field] = ["Enter a valid string."]
            continue
        values[field] = raw.strip()
    if len(values.get("location", "")) > 500:
        errors["location"] = ["Ensure this field has no more than 500 characters."]
    if len(values.get("notes", "")) > 5000:
        errors["notes"] = ["Ensure this field has no more than 5000 characters."]
    meeting_url = values.get("meeting_url", "")
    if meeting_url:
        try:
            URLValidator()(meeting_url)
        except ValidationError:
            errors["meeting_url"] = ["Enter a valid absolute meeting URL."]
    if not meeting_url and not values.get("location", ""):
        errors["meeting_url"] = ["Provide an online meeting link or an in-person location."]
    if values.get("start_at") and values.get("end_at"):
        if values["end_at"] <= values["start_at"]:
            errors["end_at"] = ["Interview end must be after start."]
        if values["start_at"] <= timezone.now():
            errors["start_at"] = ["Interview start must be in the future."]
    return (values, None) if not errors else (None, errors)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def interviews(request):
    if request.user.role not in (User.Role.CANDIDATE, User.Role.EMPLOYER):
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    page, page_error = _page_integer(request.query_params, "page", 1)
    page_size, size_error = _page_integer(
        request.query_params, "page_size", DEFAULT_PAGE_SIZE, maximum=MAX_PAGE_SIZE
    )
    errors = {}
    if page_error:
        errors["page"] = page_error
    if size_error:
        errors["page_size"] = size_error
    application_id = request.query_params.get("application_id", "").strip()
    if application_id and (not application_id.isdigit() or len(application_id) > 18 or int(application_id) < 1):
        errors["application_id"] = ["Enter a positive application id."]
    date_bounds = {}
    for field, lookup in (("start_after", "start_at__gte"), ("start_before", "start_at__lt")):
        raw = request.query_params.get(field, "").strip()
        if raw:
            try:
                parsed = parse_datetime(raw)
            except ValueError:
                parsed = None
            if parsed is None or not timezone.is_aware(parsed):
                errors[field] = ["Enter an ISO 8601 timestamp with a timezone offset."]
            else:
                date_bounds[lookup] = parsed
    if (
        "start_at__gte" in date_bounds and "start_at__lt" in date_bounds
        and date_bounds["start_at__lt"] <= date_bounds["start_at__gte"]
    ):
        errors["start_before"] = ["Must be later than start_after."]
    if errors:
        return Response(errors, status=400)

    queryset = Interview.objects.select_related("application__vacancy__company")
    if request.user.role == User.Role.CANDIDATE:
        queryset = queryset.filter(application__candidate=request.user)
    else:
        queryset = queryset.filter(
            application__vacancy__company__memberships__user=request.user,
            application__vacancy__company__memberships__is_active=True,
        )
    if application_id:
        queryset = queryset.filter(application_id=int(application_id))
    if date_bounds:
        queryset = queryset.filter(**date_bounds)
    queryset = queryset.order_by("start_at", "pk").distinct()
    count = queryset.count()
    start = (page - 1) * page_size
    rows = list(queryset[start:start + page_size]) if start < count else []
    return Response({
        "count": count,
        "page": page,
        "page_size": page_size,
        "next": page + 1 if start + page_size < count else None,
        "previous": page - 1 if page > 1 else None,
        "results": [_interview_payload(row) for row in rows],
    })


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def interview_detail(request, interview_id):
    interview = Interview.objects.filter(pk=interview_id).select_related(
        "application__vacancy__company"
    ).first()
    if interview is None:
        return Response({"detail": "Not found."}, status=404)
    if not _can_access(request.user, interview):
        return Response({"detail": "Not found."}, status=404)
    return Response(_interview_payload(interview))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def employer_create_interview(request, company_id, application_id):
    with transaction.atomic():
        _membership, error = _employer_membership(request, company_id, lock=True)
        if error:
            return error
        application = Application.objects.filter(
            pk=application_id, vacancy__company_id=company_id
        ).select_related("candidate", "vacancy").first()
        if application is None:
            return Response({"detail": "Not found."}, status=404)
        if application.status in (Application.Status.ACCEPTED, Application.Status.REJECTED):
            return Response({"detail": "Closed applications cannot receive interview invitations."}, status=409)
        values, errors = _validate_schedule(request.data)
        if errors:
            return Response(errors, status=400)
        interview = Interview(
            application=application,
            created_by=request.user,
            **values,
        )
        try:
            interview.full_clean()
            interview.save()
        except ValidationError as error:
            return Response(error.message_dict, status=400)
    return Response(_interview_payload(interview), status=201)


@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
def employer_update_interview(request, company_id, interview_id):
    with transaction.atomic():
        _membership, error = _employer_membership(request, company_id, lock=True)
        if error:
            return error
        interview = Interview.objects.select_for_update().filter(
            pk=interview_id, application__vacancy__company_id=company_id
        ).select_related("application__vacancy__company").first()
        if interview is None:
            return Response({"detail": "Not found."}, status=404)
        if interview.is_cancelled:
            return Response({"detail": "Cancelled interviews cannot be changed."}, status=409)
        if not isinstance(request.data, dict) or not request.data:
            return Response({"detail": "Provide at least one interview field."}, status=400)
        values, errors = _validate_schedule(request.data, existing=interview)
        if errors:
            return Response(errors, status=400)
        schedule_changed = any(
            getattr(interview, field) != value for field, value in values.items()
        )
        for field, value in values.items():
            setattr(interview, field, value)
        # A changed invitation must be confirmed again by the candidate.
        if schedule_changed:
            interview.response_status = Interview.ResponseStatus.PENDING
        try:
            interview.full_clean()
            interview.save()
        except ValidationError as error:
            return Response(error.message_dict, status=400)
    return Response(_interview_payload(interview))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def employer_cancel_interview(request, company_id, interview_id):
    with transaction.atomic():
        _membership, error = _employer_membership(request, company_id, lock=True)
        if error:
            return error
        if request.data not in ({}, None):
            return Response({"detail": "No request fields are accepted."}, status=400)
        interview = Interview.objects.select_for_update().filter(
            pk=interview_id, application__vacancy__company_id=company_id
        ).select_related("application__vacancy__company").first()
        if interview is None:
            return Response({"detail": "Not found."}, status=404)
        if not interview.is_cancelled:
            interview.is_cancelled = True
            interview.cancelled_at = timezone.now()
            interview.save(update_fields=("is_cancelled", "cancelled_at"))
    return Response(_interview_payload(interview))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def candidate_respond_to_interview(request, interview_id):
    if request.user.role != User.Role.CANDIDATE:
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    if not isinstance(request.data, dict) or set(request.data) != {"response_status"}:
        return Response({"response_status": ["Provide only the response status."]}, status=400)
    response_status = request.data["response_status"]
    if response_status not in (Interview.ResponseStatus.ACCEPTED, Interview.ResponseStatus.DECLINED):
        return Response({"response_status": ["Choose accepted or declined."]}, status=400)
    with transaction.atomic():
        interview = Interview.objects.select_for_update().filter(
            pk=interview_id, application__candidate=request.user
        ).select_related("application__vacancy__company").first()
        if interview is None:
            return Response({"detail": "Not found."}, status=404)
        if interview.is_cancelled:
            return Response({"detail": "Cancelled interviews cannot receive a response."}, status=409)
        if interview.response_status != Interview.ResponseStatus.PENDING:
            return Response({"detail": "This interview invitation has already been answered."}, status=409)
        interview.response_status = response_status
        interview.save(update_fields=("response_status",))
    return Response(_interview_payload(interview))
