"""Shared resilience primitives for outbound provider HTTP calls (#62).

Provides:
- Per-provider socket timeouts and end-to-end total timeout budgets
- Safe-by-default retry rules (only RFC-idempotent methods or requests with an
  Idempotency-Key retry unless callers explicitly opt in with retryable=True)
- Full-jitter exponential backoff (respecting bounded Retry-After headers)
- Atomic Redis-backed circuit breaker state via Django's default cache:
  - atomic failure counters (cache.add + cache.incr) to prevent lost updates
  - token-owned half-open probe locks with atomic Lua compare-and-delete on
    Redis (and lock-guarded compare-and-delete on LocMemCache)
  - fail-open handling when the cache backend itself is transiently unavailable
- Handling for truncated responses (http.client.IncompleteRead / HTTPException
  and short Content-Length reads)
- Custom opener support (e.g., module-level urlopen mocks or NoRedirect for ATS)
- Request factory support (e.g., fresh AWS SigV4 signatures per S3 retry)
- Optional streaming responses and bounded non-streaming response reads
"""

from __future__ import annotations

from dataclasses import dataclass, replace
import http.client
import io
import logging
import random
import threading
import time
from typing import Any, Callable
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen as stdlib_urlopen
import uuid

from django.conf import settings
from django.core.cache import caches

from config.telemetry import provider_calls

logger = logging.getLogger(__name__)

TRANSIENT_HTTP_STATUSES = frozenset({408, 429, 500, 502, 503, 504})
IDEMPOTENT_HTTP_METHODS = frozenset({"GET", "HEAD", "PUT", "DELETE", "OPTIONS"})
BREAKER_KEY_PREFIX = "http_resilience:cb:"
_LOCAL_CACHE_LOCK = threading.Lock()
_LUA_COMPARE_AND_DELETE = (
    "if redis.call('get', KEYS[1]) == ARGV[1] then "
    "return redis.call('del', KEYS[1]) else return 0 end"
)


class CircuitOpenError(Exception):
    """Raised immediately without calling the provider while its circuit is open."""

    def __init__(self, provider: str, retry_after: float = 0.0):
        super().__init__(f"Provider circuit is open ({provider}).")
        self.provider = provider
        self.retry_after = max(0.0, float(retry_after))


class ResponseTooLargeError(ValueError):
    """Raised when a non-streaming response exceeds its configured byte limit."""

    def __init__(self, provider: str, max_bytes: int):
        super().__init__(f"Provider response exceeded {max_bytes} bytes ({provider}).")
        self.provider = provider
        self.max_bytes = max_bytes


@dataclass(frozen=True)
class HttpResponse:
    """Materialized response returned by resilient_urlopen(stream=False)."""

    status: int
    body: bytes
    headers: Any = None


@dataclass(frozen=True)
class ProviderPolicy:
    """Bounded timeout, retry, and circuit-breaker policy for one provider."""

    provider: str
    timeout: float = 15.0
    total_timeout: float | None = None
    max_attempts: int = 3
    base_delay: float = 0.2
    max_delay: float = 1.5
    failure_threshold: int = 5
    cooldown_seconds: float = 30.0
    retry_statuses: frozenset[int] = TRANSIENT_HTTP_STATUSES
    breaker_statuses: frozenset[int] = TRANSIENT_HTTP_STATUSES

    def __post_init__(self) -> None:
        if self.timeout <= 0:
            raise ValueError("timeout must be positive.")
        if self.total_timeout is not None and self.total_timeout <= 0:
            raise ValueError("total_timeout must be positive when set.")
        if self.max_attempts < 1:
            raise ValueError("max_attempts must be at least 1.")
        if self.base_delay < 0 or self.max_delay < 0:
            raise ValueError("backoff delays must be non-negative.")
        if self.failure_threshold < 1:
            raise ValueError("failure_threshold must be at least 1.")
        if self.cooldown_seconds <= 0:
            raise ValueError("cooldown_seconds must be positive.")


