"""Compare a private CV with structured skills on currently public vacancies."""

import heapq
import re
from urllib.parse import quote_plus

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from rest_framework.decorators import api_view, permission_classes, throttle_scope
from rest_framework.response import Response

from domain.cv_assessment import CVExtractionError, NEGATION_RE, extract_cv_text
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


RANKING_LIMIT = 10


def _skill_evidence(text, skill):
    match = re.search(rf"(?<!\w){re.escape(skill)}(?!\w)", text, re.IGNORECASE)
    if match is None:
        return {"status": "gap", "cv_quote": None}
    # Keep the quote verbatim, short, and on the same CV line as the skill.
    start = max(text.rfind("\n", 0, match.start()) + 1, match.start() - 50)
    end = text.find("\n", match.end(), match.end() + 50)
    quote = text[start:end if end >= 0 else match.end() + 50].strip()
    return {"status": "uncertain" if NEGATION_RE.search(quote) else "matched", "cv_quote": quote}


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


def _rank_skill_gaps(cv_text, include_vacancies):
    # Count each public vacancy once per normalized skill, using only real rows.
    counts = {}
    evidence = {}
    top = []
    active_count = 0
    vacancies = _public_visibility_queryset().order_by().values_list("id", "title", "required_skills")
    for vacancy_id, title, skills in vacancies.iterator():
        active_count += 1
        seen = set()
        requirements = []
        for value in skills or []:
            if not isinstance(value, str):
                continue
            skill = value.strip()
            key = skill.casefold()
            if not skill or key in seen:
                continue
            seen.add(key)
            entry = counts.setdefault(key, {"skill": skill, "count": 0})
            entry["count"] += 1
            if key not in evidence:
                evidence[key] = _skill_evidence(cv_text, skill)
            if include_vacancies:
                requirements.append({"skill": skill, **evidence[key]})

        if requirements:
            matched = sum(item["status"] == "matched" for item in requirements)
            coverage = matched / len(requirements)
            row = {
                "id": vacancy_id,
                "title": title,
                "match_percent": round(100 * coverage),
                "requirements": requirements,
            }
            # Compare unrounded fractions, then prefer the lower vacancy ID for ties.
            heapq.heappush(top, (coverage, -vacancy_id, row))
            if len(top) > RANKING_LIMIT:
                heapq.heappop(top)

    results = [
        {
            "skill": entry["skill"],
            "active_vacancies_unlocked": entry["count"],
            "resources": _learning_resources(entry["skill"]),
        }
        for key, entry in counts.items()
        if evidence[key]["status"] == "gap"
    ]
    results.sort(key=lambda item: (-item["active_vacancies_unlocked"], item["skill"].casefold()))
    response = {"active_vacancy_count": active_count, "missing_skills": results}
    if include_vacancies:
        response["ranked_vacancies"] = [row for _, _, row in sorted(top, reverse=True)]
    return response


@api_view(["POST"])
@throttle_scope("matching")
@permission_classes([IsCandidate])
def candidate_skill_gaps(request):
    payload = request.data
    if not isinstance(payload, dict) or payload.keys() - {"include_vacancies"} != {"cv_document_id", "consent"}:
        return Response({"detail": "Skill-gap ranking requires cv_document_id and explicit consent."}, status=400)
    include_vacancies = payload.get("include_vacancies", False)
    if not isinstance(include_vacancies, bool):
        return Response({"include_vacancies": ["Expected a boolean."]}, status=400)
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
            **({"ranked_vacancies": []} if include_vacancies else {}),
            "uncertainty": f"CV text could not be extracted ({error.code}); no skill gaps were inferred.",
        }, headers={"Cache-Control": "private, no-store"})

    return Response({
        "assessment_status": "complete",
        **_rank_skill_gaps(cv_text, include_vacancies),
        "uncertainty": (
            "Skills are matched by exact phrases in extracted CV text and public vacancy requirements. "
            "A missing phrase does not prove a skill is absent. Vacancy counts reflect the current database."
        ),
        "cv_notes": notes,
    }, headers={"Cache-Control": "private, no-store"})
