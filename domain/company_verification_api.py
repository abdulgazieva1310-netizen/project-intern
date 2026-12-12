"""Employer evidence submission and administrator company review API."""

from django.core.exceptions import ValidationError
from django.core.validators import DomainNameValidator, EmailValidator
from django.db import transaction
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from domain.models import (
    Company,
    EmployerMembership,
    EmployerVerificationDecision,
    EmployerVerificationSubmission,
    User,
)


MAX_REJECTION_REASON_LENGTH = 2000


def _employer_membership_error(request, company):
    if request.user.role != User.Role.EMPLOYER:
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    membership = EmployerMembership.objects.filter(
        user=request.user, company=company, is_active=True
    ).first()
    if membership is None or membership.role not in (
        EmployerMembership.PermissionRole.OWNER,
        EmployerMembership.PermissionRole.ADMIN,
    ):
        return Response({"detail": "You do not have permission to submit verification evidence."}, status=403)
    return membership


def _normalize_evidence(data):
    if not isinstance(data, dict):
        return None, {"detail": ["Expected a JSON object."]}
    unknown = set(data) - {"email", "domain"}
    errors = {key: ["Unknown field."] for key in sorted(unknown)}
    email = data.get("email", "")
    domain = data.get("domain", "")
    if (bool(email) + bool(domain)) != 1:
        errors.setdefault("email", ["Provide exactly one company email address or company domain."])
        errors.setdefault("domain", ["Provide exactly one company email address or company domain."])
    normalized_email = ""
    normalized_domain = ""
    if email:
        if not isinstance(email, str):
            errors["email"] = ["Enter a valid company email address."]
        else:
            normalized_email = email.strip().casefold()
            try:
                EmailValidator()(normalized_email)
            except ValidationError:
                errors["email"] = ["Enter a valid company email address."]
            if len(normalized_email) > 254:
                errors["email"] = ["Ensure this field has no more than 254 characters."]
    if domain:
        if not isinstance(domain, str):
            errors["domain"] = ["Enter a valid company domain."]
        else:
            normalized_domain = domain.strip().rstrip(".").casefold()
            try:
                DomainNameValidator()(normalized_domain)
            except ValidationError:
                errors["domain"] = ["Enter a valid company domain."]
            if len(normalized_domain) > 253:
                errors["domain"] = ["Ensure this field has no more than 253 characters."]
    if errors:
        return None, errors
    return {"email": normalized_email, "domain": normalized_domain}, None


def _latest_submission(company):
    return company.verification_submissions.order_by("-submitted_at", "-pk").first()


def _submission_payload(submission):
    return {
        "id": submission.pk,
        "company_id": submission.company_id,
        "company_name": submission.company.name,
        "email": submission.email,
        "domain": submission.domain,
        "submitted_by": submission.submitted_by.email,
        "submitted_at": submission.submitted_at,
    }


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def employer_verification_submission(request, company_id):
    company = Company.objects.filter(pk=company_id).first()
    if company is None:
        return Response({"detail": "Not found."}, status=404)
    membership = _employer_membership_error(request, company)
    if isinstance(membership, Response):
        return membership
    evidence, errors = _normalize_evidence(request.data)
    if errors:
        return Response(errors, status=400)

    with transaction.atomic():
        company = Company.objects.select_for_update().get(pk=company.pk)
        current_submission = _latest_submission(company)
        if (
            company.verification_status == Company.VerificationStatus.PENDING
            and company.approval_status == Company.ApprovalStatus.PENDING
            and current_submission is not None
            and not EmployerVerificationDecision.objects.filter(
                submission=current_submission
            ).exists()
        ):
            return Response({"detail": "A verification request is already pending."}, status=409)
        if (
            company.verification_status not in (
                Company.VerificationStatus.UNVERIFIED,
                Company.VerificationStatus.REJECTED,
            )
            or company.approval_status not in (
                Company.ApprovalStatus.PENDING,
                Company.ApprovalStatus.REJECTED,
            )
        ):
            return Response({"detail": "This company cannot submit a verification request in its current state."}, status=409)
        submission = EmployerVerificationSubmission.objects.create(
            company=company,
            submitted_by=request.user,
            **evidence,
        )
        company.verification_status = Company.VerificationStatus.PENDING
        company.approval_status = Company.ApprovalStatus.PENDING
        company.save(update_fields=("verification_status", "approval_status", "updated_at"))
    return Response(_submission_payload(submission), status=201)


def _is_administrator(request):
    return request.user.role == User.Role.ADMINISTRATOR


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def admin_verification_queue(request):
    if not _is_administrator(request):
        return Response({"detail": "Administrator access is required."}, status=403)
    companies = Company.objects.filter(
        verification_status=Company.VerificationStatus.PENDING,
        approval_status=Company.ApprovalStatus.PENDING,
    ).order_by("created_at", "pk")
    rows = []
    for company in companies:
        submission = _latest_submission(company)
        if submission is not None:
            rows.append(_submission_payload(submission))
    return Response(rows)


def _decide_verification(request, company_id, action):
    if not _is_administrator(request):
        return Response({"detail": "Administrator access is required."}, status=403)
    if not isinstance(request.data, dict):
        return Response({"detail": ["Expected a JSON object."]}, status=400)

    if action == EmployerVerificationDecision.Action.REJECTED:
        unknown = set(request.data) - {"reason"}
        reason = request.data.get("reason")
        errors = {key: ["Unknown field."] for key in sorted(unknown)}
        if not isinstance(reason, str) or not reason.strip():
            errors["reason"] = ["A rejection reason is required."]
        elif len(reason.strip()) > MAX_REJECTION_REASON_LENGTH:
            errors["reason"] = [f"Ensure this field has no more than {MAX_REJECTION_REASON_LENGTH} characters."]
        if errors:
            return Response(errors, status=400)
        reason = reason.strip()
    else:
        if request.data:
            return Response({"detail": "Approval does not accept decision fields."}, status=400)
        reason = ""

    with transaction.atomic():
        company = Company.objects.select_for_update().filter(pk=company_id).first()
        if company is None:
            return Response({"detail": "Not found."}, status=404)
        if (
            company.verification_status != Company.VerificationStatus.PENDING
            or company.approval_status != Company.ApprovalStatus.PENDING
        ):
            return Response({"detail": "Only pending company verification requests can be decided."}, status=409)
        submission = _latest_submission(company)
        if submission is None or EmployerVerificationDecision.objects.filter(submission=submission).exists():
            return Response({"detail": "The pending verification request is invalid."}, status=409)
        decision = EmployerVerificationDecision.objects.create(
            company=company,
            submission=submission,
            action=action,
            actor=request.user,
            reason=reason,
        )
        if action == EmployerVerificationDecision.Action.APPROVED:
            company.verification_status = Company.VerificationStatus.VERIFIED
            company.approval_status = Company.ApprovalStatus.APPROVED
        else:
            company.verification_status = Company.VerificationStatus.REJECTED
            company.approval_status = Company.ApprovalStatus.REJECTED
        company.save(update_fields=("verification_status", "approval_status", "updated_at"))
    return Response({
        "company_id": company.pk,
        "verification_status": company.verification_status,
        "approval_status": company.approval_status,
        "action": action,
        "reason": reason,
        "decided_at": decision.decided_at,
    })


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def admin_approve_employer(request, company_id):
    return _decide_verification(request, company_id, EmployerVerificationDecision.Action.APPROVED)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def admin_reject_employer(request, company_id):
    return _decide_verification(request, company_id, EmployerVerificationDecision.Action.REJECTED)