DEFAULT_POLICIES: dict[str, ProviderPolicy] = {
    # Synchronous candidate-facing endpoint: OpenAI Responses POST has no
    # Idempotency-Key (retrying after timeout risks duplicate token billing) and
    # returns 429 for non-transient insufficient_quota as well as rate limits.
    # Enforce one bounded attempt + Redis circuit breaker and fall back
    # immediately to deterministic rule-based matching.
    "openai": ProviderPolicy(
        provider="openai",
        timeout=12.0,
        total_timeout=12.0,
        max_attempts=1,
        base_delay=0.0,
        max_delay=0.0,
        failure_threshold=5,
        cooldown_seconds=30.0,
    ),
    # Celery email delivery sends Idempotency-Key; bounded HTTP retries absorb
    # short blips before Celery's longer backoff handles sustained outages.
    "resend": ProviderPolicy(
        provider="resend",
        timeout=10.0,
        total_timeout=20.0,
        max_attempts=3,
        base_delay=0.2,
        max_delay=1.5,
        failure_threshold=5,
        cooldown_seconds=30.0,
    ),
    # Private CV storage: PUT/GET/DELETE are idempotent and re-signed per attempt.
    "s3": ProviderPolicy(
        provider="s3",
        timeout=10.0,
        total_timeout=20.0,
        max_attempts=3,
        base_delay=0.15,
        max_delay=1.0,
        failure_threshold=5,
        cooldown_seconds=20.0,
    ),
    # External calendars (post-MVP, implemented): bounded retries on idempotent
    # API calls and refresh flows; single-use OAuth code exchange never retries.
    "google_calendar": ProviderPolicy(
        provider="google_calendar",
        timeout=10.0,
        total_timeout=20.0,
        max_attempts=3,
        base_delay=0.25,
        max_delay=1.5,
        failure_threshold=5,
        cooldown_seconds=30.0,
    ),
    "microsoft_graph": ProviderPolicy(
        provider="microsoft_graph",
        timeout=10.0,
        total_timeout=20.0,
        max_attempts=3,
        base_delay=0.25,
        max_delay=1.5,
        failure_threshold=5,
        cooldown_seconds=30.0,
    ),
    # Permitted ATS feeds (Greenhouse/Lever via domain/ats.py with NoRedirect + max_bytes).
    "ats": ProviderPolicy(
        provider="ats",
        timeout=8.0,
        total_timeout=20.0,
        max_attempts=3,
        base_delay=0.25,
        max_delay=2.0,
        failure_threshold=5,
        cooldown_seconds=60.0,
    ),
    "jooble": ProviderPolicy(
        provider="jooble", timeout=2.5, total_timeout=5.0, max_attempts=2,
        failure_threshold=3, cooldown_seconds=60.0,
        retry_statuses=TRANSIENT_HTTP_STATUSES - {429},
    ),
}


def get_policy(provider: str) -> ProviderPolicy:
    """Resolve a provider policy, applying optional Django setting overrides."""
    base = DEFAULT_POLICIES.get(provider, ProviderPolicy(provider=provider, total_timeout=25.0))
    overrides = getattr(settings, "HTTP_RESILIENCE_POLICIES", None)
    if isinstance(overrides, dict) and isinstance(overrides.get(provider), dict):
        allowed = {
            "timeout",
            "total_timeout",
            "max_attempts",
            "base_delay",
            "max_delay",
            "failure_threshold",
            "cooldown_seconds",
            "retry_statuses",
            "breaker_statuses",
        }
        filtered = {key: value for key, value in overrides[provider].items() if key in allowed}
        if "retry_statuses" in filtered:
            filtered["retry_statuses"] = frozenset(filtered["retry_statuses"])
        if "breaker_statuses" in filtered:
            filtered["breaker_statuses"] = frozenset(filtered["breaker_statuses"])
        return replace(base, **filtered)
    return base


def _failures_key(provider: str) -> str:
    return f"{BREAKER_KEY_PREFIX}{provider}:failures"


def _opened_at_key(provider: str) -> str:
    return f"{BREAKER_KEY_PREFIX}{provider}:opened_at"


