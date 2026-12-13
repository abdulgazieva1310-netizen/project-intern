"""Authenticated Google Calendar connection controls."""

import secrets
from urllib.parse import urlencode

from django.conf import settings
from django.shortcuts import redirect
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from domain.google_calendar import (
    OAUTH_SESSION_KEY,
    GoogleCalendarError,
    authorization_url,
    complete_authorization,
    revoke_connection,
    sync_google_calendar_interview,
)
from domain.microsoft_calendar import (
    MICROSOFT_OAUTH_SESSION_KEY,
    MicrosoftCalendarError,
    complete_microsoft_authorization,
    disconnect_microsoft_connection,
    microsoft_authorization_url,
    sync_microsoft_calendar_interview,
)
from domain.models import CalendarConnection, CalendarEventLink, EmployerMembership, Interview, User


def _eligible(user):
    return user.role in (User.Role.CANDIDATE, User.Role.EMPLOYER)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def google_calendar_connections(request):
    if not _eligible(request.user):
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    rows = CalendarConnection.objects.filter(user=request.user).order_by("provider", "-connected_at")
    return Response({"results": [{
        "id": row.pk,
        "provider": row.provider,
        "state": row.state,
        "sync_status": row.sync_status,
        "last_sync_error": row.last_sync_error,
        "last_synced_at": row.last_synced_at,
        "connected_at": row.connected_at,
        "linked_events": CalendarEventLink.objects.filter(connection=row).count(),
    } for row in rows]})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def google_calendar_connect(request):
    if not _eligible(request.user):
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    state = secrets.token_urlsafe(32)
    try:
        url = authorization_url(state)
    except GoogleCalendarError as error:
        return Response({"detail": "Google Calendar connection is not configured."}, status=503)
    request.session[OAUTH_SESSION_KEY] = state
    request.session.modified = True
    return redirect(url)


