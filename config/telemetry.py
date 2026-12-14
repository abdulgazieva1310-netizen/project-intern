"""OpenTelemetry for the API and the Celery worker (#69).

Off unless OTEL_EXPORTER_OTLP_ENDPOINT is set, so tests and local runs need no
collector. When on, every request, database query, Redis call, Celery task and
outgoing HTTP call (OpenAI, Resend, Google, Microsoft, S3) becomes a span in one
trace, metrics are exported every 15 s and log records carry the trace id.

Standard OTEL_* variables apply (OTEL_EXPORTER_OTLP_HEADERS for Grafana Cloud
auth, OTEL_RESOURCE_ATTRIBUTES, OTEL_SERVICE_NAME).
"""

from __future__ import annotations

import contextvars
import json
import logging
import os
from datetime import datetime, timezone

from opentelemetry import metrics, trace

_configured = False
current_user_id: contextvars.ContextVar[int | None] = contextvars.ContextVar("current_user_id", default=None)


def enabled(environ=os.environ) -> bool:
    return bool(environ.get("OTEL_EXPORTER_OTLP_ENDPOINT", "").strip())


def setup(service_name: str, environ=os.environ) -> bool:
    """Configure providers and instrumentations once per process. Returns True when on."""
    global _configured
    if _configured or not enabled(environ):
        return _configured
    from opentelemetry.exporter.otlp.proto.http.metric_exporter import OTLPMetricExporter
    from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
    from opentelemetry.instrumentation.celery import CeleryInstrumentor
    from opentelemetry.instrumentation.django import DjangoInstrumentor
    from opentelemetry.instrumentation.psycopg import PsycopgInstrumentor
    from opentelemetry.instrumentation.redis import RedisInstrumentor
    from opentelemetry.instrumentation.system_metrics import SystemMetricsInstrumentor
    from opentelemetry.instrumentation.urllib import URLLibInstrumentor
    from opentelemetry.sdk.metrics import MeterProvider
    from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import BatchSpanProcessor

    resource = Resource.create(
        {
            "service.name": environ.get("OTEL_SERVICE_NAME", service_name),
            "service.version": environ.get("APP_VERSION", "dev"),
            "deployment.environment": environ.get("APP_ENVIRONMENT", "local"),
        }
    )
    tracer_provider = TracerProvider(resource=resource)
    tracer_provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter()))
    trace.set_tracer_provider(tracer_provider)
    metrics.set_meter_provider(
        MeterProvider(
            resource=resource,
            metric_readers=[PeriodicExportingMetricReader(OTLPMetricExporter(), export_interval_millis=15000)],
        )
    )

    DjangoInstrumentor().instrument(request_hook=_request_hook, excluded_urls="api/health/")
    PsycopgInstrumentor().instrument(enable_commenter=False)
    RedisInstrumentor().instrument()
    URLLibInstrumentor().instrument()
    CeleryInstrumentor().instrument()
    # USE signals for this process: CPU, memory, threads, open files, GC.
    SystemMetricsInstrumentor(config=_PROCESS_METRICS).instrument()
    _configured = True
    return True


_PROCESS_METRICS = {
    "process.cpu.time": ["user", "system"],
    "process.cpu.utilization": None,
    "process.memory.usage": None,
    "process.memory.virtual": None,
    "process.thread.count": None,
    "process.open_file_descriptor.count": None,
    "process.runtime.gc_count": None,
}


def _request_hook(span, request):  # pragma: no cover - exercised through Django
    span.set_attribute("http.route.raw", request.path_info[:200])


def record_user(span, user) -> None:
    """Attach the numeric user id and role (never e-mail or name) to a span."""
    if user is not None and getattr(user, "is_authenticated", False):
        if span is not None and span.is_recording():
            span.set_attribute("enduser.id", str(user.pk))
            span.set_attribute("enduser.role", getattr(user, "role", ""))


class UserContextMiddleware:
    """Puts the authenticated user's id on the request span and on log records."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        # Session authentication: AuthenticationMiddleware already resolved the user.
        user = getattr(request, "user", None)
        authenticated = user is not None and getattr(user, "is_authenticated", False)
        token = current_user_id.set(user.pk if authenticated else None)
        try:
            record_user(trace.get_current_span(), user)
            return self.get_response(request)
        finally:
            current_user_id.reset(token)


class JsonFormatter(logging.Formatter):
    """One JSON object per line with trace_id, span_id and user_id for log/trace correlation."""

    def format(self, record: logging.LogRecord) -> str:
        span_context = trace.get_current_span().get_span_context()
        payload = {
            "time": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat(timespec="milliseconds"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "trace_id": format(span_context.trace_id, "032x") if span_context.is_valid else None,
            "span_id": format(span_context.span_id, "016x") if span_context.is_valid else None,
            "user_id": current_user_id.get(),
        }
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False)


_meter = metrics.get_meter("internradar")
provider_calls = _meter.create_counter(
    "internradar.provider.calls",
    description="Calls to external providers by provider and outcome (ok, error, fallback)",
)