def _probe_key(provider: str) -> str:
    return f"{BREAKER_KEY_PREFIX}{provider}:probe"


def _state_ttl(policy: ProviderPolicy) -> int:
    return max(int(policy.cooldown_seconds * 10), 300)


def _probe_ttl(policy: ProviderPolicy) -> int:
    effective = min(policy.timeout, policy.total_timeout) if policy.total_timeout is not None else policy.timeout
    return max(int(effective) + 5, 10)


def _safe_cache(cache_alias: str):
    try:
        return caches[cache_alias]
    except Exception:
        logger.warning("Circuit breaker cache backend '%s' is unavailable; failing open.", cache_alias)
        return None


def _read_breaker(cache, provider: str) -> dict[str, Any]:
    default = {"state": "closed", "failures": 0, "opened_at": None}
    if cache is None:
        return default
    try:
        opened_at = cache.get(_opened_at_key(provider))
        failures = cache.get(_failures_key(provider))
    except Exception:
        logger.warning("Circuit breaker read failed for provider=%s; failing open.", provider)
        return default
    failure_count = int(failures) if isinstance(failures, (int, float)) and not isinstance(failures, bool) else 0
    if isinstance(opened_at, (int, float)) and not isinstance(opened_at, bool):
        return {"state": "open", "failures": failure_count, "opened_at": float(opened_at)}
    return {"state": "closed", "failures": failure_count, "opened_at": None}


def _atomic_increment_failures(cache, provider: str, ttl: int) -> int:
    """Increment consecutive failure count atomically on Redis and LocMemCache."""
    if cache is None:
        return 0
    key = _failures_key(provider)
    try:
        for _ in range(3):
            cache.add(key, 0, timeout=ttl)
            try:
                count = int(cache.incr(key))
                cache.touch(key, ttl)
                return count
            except ValueError:
                # Key expired or was cleared concurrently between add and incr; retry.
                continue
        cache.set(key, 1, timeout=ttl)
        return 1
    except Exception:
        logger.warning("Circuit breaker counter increment failed for provider=%s; continuing fail-open.", provider)
        return 0


def _acquire_probe_lock(cache, provider: str, ttl: int) -> str | None:
    """Acquire an ownership-tokenized half-open probe lock.

    Returns:
    - non-empty token string when this caller acquired the lock
    - empty string "" when cache is unavailable (fail-open; no lock to release)
    - None when another worker currently holds the probe lock
    """
    if cache is None:
        return ""
    token = uuid.uuid4().hex
    try:
        if cache.add(_probe_key(provider), token, timeout=ttl):
            return token
        return None
    except Exception:
        logger.warning("Circuit breaker probe lock failed for provider=%s; failing open.", provider)
        return ""


def _owns_probe_lock(cache, provider: str, token: str | None) -> bool:
    if not token:
        return cache is None
    if cache is None:
        return True
    try:
        return cache.get(_probe_key(provider)) == token
    except Exception:
        logger.warning("Circuit breaker probe ownership check failed for provider=%s; failing open.", provider)
        return False


def _release_probe_lock(cache, provider: str, token: str | None) -> bool:
    """Release the half-open probe lock ONLY if the stored token matches."""
    if cache is None or not token:
        return False
    probe_key = _probe_key(provider)
    try:
        backend_client = getattr(cache, "_cache", None)
        if (
            backend_client is not None
            and hasattr(backend_client, "get_client")
            and hasattr(backend_client, "_serializer")
            and hasattr(cache, "make_and_validate_key")
        ):
            raw_key = cache.make_and_validate_key(probe_key)
            redis_client = backend_client.get_client(raw_key, write=True)
            encoded_token = backend_client._serializer.dumps(token)
            return bool(redis_client.eval(_LUA_COMPARE_AND_DELETE, 1, raw_key, encoded_token))
        with _LOCAL_CACHE_LOCK:
            if cache.get(probe_key) == token:
                cache.delete(probe_key)
                return True
            return False
    except Exception:
        logger.warning("Circuit breaker probe release failed for provider=%s.", provider)
        return False


