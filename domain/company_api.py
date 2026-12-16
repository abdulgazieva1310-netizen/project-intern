"""Company profile and company-scoped employer membership endpoints."""

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import URLValidator
from django.db import transaction
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from domain.demo_dataset import DEMO_DOMAIN
from domain.models import Company, EmployerMembership, User


COMPANY_FIELDS = (
    "name", "description", "website", "size", "headquarters_city",
    "headquarters_country", "locations",
)
PUBLIC_FIELDS = (
    "id", "name", "description", "website", "size", "headquarters_city",
    "headquarters_country", "locations",
)
TEXT_LIMITS = {
    "name": 200, "description": 5000, "headquarters_city": 120,
    "headquarters_country": 120,
}
MEMBERSHIP_ROLES = {
    EmployerMembership.PermissionRole.OWNER,
    EmployerMembership.PermissionRole.ADMIN,
    EmployerMembership.PermissionRole.RECRUITER,
}


def _company_payload(company, *, member_role=None):
    payload = {field: getattr(company, field) for field in PUBLIC_FIELDS}
    if member_role is not None:
        payload["membership_role"] = member_role
        payload["can_manage"] = member_role in (
            EmployerMembership.PermissionRole.OWNER,
            EmployerMembership.PermissionRole.ADMIN,
        )
        payload["verification_status"] = company.verification_status
        payload["approval_status"] = company.approval_status
    return payload


def _membership_payload(membership):
    return {
        "id": membership.pk,
        "email": membership.user.email,
        "role": membership.role,
        "is_active": membership.is_active,
        "created_at": membership.created_at,
    }


def _validate_company(data, *, partial=False):
    if not isinstance(data, dict):
        raise serializers.ValidationError({"detail": "Expected a JSON object."})
    unknown = set(data) - set(COMPANY_FIELDS)
    if unknown:
        raise serializers.ValidationError({key: "Unknown field." for key in sorted(unknown)})
    errors = {}
    if not partial and "name" not in data:
        errors["name"] = ["This field is required."]
    for field, limit in TEXT_LIMITS.items():
        if field not in data:
            continue
        value = data[field]
        if not isinstance(value, str):
            errors[field] = ["Expected a string."]
        elif (field == "name" and not value.strip()) or len(value) > limit:
            errors[field] = ["This field is required." if not value.strip() else f"Ensure this field has no more than {limit} characters."]
    if "website" in data:
        value = data["website"]
        if not isinstance(value, str):
            errors["website"] = ["Expected a URL string."]
        elif len(value) > Company._meta.get_field("website").max_length:
            errors["website"] = [
                f"Ensure this field has no more than {Company._meta.get_field('website').max_length} characters."
            ]
        elif value:
            try:
                URLValidator(schemes=("http", "https"))(value)
            except ValidationError:
                errors["website"] = ["Enter a valid absolute HTTP(S) URL."]
    if "size" in data:
        valid_sizes = {choice for choice, _label in Company.Size.choices}
        if not isinstance(data["size"], str) or (data["size"] not in valid_sizes and data["size"] != ""):
            errors["size"] = ["Select a valid company size."]
    if "locations" in data:
        locations = data["locations"]
        location_errors = []
        if not isinstance(locations, list):
            errors["locations"] = ["Provide a list of city and country objects."]
        else:
            for index, item in enumerate(locations):
                current = {}
                if not isinstance(item, dict) or set(item) != {"city", "country"}:
                    current["detail"] = "Each location must contain only city and country."
                else:
                    for field in ("city", "country"):
                        value = item[field]
                        if not isinstance(value, str):
                            current[field] = "Expected a string."
                        elif not value.strip():
                            current[field] = "This field is required."
                        elif len(value) > 120:
                            current[field] = "Ensure this field has no more than 120 characters."
                location_errors.append(current or None)
            if any(location_errors):
                errors["locations"] = location_errors
    if errors:
        raise serializers.ValidationError(errors)
    return data


def _membership(company, user):
    return EmployerMembership.objects.filter(
        company=company, user=user, is_active=True
    ).first()