def _app_redirect(status):
    return redirect(f"{settings.PUBLIC_APP_URL.rstrip('/')}?{urlencode({'calendar': status})}")


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def google_calendar_callback(request):
    expected = request.session.pop(OAUTH_SESSION_KEY, None)
    returned = request.query_params.get("state", "")
    code = request.query_params.get("code", "")
    if not expected or not returned or not secrets.compare_digest(expected, returned) or not code:
        return _app_redirect("error")
    if not _eligible(request.user):
        return _app_redirect("error")
    try:
        account_id, encrypted = complete_authorization(code)
        connection, _ = CalendarConnection.objects.update_or_create(
            user=request.user,
            provider=CalendarConnection.Provider.GOOGLE,
            provider_account_id=account_id,
            defaults={
                "state": CalendarConnection.State.ACTIVE,
                "encrypted_credentials": encrypted,
                "revoked_at": None,
                "sync_status": "pending",
                "last_sync_error": "",
            },
        )
    except GoogleCalendarError:
        return _app_redirect("error")

    if request.user.role == User.Role.CANDIDATE:
        interview_ids = Interview.objects.filter(
            application__candidate=request.user,
        ).values_list("pk", flat=True)
    else:
        company_ids = EmployerMembership.objects.filter(
            user=request.user, is_active=True,
        ).values_list("company_id", flat=True)
        interview_ids = Interview.objects.filter(
            application__vacancy__company_id__in=company_ids,
        ).values_list("pk", flat=True).distinct()
    for interview_id in interview_ids:
        sync_google_calendar_interview.delay(connection.pk, interview_id)
    return _app_redirect("connected")


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def google_calendar_disconnect(request):
    if not _eligible(request.user):
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    connection = CalendarConnection.objects.filter(
        user=request.user,
        provider=CalendarConnection.Provider.GOOGLE,
        state=CalendarConnection.State.ACTIVE,
    ).order_by("-connected_at").first()
    if connection is None:
        return Response({"detail": "No active Google Calendar connection."}, status=404)
    try:
        revoke_connection(connection)
    except GoogleCalendarError as error:
        connection.sync_status = "error"
        connection.last_sync_error = error.code[:80]
        connection.save(update_fields=("sync_status", "last_sync_error"))
        return Response({"detail": "Google could not revoke the connection. Retry disconnect."}, status=503)
    return Response(status=204)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def google_calendar_retry(request):
    if not _eligible(request.user):
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    connections = CalendarConnection.objects.filter(
        user=request.user, provider=CalendarConnection.Provider.GOOGLE,
        state=CalendarConnection.State.ACTIVE,
    )
    queued = 0
    for connection in connections:
        if request.user.role == User.Role.CANDIDATE:
            interview_ids = Interview.objects.filter(
                application__candidate=request.user,
            ).values_list("pk", flat=True)
        else:
            company_ids = EmployerMembership.objects.filter(
                user=request.user, is_active=True,
            ).values_list("company_id", flat=True)
            interview_ids = Interview.objects.filter(
                application__vacancy__company_id__in=company_ids,
            ).values_list("pk", flat=True).distinct()
        for interview_id in interview_ids.iterator():
            sync_google_calendar_interview.delay(connection.pk, interview_id)
            queued += 1
    return Response({"queued": queued}, status=202)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def microsoft_calendar_connect(request):
    if not _eligible(request.user):
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    state = secrets.token_urlsafe(32)
    try:
        url = microsoft_authorization_url(state)
    except MicrosoftCalendarError:
        return Response({"detail": "Microsoft Calendar connection is not configured."}, status=503)
    request.session[MICROSOFT_OAUTH_SESSION_KEY] = state
    request.session.modified = True
    return redirect(url)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def microsoft_calendar_callback(request):
    expected = request.session.pop(MICROSOFT_OAUTH_SESSION_KEY, None)
    returned = request.query_params.get("state", "")
    code = request.query_params.get("code", "")
    if (
        not expected
        or not returned
        or not secrets.compare_digest(expected, returned)
        or not code
        or not _eligible(request.user)
    ):
        return _app_redirect("microsoft-error")
    try:
        account_id, encrypted = complete_microsoft_authorization(code)
        connection, _ = CalendarConnection.objects.update_or_create(
            user=request.user,
            provider=CalendarConnection.Provider.MICROSOFT,
            provider_account_id=account_id,
            defaults={
                "state": CalendarConnection.State.ACTIVE,
                "encrypted_credentials": encrypted,
                "revoked_at": None,
                "sync_status": "pending",
                "last_sync_error": "",
            },
        )
    except MicrosoftCalendarError:
        return _app_redirect("microsoft-error")
    _queue_user_interviews(request.user, connection)
    return _app_redirect("microsoft-connected")


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def microsoft_calendar_disconnect(request):
    if not _eligible(request.user):
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    connection = CalendarConnection.objects.filter(
        user=request.user,
        provider=CalendarConnection.Provider.MICROSOFT,
        state=CalendarConnection.State.ACTIVE,
    ).order_by("-connected_at").first()
    if connection is None:
        return Response({"detail": "No active Microsoft Calendar connection."}, status=404)
    disconnect_microsoft_connection(connection)
    return Response(status=204)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def microsoft_calendar_retry(request):
    if not _eligible(request.user):
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    connections = CalendarConnection.objects.filter(
        user=request.user,
        provider=CalendarConnection.Provider.MICROSOFT,
        state=CalendarConnection.State.ACTIVE,
    )
    queued = sum(_queue_user_interviews(request.user, connection) for connection in connections)
    return Response({"queued": queued}, status=202)


def _user_interview_ids(user):
    if user.role == User.Role.CANDIDATE:
        return Interview.objects.filter(application__candidate=user).values_list("pk", flat=True)
    company_ids = EmployerMembership.objects.filter(
        user=user, is_active=True,
    ).values_list("company_id", flat=True)
    return Interview.objects.filter(
        application__vacancy__company_id__in=company_ids,
    ).values_list("pk", flat=True).distinct()


def _queue_user_interviews(user, connection):
    queued = 0
    for interview_id in _user_interview_ids(user).iterator():
        sync_microsoft_calendar_interview.delay(connection.pk, interview_id)
        queued += 1
    return queued
