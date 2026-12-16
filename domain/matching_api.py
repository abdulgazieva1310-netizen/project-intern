"""Candidate-facing advisory skills matching endpoint."""

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from rest_framework.decorators import api_view, permission_classes, throttle_scope
from rest_framework.response import Response

from domain.cv_assessment import CVExtractionError, assess_cv_against_vacancy, extract_cv_text
from domain.document_storage import ObjectStorageError, open_object
from domain.models import CandidateDocument, CandidateProfile
from domain.permissions import IsCandidate
from domain.skills_matching import match_candidate_to_vacancy
from domain.vacancy_api import _public_visibility_queryset


def _cv_assessment(request, vacancy):
    payload = request.data
    if not isinstance(payload, dict) or set(payload) != {"cv_document_id", "consent"}:
        return Response(
            {"detail": "CV assessment requires cv_document_id and explicit consent."},
            status=400,
        )
    document_id = payload.get("cv_document_id")
    if isinstance(document_id, bool) or not isinstance(document_id, int) or document_id < 1:
        return Response({"cv_document_id": ["A valid document ID is required."]}, status=400)
    if payload.get("consent") is not True:
        return Response({"consent": ["Explicit consent is required for CV analysis."]}, status=400)

    document = CandidateDocument.objects.filter(pk=document_id, user=request.user).first()
    if document is None:
        return Response({"detail": "Not found."}, status=404)
    try:
        source = open_object(document.object_key)
        try:
            content = source.read(settings.CV_MAX_FILE_SIZE + 1)
        finally:
            source.close()
    except (ObjectStorageError, ImproperlyConfigured):
        return Response({"detail": "CV storage is unavailable; vacancy details and applying remain available."}, status=503)
    if len(content) > settings.CV_MAX_FILE_SIZE:
        return Response({"detail": "CV exceeds the supported analysis size."}, status=400)
    try:
        cv_text, cv_notes = extract_cv_text(content, document.content_type)
    except CVExtractionError as error:
        # Keep the API usable when a scan is encrypted, image-only, malformed, or otherwise unsupported.
        cv_text, cv_notes = "", [f"CV text could not be extracted ({error.code}); no qualification conclusions were made."]
    return Response(assess_cv_against_vacancy(cv_text, vacancy, cv_notes=cv_notes))


@api_view(["POST"])
@throttle_scope("matching")
@permission_classes([IsCandidate])
def candidate_vacancy_match(request, vacancy_id):
    vacancy = _public_visibility_queryset().filter(pk=vacancy_id).first()
    if vacancy is None:
        return Response({"detail": "Not found."}, status=404)
    payload = request.data
    if payload != {}:
        if not isinstance(payload, dict):
            return Response({"detail": "Expected a JSON object."}, status=400)
        return _cv_assessment(request, vacancy)
    profile = CandidateProfile.objects.filter(user=request.user).only("skills").first()
    skills = profile.skills if profile is not None else []
    result = match_candidate_to_vacancy(skills, vacancy.required_skills)
    return Response({
        **result,
        "assessment_mode": "profile_skills",
        "notice": "This skills comparison is advisory and is not a hiring prediction.",
    })
