"""Candidate-owned vacancy favorites."""

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from domain.models import CandidateFavorite
from domain.permissions import IsCandidate
from domain.vacancy_api import _public_list_payload, _public_visibility_queryset


def _favorite_payload(favorite):
    return {
        "created_at": favorite.created_at,
        "vacancy": _public_list_payload(favorite.vacancy),
    }


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated, IsCandidate])
def candidate_favorites(request):
    if request.method == "GET":
        favorites = CandidateFavorite.objects.filter(
            user=request.user,
            vacancy__in=_public_visibility_queryset(),
        ).select_related("vacancy__company", "vacancy__source")
        rows = [_favorite_payload(favorite) for favorite in favorites]
        return Response({"count": len(rows), "results": rows})

    data = request.data
    if not isinstance(data, dict):
        return Response({"detail": "Expected a JSON object."}, status=400)
    unknown = set(data) - {"vacancy_id"}
    if unknown:
        return Response({key: ["Unknown field."] for key in sorted(unknown)}, status=400)
    vacancy_id = data.get("vacancy_id")
    if isinstance(vacancy_id, bool) or not str(vacancy_id or "").isdigit():
        return Response({"vacancy_id": ["Enter a valid vacancy id."]}, status=400)

    vacancy = _public_visibility_queryset().filter(pk=int(vacancy_id)).first()
    if vacancy is None:
        return Response({"detail": "Not found."}, status=404)
    favorite, created = CandidateFavorite.objects.get_or_create(
        user=request.user, vacancy=vacancy
    )
    return Response(
        _favorite_payload(favorite),
        status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
    )


@api_view(["DELETE"])
@permission_classes([IsAuthenticated, IsCandidate])
def candidate_favorite(request, vacancy_id):
    deleted, _details = CandidateFavorite.objects.filter(
        user=request.user, vacancy_id=vacancy_id
    ).delete()
    if not deleted:
        return Response({"detail": "Not found."}, status=404)
    return Response(status=status.HTTP_204_NO_CONTENT)