def get_circuit_state(
    provider: str,
    *,
    policy: ProviderPolicy | None = None,
    wall_clock: Callable[[], float] = time.time,
    cache_alias: str = "default",
) -> dict[str, Any]:
    """Return the effective circuit breaker state for diagnostics and tests."""
    resolved = policy or get_policy(provider)
    cache = _safe_cache(cache_alias)
    state = _read_breaker(cache, provider)
    if state["state"] == "open" and state["opened_at"] is not None:
        elapsed = wall_clock() - float(state["opened_at"])
        if elapsed >= resolved.cooldown_seconds:
            return {**state, "state": "half_open", "retry_after": 0.0}
        return {**state, "retry_after": max(0.0, resolved.cooldown_seconds - elapsed)}
    return {**state, "retry_after": 0.0}


def reset_circuit(provider: str, *, cache_alias: str = "default") -> None:
    """Clear stored circuit breaker state for a provider (used in tests/recovery)."""
    cache = _safe_cache(cache_alias)
    if cache is None:
        return
    try:
        cache.delete(_failures_key(provider))
        cache.delete(_opened_at_key(provider))
        cache.delete(_probe_key(provider))
    except Exception:
        pass


def is_request_retryable(request: Request, retryable: bool | None) -> bool:
    """Determine whether a request may be safely retried after transient failure.

    When ``retryable`` is None (default), only RFC-idempotent methods
    (GET, HEAD, PUT, DELETE, OPTIONS) or requests carrying an explicit
    ``Idempotency-Key`` header are retried. Non-idempotent methods such as POST
    and PATCH require either an ``Idempotency-Key`` header or explicit opt-in
    via ``retryable=True``.
    """
    if retryable is not None:
        return bool(retryable)
    method = (request.get_method() or "GET").upper()
    if method in IDEMPOTENT_HTTP_METHODS:
        return True
    return bool(request.get_header("Idempotency-key"))


def _parse_retry_after(headers: Any) -> float | None:
    if headers is None:
        return None
    getter = getattr(headers, "get", None)
    if getter is None:
        return None
    raw = getter("Retry-After")
    if raw is None or not isinstance(raw, (int, float, str)) or isinstance(raw, bool):
        return None
    try:
        seconds = float(str(raw).strip())
    except ValueError:
        return None
    return seconds if seconds >= 0 else None


def _expected_content_length(headers: Any, method: str, status_code: int) -> int | None:
    if headers is None or method.upper() == "HEAD" or status_code in (204, 304):
        return None
    getter = getattr(headers, "get", None)
    if getter is None:
        return None
    encoding = getter("Content-Encoding")
    if isinstance(encoding, str) and encoding.strip() and encoding.strip().lower() != "identity":
        return None
    raw = getter("Content-Length")
    if isinstance(raw, bool) or not isinstance(raw, (int, str)):
        return None
    text = str(raw).strip()
    if not text.isdigit():
        return None
    return int(text)


def compute_backoff(
    attempt_index: int,
    policy: ProviderPolicy,
    *,
    retry_after: float | None = None,
    rng: Callable[[float, float], float] = random.uniform,
) -> float:
    """Compute bounded full-jitter exponential backoff in seconds."""
    if policy.max_delay == 0 or (policy.base_delay == 0 and retry_after is None):
        return 0.0
    cap = min(policy.max_delay, policy.base_delay * (2 ** max(0, attempt_index)))
    jittered = float(rng(0.0, cap)) if cap > 0 else 0.0
    if retry_after is not None and retry_after > 0:
        bounded_hint = min(float(retry_after), policy.max_delay)
        return max(jittered, bounded_hint)
    return min(max(0.0, jittered), policy.max_delay)