def _management_error(request, company, *, write=False):
    if not request.user.is_authenticated:
        return Response({"detail": "Authentication credentials were not provided."}, status=401)
    if request.user.role != User.Role.EMPLOYER:
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    membership = _membership(company, request.user)
    if membership is None:
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    if write and membership.role not in (
        EmployerMembership.PermissionRole.OWNER,
        EmployerMembership.PermissionRole.ADMIN,
    ):
        return Response({"detail": "You do not have permission to manage this company."}, status=403)
    return membership


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def employer_companies(request):
    if request.user.role != User.Role.EMPLOYER:
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    if request.method == "GET":
        rows = EmployerMembership.objects.filter(
            user=request.user, is_active=True
        ).select_related("company").order_by("company__name", "company_id")
        return Response([_company_payload(row.company, member_role=row.role) for row in rows])

    try:
        values = _validate_company(request.data)
    except serializers.ValidationError as error:
        return Response(error.detail, status=status.HTTP_400_BAD_REQUEST)
    with transaction.atomic():
        company = Company.objects.create(**values)
        EmployerMembership.objects.create(
            user=request.user,
            company=company,
            role=EmployerMembership.PermissionRole.OWNER,
            is_active=True,
        )
    return Response(_company_payload(company, member_role=EmployerMembership.PermissionRole.OWNER), status=201)


