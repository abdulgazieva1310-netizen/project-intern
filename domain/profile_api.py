"""Candidate profile API views and validation."""

from datetime import date
from urllib.parse import urlsplit

from django.db import transaction
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from domain.models import CandidateProfile, EmployerMembership, User
from domain.permissions import IsCandidate

PROFILE_FIELDS = (
    "first_name", "last_name", "headline", "biography", "city", "country",
    "skills", "education", "experience", "links", "visible_to_employers",
    "employer_visible_sections",
)
VISIBLE_SECTIONS = (
    "headline", "biography", "city", "country", "skills", "education",
    "experience", "links",
)
NESTED_FIELDS = {
    "education": {
        "institution": (200, False), "qualification": (200, False),
        "field_of_study": (200, False), "start_date": (10, True), "end_date": (10, True),
    },
    "experience": {
        "organization": (200, False), "title": (200, False),
        "description": (5000, False), "start_date": (10, True), "end_date": (10, True),
    },
    "links": {"label": (120, False), "url": (2048, False)},
}
TEXT_LIMITS = {
    "first_name": 150, "last_name": 150, "headline": 200,
    "biography": 5000, "city": 120, "country": 120,
}


def _validate_date(value, field):
    if value == "":
        return
    if not isinstance(value, str):
        raise serializers.ValidationError({field: "Use an ISO date (YYYY-MM-DD) or blank."})
    try:
        date.fromisoformat(value)
    except ValueError:
        raise serializers.ValidationError({field: "Use an ISO date (YYYY-MM-DD) or blank."})


def validate_profile_payload(data, *, partial):
    if not isinstance(data, dict):
        raise serializers.ValidationError({"detail": "Expected a JSON object."})
    unknown = set(data) - set(PROFILE_FIELDS)
    if unknown:
        raise serializers.ValidationError({key: "Unknown field." for key in sorted(unknown)})
    if not partial:
        missing = set(PROFILE_FIELDS) - set(data)
        if missing:
            raise serializers.ValidationError({key: "This field is required." for key in sorted(missing)})
    errors = {}
    for field, limit in TEXT_LIMITS.items():
        if field not in data:
            continue
        value = data[field]
        if not isinstance(value, str):
            errors[field] = ["Expected a string."]
        elif len(value) > limit:
            errors[field] = [f"Ensure this field has no more than {limit} characters."]
    if "visible_to_employers" in data and not isinstance(data["visible_to_employers"], bool):
        errors["visible_to_employers"] = ["Expected a boolean."]
    if "employer_visible_sections" in data:
        sections = data["employer_visible_sections"]
        if (not isinstance(sections, list)
                or any(not isinstance(item, str) or item not in VISIBLE_SECTIONS for item in sections)
                or len(set(sections)) != len(sections)):
            errors["employer_visible_sections"] = ["Choose unique profile section names from the allowed list."]
    if "skills" in data:
        skills = data["skills"]
        if not isinstance(skills, list) or any(not isinstance(v, str) or not v.strip() or len(v) > 100 for v in skills):
            errors["skills"] = ["Provide a list of non-empty strings up to 100 characters each."]
    for collection, schema in NESTED_FIELDS.items():
        if collection not in data:
            continue
        entries = data[collection]
        if not isinstance(entries, list):
            errors[collection] = ["Provide a list of objects."]
            continue
        item_errors = []
        for index, item in enumerate(entries):
            if not isinstance(item, dict) or set(item) != set(schema):
                item_errors.append({"index": index, "detail": "Each entry must be an object with exactly the documented keys."})
                continue
            problems = {}
            for key, (limit, is_date) in schema.items():
                value = item[key]
                if not isinstance(value, str):
                    problems[key] = "Expected a string."
                elif len(value) > limit:
                    problems[key] = f"Ensure this field has no more than {limit} characters."
                elif is_date:
                    try:
                        _validate_date(value, key)
                    except serializers.ValidationError as exc:
                        problems[key] = str(exc.detail[key])
            if collection == "links" and not problems:
                try:
                    parsed = urlsplit(item["url"])
                    valid_url = parsed.scheme in ("http", "https") and bool(parsed.netloc)
                except ValueError:
                    valid_url = False
                if not valid_url:
                    problems["url"] = "Enter an absolute HTTP(S) URL."
            item_errors.append(problems or None)
        if any(item_errors):
            errors[collection] = item_errors
    if errors:
        raise serializers.ValidationError(errors)
    return data


def profile_payload(profile, *, employer=False):
    fields = VISIBLE_SECTIONS if employer else PROFILE_FIELDS
    payload = {name: getattr(profile, name) for name in fields}
    if employer:
        payload = {
            name: getattr(profile, name)
            for name in profile.employer_visible_sections
            if name in VISIBLE_SECTIONS
        }
    return payload


@api_view(["GET", "PATCH"])
@permission_classes([IsCandidate])
def candidate_profile(request):
    if not request.user.email_verified:
        return Response({"detail": "Email verification required."}, status=403)
    profile, _ = CandidateProfile.objects.get_or_create(user=request.user)
    if request.method == "GET":
        return Response(profile_payload(profile))
    try:
        values = validate_profile_payload(request.data, partial=True)
    except serializers.ValidationError as error:
        return Response(error.detail, status=status.HTTP_400_BAD_REQUEST)
    with transaction.atomic():
        for key, value in values.items():
            setattr(profile, key, value)
        profile.full_clean()
        profile.save()
    return Response(profile_payload(profile))


@api_view(["GET"])
@permission_classes([AllowAny])
def employer_candidate_profile(request, company_id, user_id):
    if not request.user.is_authenticated:
        return Response({"detail": "Authentication credentials were not provided."}, status=401)
    if request.user.role != User.Role.EMPLOYER:
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    if not EmployerMembership.objects.filter(user=request.user, company_id=company_id, is_active=True).exists():
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    profile = CandidateProfile.objects.filter(user_id=user_id, visible_to_employers=True).first()
    if profile is None:
        return Response({"detail": "Not found."}, status=404)
    return Response(profile_payload(profile, employer=True))
