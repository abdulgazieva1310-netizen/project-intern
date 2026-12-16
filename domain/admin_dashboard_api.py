"""Read-only, privacy-limited administrator dashboard data."""

from django.db.models import Count, Q
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from domain.demo_dataset import DEMO_DOMAIN
from domain.models import Application, Company, EmployerMembership, User, Vacancy
from domain.vacancy_api import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, _page_integer


def _admin_error(request):
    if not request.user.is_authenticated:
        return Response({"detail": "Authentication credentials were not provided."}, status=401)
    if request.user.role != User.Role.ADMINISTRATOR:
        return Response({"detail": "Administrator access is required."}, status=403)
    return None


def _pagination(request):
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
        return None, None, Response(errors, status=400)
    return page, page_size, None


def _page_response(rows, page, page_size, serialize):
    count = rows.count()
    start = (page - 1) * page_size
    results = list(rows[start:start + page_size]) if start < count else []
    return Response({
        "count": count,
        "page": page,
        "page_size": page_size,
        "next": page + 1 if start + page_size < count else None,
        "previous": page - 1 if page > 1 else None,
        "results": [serialize(row) for row in results],
    })


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def admin_dashboard_summary(request):
    error = _admin_error(request)
    if error:
        return error
    real_users = User.objects.exclude(email__iendswith=f"@{DEMO_DOMAIN}")
    real_companies = Company.objects.exclude(website__iendswith=DEMO_DOMAIN)
    real_vacancies = Vacancy.objects.filter(is_demo=False)
    real_applications = Application.objects.filter(vacancy__is_demo=False)
    return Response({
        "users": real_users.count(),
        "employers": real_companies.count(),
        "vacancies": {
            value: real_vacancies.filter(status=value).count()
            for value, _label in Vacancy.Status.choices
        },
        "applications": {
            value: real_applications.filter(status=value).count()
            for value, _label in Application.Status.choices
        },
    })


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def admin_dashboard_users(request):
    error = _admin_error(request)
    if error:
        return error
    page, page_size, pagination_error = _pagination(request)
    if pagination_error:
        return pagination_error
    rows = User.objects.exclude(email__iendswith=f"@{DEMO_DOMAIN}").only(
        "id", "email", "role", "is_active", "email_verified", "date_joined"
    ).order_by("date_joined", "pk")
    return _page_response(rows, page, page_size, lambda user: {
        "id": user.pk,
        "email": user.email,
        "role": user.role,
        "is_active": user.is_active,
        "email_verified": user.email_verified,
        "date_joined": user.date_joined,
    })


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def admin_dashboard_employers(request):
    error = _admin_error(request)
    if error:
        return error
    page, page_size, pagination_error = _pagination(request)
    if pagination_error:
        return pagination_error
    rows = Company.objects.exclude(website__iendswith=DEMO_DOMAIN).only(
        "id", "name", "verification_status", "approval_status", "created_at"
    ).annotate(
        active_member_count=Count("memberships", filter=Q(memberships__is_active=True), distinct=True)
    ).order_by("created_at", "pk")
    return _page_response(rows, page, page_size, lambda company: {
        "id": company.pk,
        "name": company.name,
        "verification_status": company.verification_status,
        "approval_status": company.approval_status,
        "active_member_count": company.active_member_count,
        "created_at": company.created_at,
    })


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def admin_dashboard_vacancies(request):
    error = _admin_error(request)
    if error:
        return error
    page, page_size, pagination_error = _pagination(request)
    if pagination_error:
        return pagination_error
    rows = Vacancy.objects.filter(is_demo=False).select_related("company").only(
        "id", "title", "company_id", "company__name", "status", "created_at", "updated_at"
    ).order_by("-created_at", "-pk")
    return _page_response(rows, page, page_size, lambda vacancy: {
        "id": vacancy.pk,
        "title": vacancy.title,
        "company": {"id": vacancy.company_id, "name": vacancy.company.name},
        "status": vacancy.status,
        "created_at": vacancy.created_at,
        "updated_at": vacancy.updated_at,
    })