@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
def employer_company(request, company_id):
    company = Company.objects.filter(pk=company_id).first()
    if company is None:
        return Response({"detail": "Not found."}, status=404)
    membership = _management_error(request, company, write=request.method == "PATCH")
    if isinstance(membership, Response):
        return membership
    if request.method == "GET":
        return Response(_company_payload(company, member_role=membership.role))
    try:
        values = _validate_company(request.data, partial=True)
    except serializers.ValidationError as error:
        return Response(error.detail, status=status.HTTP_400_BAD_REQUEST)
    for key, value in values.items():
        setattr(company, key, value)
    try:
        company.full_clean()
    except ValidationError as error:
        return Response(error.message_dict, status=status.HTTP_400_BAD_REQUEST)
    company.save()
    return Response(_company_payload(company, member_role=membership.role))


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def employer_company_memberships(request, company_id):
    company = Company.objects.filter(pk=company_id).first()
    if company is None:
        return Response({"detail": "Not found."}, status=404)
    membership = _management_error(request, company, write=True)
    if isinstance(membership, Response):
        return membership
    if request.method == "GET":
        rows = EmployerMembership.objects.filter(company=company).select_related("user").order_by("pk")
        return Response([_membership_payload(row) for row in rows])

    email = request.data.get("email")
    role = request.data.get("role")
    errors = {}
    user = None
    if not isinstance(email, str) or not email.strip():
        errors["email"] = ["This field is required."]
    elif not User.objects.filter(email__iexact=email.strip(), role=User.Role.EMPLOYER).exists():
        errors["email"] = ["Choose an existing employer account."]
    else:
        user = User.objects.get(email__iexact=email.strip(), role=User.Role.EMPLOYER)
    if not isinstance(role, str) or role not in MEMBERSHIP_ROLES:
        errors["role"] = ["Select OWNER, ADMIN, or RECRUITER."]
    elif role in (EmployerMembership.PermissionRole.OWNER, EmployerMembership.PermissionRole.ADMIN) and membership.role != EmployerMembership.PermissionRole.OWNER:
        errors["role"] = ["Only an OWNER can grant OWNER or ADMIN roles."]
    elif user is not None and membership.role != EmployerMembership.PermissionRole.OWNER:
        existing = EmployerMembership.objects.filter(user=user, company=company).first()
        if existing is not None and existing.role in (
            EmployerMembership.PermissionRole.OWNER,
            EmployerMembership.PermissionRole.ADMIN,
        ):
            errors["role"] = ["Only an OWNER can revoke OWNER or ADMIN roles."]
    if errors:
        return Response(errors, status=status.HTTP_400_BAD_REQUEST)
    with transaction.atomic():
        Company.objects.select_for_update().get(pk=company.pk)
        current_actor = _membership(company, request.user)
        if current_actor is None:
            return Response({"detail": "You do not have permission to manage this company."}, status=403)
        existing = EmployerMembership.objects.select_for_update().filter(
            user=user, company=company
        ).first()
        if current_actor.role != EmployerMembership.PermissionRole.OWNER:
            if role in (EmployerMembership.PermissionRole.OWNER, EmployerMembership.PermissionRole.ADMIN):
                return Response({"role": ["Only an OWNER can grant OWNER or ADMIN roles."]}, status=400)
            if existing is not None and existing.role in (
                EmployerMembership.PermissionRole.OWNER,
                EmployerMembership.PermissionRole.ADMIN,
            ):
                return Response({"role": ["Only an OWNER can revoke OWNER or ADMIN roles."]}, status=400)
        if (
            existing is not None
            and existing.is_active
            and existing.role == EmployerMembership.PermissionRole.OWNER
            and role != EmployerMembership.PermissionRole.OWNER
            and EmployerMembership.objects.filter(
                company=company,
                role=EmployerMembership.PermissionRole.OWNER,
                is_active=True,
            ).count() <= 1
        ):
            return Response({"detail": "A company must keep at least one active OWNER."}, status=409)
        row, created = EmployerMembership.objects.get_or_create(
            user=user, company=company,
            defaults={"role": role, "is_active": True},
        )
        if not created:
            row.role = role
            row.is_active = True
            row.save(update_fields=("role", "is_active"))
    return Response(_membership_payload(row), status=201 if created else 200)


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def employer_company_membership(request, company_id, membership_id):
    company = Company.objects.filter(pk=company_id).first()
    if company is None:
        return Response({"detail": "Not found."}, status=404)
    actor = _management_error(request, company, write=True)
    if isinstance(actor, Response):
        return actor
    try:
        with transaction.atomic():
            Company.objects.select_for_update().get(pk=company.pk)
            target = EmployerMembership.objects.select_for_update().filter(
                pk=membership_id, company=company
            ).first()
            if target is None:
                return Response({"detail": "Not found."}, status=404)
            if target.role in (EmployerMembership.PermissionRole.OWNER, EmployerMembership.PermissionRole.ADMIN) and actor.role != EmployerMembership.PermissionRole.OWNER:
                return Response({"detail": "Only an OWNER can revoke OWNER or ADMIN roles."}, status=403)
            if target.is_active and target.role == EmployerMembership.PermissionRole.OWNER:
                owners = EmployerMembership.objects.filter(
                    company=company, role=EmployerMembership.PermissionRole.OWNER,
                    is_active=True,
                ).count()
                if owners <= 1:
                    return Response({"detail": "A company must keep at least one active OWNER."}, status=409)
            target.is_active = False
            target.save(update_fields=("is_active",))
    except Company.DoesNotExist:
        return Response({"detail": "Not found."}, status=404)
    return Response(status=204)


@api_view(["GET"])
@permission_classes([AllowAny])
def public_companies(request):
    rows = Company.objects.filter(
        approval_status=Company.ApprovalStatus.APPROVED
    )
    if not settings.DEMO_VACANCIES_ENABLED:
        rows = rows.exclude(website__iendswith=DEMO_DOMAIN)
    rows = rows.order_by("name", "pk")
    return Response([_public_company_payload(company) for company in rows])


@api_view(["GET"])
@permission_classes([AllowAny])
def public_company(request, company_id):
    rows = Company.objects.filter(
        pk=company_id, approval_status=Company.ApprovalStatus.APPROVED
    )
    if not settings.DEMO_VACANCIES_ENABLED:
        rows = rows.exclude(website__iendswith=DEMO_DOMAIN)
    company = rows.first()
    if company is None:
        return Response({"detail": "Not found."}, status=404)
    return Response(_public_company_payload(company))


def _public_company_payload(company):
    return {field: getattr(company, field) for field in PUBLIC_FIELDS}
