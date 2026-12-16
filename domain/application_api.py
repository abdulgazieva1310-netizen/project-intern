"""Candidate application submission and the minimal candidate application list."""

from urllib.parse import urlsplit

from config.emailing import queue_transactional_email
from django.db import IntegrityError, transaction
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from domain.models import (
    Application,
    ApplicationStatusEvent,
    CandidateDocument,
    EmailDelivery,
    Notification,
)
from domain.permissions import IsCandidate
from domain.vacancy_api import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    _page_integer,
    _public_list_payload,
    _public_visibility_queryset,
)


ALLOWED_FIELDS = {
    "vacancy_id", "cv_document_id", "portfolio_links", "supporting_document_ids",
}
MAX_LINKS = 10
MAX_SUPPORTING_DOCUMENTS = 10


def _application_payload(application):
    return {
        "id": application.pk,
        "status": application.status,
        "submitted_at": application.submitted_at,
        "vacancy": _public_list_payload(application.vacancy),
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


def _application_detail_payload(application):
    payload = _application_payload(application)
    payload["status_history"] = [
        {
            "previous_status": event.previous_status,
            "new_status": event.new_status,
            "actor_id": event.actor_id,
            "created_at": event.created_at,
        }
        for event in application.status_events.order_by("created_at", "pk")
    ]
    return payload


def _positive_id(value):
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value > 0 else None
    if isinstance(value, str) and value.isdigit() and len(value) <= 18:
        number = int(value)
        return number if number > 0 else None
    return None


def _validate_application_payload(data):
    if not isinstance(data, dict):
        return None, {"detail": ["Expected a JSON object."]}
    errors = {key: ["Unknown field."] for key in sorted(set(data) - ALLOWED_FIELDS)}
    parsed = {}
    for field in ("vacancy_id", "cv_document_id"):
        value = _positive_id(data.get(field))
        if value is None:
            errors[field] = ["Enter a valid id."]
        else:
            parsed[field] = value

    links = data.get("portfolio_links", [])
    if not isinstance(links, list) or len(links) > MAX_LINKS:
        errors["portfolio_links"] = [f"Provide a list of at most {MAX_LINKS} links."]
    else:
        normalized_links = []
        for index, value in enumerate(links):
            try:
                parsed_url = urlsplit(value) if isinstance(value, str) else None
                valid = bool(
                    parsed_url
                    and len(value) <= 2048
                    and parsed_url.scheme in ("http", "https")
                    and parsed_url.netloc
                )
            except ValueError:
                valid = False
            if not valid:
                errors.setdefault("portfolio_links", []).append(
                    f"Entry {index + 1} must be an absolute HTTP(S) URL no longer than 2048 characters."
                )
            else:
                normalized_links.append(value.strip())
        if "portfolio_links" not in errors:
            if len(set(normalized_links)) != len(normalized_links):
                errors["portfolio_links"] = ["Links must be unique."]
            else:
                parsed["portfolio_links"] = normalized_links

    document_ids = data.get("supporting_document_ids", [])
    if not isinstance(document_ids, list) or len(document_ids) > MAX_SUPPORTING_DOCUMENTS:
        errors["supporting_document_ids"] = [
            f"Provide a list of at most {MAX_SUPPORTING_DOCUMENTS} document ids."
        ]
    else:
        normalized_ids = [_positive_id(value) for value in document_ids]
        if any(value is None for value in normalized_ids):
            errors["supporting_document_ids"] = ["Every document id must be a positive integer."]
        elif len(set(normalized_ids)) != len(normalized_ids):
            errors["supporting_document_ids"] = ["Document ids must be unique."]
        else:
            parsed["supporting_document_ids"] = normalized_ids

    return (parsed, None) if not errors else (None, errors)


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated, IsCandidate])
def candidate_applications(request):
    if request.method == "GET":
        page, page_error = _page_integer(request.query_params, "page", 1)
        page_size, size_error = _page_integer(
            request.query_params, "page_size", DEFAULT_PAGE_SIZE, maximum=MAX_PAGE_SIZE
        )
        errors = {}
        if page_error:
            errors["page"] = page_error
        if size_error:
            errors["page_size"] = size_error
        if errors:
            return Response(errors, status=status.HTTP_400_BAD_REQUEST)
        applications = Application.objects.filter(candidate=request.user).select_related(
            "vacancy__company", "cv_document"
        ).prefetch_related("supporting_documents")
        applications = applications.order_by("-submitted_at", "-pk")
        count = applications.count()
        start = (page - 1) * page_size
        rows = list(applications[start:start + page_size]) if start < count else []
        return Response({
            "count": count,
            "page": page,
            "page_size": page_size,
            "next": page + 1 if start + page_size < count else None,
            "previous": page - 1 if page > 1 else None,
            "results": [_application_payload(application) for application in rows],
        })

    payload, errors = _validate_application_payload(request.data)
    if errors:
        return Response(errors, status=status.HTTP_400_BAD_REQUEST)
    vacancy = _public_visibility_queryset().filter(pk=payload["vacancy_id"]).first()
    if vacancy is None or vacancy.source_id is not None or vacancy.is_demo:
        message = (
            "Demo vacancies are for CV ranking and AI assessment only and do not accept applications."
            if vacancy is not None and vacancy.is_demo
            else "This vacancy is not currently accepting applications."
        )
        return Response({"vacancy_id": [message]}, status=400)
    cv_document = CandidateDocument.objects.filter(
        pk=payload["cv_document_id"], user=request.user
    ).first()
    if cv_document is None:
        return Response({"cv_document_id": ["Choose one of your uploaded CVs."]}, status=400)
    supporting_documents = list(CandidateDocument.objects.filter(
        pk__in=payload["supporting_document_ids"], user=request.user
    ))
    if len(supporting_documents) != len(payload["supporting_document_ids"]):
        return Response({"supporting_document_ids": ["Choose only your uploaded documents."]}, status=400)
    if Application.objects.filter(candidate=request.user, vacancy=vacancy).exists():
        return Response({"detail": "You have already applied to this vacancy."}, status=409)

    try:
        with transaction.atomic():
            application = Application.objects.create(
                candidate=request.user,
                vacancy=vacancy,
                cv_document=cv_document,
                portfolio_links=payload["portfolio_links"],
            )
            application.supporting_documents.set(supporting_documents)
            initial_event = ApplicationStatusEvent.objects.create(
                application=application,
                previous_status="",
                new_status=Application.Status.APPLIED,
                actor=request.user,
            )
            Notification.objects.create(
                recipient=request.user,
                event_type=Notification.EventType.APPLICATION_SUBMITTED,
                application=application,
            )
            queue_transactional_email(
                recipient=request.user.email,
                event_type=EmailDelivery.EventType.APPLICATION_SUBMITTED,
                event_key=initial_event.pk,
                subject="Application submitted",
                body=f"Your application for {vacancy.title} has been submitted.",
            )
    except IntegrityError:
        return Response({"detail": "You have already applied to this vacancy."}, status=409)
    application = Application.objects.select_related(
        "vacancy__company", "cv_document"
    ).prefetch_related("supporting_documents").get(pk=application.pk)
    return Response(_application_payload(application), status=status.HTTP_201_CREATED)


@api_view(["GET"])
@permission_classes([IsAuthenticated, IsCandidate])
def candidate_application_detail(request, application_id):
    application = Application.objects.filter(
        candidate=request.user, pk=application_id
    ).select_related("vacancy__company", "cv_document").prefetch_related(
        "supporting_documents"
    ).first()
    if application is None:
        return Response({"detail": "Not found."}, status=404)
    return Response(_application_detail_payload(application))
