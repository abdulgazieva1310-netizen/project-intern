"""Approved ATS feeds only. Never follow provider redirects or fetch posting links."""
import http.client
import json
import re
from html import unescape
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from urllib.robotparser import RobotFileParser

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from config.telemetry import provider_calls
from domain.ats_extraction import extract
from domain.http_resilience import CircuitOpenError, ResponseTooLargeError, resilient_urlopen
from domain.models import Vacancy, VacancySource

AGENT = "InternRadar"
BOARDS = {
    "greenhouse": r"https://boards-api\.greenhouse\.io/v1/boards/([\w-]+)/jobs\?content=true",
    "lever": r"https://api\.lever\.co/v0/postings/([\w-]+)\?mode=json",
}


class InvalidFeed(ValueError):
    """Permanent configuration or snapshot error. Do not retry blindly."""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def _open(request, timeout):
    return build_opener(NoRedirect()).open(request, timeout=timeout)


def _read(url, limit):
    request = Request(url, headers={"User-Agent": AGENT})
    try:
        response = resilient_urlopen(
            "ats",
            request,
            opener=_open,
            max_bytes=limit,
        )
    except CircuitOpenError:
        raise OSError("ATS circuit open") from None
    except ResponseTooLargeError:
        provider_calls.add(1, {"provider": "ats", "outcome": "error", "code": "ats_oversized"})
        raise InvalidFeed("Incomplete or oversized response") from None
    except HTTPError as error:
        code = error.code
        error.close()
        provider_calls.add(1, {"provider": "ats", "outcome": "error", "code": f"ats_http_{code}"})
        if code in (408, 429) or code >= 500:
            raise OSError("Temporary ATS failure") from None
        raise InvalidFeed("ATS access refused") from None
    except http.client.HTTPException:
        provider_calls.add(1, {"provider": "ats", "outcome": "error", "code": "ats_truncated"})
        raise OSError("Temporary ATS failure") from None
    except (URLError, TimeoutError, OSError):
        provider_calls.add(1, {"provider": "ats", "outcome": "error", "code": "ats_unreachable"})
        raise
    if response.status != 200:
        provider_calls.add(1, {"provider": "ats", "outcome": "error", "code": f"ats_http_{response.status}"})
        raise InvalidFeed("Incomplete or oversized response")
    try:
        text = response.body.decode("utf8")
    except UnicodeDecodeError:
        provider_calls.add(1, {"provider": "ats", "outcome": "error", "code": "ats_invalid_encoding"})
        raise InvalidFeed("Invalid UTF-8 response") from None
    provider_calls.add(1, {"provider": "ats", "outcome": "ok"})
    return text


def _board(source):
    pattern = BOARDS.get(source.provider)
    match = pattern and re.fullmatch(pattern, source.url, re.ASCII)
    if not match:
        raise InvalidFeed("Unsupported board URL")
    return match[1]


def fetch(source):
    _board(source)
    if not settings.ATS_IMPORT_ENABLED or not source.permission_verified_at:
        raise InvalidFeed("Permission required")
    robots = RobotFileParser()
    rules = _read(f"https://{urlsplit(source.url).netloc}/robots.txt", 512000)
    robots.parse(rules.splitlines())
    if (not robots.can_fetch(AGENT, source.url) or robots.crawl_delay(AGENT)
            or robots.request_rate(AGENT)):
        raise InvalidFeed("Disallowed by robots.txt")
    return json.loads(_read(source.url, 5_000_000))


def _text(value):
    if not isinstance(value, str) or not value.strip():
        raise InvalidFeed("Missing posting field")
    return value.strip()


