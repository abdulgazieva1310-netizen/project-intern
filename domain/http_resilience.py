"""Shared resilience primitives for outbound provider HTTP calls (#62).

Provides:
- Per-provider socket timeouts and bounded retry budgets
- Full-jitter exponential backoff (respecting bounded Retry-After headers)
- Redis-backed circuit breaker state via Django's default cache (shared across
  Gunicorn and Celery workers when REDIS_CACHE_URL is set, with deterministic
  LocMemCache fallback in local unit tests and fail-open handling on cache errors)
- Custom opener support (e.g., module-level urlopen mocks or NoRedirect for ATS)
- Request factory support (e.g., fresh AWS SigV4 signatures per S3 retry)
- Optional streaming responses and bounded non-streaming response reads
"""

from __future__ import annotations

from dataclasses import dataclass, replace
import logging
import random
import time
from typing import Any, Callable
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen as stdlib_urlopen

from django.conf import settings
from django.core.cache import caches

from config.telemetry import provider_calls

logger = logging.getLogger(__name__)

TRANSIENT_HTTP_STATUSES = frozenset({408, 429, 500, 502, 503, 504})
BREAKER_KEY_PREFIX = "http_resilience:cb:"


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
        if self.max_attempts < 1:
            raise ValueError("max_attempts must be at least 1.")
        if self.base_delay < 0 or self.max_delay < 0:
            raise ValueError("backoff delays must be non-negative.")
        if self.failure_threshold < 1:
            raise ValueError("failure_threshold must be at least 1.")
        if self.cooldown_seconds <= 0:
            raise ValueError("cooldown_seconds must be positive.")


DEFAULT_POLICIES: dict[str, ProviderPolicy] = {
    # Synchronous candidate-facing endpoint: stay well inside web worker latency
    # budgets and degrade quickly to rule-based matching on outage.
    "openai": ProviderPolicy(
        provider="openai",
        timeout=15.0,
        max_attempts=2,
        base_delay=0.25,
        max_delay=1.0,
        failure_threshold=5,
        cooldown_seconds=30.0,
    ),
    # Celery email delivery sends Idempotency-Key; bounded HTTP retries absorb
    # short blips before Celery's longer backoff handles sustained outages.
    "resend": ProviderPolicy(
        provider="resend",
        timeout=10.0,
        max_attempts=3,
        base_delay=0.2,
        max_delay=1.5,
        failure_threshold=5,
        cooldown_seconds=30.0,
    ),
    # Private CV storage: PUT/GET/DELETE are idempotent and re-signed per attempt.
    "s3": ProviderPolicy(
        provider="s3",
        timeout=15.0,
        max_attempts=3,
        base_delay=0.15,
        max_delay=1.0,
        failure_threshold=5,
        cooldown_seconds=20.0,
    ),
    # External calendars (post-MVP, implemented): bounded retries on idempotent
    # API calls and refresh flows; single-use OAuth code exchange sets retryable=False.
    "google_calendar": ProviderPolicy(
        provider="google_calendar",
        timeout=15.0,
        max_attempts=3,
        base_delay=0.25,
        max_delay=1.5,
        failure_threshold=5,
        cooldown_seconds=30.0,
    ),
    "microsoft_graph": ProviderPolicy(
        provider="microsoft_graph",
        timeout=15.0,
        max_attempts=3,
        base_delay=0.25,
        max_delay=1.5,
        failure_threshold=5,
        cooldown_seconds=30.0,
    ),
    # Ready for #60 ATS integration (Greenhouse/Lever with NoRedirect opener).
    "ats": ProviderPolicy(
        provider="ats",
        timeout=8.0,
        max_attempts=3,
        base_delay=0.25,
        max_delay=2.0,
        failure_threshold=5,
        cooldown_seconds=60.0,
    ),
}