def _record_success(
    cache,
    policy: ProviderPolicy,
    *,
    was_probe: bool,
    probe_token: str | None = None,
) -> None:
    if cache is None:
        return
    if was_probe:
        if probe_token and not _owns_probe_lock(cache, policy.provider, probe_token):
            logger.warning(
                "Skipping stale half-open success after losing probe lock (provider=%s)",
                policy.provider,
            )
            return
        try:
            cache.delete(_opened_at_key(policy.provider))
            cache.delete(_failures_key(policy.provider))
        except Exception:
            logger.warning("Circuit breaker close failed for provider=%s; continuing fail-open.", policy.provider)
        _release_probe_lock(cache, policy.provider, probe_token)
        logger.info("Provider circuit closed after recovery (provider=%s)", policy.provider)
        return

    # Non-probe success must never silently close a circuit opened concurrently
    # by other workers while this request was in flight.
    state = _read_breaker(cache, policy.provider)
    if state["state"] == "closed" and state["failures"] != 0:
        try:
            cache.delete(_failures_key(policy.provider))
        except Exception:
            logger.warning("Circuit breaker reset failed for provider=%s; continuing fail-open.", policy.provider)


def _record_failure(
    cache,
    policy: ProviderPolicy,
    *,
    was_probe: bool,
    probe_token: str | None,
    wall_clock: Callable[[], float],
) -> None:
    if cache is None:
        return
    now = float(wall_clock())
    ttl = _state_ttl(policy)
    if was_probe:
        if probe_token and not _owns_probe_lock(cache, policy.provider, probe_token):
            logger.warning(
                "Skipping stale half-open failure after losing probe lock (provider=%s)",
                policy.provider,
            )
            return
        try:
            cache.set(_opened_at_key(policy.provider), now, timeout=ttl)
            cache.set(_failures_key(policy.provider), policy.failure_threshold, timeout=ttl)
        except Exception:
            logger.warning("Circuit breaker re-open failed for provider=%s; continuing fail-open.", policy.provider)
        _release_probe_lock(cache, policy.provider, probe_token)
        logger.warning(
            "Provider circuit re-opened after failed half-open probe (provider=%s, cooldown=%ss)",
            policy.provider,
            policy.cooldown_seconds,
        )
        return

    failures = _atomic_increment_failures(cache, policy.provider, ttl)
    if failures >= policy.failure_threshold:
        try:
            opened = cache.add(_opened_at_key(policy.provider), now, timeout=ttl)
        except Exception:
            logger.warning("Circuit breaker open write failed for provider=%s; continuing fail-open.", policy.provider)
            return
        if opened:
            logger.warning(
                "Provider circuit opened (provider=%s, failures=%s, cooldown=%ss)",
                policy.provider,
                failures,
                policy.cooldown_seconds,
            )


def _read_body_within_budget(
    handle: Any,
    *,
    provider: str,
    max_bytes: int | None,
    deadline: float | None,
    monotonic_clock: Callable[[], float],
    chunk_size: int = 64 * 1024,
) -> bytes:
    """Read a non-streaming response body with optional byte cap and deadline checks.

    For real HTTPResponse / io.IOBase streams, reads incrementally in bounded
    chunks so a slow-drip response that resets per-recv socket timeouts still
    aborts once ``deadline`` is exceeded. Test doubles that do not subclass
    ``io.IOBase`` (such as MagicMock or simple stub classes) fall back to a
    single read() call followed by a deadline check.
    """
    if isinstance(handle, (http.client.HTTPResponse, io.IOBase)):
        chunks = []
        total = 0
        while True:
            if deadline is not None and float(monotonic_clock()) >= deadline:
                raise TimeoutError(f"Provider response body exceeded total timeout budget ({provider}).")
            to_read = chunk_size
            if max_bytes is not None:
                to_read = min(chunk_size, (max_bytes + 1) - total)
            chunk = handle.read(to_read)
            if not chunk:
                break
            chunks.append(chunk)
            total += len(chunk)
            if max_bytes is not None and total > max_bytes:
                raise ResponseTooLargeError(provider, max_bytes)
        if deadline is not None and float(monotonic_clock()) >= deadline:
            raise TimeoutError(f"Provider response body exceeded total timeout budget ({provider}).")
        return b"".join(chunks)

    if max_bytes is not None:
        body = handle.read(max_bytes + 1)
        if len(body) > max_bytes:
            raise ResponseTooLargeError(provider, max_bytes)
    else:
        body = handle.read()
    if deadline is not None and float(monotonic_clock()) >= deadline:
        raise TimeoutError(f"Provider response body exceeded total timeout budget ({provider}).")
    return body


