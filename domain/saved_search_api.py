"""Private candidate saved searches built from public vacancy filters."""

from urllib.parse import urlencode

from django.db import IntegrityError
from django.http import QueryDict
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from domain.models import CandidateSavedSearch
from domain.permissions import IsCandidate
from domain.vacancy_api import _public_vacancy_filters


CRITERIA_FIELDS = {
    "q", "country", "city", "work_format", "opportunity_type",
    "experience_required", "salary_min", "salary_max", "salary_currency",
    "skills", "deadline_from", "deadline_to", "employment_type",
    "english_requirement",
}


def _validate_criteria(value):
    if not isinstance(value, dict):
        return None, {"criteria": ["Expected an object of public vacancy filters."]}
    unknown = set(value) - CRITERIA_FIELDS
    errors = {field: ["Unknown filter."] for field in sorted(unknown)}
    query = QueryDict("", mutable=True)
    for field, raw in value.items():
        values = raw if isinstance(raw, list) else [raw]
        if field == "skills":
            if not isinstance(raw, list):
                errors[field] = ["Provide a list of skill names."]
                continue
        elif isinstance(raw, (dict, list)):
            errors[field] = ["Provide a single value for this filter."]
            continue
        for item in values:
            if not isinstance(item, (str, int, float, bool)):
                errors[field] = ["Provide a string or number value."]
                break
            query.appendlist(field, str(item).lower() if isinstance(item, bool) else str(item))
    _parsed, filter_errors = _public_vacancy_filters(query)
    errors.update(filter_errors)
    if errors:
        return None, errors
    normalized = {}
    for field, items in query.lists():
        normalized[field] = items if field == "skills" else items[0]
    return normalized, None


def _payload(saved_search):
    return {
        "id": saved_search.pk,
        "name": saved_search.name,
        "criteria": saved_search.criteria,
        "search_url": f"/api/vacancies/?{urlencode(saved_search.criteria, doseq=True)}",
        "created_at": saved_search.created_at,
        "updated_at": saved_search.updated_at,
    }


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated, IsCandidate])
def candidate_saved_searches(request):
    if request.method == "GET":
        rows = CandidateSavedSearch.objects.filter(user=request.user)
        return Response({"count": rows.count(), "results": [_payload(row) for row in rows]})

    data = request.data
    if not isinstance(data, dict):
        return Response({"detail": "Expected a JSON object."}, status=400)
    errors = {key: ["Unknown field."] for key in set(data) - {"name", "criteria"}}
    name = data.get("name")
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > 120:
        errors["name"] = ["Enter a name between 1 and 120 characters."]
    criteria, criteria_errors = _validate_criteria(data.get("criteria"))
    if criteria_errors:
        errors.update(criteria_errors)
    if errors:
        return Response(errors, status=400)
    try:
        saved_search = CandidateSavedSearch.objects.create(
            user=request.user, name=name.strip(), criteria=criteria
        )
    except IntegrityError:
        return Response({"name": ["You already have a saved search with this name."]}, status=400)
    return Response(_payload(saved_search), status=201)


@api_view(["PATCH", "DELETE"])
@permission_classes([IsAuthenticated, IsCandidate])
def candidate_saved_search(request, saved_search_id):
    saved_search = CandidateSavedSearch.objects.filter(
        user=request.user, pk=saved_search_id
    ).first()
    if saved_search is None:
        return Response({"detail": "Not found."}, status=404)
    if request.method == "DELETE":
        saved_search.delete()
        return Response(status=204)

    data = request.data
    if not isinstance(data, dict):
        return Response({"detail": "Expected a JSON object."}, status=400)
    errors = {key: ["Unknown field."] for key in set(data) - {"name", "criteria"}}
    if "name" in data:
        name = data["name"]
        if not isinstance(name, str) or not name.strip() or len(name.strip()) > 120:
            errors["name"] = ["Enter a name between 1 and 120 characters."]
        else:
            saved_search.name = name.strip()
    if "criteria" in data:
        criteria, criteria_errors = _validate_criteria(data["criteria"])
        if criteria_errors:
            errors.update(criteria_errors)
        else:
            saved_search.criteria = criteria
    if errors:
        return Response(errors, status=400)
    try:
        saved_search.save()
    except IntegrityError:
        return Response({"name": ["You already have a saved search with this name."]}, status=400)
    return Response(_payload(saved_search))
