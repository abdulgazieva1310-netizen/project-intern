"""Live Kazakhstan vacancy discovery using Jooble's partner search API."""

from datetime import UTC, datetime
import http.client
import json
import re
from threading import Lock
from time import monotonic
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import Request

from django.conf import settings
from django.core.cache import caches
from django.core.cache.backends.redis import RedisCache
from opentelemetry.instrumentation.utils import suppress_http_instrumentation

from domain.ats import _open
from domain.http_resilience import CircuitOpenError, ResponseTooLargeError, resilient_urlopen


LEVELS = {
    "internship": r"intern(?:ship)?|стаж[её]р\w*|стажировк\w*|тағылымдама\w*",
    "trainee": r"trainee|стажист\w*|үйренуші\w*",
    "graduate": r"graduate|выпускник\w*|түлек\w*",
    "junior": r"junior|jr|entry.level|младш\w*|джуниор\w*|кіші",
}
TECH = re.compile(
    r"\b(?:software|developer|programmer|qa|devops|sre|frontend|backend|full.stack|"
    r"cybersecurity|data (?:engineer|analyst|scientist)|it (?:support|engineer)|"
    r"разработчик\w*|программист\w*|тестировщик\w*|аналитик данных|әзірлеуші\w*)\b", re.I
)
SENIOR = re.compile(r"\b(?:senior|middle|lead|principal|staff|старший|ведущий|руководитель)\b", re.I)
COUNTRIES = {"kazakhstan", "казахстан", "қазақстан", "kz"}
CITY_ALIASES = {
    alias: group.split()[0]
    for group in (
        "almaty алматы", "astana астана nur-sultan нур-султан", "shymkent шымкент",
        "karaganda караганда қарағанды", "aktobe актобе ақтөбе", "aktau актау ақтау",
        "atyrau атырау", "pavlodar павлодар", "kostanay костанай қостанай", "uralsk уральск oral орал",
        "taraz тараз", "semey семей", "kyzylorda кызылорда қызылорда", "kokshetau кокшетау көкшетау",
        "petropavl петропавловск", "turkistan туркестан түркістан", "oskemen усть-каменогорск өскемен",
    )
    for alias in group.split()
}
KZ_LOCATIONS = COUNTRIES | CITY_ALIASES.keys()
URL_PATH = re.compile(r"/jdp/-?[0-9]+/?")
cache = caches["jooble"]
DAILY_ATTEMPT_LIMIT = 90
PAUSE_KEY = "jooble:provider-paused"
_local_pause_lock = Lock()


def _extend_provider_pause(seconds):
    if isinstance(cache, RedisCache):
        key = cache.make_and_validate_key(PAUSE_KEY)
        client = cache._cache.get_client(key, write=True)
        # Redis 7: initialize once, then extend only a shorter remaining TTL.
        # Integer 1 is readable by Django and existing pause values stay intact.
        with client.pipeline(transaction=True) as transaction:
            transaction.set(key, 1, ex=seconds, nx=True)
            transaction.expire(key, seconds, gt=True)
            transaction.execute()
    else:
        # The development cache is process-local.
        with _local_pause_lock:
            deadline = monotonic() + seconds
            if deadline > (cache.get(PAUSE_KEY) or 0):
                cache.set(PAUSE_KEY, deadline, timeout=seconds)


class JoobleUnavailable(Exception):
    """Safe boundary for provider failures and exhausted quota."""


def enabled():
    return (
        settings.JOOBLE_SEARCH_ENABLED
        and bool(settings.JOOBLE_API_KEY)
        and (settings.DEBUG or bool(settings.REDIS_CACHE_URL))
    )


def _reserve_attempt():
    # Redis shares the free-plan budget across workers. Cache failure stops requests.
    now = datetime.now(UTC)
    ttl = 86400 - (now.hour * 3600 + now.minute * 60 + now.second)
    quota = f"jooble:attempts:{now.date()}"
    try:
        if cache.get(PAUSE_KEY):
            return False
        cache.add(quota, 0, timeout=ttl)
        return cache.incr(quota) <= DAILY_ATTEMPT_LIMIT
    except Exception:
        return False


def _open_with_quota(request, timeout):
    if not _reserve_attempt():
        raise JoobleUnavailable()
    # urllib spans would otherwise capture the key embedded in the request path.
    with suppress_http_instrumentation():
        return _open(request, timeout)


def _text(row, field, limit):
    value = row.get(field)
    if not isinstance(value, str) or len(value) > limit:
        return ""
    return " ".join(value.split())


def _result(row, filters):
    if not isinstance(row, dict):
        return None
    title = _text(row, "title", 200)
    company = _text(row, "company", 160)
    location = _text(row, "location", 160)
    url = row.get("link")
    if not company or not location or not isinstance(url, str) or len(url) > 1000:
        return None
    if any(character.isspace() for character in url) or "\\" in url:
        return None
    try:
        parsed = urlsplit(url)
    except ValueError:
        return None
    if parsed.scheme != "https" or parsed.netloc != "kz.jooble.org" or not URL_PATH.fullmatch(parsed.path):
        return None
    if parsed.fragment:
        return None
    if not TECH.search(title) or SENIOR.search(title):
        return None
    level = next((label for label, pattern in LEVELS.items() if re.search(rf"\b(?:{pattern})\b", title, re.I)), None)
    if not level or (filters.get("opportunity_type") and filters["opportunity_type"] != level):
        return None
    places = {part.strip().casefold() for part in re.split(r"[,;/]", location)}
    if not places & KZ_LOCATIONS:
        return None
    if not places <= (KZ_LOCATIONS | {"remote", "удаленно", "удалённо"}):
        return None
    if filters.get("city") and CITY_ALIASES.get(filters["city"].casefold()) not in {
        CITY_ALIASES[place] for place in places if place in CITY_ALIASES
    }:
        return None
    return {
        "id": parsed.path.rstrip("/").rsplit("/", 1)[1],
        "title": title, "company": company, "location": location,
        "opportunity_type": level, "source": "Jooble", "source_url": url,
    }


def search(filters):
    key = settings.JOOBLE_API_KEY
    keywords = filters.get("q") or {
        "internship": "стажер IT", "trainee": "trainee IT", "graduate": "graduate software",
        "junior": "junior разработчик",
    }.get(filters.get("opportunity_type"), "junior разработчик, стажер QA, trainee IT, graduate software")
    request = Request(
        "https://kz.jooble.org/api/" + quote(key, safe=""),
        data=json.dumps({
            "keywords": keywords, "location": filters.get("city") or "Казахстан",
            "page": 1, "ResultOnPage": 20,
        }).encode(),
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )
    try:
        response = resilient_urlopen(
            "jooble", request, opener=_open_with_quota, retryable=True, max_bytes=1_000_000,
        )
        if response.status != 200 or key.encode() in response.body:
            raise JoobleUnavailable()
        payload = json.loads(response.body)
        if not isinstance(payload, dict) or not isinstance(payload.get("jobs"), list):
            raise JoobleUnavailable()
    except HTTPError as error:
        error.close()
        if error.code in (401, 403, 429):
            try:
                _extend_provider_pause(86400 if error.code == 429 else 900)
            except Exception:
                pass
        raise JoobleUnavailable() from None
    except (CircuitOpenError, ResponseTooLargeError, URLError, OSError, http.client.HTTPException, ValueError):
        raise JoobleUnavailable() from None

    results = {}
    for row in payload["jobs"][:20]:
        if (item := _result(row, filters)) and all(key not in value for value in item.values()):
            results.setdefault(item["id"], item)
    return list(results.values())
