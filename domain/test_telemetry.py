import json
import logging

from django.test import SimpleTestCase, TestCase
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from config import telemetry
from domain.models import User


def _record(message="hello"):
    return logging.LogRecord("domain.test", logging.WARNING, __file__, 1, message, None, None)


class TelemetrySwitchTests(SimpleTestCase):
    def test_off_without_an_otlp_endpoint(self):
        self.assertFalse(telemetry.enabled({}))
        self.assertFalse(telemetry.enabled({"OTEL_EXPORTER_OTLP_ENDPOINT": "  "}))
        self.assertTrue(telemetry.enabled({"OTEL_EXPORTER_OTLP_ENDPOINT": "http://collector:4318"}))

    def test_setup_is_a_no_op_when_off(self):
        self.assertFalse(telemetry.setup("internradar-api", environ={}))


class JsonLogTests(SimpleTestCase):
    def test_log_line_is_json_with_trace_and_user_ids(self):
        provider = TracerProvider()
        tracer = provider.get_tracer("test")
        token = telemetry.current_user_id.set(42)
        try:
            with tracer.start_as_current_span("request") as span:
                line = telemetry.JsonFormatter().format(_record("provider failed (code=timeout)"))
                expected_trace = format(span.get_span_context().trace_id, "032x")
        finally:
            telemetry.current_user_id.reset(token)
        payload = json.loads(line)
        self.assertEqual(payload["trace_id"], expected_trace)
        self.assertEqual(len(payload["span_id"]), 16)
        self.assertEqual(payload["user_id"], 42)
        self.assertEqual(payload["level"], "WARNING")
        self.assertEqual(payload["message"], "provider failed (code=timeout)")

    def test_log_line_outside_a_request_has_null_ids(self):
        payload = json.loads(telemetry.JsonFormatter().format(_record()))
        self.assertIsNone(payload["trace_id"])
        self.assertIsNone(payload["user_id"])


class UserOnSpanTests(TestCase):
    def setUp(self):
        self.exporter = InMemorySpanExporter()
        self.provider = TracerProvider()
        self.provider.add_span_processor(SimpleSpanProcessor(self.exporter))

    def test_span_gets_numeric_user_id_and_role_but_no_email(self):
        user = User.objects.create_user(
            "person@example.com", "a strong password 123", role=User.Role.CANDIDATE, email_verified=True
        )
        with self.provider.get_tracer("test").start_as_current_span("request") as span:
            telemetry.record_user(span, user)
        attributes = dict(self.exporter.get_finished_spans()[0].attributes)
        self.assertEqual(attributes["enduser.id"], str(user.pk))
        self.assertEqual(attributes["enduser.role"], User.Role.CANDIDATE)
        self.assertNotIn("person@example.com", json.dumps(attributes))

    def test_anonymous_user_is_not_recorded(self):
        with self.provider.get_tracer("test").start_as_current_span("request") as span:
            telemetry.record_user(span, None)
        self.assertNotIn("enduser.id", dict(self.exporter.get_finished_spans()[0].attributes))

    def test_middleware_clears_the_user_after_the_request(self):
        self.client.get("/api/health/")
        self.assertIsNone(telemetry.current_user_id.get())
