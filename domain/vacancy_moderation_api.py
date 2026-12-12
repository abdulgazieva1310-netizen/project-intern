"""Administrator queue and decisions for employer-submitted vacancies."""

from django.db import transaction
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from domain.models import User, Vacancy, VacancyModerationDecision
from domain.vacancy_api import _vacancy_payload

MAX_REASON_LENGTH = 2000


def _is_admin(request):
    return request.user.is_authenticated and request.user.role == User.Role.ADMINISTRATOR


def _admin_error(request):
    if not request.user.is_authenticated:
        return Response({"detail": "Authentication credentials were not provided."}, status=401)
    if not _is_admin(request):
        return Response({"detail": "Administrator access is required."}, status=403)
    return None


def _decision_payload(decision):
    return {
        "id": decision.pk,
        "action": decision.action,
        "actor": decision.actor.email,
        "decided_at": decision.decided_at,
        "reason": decision.reason,
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def admin_vacancy_queue(request):
    error = _admin_error(request)
    if error:
        return error
    pending = Vacancy.objects.filter(
        status=Vacancy.Status.PENDING_REVIEW
    ).select_related("company").order_by("created_at", "pk")
    return Response([
        {
            "id": vacancy.pk,
            "company_id": vacancy.company_id,
            "company_name": vacancy.company.name,
            "title": vacancy.title,
            "created_at": vacancy.created_at,
            "updated_at": vacancy.updated_at,
        }
        for vacancy in pending
    ])


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def admin_vacancy_detail(request, vacancy_id):
    error = _admin_error(request)
    if error:
        return error
    vacancy = Vacancy.objects.select_related("company").filter(pk=vacancy_id).first()
    if vacancy is None:
        return Response({"detail": "Not found."}, status=404)
    payload = _vacancy_payload(vacancy)
    payload["company_name"] = vacancy.company.name
    payload["moderation_history"] = [
        _decision_payload(row)
        for row in vacancy.moderation_decisions.select_related("actor").all()
    ]
    return Response(payload)


def _validate_reason(request, *, action):
    data = request.data
    if not isinstance(data, dict):
        return None, {"detail": ["Expected a JSON object."]}
    if action == VacancyModerationDecision.Action.APPROVED:
        if data:
            return None, {"detail": ["Approval does not accept decision fields."]}
        return "", None
    unknown = set(data) - {"reason"}
    errors = {key: ["Unknown field."] for key in sorted(unknown)}
    reason = data.get("reason", "")
    if not isinstance(reason, str):
        errors["reason"] = ["Enter a text rejection reason."]
    elif len(reason.strip()) > MAX_REASON_LENGTH:
        errors["reason"] = [f"Ensure this field has no more than {MAX_REASON_LENGTH} characters."]
    if errors:
        return None, errors
    return reason.strip(), None


def _decide(request, vacancy_id, action):
    error = _admin_error(request)
    if error:
        return error
    reason, errors = _validate_reason(request, action=action)
    if errors:
        return Response(errors, status=400)

    with transaction.atomic():
        vacancy = Vacancy.objects.select_for_update().filter(pk=vacancy_id).first()
        if vacancy is None:
            return Response({"detail": "Not found."}, status=404)
        if vacancy.status != Vacancy.Status.PENDING_REVIEW:
            return Response(
                {"detail": "Only pending vacancies can be moderated."},
                status=status.HTTP_409_CONFLICT,
            )
        decision = VacancyModerationDecision.objects.create(
            vacancy=vacancy,
            action=action,
            actor=request.user,
            reason=reason,
        )
        vacancy.status = (
            Vacancy.Status.APPROVED
            if action == VacancyModerationDecision.Action.APPROVED
            else Vacancy.Status.REJECTED
        )
        vacancy.save(update_fields=("status", "updated_at"))
    return Response({
        "vacancy_id": vacancy.pk,
        "status": vacancy.status,
        "decision": _decision_payload(decision),
    })


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def admin_approve_vacancy(request, vacancy_id):
    return _decide(request, vacancy_id, VacancyModerationDecision.Action.APPROVED)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def admin_reject_vacancy(request, vacancy_id):
    return _decide(request, vacancy_id, VacancyModerationDecision.Action.REJECTED)