def _can_retry_within_budget(
    delay: float,
    deadline: float | None,
    monotonic_clock: Callable[[], float],
) -> bool:
    if deadline is None:
        return True
    remaining = deadline - float(monotonic_clock())
    return remaining > 0 and (remaining - delay) > 0


def resilient_urlopen(
    provider: str,
    request_or_factory: Request | Callable[[], Request],
    *,
    policy: ProviderPolicy | None = None,
    opener: Callable[..., Any] | None = None,
    retryable: bool | None = None,
    stream: bool = False,
    max_bytes: int | None = None,
    sleep: Callable[[float], None] = time.sleep,
    rng: Callable[[float, float], float] = random.uniform,
    wall_clock: Callable[[], float] = time.time,
    monotonic_clock: Callable[[], float] = time.monotonic,
    cache_alias: str = "default",
) -> Any:
    """Execute an outbound HTTP call with timeout budget, safe retry+jitter, and circuit breaker.

    Parameters:
    - provider: Canonical provider name used for policy lookup, circuit breaker
      isolation, structured logs, and telemetry labels.
    - request_or_factory: A urllib Request or a zero-argument callable returning
      a fresh Request on each attempt (useful for SigV4-signed S3 requests).
    - opener: Transport callable matching ``urlopen(request, timeout=...)``.
      Supports custom openers (such as ``build_opener(NoRedirect()).open`` for
      ATS) and deterministic test doubles.
    - retryable: When None (default), automatically allows retries only for
      RFC-idempotent methods (GET, HEAD, PUT, DELETE, OPTIONS) or requests with
      an ``Idempotency-Key`` header. Pass ``retryable=True`` to opt in for
      application-level idempotent POST/PATCH calls, or ``retryable=False`` to
      force a single attempt.
    - stream: When True, returns the open response object on 2xx without reading
      or closing it (caller owns closing). When False, reads the full body
      inside the retry loop and returns ``HttpResponse``.
    - max_bytes: Optional response byte cap when ``stream=False``.
    """
    resolved = policy or get_policy(provider)
    transport = opener or stdlib_urlopen
    cache = _safe_cache(cache_alias)

    state = _read_breaker(cache, resolved.provider)
    is_probe = False
    probe_token: str | None = None
    if state["state"] == "open":
        opened_at = float(state["opened_at"] or 0.0)
        elapsed = float(wall_clock()) - opened_at
        if elapsed < resolved.cooldown_seconds:
            retry_after = max(0.0, resolved.cooldown_seconds - elapsed)
            provider_calls.add(1, {"provider": resolved.provider, "outcome": "circuit_open", "code": "circuit_open"})
            logger.warning(
                "Short-circuiting call while provider circuit is open (provider=%s, retry_after=%.1fs)",
                resolved.provider,
                retry_after,
            )
            raise CircuitOpenError(resolved.provider, retry_after=retry_after)
        probe_token = _acquire_probe_lock(cache, resolved.provider, _probe_ttl(resolved))
        if probe_token is None:
            provider_calls.add(1, {"provider": resolved.provider, "outcome": "circuit_open", "code": "circuit_open"})
            raise CircuitOpenError(resolved.provider, retry_after=1.0)
        is_probe = True

    deadline = (float(monotonic_clock()) + resolved.total_timeout) if resolved.total_timeout is not None else None
    max_attempts = 1 if is_probe else resolved.max_attempts

    for attempt in range(max_attempts):
        request = request_or_factory() if callable(request_or_factory) else request_or_factory
        allow_retry = (not is_probe) and is_request_retryable(request, retryable)
        effective_attempts = max_attempts if allow_retry else 1

        if deadline is not None:
            remaining = deadline - float(monotonic_clock())
            if remaining <= 0:
                _record_failure(
                    cache,
                    resolved,
                    was_probe=is_probe,
                    probe_token=probe_token,
                    wall_clock=wall_clock,
                )
                raise TimeoutError(f"Provider request exceeded total timeout budget ({resolved.provider}).")
            attempt_timeout = min(resolved.timeout, remaining)
        else:
            attempt_timeout = resolved.timeout

        try:
            response = transport(request, timeout=attempt_timeout)
            if stream:
                _record_success(cache, resolved, was_probe=is_probe, probe_token=probe_token)
                return response
            with response as handle:
                try:
                    body = _read_body_within_budget(
                        handle,
                        provider=resolved.provider,
                        max_bytes=max_bytes,
                        deadline=deadline,
                        monotonic_clock=monotonic_clock,
                    )
                except ResponseTooLargeError:
                    _record_success(cache, resolved, was_probe=is_probe, probe_token=probe_token)
                    raise
                raw_status = getattr(handle, "status", None)
                if not isinstance(raw_status, int) and hasattr(handle, "getcode"):
                    raw_status = handle.getcode()
                status_code = raw_status if isinstance(raw_status, int) else 200
                headers = getattr(handle, "headers", None)
                expected_length = _expected_content_length(headers, request.get_method(), status_code)
                if expected_length is not None and len(body) < expected_length:
                    raise http.client.IncompleteRead(body, expected_length - len(body))
            _record_success(cache, resolved, was_probe=is_probe, probe_token=probe_token)
            return HttpResponse(status=status_code, body=body, headers=headers)
        except ResponseTooLargeError:
            raise
        except HTTPError as error:
            status_code = error.code
            is_retry_status = status_code in resolved.retry_statuses
            is_breaker_status = status_code in resolved.breaker_statuses
            if is_retry_status and attempt + 1 < effective_attempts:
                retry_after = _parse_retry_after(getattr(error, "headers", None))
                delay = compute_backoff(attempt, resolved, retry_after=retry_after, rng=rng)
                if _can_retry_within_budget(delay, deadline, monotonic_clock):
                    error.close()
                    provider_calls.add(
                        1,
                        {"provider": resolved.provider, "outcome": "retry", "code": f"http_{status_code}"},
                    )
                    logger.warning(
                        "Retrying transient provider HTTP error (provider=%s, status=%s, attempt=%s/%s, delay=%.3fs)",
                        resolved.provider,
                        status_code,
                        attempt + 1,
                        effective_attempts,
                        delay,
                    )
                    if delay > 0:
                        sleep(delay)
                    continue
            if is_breaker_status:
                _record_failure(
                    cache,
                    resolved,
                    was_probe=is_probe,
                    probe_token=probe_token,
                    wall_clock=wall_clock,
                )
            elif is_probe:
                # Non-5xx HTTP response proves the provider is reachable again.
                _record_success(cache, resolved, was_probe=True, probe_token=probe_token)
            raise
        except (URLError, TimeoutError, OSError, http.client.HTTPException) as error:
            if attempt + 1 < effective_attempts:
                delay = compute_backoff(attempt, resolved, rng=rng)
                if _can_retry_within_budget(delay, deadline, monotonic_clock):
                    provider_calls.add(
                        1,
                        {"provider": resolved.provider, "outcome": "retry", "code": type(error).__name__.lower()},
                    )
                    logger.warning(
                        "Retrying transient provider transport failure (provider=%s, error=%s, attempt=%s/%s, delay=%.3fs)",
                        resolved.provider,
                        type(error).__name__,
                        attempt + 1,
                        effective_attempts,
                        delay,
                    )
                    if delay > 0:
                        sleep(delay)
                    continue
            _record_failure(
                cache,
                resolved,
                was_probe=is_probe,
                probe_token=probe_token,
                wall_clock=wall_clock,
            )
            raise
        except Exception:
            if is_probe:
                _release_probe_lock(cache, resolved.provider, probe_token)
            raise

    raise RuntimeError("resilient_urlopen exhausted attempts unexpectedly.")
