"""Privacy-minimized AI skills comparison with a deterministic fallback."""

import http.client
import json
import logging
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from django.conf import settings


from config.telemetry import provider_calls
from domain.http_resilience import CircuitOpenError, resilient_urlopen

logger = logging.getLogger(__name__)
MATCH_LEVELS = ("strong", "moderate", "developing", "insufficient_data")
MATCH_SCHEMA = {
    "type": "object",
    "properties": {
        "match_level": {"type": "string", "enum": list(MATCH_LEVELS)},
        "matched_skills": {"type": "array", "items": {"type": "string"}},
        "skill_gaps": {"type": "array", "items": {"type": "string"}},
        "explanation": {"type": "string"},
    },
    "required": ["match_level", "matched_skills", "skill_gaps", "explanation"],
    "additionalProperties": False,
}


class SkillsMatchError(Exception):
    """Provider or response failure, without retaining sensitive payloads."""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


def _clean_skills(values):
    if not isinstance(values, list):
        return []
    result, seen = [], set()
    for value in values:
        if len(result) >= 100:
            break
        if not isinstance(value, str):
            continue
        label = value.strip()
        key = label.casefold()
        if label and key not in seen:
            result.append(label[:100])
            seen.add(key)
    return result


def _fallback(candidate_skills, required_skills):
    candidate = _clean_skills(candidate_skills)
    required = _clean_skills(required_skills)
    candidate_keys = {skill.casefold() for skill in candidate}
    matched = [skill for skill in required if skill.casefold() in candidate_keys]
    gaps = [skill for skill in required if skill.casefold() not in candidate_keys]
    if not candidate or not required:
        level = "insufficient_data"
    else:
        ratio = len(matched) / len(required)
        level = "strong" if ratio >= 0.75 else "moderate" if ratio >= 0.4 else "developing"
    return {
        "match_level": level,
        "matched_skills": matched,
        "skill_gaps": gaps,
        "explanation": _grounded_explanation(matched, gaps, required),
        "source": "rule_based",
    }


def _grounded_explanation(matched, gaps, required):
    if not required or not matched and not gaps:
        return "Add candidate and vacancy skills to get a useful comparison."
    if not gaps:
        return f"Your listed skills match all {len(required)} stated requirements."
    if not matched:
        return f"Your listed skills do not match the {len(required)} stated requirements yet."
    return (
        f"Your listed skills match {len(matched)} of {len(required)} requirements; "
        f"{len(gaps)} listed skill gaps remain."
    )


def _response_text(response):
    if not isinstance(response, dict) or not isinstance(response.get("output"), list):
        raise SkillsMatchError("invalid_provider_response")
    for item in response["output"]:
        if not isinstance(item, dict):
            continue
        if item.get("type") != "message":
            continue
        contents = item.get("content", [])
        if not isinstance(contents, list):
            continue
        for content in contents:
            if not isinstance(content, dict):
                continue
            if content.get("type") == "refusal":
                raise SkillsMatchError("provider_refusal")
            if content.get("type") == "output_text" and isinstance(content.get("text"), str):
                return content["text"]
    raise SkillsMatchError("invalid_provider_response")


def _call_openai(candidate_skills, required_skills):
    payload = {
        "model": settings.OPENAI_MODEL,
        "store": False,
        "input": [
            {
                "role": "system",
                "content": [{
                    "type": "input_text",
                    "text": (
                        "Compare only the supplied skill names. Return an advisory skills comparison, "
                        "not a hiring prediction. Use the exact required skill labels in matched_skills "
                        "and skill_gaps, with each required skill appearing in exactly one list. "
                        "When either list is empty, use insufficient_data. Keep the explanation under 240 characters."
                    ),
                }],
            },
            {
                "role": "user",
                "content": [{
                    "type": "input_text",
                    "text": json.dumps({
                        "candidate_skills": _clean_skills(candidate_skills),
                        "required_skills": _clean_skills(required_skills),
                    }),
                }],
            },
        ],
        "text": {
            "format": {
                "type": "json_schema",
                "name": "skills_match",
                "strict": True,
                "schema": MATCH_SCHEMA,
            },
        },
        "max_output_tokens": 300,
    }
    return request_structured_output(payload)


AI_USER_AGENT = "InternRadar/1.0 (+https://internradar.kz)"


