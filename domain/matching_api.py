"""Candidate-facing advisory skills matching endpoint."""

from rest_framework.decorators import api_view, permission_classes, throttle_scope
from rest_framework.response import Response

from domain.models import CandidateProfile
from domain.permissions import IsCandidate
from domain.skills_matching import match_candidate_to_vacancy
from domain.vacancy_api import _public_visibility_queryset


@api_view(["POST"])
@throttle_scope("matching")
@permission_classes([IsCandidate])
def candidate_vacancy_match(request, vacancy_id):
    vacancy = _public_visibility_queryset().filter(pk=vacancy_id).first()
    if vacancy is None:
        return Response({"detail": "Not found."}, status=404)
    profile = CandidateProfile.objects.filter(user=request.user).only("skills").first()
    skills = profile.skills if profile is not None else []
    result = match_candidate_to_vacancy(skills, vacancy.required_skills)
    return Response({
        **result,
        "notice": "This skills comparison is advisory and is not a hiring prediction.",
    })