def get_policy(provider: str) -> ProviderPolicy:
    """Resolve a provider policy, applying optional Django setting overrides."""
    base = DEFAULT_POLICIES.get(provider, ProviderPolicy(provider=provider))
    overrides = getattr(settings, "HTTP_RESILIENCE_POLICIES", None)
    if isinstance(overrides, dict) and isinstance(overrides.get(provider), dict):
        allowed = {
            "timeout",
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


def _breaker_key(provider: str) -> str:
    return f"{BREAKER_KEY_PREFIX}{provider}"


def _probe_key(provider: str) -> str:
    return f"{BREAKER_KEY_PREFIX}{provider}:probe"


def _state_ttl(policy: ProviderPolicy) -> int:
    return max(int(policy.cooldown_seconds * 10), 300)


def _probe_ttl(policy: ProviderPolicy) -> int:
    return max(int(policy.timeout) + 5, 10)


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
        raw = cache.get(_breaker_key(provider))
    except Exception:
        logger.warning("Circuit breaker read failed for provider=%s; failing open.", provider)
        return default
    if isinstance(raw, dict) and raw.get("state") in ("closed", "open", "half_open"):
        return {
            "state": raw["state"],
            "failures": int(raw.get("failures", 0)),
            "opened_at": raw.get("opened_at"),
        }
    return default


def _write_breaker(cache, provider: str, state: dict[str, Any], ttl: int) -> None:
    if cache is None:
        return
    try:
        cache.set(_breaker_key(provider), state, timeout=ttl)
    except Exception:
        logger.warning("Circuit breaker write failed for provider=%s; continuing fail-open.", provider)


def _acquire_probe_lock(cache, provider: str, ttl: int) -> bool:
    if cache is None:
        return True
    try:
        return bool(cache.add(_probe_key(provider), 1, timeout=ttl))
    except Exception:
        logger.warning("Circuit breaker probe lock failed for provider=%s; failing open.", provider)
        return True


def _release_probe_lock(cache, provider: str) -> None:
    if cache is None:
        return
    try:
        cache.delete(_probe_key(provider))
    except Exception:
        pass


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
        cache.delete(_breaker_key(provider))
        cache.delete(_probe_key(provider))
    except Exception:
        pass


def _parse_retry_after(headers: Any) -> float | None:
    if headers is None:
        return None
    getter = getattr(headers, "get", None)
    if getter is None:
        return None
    raw = getter("Retry-After")
    if raw is None:
        return None
    try:
        seconds = float(str(raw).strip())
    except ValueError:
        return None
    return seconds if seconds >= 0 else None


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


def _record_success(cache, policy: ProviderPolicy, *, was_probe: bool) -> None:
    state = _read_breaker(cache, policy.provider)
    if was_probe or state["state"] != "closed" or state["failures"] != 0:
        _write_breaker(
            cache,
            policy.provider,
            {"state": "closed", "failures": 0, "opened_at": None},
            _state_ttl(policy),
        )
        if was_probe or state["state"] != "closed":
            logger.info("Provider circuit closed after recovery (provider=%s)", policy.provider)
    if was_probe:
        _release_probe_lock(cache, policy.provider)


def _record_failure(
    cache,
    policy: ProviderPolicy,
    *,
    was_probe: bool,
    wall_clock: Callable[[], float],
) -> None:
    state = _read_breaker(cache, policy.provider)
    now = float(wall_clock())
    if was_probe:
        _write_breaker(
            cache,
            policy.provider,
            {"state": "open", "failures": max(state["failures"], policy.failure_threshold), "opened_at": now},
            _state_ttl(policy),
        )
        _release_probe_lock(cache, policy.provider)
        logger.warning(
            "Provider circuit re-opened after failed half-open probe (provider=%s, cooldown=%ss)",
            policy.provider,
            policy.cooldown_seconds,
        )
        return

    failures = state["failures"] + 1
    if failures >= policy.failure_threshold:
        _write_breaker(
            cache,
            policy.provider,
            {"state": "open", "failures": failures, "opened_at": now},
            _state_ttl(policy),
        )
        logger.warning(
            "Provider circuit opened (provider=%s, failures=%s, cooldown=%ss)",
            policy.provider,
            failures,
            policy.cooldown_seconds,
        )
    else:
        _write_breaker(
            cache,
            policy.provider,
            {"state": "closed", "failures": failures, "opened_at": None},
            _state_ttl(policy),
        )


def resilient_urlopen(
    provider: str,
    request_or_factory: Request | Callable[[], Request],
    *,
    policy: ProviderPolicy | None = None,
    opener: Callable[..., Any] | None = None,
    retryable: bool = True,
    stream: bool = False,
    max_bytes: int | None = None,
    sleep: Callable[[float], None] = time.sleep,
    rng: Callable[[float, float], float] = random.uniform,
    wall_clock: Callable[[], float] = time.time,
    cache_alias: str = "default",
) -> Any:
    """Execute an outbound HTTP call with timeout, retry+jitter, and circuit breaker.

    Parameters:
    - provider: Canonical provider name used for policy lookup, circuit breaker
      isolation, structured logs, and telemetry labels.
    - request_or_factory: A urllib Request or a zero-argument callable returning
      a fresh Request on each attempt (useful for SigV4-signed S3 requests).
    - opener: Transport callable matching ``urlopen(request, timeout=...)``.
      Supports custom openers (such as ``build_opener(NoRedirect()).open`` for
      ATS) and deterministic test doubles.
    - retryable: Set False for non-idempotent requests (e.g., single-use OAuth
      authorization code exchanges) so only one attempt is made while still
      enforcing timeouts and circuit breaking.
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
        if not _acquire_probe_lock(cache, resolved.provider, _probe_ttl(resolved)):
            provider_calls.add(1, {"provider": resolved.provider, "outcome": "circuit_open", "code": "circuit_open"})
            raise CircuitOpenError(resolved.provider, retry_after=1.0)
        is_probe = True

    attempts = 1 if (not retryable or is_probe) else resolved.max_attempts

    for attempt in range(attempts):
        request = request_or_factory() if callable(request_or_factory) else request_or_factory
        try:
            response = transport(request, timeout=resolved.timeout)
            if stream:
                _record_success(cache, resolved, was_probe=is_probe)
                return response
            with response as handle:
                if max_bytes is not None:
                    body = handle.read(max_bytes + 1)
                    if len(body) > max_bytes:
                        _record_success(cache, resolved, was_probe=is_probe)
                        raise ResponseTooLargeError(resolved.provider, max_bytes)
                else:
                    body = handle.read()
                raw_status = getattr(handle, "status", None)
                if not isinstance(raw_status, int) and hasattr(handle, "getcode"):
                    raw_status = handle.getcode()
                status_code = raw_status if isinstance(raw_status, int) else 200
                headers = getattr(handle, "headers", None)
            _record_success(cache, resolved, was_probe=is_probe)
            return HttpResponse(status=status_code, body=body, headers=headers)
        except ResponseTooLargeError:
            raise
        except HTTPError as error:
            status_code = error.code
            is_retry_status = status_code in resolved.retry_statuses
            is_breaker_status = status_code in resolved.breaker_statuses
            if is_retry_status and attempt + 1 < attempts:
                retry_after = _parse_retry_after(getattr(error, "headers", None))
                error.close()
                delay = compute_backoff(attempt, resolved, retry_after=retry_after, rng=rng)
                provider_calls.add(
                    1,
                    {"provider": resolved.provider, "outcome": "retry", "code": f"http_{status_code}"},
                )
                logger.warning(
                    "Retrying transient provider HTTP error (provider=%s, status=%s, attempt=%s/%s, delay=%.3fs)",
                    resolved.provider,
                    status_code,
                    attempt + 1,
                    attempts,
                    delay,
                )
                if delay > 0:
                    sleep(delay)
                continue
            if is_breaker_status:
                _record_failure(cache, resolved, was_probe=is_probe, wall_clock=wall_clock)
            elif is_probe:
                # Non-5xx HTTP response proves the provider is reachable again.
                _record_success(cache, resolved, was_probe=True)
            raise
        except (URLError, TimeoutError, OSError) as error:
            if attempt + 1 < attempts:
                delay = compute_backoff(attempt, resolved, rng=rng)
                provider_calls.add(
                    1,
                    {"provider": resolved.provider, "outcome": "retry", "code": type(error).__name__.lower()},
                )
                logger.warning(
                    "Retrying transient provider transport failure (provider=%s, error=%s, attempt=%s/%s, delay=%.3fs)",
                    resolved.provider,
                    type(error).__name__,
                    attempt + 1,
                    attempts,
                    delay,
                )
                if delay > 0:
                    sleep(delay)
                continue
            _record_failure(cache, resolved, was_probe=is_probe, wall_clock=wall_clock)
            raise
        except Exception:
            if is_probe:
                _release_probe_lock(cache, resolved.provider)
            raise

    raise RuntimeError("resilient_urlopen exhausted attempts unexpectedly.")
