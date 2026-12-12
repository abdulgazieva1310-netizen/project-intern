"""Recipient-scoped notification listing and read-state controls."""

from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from domain.models import EmployerMembership, Notification, User
from domain.vacancy_api import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, _page_integer


def _notification_href(notification, user):
    application = notification.application
    if application is None and notification.interview_id:
        application = notification.interview.application
    if application is None:
        return None
    if user.role == User.Role.CANDIDATE and application.candidate_id == user.pk:
        return f"/applications/{application.pk}/"
    if user.role == User.Role.EMPLOYER and EmployerMembership.objects.filter(
        user=user, company_id=application.vacancy.company_id, is_active=True
    ).exists():
        return "/"
    return None


def _notification_payload(notification, user):
    return {
        "id": notification.pk,
        "event_type": notification.event_type,
        "application_id": notification.application_id,
        "interview_id": notification.interview_id,
        "created_at": notification.created_at,
        "is_read": notification.is_read,
        "read_at": notification.read_at,
        "href": _notification_href(notification, user),
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def notifications(request):
    page, page_error = _page_integer(request.query_params, "page", 1)
    page_size, size_error = _page_integer(
        request.query_params, "page_size", DEFAULT_PAGE_SIZE, maximum=MAX_PAGE_SIZE
    )
    unread_only = request.query_params.get("unread_only", "").strip()
    errors = {}
    if page_error:
        errors["page"] = page_error
    if size_error:
        errors["page_size"] = size_error
    if unread_only and unread_only not in {"true", "false"}:
        errors["unread_only"] = ["Use true or false."]
    if errors:
        return Response(errors, status=400)

    rows = Notification.objects.filter(recipient=request.user)
    if unread_only == "true":
        rows = rows.filter(is_read=False)
    elif unread_only == "false":
        rows = rows.filter(is_read=True)
    rows = rows.select_related(
        "application__vacancy__company",
        "interview__application__vacancy__company",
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
        "results": [_notification_payload(row, request.user) for row in results],
    })


@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
def notification_read_state(request, notification_id):
    if not isinstance(request.data, dict) or set(request.data) != {"is_read"}:
        return Response({"is_read": ["Provide only the read state."]}, status=400)
    is_read = request.data["is_read"]
    if not isinstance(is_read, bool):
        return Response({"is_read": ["Use true or false."]}, status=400)
    notification = Notification.objects.filter(
        pk=notification_id, recipient=request.user
    ).select_related("application__vacancy__company", "interview__application__vacancy__company").first()
    if notification is None:
        return Response({"detail": "Not found."}, status=404)
    if is_read:
        notification.mark_read()
    else:
        notification.mark_unread()
    return Response(_notification_payload(notification, request.user))
