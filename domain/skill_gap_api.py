"""Rank CV skill gaps by the number of currently public vacancies they cover."""

import re
from urllib.parse import quote_plus

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from rest_framework.decorators import api_view, permission_classes, throttle_scope
from rest_framework.response import Response

from domain.cv_assessment import CVExtractionError, extract_cv_text
from domain.document_storage import ObjectStorageError, open_object
from domain.models import CandidateDocument
from domain.permissions import IsCandidate
from domain.vacancy_api import _public_visibility_queryset


_LEARNING_RESOURCES = {
    "css": ("MDN CSS learning area", "https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Styling_basics"),
    "django": ("Django getting started tutorial", "https://docs.djangoproject.com/en/stable/intro/tutorial01/"),
    "docker": ("Docker getting started", "https://docs.docker.com/get-started/"),
    "git": ("Pro Git book", "https://git-scm.com/book/en/v2"),
    "html": ("MDN HTML learning area", "https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Structuring_content"),
    "javascript": ("MDN JavaScript guide", "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide"),
    "linux": ("Linux Foundation introductory course", "https://training.linuxfoundation.org/training/introduction-to-linux/"),
    "python": ("Python tutorial", "https://docs.python.org/3/tutorial/"),
    "react": ("React learn", "https://react.dev/learn"),
    "sql": ("SQLBolt interactive lessons", "https://sqlbolt.com/"),
}


def _has_skill(text, skill):
    # Match a whole phrase so, for example, "Go" does not match "Google".
    return re.search(rf"(?<![\w]){re.escape(skill)}(?![\w])", text, re.IGNORECASE) is not None


def _learning_resources(skill):
    curated = _LEARNING_RESOURCES.get(skill.casefold())
    if curated:
        return [{"title": curated[0], "url": curated[1], "free": True}]
    query = quote_plus(f"{skill} free course")
    return [{
        "title": f"Search freeCodeCamp learning material for {skill}",
        "url": f"https://www.freecodecamp.org/news/search/?query={query}",
        "free": True,
    }]


def _rank_skill_gaps(cv_text):
    # Count each public vacancy once per normalized skill, using only real rows.
    counts = {}
    vacancies = _public_visibility_queryset().select_related(None).only("id", "required_skills")
    for vacancy in vacancies.iterator():
        seen = set()
        for value in vacancy.required_skills or []:
            if not isinstance(value, str):
                continue
            skill = value.strip()
            key = skill.casefold()
            if not skill or key in seen:
                continue
            seen.add(key)
            entry = counts.setdefault(key, {"skill": skill, "count": 0})
            entry["count"] += 1

    results = [
        {
            "skill": entry["skill"],
            "active_vacancies_unlocked": entry["count"],
            "resources": _learning_resources(entry["skill"]),
        }
        for key, entry in counts.items()
        if not _has_skill(cv_text, entry["skill"])
    ]
    results.sort(key=lambda item: (-item["active_vacancies_unlocked"], item["skill"].casefold()))
    return results


@api_view(["POST"])
@throttle_scope("matching")
@permission_classes([IsCandidate])
def candidate_skill_gaps(request):
    payload = request.data
    if not isinstance(payload, dict) or set(payload) != {"cv_document_id", "consent"}:
        return Response({"detail": "Skill-gap ranking requires cv_document_id and explicit consent."}, status=400)
    document_id = payload.get("cv_document_id")
    if isinstance(document_id, bool) or not isinstance(document_id, int) or document_id < 1:
        return Response({"cv_document_id": ["A valid document ID is required."]}, status=400)
    if payload.get("consent") is not True:
        return Response({"consent": ["Explicit consent is required to read your CV."]}, status=400)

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
        return Response({"detail": "CV storage is unavailable."}, status=503)
    if len(content) > settings.CV_MAX_FILE_SIZE:
        return Response({"detail": "CV exceeds the supported analysis size."}, status=400)
    try:
        cv_text, notes = extract_cv_text(content, document.content_type)
    except CVExtractionError as error:
        return Response({
            "assessment_status": "insufficient_evidence",
            "missing_skills": [],
            "uncertainty": f"CV text could not be extracted ({error.code}); no skill gaps were inferred.",
        })

    return Response({
        "assessment_status": "complete",
        "missing_skills": _rank_skill_gaps(cv_text),
        "active_vacancy_count": _public_visibility_queryset().count(),
        "uncertainty": (
            "Skills are matched by exact phrases in extracted CV text and public vacancy requirements. "
            "A missing phrase does not prove a skill is absent. Vacancy counts reflect the current database."
        ),
        "cv_notes": notes,
    })