def provider_payload(payload, base_url):
    """Drop OpenAI-only fields for OpenAI-compatible providers such as Groq (#254)."""
    if urlparse(base_url).hostname == "api.openai.com":
        return payload
    return {key: value for key, value in payload.items() if key != "store"}


def request_structured_output(payload):
    """Shared resilient OpenAI Responses transport for strict JSON schemas."""
    payload = provider_payload(payload, settings.OPENAI_BASE_URL)
    request = Request(
        f"{settings.OPENAI_BASE_URL.rstrip('/')}/responses",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {settings.OPENAI_API_KEY}",
            "Content-Type": "application/json",
            # Cloudflare-fronted providers reject urllib's default agent with 403/1010 (#254).
            "User-Agent": AI_USER_AGENT,
        },
        method="POST",
    )
    try:
        # OpenAI Responses POST has no Idempotency-Key and returns 429 for both
        # rate limits and insufficient_quota; keep retries disabled (single
        # bounded attempt + circuit breaker) and fall back to rule-based match.
        response = resilient_urlopen("openai", request, opener=urlopen, retryable=False)
        result = json.loads(response.body)
    except CircuitOpenError:
        raise SkillsMatchError("provider_circuit_open") from None
    except HTTPError as error:
        code = f"provider_http_{error.code}"
        error.close()
        raise SkillsMatchError(code) from None
    except (URLError, TimeoutError, OSError, http.client.HTTPException):
        raise SkillsMatchError("provider_unavailable") from None
    except (ValueError, TypeError):
        raise SkillsMatchError("invalid_provider_response") from None
    try:
        return json.loads(_response_text(result))
    except (ValueError, TypeError, AttributeError):
        raise SkillsMatchError("invalid_provider_response") from None


def _validate_ai_result(result, required_skills):
    if not isinstance(result, dict) or set(result) != {
        "match_level", "matched_skills", "skill_gaps", "explanation"
    }:
        raise SkillsMatchError("invalid_provider_response")
    level = result["match_level"]
    matched = result["matched_skills"]
    gaps = result["skill_gaps"]
    explanation = result["explanation"]
    if level not in MATCH_LEVELS or not isinstance(matched, list) or not isinstance(gaps, list):
        raise SkillsMatchError("invalid_provider_response")
    if not isinstance(explanation, str) or not explanation.strip() or len(explanation) > 240:
        raise SkillsMatchError("invalid_provider_response")

    canonical = {skill.casefold(): skill for skill in _clean_skills(required_skills)}
    normalized_lists = []
    for values in (matched, gaps):
        normalized = []
        for value in values:
            if not isinstance(value, str) or value.casefold() not in canonical:
                raise SkillsMatchError("invalid_provider_response")
            normalized.append(canonical[value.casefold()])
        if len({value.casefold() for value in normalized}) != len(normalized):
            raise SkillsMatchError("invalid_provider_response")
        normalized_lists.append(normalized)
    matched, gaps = normalized_lists
    if set(value.casefold() for value in matched) & set(value.casefold() for value in gaps):
        raise SkillsMatchError("invalid_provider_response")
    if set(value.casefold() for value in matched + gaps) != set(canonical):
        raise SkillsMatchError("invalid_provider_response")
    return {
        "match_level": level,
        "matched_skills": matched,
        "skill_gaps": gaps,
        "explanation": _grounded_explanation(matched, gaps, list(canonical.values())),
        "source": "ai",
    }


def match_candidate_to_vacancy(candidate_skills, required_skills):
    """Return a schema-validated advisory match or a local rules-based result."""
    candidate_skills = _clean_skills(candidate_skills)
    required_skills = _clean_skills(required_skills)
    fallback = _fallback(candidate_skills, required_skills)
    api_key = settings.OPENAI_API_KEY
    if (
        not api_key
        or api_key.startswith("replace-with-")
        or not candidate_skills
        or not required_skills
    ):
        return fallback
    try:
        result = _validate_ai_result(_call_openai(candidate_skills, required_skills), required_skills)
    except SkillsMatchError as error:
        logger.warning("AI skills matching used fallback (code=%s)", error.code)
        provider_calls.add(1, {"provider": "openai", "outcome": "fallback", "code": error.code})
        return fallback
    provider_calls.add(1, {"provider": "openai", "outcome": "ok"})
    return result
