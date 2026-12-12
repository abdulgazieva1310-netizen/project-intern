"""Reusable role, membership, and ownership permissions for API views."""

from rest_framework.permissions import BasePermission

from domain.models import CandidateProfile, Company, EmployerMembership, User


class RolePermission(BasePermission):
    """Base class for permissions tied to the user's primary role."""

    role = None

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == self.role
        )


class IsCandidate(RolePermission):
    role = User.Role.CANDIDATE


class IsEmployer(RolePermission):
    role = User.Role.EMPLOYER


class IsAdministrator(RolePermission):
    role = User.Role.ADMINISTRATOR


class IsCompanyMember(IsEmployer):
    """Allow an employer only when they actively belong to the target company.

    The target may be a Company object passed to object permission checking,
    ``company_id``/``company_pk`` in view kwargs, or ``company_id`` on the
    request data. Views should prefer object checks or URL kwargs.
    """

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        company_id = self._company_id(request, view)
        if company_id is None:
            return False
        return EmployerMembership.objects.filter(
            user=request.user, company_id=company_id, is_active=True
        ).exists()

    def has_object_permission(self, request, view, obj):
        if not super().has_permission(request, view):
            return False
        company = obj if isinstance(obj, Company) else getattr(obj, "company", None)
        if company is None:
            return False
        return EmployerMembership.objects.filter(
            user=request.user, company=company, is_active=True
        ).exists()

    @staticmethod
    def _company_id(request, view):
        kwargs = getattr(getattr(view, "kwargs", {}), "get", lambda *_: None)
        return (
            kwargs("company_id")
            or kwargs("company_pk")
            or request.query_params.get("company_id")
            or request.data.get("company_id")
        )


class IsCandidateOwner(IsCandidate):
    """Allow a candidate to access only their own profile object."""

    def has_object_permission(self, request, view, obj):
        if not super().has_permission(request, view):
            return False
        owner = obj.user if isinstance(obj, CandidateProfile) else getattr(obj, "user", None)
        return owner is not None and owner.pk == request.user.pk


class IsPrivateRecordOwner(BasePermission):
    """Generic ownership check; administrator role alone grants no access."""

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated)

    def has_object_permission(self, request, view, obj):
        owner = getattr(obj, "user", None) or getattr(obj, "candidate", None)
        company = obj if isinstance(obj, Company) else getattr(obj, "company", None)
        if owner is not None and owner.pk == request.user.pk:
            return True
        if company is not None and request.user.role == User.Role.EMPLOYER:
            return EmployerMembership.objects.filter(
                user=request.user, company=company, is_active=True
            ).exists()
        return False
