"""Employer applicant listings and application-scoped CV downloads."""

from django.core.exceptions import ImproperlyConfigured
from django.db import transaction
from django.http import StreamingHttpResponse
from config.emailing import queue_transactional_email
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from domain.document_api import _stream_content
from domain.document_storage import ObjectStorageError, open_object
from domain.models import (
    Application,
    ApplicationStatusEvent,
    CandidateProfile,
    Company,
    EmployerMembership,
    EmailDelivery,
    Notification,
    User,
)
from domain.profile_api import profile_payload
from domain.vacancy_api import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, _page_integer


# Forward-only review flow. Rejected and accepted applications are terminal.
STATUS_TRANSITIONS = {
    Application.Status.APPLIED: {Application.Status.UNDER_REVIEW, Application.Status.REJECTED},
    Application.Status.UNDER_REVIEW: {
        Application.Status.INTERVIEW, Application.Status.REJECTED, Application.Status.ACCEPTED,
    },
    Application.Status.INTERVIEW: {Application.Status.REJECTED, Application.Status.ACCEPTED},
    Application.Status.REJECTED: set(),
    Application.Status.ACCEPTED: set(),
}


def _membership_error(request, company_id):
    if not request.user.is_authenticated:
        return Response({"detail": "Authentication credentials were not provided."}, status=401)
    if request.user.role != User.Role.EMPLOYER:
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    if not Company.objects.filter(pk=company_id).exists():
        return Response({"detail": "Not found."}, status=404)
    if not EmployerMembership.objects.filter(
        company_id=company_id, user=request.user, is_active=True
    ).exists():
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    return None


def _candidate_visible_profile(candidate):
    try:
        profile = candidate.candidate_profile
    except CandidateProfile.DoesNotExist:
        return {}
    if not profile.visible_to_employers:
        return {}
    return profile_payload(profile, employer=True)


def _review_payload(application):
    return {
        "id": application.pk,
        "status": application.status,
        "submitted_at": application.submitted_at,
        "vacancy": {
            "id": application.vacancy_id,
            "title": application.vacancy.title,
            "opportunity_type": application.vacancy.opportunity_type,
            "city": application.vacancy.city,
            "country": application.vacancy.country,
        },
        "candidate_profile": _candidate_visible_profile(application.candidate),
        "cv_document": {
            "id": application.cv_document_id,
            "filename": application.cv_document.filename,
            "content_type": application.cv_document.content_type,
            "size": application.cv_document.size,
        },
        "portfolio_links": application.portfolio_links,
        "supporting_documents": [
            {
                "id": document.pk,
                "filename": document.filename,
                "content_type": document.content_type,
                "size": document.size,
            }
            for document in application.supporting_documents.all()
        ],
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def employer_applications(request, company_id):
    error = _membership_error(request, company_id)
    if error:
        return error

    filters = {}
    errors = {}
    vacancy_id = request.query_params.get("vacancy_id", "").strip()
    if vacancy_id:
        if not vacancy_id.isdigit() or len(vacancy_id) > 18 or int(vacancy_id) < 1:
            errors["vacancy_id"] = ["Enter a positive vacancy id."]
        else:
            filters["vacancy_id"] = int(vacancy_id)
    status_value = request.query_params.get("status", "").strip()
    valid_statuses = {value for value, _label in Application.Status.choices}
    if status_value and status_value not in valid_statuses:
        errors["status"] = ["Select a valid application status."]
    elif status_value:
        filters["status"] = status_value

    page, page_error = _page_integer(request.query_params, "page", 1)
    page_size, size_error = _page_integer(
        request.query_params, "page_size", DEFAULT_PAGE_SIZE, maximum=MAX_PAGE_SIZE
    )
    if page_error:
        errors["page"] = page_error
    if size_error:
        errors["page_size"] = size_error
    if errors:
        return Response(errors, status=400)

    applications = Application.objects.filter(vacancy__company_id=company_id).filter(
        **filters
    ).select_related("vacancy", "candidate__candidate_profile", "cv_document").prefetch_related(
        "supporting_documents"
    ).order_by("-submitted_at", "-pk")
    count = applications.count()
    start = (page - 1) * page_size
    rows = list(applications[start:start + page_size]) if start < count else []
    return Response({
        "count": count,
        "page": page,
        "page_size": page_size,
        "next": page + 1 if start + page_size < count else None,
        "previous": page - 1 if page > 1 else None,
        "results": [_review_payload(application) for application in rows],
    })


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def employer_application_cv(request, company_id, application_id):
    error = _membership_error(request, company_id)
    if error:
        return error
    application = Application.objects.filter(
        pk=application_id, vacancy__company_id=company_id
    ).select_related("cv_document").first()
    if application is None:
        return Response({"detail": "Not found."}, status=404)
    try:
        source = open_object(application.cv_document.object_key)
    except (ObjectStorageError, ImproperlyConfigured):
        return Response({"detail": "Document storage is unavailable."}, status=503)
    response = StreamingHttpResponse(
        _stream_content(source), content_type=application.cv_document.content_type
    )
    response["Content-Disposition"] = f'attachment; filename="{application.cv_document.filename}"'
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Length"] = str(application.cv_document.size)
    return response


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def employer_application_status(request, company_id, application_id):
    error = _membership_error(request, company_id)
    if error:
        return error
    if not isinstance(request.data, dict) or set(request.data) != {"status"}:
        return Response({"status": ["Provide only the new status."]}, status=400)
    new_status = request.data.get("status")
    valid_statuses = {value for value, _label in Application.Status.choices}
    if not isinstance(new_status, str) or new_status not in valid_statuses:
        return Response({"status": ["Select a valid application status."]}, status=400)

    with transaction.atomic():
        # Recheck membership inside the write transaction and serialize changes
        # to this application so concurrent reviewers cannot fork its history.
        membership = EmployerMembership.objects.select_for_update().filter(
            company_id=company_id, user=request.user, is_active=True
        ).first()
        if membership is None:
            return Response({"detail": "You do not have permission to perform this action."}, status=403)
        application = Application.objects.select_for_update().filter(
            pk=application_id, vacancy__company_id=company_id
        ).first()
        if application is None:
            return Response({"detail": "Not found."}, status=404)
        if new_status not in STATUS_TRANSITIONS[application.status]:
            return Response({
                "status": [f"Cannot change an application from {application.status} to {new_status}."]
            }, status=400)
        previous_status = application.status
        application.status = new_status
        application.save(update_fields=["status"])
        event = ApplicationStatusEvent.objects.create(
            application=application,
            previous_status=previous_status,
            new_status=new_status,
            actor=request.user,
        )
        Notification.objects.create(
            recipient=application.candidate,
            event_type=Notification.EventType.APPLICATION_STATUS_CHANGED,
            application=application,
        )
        queue_transactional_email(
            recipient=application.candidate.email,
            event_type=EmailDelivery.EventType.APPLICATION_STATUS_CHANGED,
            event_key=event.pk,
            subject="Application status updated",
            body=f"Your application for {application.vacancy.title} is now {new_status.replace('_', ' ')}.",
        )
    return Response({
        "id": application.pk,
        "status": application.status,
        "status_event": {
            "previous_status": event.previous_status,
            "new_status": event.new_status,
            "actor_id": event.actor_id,
            "created_at": event.created_at,
        },
    })