def _posting(provider, board, row):
    if not isinstance(row, dict):
        raise InvalidFeed("Invalid posting")
    if provider == "greenhouse":
        title = _text(row.get("title"))
        body = re.sub(r"<[^>]+>", " ", unescape(_text(row.get("content"))))
        location = row.get("location")
        city = location.get("name") if isinstance(location, dict) else ""
        link = _text(row.get("absolute_url"))
        pattern = rf"https://(?:job-boards|boards)\.greenhouse\.io/{board}/jobs/[0-9]+"
    else:
        title = _text(row.get("text"))
        body = _text(row.get("descriptionPlain"))
        categories = row.get("categories") or {}
        if not isinstance(categories, dict):
            raise InvalidFeed("Invalid categories")
        city = categories.get("location")
        body += " " + str(categories.get("commitment", "")) + " " + str(row.get("workplaceType", ""))
        link = _text(row.get("hostedUrl"))
        pattern = rf"https://jobs\.lever\.co/{board}/[a-zA-Z0-9-]+"
    link = re.split(r"[?#]", link)[0].rstrip("/")
    if not re.fullmatch(pattern, link) or len(link) > 500:
        raise InvalidFeed("Unexpected posting URL")
    # Both Greenhouse hosts can refer to the same posting.
    link = link.replace("https://boards.greenhouse.io/", "https://job-boards.greenhouse.io/")
    body = _text(" ".join(body.split()))
    level = re.search(r"\b(intern(?:ship)?|trainee|junior|jr)\b", title, re.I)
    if not level or re.search(r"\b(senior|lead|principal|manager|sr)\b", title, re.I):
        return None
    if not re.search(
        r"\b(developer|software|programmer|qa|data|back[ -]?end|front[ -]?end|"
        r"devops|IT|cybersecurity|web|python|full[ -]?stack)\b", title, re.I
    ):
        return None
    if len(title) > 200:
        raise InvalidFeed("Title too long")
    kind = level[1].lower()
    kind = {"intern": "internship", "jr": "junior"}.get(kind, kind)
    text = (title + " " + body).lower()
    work = re.search(r"\b(hybrid|remote|on[ -]?site)\b", text)
    hours = re.search(r"\b(full|part)[ -]?time\b", text)
    # Required fields must be supported by the posting, never guessed.
    if not work or not hours:
        return None
    city, _, country = (city or "").partition(",") if isinstance(city, str) else ("", "", "")
    if max(len(city), len(country)) > 120:
        raise InvalidFeed("Location too long")
    return link, {
        "title": title,
        "description": body,
        "opportunity_type": kind,
        "work_format": "on_site" if work[1].startswith("on") else work[1],
        "employment_type": hours[1] + "_time",
        "city": city.strip(),
        "country": country.strip(),
    }


def parse(source, payload):
    board = _board(source)
    rows = payload
    if source.provider == "greenhouse":
        if not isinstance(payload, dict):
            raise InvalidFeed("Expected jobs envelope")
        rows = payload.get("jobs")
        meta = payload.get("meta", {})
        if not isinstance(meta, dict) or not isinstance(rows, list) or meta.get("total", len(rows)) != len(rows):
            raise InvalidFeed("Incomplete jobs snapshot")
    if not isinstance(rows, list):
        raise InvalidFeed("Expected jobs array")
    jobs = {}
    for row in rows:
        posting = _posting(source.provider, board, row)
        if posting:
            url, fields = posting
            if jobs.setdefault(url, fields) != fields:
                raise InvalidFeed("Conflicting duplicate")
    return jobs


def synchronize(source_id):
    source = VacancySource.objects.select_related("company").get(pk=source_id)
    if not source.permission_verified_at or not source.company.is_vacancy_submission_eligible:
        return 0
    started = timezone.now()
    jobs = parse(source, fetch(source))
    existing = dict(Vacancy.objects.filter(source=source).values_list("source_url", "description"))
    # Keep metered calls bounded even if a board changes every posting at once.
    ai_budget = 10
    for url, fields in jobs.items():
        if fields["description"] != existing.get(url):
            fields.update(extract(fields["description"], allow_ai=ai_budget > 0))
            ai_budget -= 1

    # Serialize publication only. Slow network calls must not hold database locks.
    with transaction.atomic():
        current = VacancySource.objects.select_for_update().get(pk=source_id)
        if any(getattr(current, key) != getattr(source, key) for key in (
            "permission_verified_at", "url", "provider", "company_id", "created_by_id", "last_fetched_at"
        )):
            return 0
        for url, fields in jobs.items():
            vacancy, created = Vacancy.objects.select_for_update().get_or_create(
                source=current, source_url=url,
                defaults={**fields, "created_by_id": current.created_by_id,
                          "company_id": current.company_id, "status": Vacancy.Status.PENDING_REVIEW},
            )
            if created:
                continue
            changed = any(getattr(vacancy, key) != value for key, value in fields.items())
            if changed or not vacancy.source_active:
                for key, value in fields.items():
                    setattr(vacancy, key, value)
                vacancy.source_active = True
                vacancy.status = Vacancy.Status.PENDING_REVIEW
                vacancy.save()
        Vacancy.objects.filter(source=current, source_active=True).exclude(
            source_url__in=jobs.keys()
        ).update(source_active=False, updated_at=timezone.now())
        current.last_fetched_at = started
        current.save(update_fields=["last_fetched_at"])
    return len(jobs)
