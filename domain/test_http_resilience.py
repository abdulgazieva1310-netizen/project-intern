"""Deterministic tests for timeouts, retries with jitter, and Redis circuit breakers (#62)."""

from datetime import timedelta
from io import BytesIO
import json
from pathlib import Path
import re
from unittest.mock import MagicMock, patch
from urllib.error import HTTPError, URLError
from urllib.request import Request

from celery.exceptions import Retry
from cryptography.fernet import Fernet
from django.conf import settings
from django.core.cache import cache
from django.core.exceptions import ImproperlyConfigured
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from config.emailing import EmailProviderError, send_with_resend
from domain.document_storage import ObjectStorageError, open_object, put_object
from domain.google_calendar import (
    GoogleCalendarError,
    complete_authorization,
    sync_interview as sync_google_interview,
)
from domain.http_resilience import (
    CircuitOpenError,
    ProviderPolicy,
    ResponseTooLargeError,
    compute_backoff,
    get_circuit_state,
    get_policy,
    reset_circuit,
    resilient_urlopen,
)
from domain.microsoft_calendar import (
    MicrosoftCalendarError,
    complete_microsoft_authorization,
    sync_interview as sync_microsoft_interview,
)
from domain.models import (
    Application,
    CalendarConnection,
    CandidateDocument,
    CandidateProfile,
    Company,
    EmailDelivery,
    EmployerMembership,
    Interview,
    User,
    Vacancy,
)
from domain.skills_matching import match_candidate_to_vacancy
from domain.tasks import send_email_delivery

PDF = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 1 >>\nstartxref\n29\n%%EOF"


class FakeHTTPResponse:
    def __init__(self, body=b"{}", status=200, headers=None):
        self._stream = BytesIO(body)
        self.status = status
        self.headers = headers or {}
        self.closed = False

    def read(self, amt=-1):
        return self._stream.read(amt)

    def close(self):
        self.closed = True

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()
        return False


def make_http_error(url, code, body=b"{}", headers=None):
    return HTTPError(url, code, f"HTTP {code}", headers or {}, BytesIO(body))


class HttpResilienceUnitTests(TestCase):
    def setUp(self):
        cache.clear()

    def tearDown(self):
        cache.clear()

    def test_enforces_timeout_and_returns_materialized_response(self):
        policy = ProviderPolicy(provider="unit_ok", timeout=7.5, max_attempts=2)
        seen = {}

        def fake_opener(request, timeout=None):
            seen["url"] = request.full_url
            seen["timeout"] = timeout
            return FakeHTTPResponse(b'{"ok":true}', status=201, headers={"X-Test": "1"})

        response = resilient_urlopen(
            "unit_ok",
            Request("https://provider.example/resource"),
            policy=policy,
            opener=fake_opener,
        )

        self.assertEqual(seen, {"url": "https://provider.example/resource", "timeout": 7.5})
        self.assertEqual(response.status, 201)
        self.assertEqual(response.body, b'{"ok":true}')
        self.assertEqual(get_circuit_state("unit_ok", policy=policy)["state"], "closed")

    def test_retries_slow_and_flapping_provider_with_bounded_jittered_backoff(self):
        policy = ProviderPolicy(
            provider="unit_flap",
            timeout=5.0,
            max_attempts=3,
            base_delay=0.25,
            max_delay=1.0,
            failure_threshold=2,
        )
        attempts = []
        sleeps = []

        def fake_opener(request, timeout=None):
            attempts.append(timeout)
            if len(attempts) == 1:
                raise TimeoutError("read timed out")
            if len(attempts) == 2:
                raise make_http_error(request.full_url, 503)
            return FakeHTTPResponse(b"recovered", status=200)

        # Deterministic midpoint RNG: 50% of cap (0.25 -> 0.125, 0.50 -> 0.25)
        response = resilient_urlopen(
            "unit_flap",
            Request("https://provider.example/flapping"),
            policy=policy,
            opener=fake_opener,
            sleep=sleeps.append,
            rng=lambda low, high: (low + high) / 2.0,
        )

        self.assertEqual(response.body, b"recovered")
        self.assertEqual(attempts, [5.0, 5.0, 5.0])
        self.assertEqual(sleeps, [0.125, 0.25])
        state = get_circuit_state("unit_flap", policy=policy)
        self.assertEqual(state["state"], "closed")
        self.assertEqual(state["failures"], 0)

    def test_respects_bounded_retry_after_without_exceeding_max_delay(self):
        policy = ProviderPolicy(
            provider="unit_429",
            max_attempts=2,
            base_delay=0.2,
            max_delay=1.25,
        )
        sleeps = []
        calls = 0

        def fake_opener(request, timeout=None):
            nonlocal calls
            calls += 1
            if calls == 1:
                raise make_http_error(request.full_url, 429, headers={"Retry-After": "120"})
            return FakeHTTPResponse(b"ok", status=200)

        response = resilient_urlopen(
            "unit_429",
            Request("https://provider.example/rate-limited"),
            policy=policy,
            opener=fake_opener,
            sleep=sleeps.append,
            rng=lambda _low, _high: 0.05,
        )

        self.assertEqual(response.body, b"ok")
        self.assertEqual(calls, 2)
        self.assertEqual(sleeps, [1.25])
        self.assertEqual(compute_backoff(5, policy, rng=lambda _l, h: h), 1.25)

    def test_client_4xx_is_not_retried_and_does_not_trip_circuit_breaker(self):
        policy = ProviderPolicy(provider="unit_4xx", max_attempts=3, failure_threshold=2)
        calls = 0

        def fake_opener(request, timeout=None):
            nonlocal calls
            calls += 1
            raise make_http_error(request.full_url, 404)

        for _ in range(3):
            with self.assertRaises(HTTPError) as raised:
                resilient_urlopen(
                    "unit_4xx",
                    Request("https://provider.example/missing"),
                    policy=policy,
                    opener=fake_opener,
                    sleep=lambda _: None,
                )
            self.assertEqual(raised.exception.code, 404)
            raised.exception.close()

        self.assertEqual(calls, 3)
        state = get_circuit_state("unit_4xx", policy=policy)
        self.assertEqual(state["state"], "closed")
        self.assertEqual(state["failures"], 0)

    def test_non_retryable_call_makes_single_attempt_and_still_counts_toward_breaker(self):
        policy = ProviderPolicy(provider="unit_noretry", max_attempts=3, failure_threshold=2)
        calls = 0

        def fake_opener(request, timeout=None):
            nonlocal calls
            calls += 1
            raise URLError("connection refused")

        with self.assertRaises(URLError):
            resilient_urlopen(
                "unit_noretry",
                Request("https://provider.example/token"),
                policy=policy,
                opener=fake_opener,
                retryable=False,
                sleep=lambda _: None,
            )
        self.assertEqual(calls, 1)
        self.assertEqual(get_circuit_state("unit_noretry", policy=policy)["failures"], 1)

    def test_circuit_opens_after_threshold_short_circuits_and_closes_after_cooldown(self):
        policy = ProviderPolicy(
            provider="unit_breaker",
            max_attempts=2,
            base_delay=0.0,
            max_delay=0.0,
            failure_threshold=3,
            cooldown_seconds=30.0,
        )
        now = [1000.0]
        calls = 0
        healthy = False

        def fake_opener(request, timeout=None):
            nonlocal calls
            calls += 1
            if not healthy:
                raise TimeoutError("slow provider")
            return FakeHTTPResponse(b"healthy", status=200)

        # 3 failed logical calls (each exhausts max_attempts=2 -> 6 opener calls total)
        for expected_failures in (1, 2, 3):
            with self.assertRaises(TimeoutError):
                resilient_urlopen(
                    "unit_breaker",
                    Request("https://provider.example/down"),
                    policy=policy,
                    opener=fake_opener,
                    sleep=lambda _: None,
                    wall_clock=lambda: now[0],
                )
            state = get_circuit_state("unit_breaker", policy=policy, wall_clock=lambda: now[0])
            self.assertEqual(state["failures"], expected_failures)

        self.assertEqual(calls, 6)
        self.assertEqual(get_circuit_state("unit_breaker", policy=policy, wall_clock=lambda: now[0])["state"], "open")

        # While open, calls fail fast without touching the network
        now[0] += 10.0
        with self.assertRaises(CircuitOpenError) as raised:
            resilient_urlopen(
                "unit_breaker",
                Request("https://provider.example/down"),
                policy=policy,
                opener=fake_opener,
                sleep=lambda _: None,
                wall_clock=lambda: now[0],
            )
        self.assertEqual(calls, 6)
        self.assertAlmostEqual(raised.exception.retry_after, 20.0)

        # After cooldown elapses, one probe succeeds and closes the circuit
        now[0] += 21.0
        healthy = True
        response = resilient_urlopen(
            "unit_breaker",
            Request("https://provider.example/down"),
            policy=policy,
            opener=fake_opener,
            sleep=lambda _: None,
            wall_clock=lambda: now[0],
        )
        self.assertEqual(response.body, b"healthy")
        self.assertEqual(calls, 7)
        recovered = get_circuit_state("unit_breaker", policy=policy, wall_clock=lambda: now[0])
        self.assertEqual(recovered["state"], "closed")
        self.assertEqual(recovered["failures"], 0)

    def test_failed_half_open_probe_reopens_circuit_and_probe_lock_blocks_stampede(self):
        policy = ProviderPolicy(
            provider="unit_halfopen",
            max_attempts=3,
            base_delay=0.0,
            max_delay=0.0,
            failure_threshold=1,
            cooldown_seconds=20.0,
        )
        now = [500.0]
        calls = 0

        def always_down(request, timeout=None):
            nonlocal calls
            calls += 1
            raise URLError("still down")

        # Trip circuit
        with self.assertRaises(URLError):
            resilient_urlopen(
                "unit_halfopen",
                Request("https://provider.example/down"),
                policy=policy,
                opener=always_down,
                sleep=lambda _: None,
                wall_clock=lambda: now[0],
            )
        self.assertEqual(calls, 3)

        # Advance past cooldown; half-open probe makes only 1 attempt and re-opens immediately
        now[0] += 25.0
        with self.assertRaises(URLError):
            resilient_urlopen(
                "unit_halfopen",
                Request("https://provider.example/down"),
                policy=policy,
                opener=always_down,
                sleep=lambda _: None,
                wall_clock=lambda: now[0],
            )
        self.assertEqual(calls, 4)
        self.assertEqual(
            get_circuit_state("unit_halfopen", policy=policy, wall_clock=lambda: now[0])["state"],
            "open",
        )

        # Simulate another worker holding the half-open probe lock
        now[0] += 25.0
        cache.add("http_resilience:cb:unit_halfopen:probe", 1, timeout=30)
        with self.assertRaises(CircuitOpenError):
            resilient_urlopen(
                "unit_halfopen",
                Request("https://provider.example/down"),
                policy=policy,
                opener=always_down,
                sleep=lambda _: None,
                wall_clock=lambda: now[0],
            )
        self.assertEqual(calls, 4)

    def test_cache_backend_error_fails_open_without_breaking_http_call(self):
        policy = ProviderPolicy(provider="unit_cache_err", max_attempts=1)
        broken_cache = MagicMock()
        broken_cache.get.side_effect = RuntimeError("redis down")
        broken_cache.set.side_effect = RuntimeError("redis down")

        with patch("domain.http_resilience._safe_cache", return_value=broken_cache):
            response = resilient_urlopen(
                "unit_cache_err",
                Request("https://provider.example/ok"),
                policy=policy,
                opener=lambda req, timeout=None: FakeHTTPResponse(b"ok"),
            )
        self.assertEqual(response.body, b"ok")

    def test_custom_no_redirect_opener_and_max_bytes_guard_ready_for_ats(self):
        """Verifies transport features required by #60 ATS client integration."""
        policy = get_policy("ats")
        seen = []

        def no_redirect_opener(request, timeout=None):
            seen.append((request.full_url, timeout))
            if "oversized" in request.full_url:
                return FakeHTTPResponse(b"x" * 32, status=200)
            return FakeHTTPResponse(b'{"jobs":[]}', status=200)

        ok = resilient_urlopen(
            "ats",
            Request("https://boards-api.greenhouse.io/v1/boards/demo/jobs?content=true"),
            policy=policy,
            opener=no_redirect_opener,
            max_bytes=64,
        )
        self.assertEqual(ok.body, b'{"jobs":[]}')
        self.assertEqual(seen[0][1], 8.0)

        with self.assertRaises(ResponseTooLargeError):
            resilient_urlopen(
                "ats",
                Request("https://boards-api.greenhouse.io/v1/boards/oversized/jobs?content=true"),
                policy=policy,
                opener=no_redirect_opener,
                max_bytes=16,
            )
        # Oversized payload must not retry or trip circuit breaker
        self.assertEqual(len(seen), 2)
        self.assertEqual(get_circuit_state("ats", policy=policy)["state"], "closed")

    @override_settings(HTTP_RESILIENCE_POLICIES={"openai": {"timeout": 4.0, "failure_threshold": 2}})
    def test_settings_override_merges_with_provider_defaults(self):
        policy = get_policy("openai")
        self.assertEqual(policy.timeout, 4.0)
        self.assertEqual(policy.failure_threshold, 2)
        self.assertEqual(policy.max_attempts, 2)

    def test_all_implemented_provider_modules_route_through_resilient_urlopen(self):
        root = Path(__file__).resolve().parent.parent
        provider_files = (
            root / "config" / "emailing.py",
            root / "domain" / "skills_matching.py",
            root / "domain" / "document_storage.py",
            root / "domain" / "google_calendar.py",
            root / "domain" / "microsoft_calendar.py",
        )
        direct_urlopen = re.compile(r"(?<!resilient_)\burlopen\s*\(")
        for path in provider_files:
            source = path.read_text(encoding="utf-8")
            self.assertIn("resilient_urlopen(", source, f"{path.name} must use resilient_urlopen")
            self.assertIsNone(
                direct_urlopen.search(source),
                f"{path.name} still contains a direct urlopen(...) call",
            )


class ProviderResilienceIntegrationTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.candidate = User.objects.create_user(
            "resilience-candidate@example.test",
            role=User.Role.CANDIDATE,
            email_verified=True,
        )
        self.employer = User.objects.create_user(
            "resilience-employer@example.test",
            role=User.Role.EMPLOYER,
            email_verified=True,
        )
        self.company = Company.objects.create(
            name="Resilience Co",
            verification_status=Company.VerificationStatus.VERIFIED,
            approval_status=Company.ApprovalStatus.APPROVED,
        )
        EmployerMembership.objects.create(
            user=self.employer,
            company=self.company,
            role=EmployerMembership.PermissionRole.OWNER,
            is_active=True,
        )
        self.vacancy = Vacancy.objects.create(
            company=self.company,
            created_by=self.employer,
            title="Backend Intern",
            description="Build reliable services.",
            required_skills=["Python", "Django"],
            opportunity_type=Vacancy.OpportunityType.INTERNSHIP,
            work_format=Vacancy.WorkFormat.REMOTE,
            employment_type=Vacancy.EmploymentType.FULL_TIME,
            application_deadline=timezone.localdate() + timedelta(days=7),
            status=Vacancy.Status.APPROVED,
        )
        CandidateProfile.objects.create(user=self.candidate, skills=["Python"])

    def tearDown(self):
        cache.clear()

    @override_settings(
        OPENAI_API_KEY="server-side-test-key",
        HTTP_RESILIENCE_POLICIES={"openai": {"max_attempts": 2, "base_delay": 0.0, "max_delay": 0.0, "failure_threshold": 2, "cooldown_seconds": 30.0}},
    )
    def test_openai_flapping_recovers_and_outage_falls_back_with_circuit_breaker(self):
        ai_payload = json.dumps({
            "output": [{
                "type": "message",
                "content": [{
                    "type": "output_text",
                    "text": json.dumps({
                        "match_level": "moderate",
                        "matched_skills": ["Python"],
                        "skill_gaps": ["Django"],
                        "explanation": "Matches Python; Django remaining.",
                    }),
                }],
            }],
        }).encode("utf-8")

        # 1) Flapping OpenAI: timeout on attempt 1, succeeds on attempt 2
        with patch(
            "domain.skills_matching.urlopen",
            side_effect=[TimeoutError("slow"), FakeHTTPResponse(ai_payload)],
        ) as mocked:
            flapping_result = match_candidate_to_vacancy(["Python"], ["Python", "Django"])
        self.assertEqual(flapping_result["source"], "ai")
        self.assertEqual(mocked.call_count, 2)

        # 2) Down OpenAI: trips circuit after 2 failed calls and falls back cleanly on API endpoint
        self.client.force_authenticate(self.candidate)
        url = reverse("candidate-vacancy-match", args=(self.vacancy.pk,))
        with patch("domain.skills_matching.urlopen", side_effect=TimeoutError("outage")) as mocked:
            first = self.client.post(url, {}, format="json")
            second = self.client.post(url, {}, format="json")
            # 3rd call hits open circuit -> zero additional urlopen calls, still returns 200 rule_based
            third = self.client.post(url, {}, format="json")

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(third.status_code, 200)
        self.assertEqual(first.data["source"], "rule_based")
        self.assertEqual(third.data["source"], "rule_based")
        self.assertEqual(mocked.call_count, 4)  # 2 calls * 2 attempts; 3rd short-circuited
        self.assertEqual(get_circuit_state("openai")["state"], "open")

        # 3) Reset / cooldown recovery restores AI responses
        reset_circuit("openai")
        with patch("domain.skills_matching.urlopen", return_value=FakeHTTPResponse(ai_payload)):
            recovered = self.client.post(url, {}, format="json")
        self.assertEqual(recovered.status_code, 200)
        self.assertEqual(recovered.data["source"], "ai")

    @override_settings(
        RESEND_API_KEY="server-side-test-key",
        HTTP_RESILIENCE_POLICIES={"resend": {"max_attempts": 2, "base_delay": 0.0, "max_delay": 0.0, "failure_threshold": 2, "cooldown_seconds": 30.0}},
    )
    def test_resend_retries_flapping_handles_timeout_and_queues_retry_when_circuit_open(self):
        # Flapping: 503 then 200 with same idempotency key
        with patch(
            "config.emailing.urlopen",
            side_effect=[
                make_http_error("https://api.resend.com/emails", 503),
                FakeHTTPResponse(b'{"id":"msg-42"}'),
            ],
        ) as mocked:
            message_id = send_with_resend(
                recipient="candidate@example.test",
                subject="Status",
                body="Updated",
                idempotency_key="idem-42",
            )
        self.assertEqual(message_id, "msg-42")
        self.assertEqual(mocked.call_count, 2)

        # TimeoutError (previously uncaught!) trips circuit after 2 failed calls
        with patch("config.emailing.urlopen", side_effect=TimeoutError("socket timeout")) as mocked:
            for _ in range(2):
                with self.assertRaises(EmailProviderError) as raised:
                    send_with_resend(
                        recipient="candidate@example.test",
                        subject="Status",
                        body="Secret text",
                        idempotency_key="idem-down",
                    )
                self.assertTrue(raised.exception.transient)
                self.assertEqual(raised.exception.code, "resend_unreachable")

            # Circuit is now open: Celery delivery task gets transient resend_circuit_open and retries
            delivery = EmailDelivery.objects.create(
                recipient_email="candidate@example.test",
                event_type=EmailDelivery.EventType.APPLICATION_STATUS_CHANGED,
                event_key="circuit-open-test",
            )
            with patch("domain.tasks.send_email_delivery.retry", side_effect=Retry()) as celery_retry:
                with self.assertRaises(Retry):
                    send_email_delivery.run(delivery.pk, "Status", "Body")

        self.assertEqual(mocked.call_count, 4)  # Celery call did NOT hit urlopen while circuit open
        delivery.refresh_from_db()
        self.assertEqual(delivery.status, EmailDelivery.Status.RETRYING)
        self.assertEqual(delivery.last_error_code, "resend_circuit_open")
        celery_retry.assert_called_once()

    @override_settings(
        S3_ENDPOINT_URL="http://minio:9000",
        S3_BUCKET="private-cvs",
        S3_ACCESS_KEY_ID="test-key",
        S3_SECRET_ACCESS_KEY="test-secret",
        S3_REGION="us-east-1",
        HTTP_RESILIENCE_POLICIES={"s3": {"max_attempts": 2, "base_delay": 0.0, "max_delay": 0.0, "failure_threshold": 2, "cooldown_seconds": 30.0}},
    )
    def test_s3_retries_flapping_streams_cleanly_and_returns_503_when_circuit_open(self):
        # 1) Flapping PUT re-signs and succeeds
        with patch(
            "domain.document_storage.urlopen",
            side_effect=[TimeoutError("slow s3"), FakeHTTPResponse(b"", status=200)],
        ) as mocked:
            put_object("candidate-documents/retry-key", PDF)
        self.assertEqual(mocked.call_count, 2)

        # 2) Flapping streaming GET retries and returns live unclosed handle
        live_stream = FakeHTTPResponse(PDF, status=200)
        with patch(
            "domain.document_storage.urlopen",
            side_effect=[make_http_error("http://minio:9000/private-cvs/k", 503), live_stream],
        ):
            handle = open_object("candidate-documents/retry-key")
        self.assertFalse(handle.closed)
        self.assertEqual(handle.read(), PDF)
        handle.close()

        # 3) Sustained S3 outage opens circuit -> candidate & employer APIs fail fast with 503
        self.client.force_authenticate(self.candidate)
        upload_url = reverse("candidate-documents")
        with patch("domain.document_storage.urlopen", side_effect=URLError("s3 down")) as mocked:
            r1 = self.client.post(upload_url, {"file": SimpleUploadedFile("cv.pdf", PDF)}, format="multipart")
            r2 = self.client.post(upload_url, {"file": SimpleUploadedFile("cv.pdf", PDF)}, format="multipart")
            # 3rd upload hits open circuit -> zero additional urlopen calls
            r3 = self.client.post(upload_url, {"file": SimpleUploadedFile("cv.pdf", PDF)}, format="multipart")

        self.assertEqual((r1.status_code, r2.status_code, r3.status_code), (503, 503, 503))
        self.assertEqual(mocked.call_count, 4)
        self.assertFalse(CandidateDocument.objects.exists())

        # Employer CV download also gets bounded 503 while circuit is open
        doc = CandidateDocument.objects.create(
            user=self.candidate,
            object_key="candidate-documents/existing",
            filename="cv.pdf",
            content_type="application/pdf",
            size=len(PDF),
        )
        application = Application.objects.create(
            candidate=self.candidate,
            vacancy=self.vacancy,
            cv_document=doc,
        )
        self.client.force_authenticate(self.employer)
        cv_url = reverse("employer-application-cv", args=(self.company.pk, application.pk))
        with patch("domain.document_storage.urlopen") as mocked:
            employer_download = self.client.get(cv_url)
        self.assertEqual(employer_download.status_code, 503)
        mocked.assert_not_called()

        # After cooldown/recovery, candidate upload and employer download succeed again
        reset_circuit("s3")
        self.client.force_authenticate(self.candidate)
        with patch("domain.document_storage.urlopen", return_value=FakeHTTPResponse(b"", status=200)):
            recovered_upload = self.client.post(
                upload_url, {"file": SimpleUploadedFile("recovered.pdf", PDF)}, format="multipart"
            )
        self.assertEqual(recovered_upload.status_code, 201)
        self.client.force_authenticate(self.employer)
        with patch("domain.document_storage.urlopen", return_value=FakeHTTPResponse(PDF, status=200)):
            recovered_download = self.client.get(cv_url)
        self.assertEqual(recovered_download.status_code, 200)
        self.assertEqual(b"".join(recovered_download.streaming_content), PDF)

        # Misconfiguration must never trip circuit breaker
        reset_circuit("s3")
        with override_settings(S3_ENDPOINT_URL=""):
            with self.assertRaises(ImproperlyConfigured):
                put_object("candidate-documents/k", PDF)
        self.assertEqual(get_circuit_state("s3")["failures"], 0)

    @override_settings(
        GOOGLE_CALENDAR_CLIENT_ID="google-id",
        GOOGLE_CALENDAR_CLIENT_SECRET="google-secret",
        GOOGLE_CALENDAR_REDIRECT_URI="http://localhost:8000/api/calendar/google/callback/",
        CALENDAR_CREDENTIALS_ENCRYPTION_KEY=Fernet.generate_key().decode("ascii"),
        HTTP_RESILIENCE_POLICIES={"google_calendar": {"max_attempts": 2, "base_delay": 0.0, "max_delay": 0.0, "failure_threshold": 2, "cooldown_seconds": 30.0}},
    )
    def test_google_calendar_non_retryable_oauth_code_and_circuit_breaker_sync(self):
        # Single-use authorization code exchange must NOT retry on 503
        with patch(
            "domain.google_calendar.urlopen",
            side_effect=make_http_error("https://oauth2.googleapis.com/token", 503),
        ) as mocked:
            with self.assertRaises(GoogleCalendarError) as raised:
                complete_authorization("one-time-code")
        self.assertEqual(raised.exception.code, "authorization_failed")
        self.assertEqual(mocked.call_count, 1)

        # Second failure opens circuit; sync_interview records provider_circuit_open and re-raises for Celery retry
        with patch("domain.google_calendar.urlopen", side_effect=TimeoutError("google down")):
            with self.assertRaises(GoogleCalendarError):
                complete_authorization("second-code")
        self.assertEqual(get_circuit_state("google_calendar")["state"], "open")

        doc = CandidateDocument.objects.create(
            user=self.candidate,
            object_key="candidate-documents/g",
            filename="cv.pdf",
            content_type="application/pdf",
            size=len(PDF),
        )
        application = Application.objects.create(candidate=self.candidate, vacancy=self.vacancy, cv_document=doc)
        interview = Interview.objects.create(
            application=application,
            created_by=self.employer,
            start_at=timezone.now() + timedelta(days=2),
            end_at=timezone.now() + timedelta(days=2, hours=1),
            timezone_name="Asia/Almaty",
        )
        cipher = Fernet(settings.CALENDAR_CREDENTIALS_ENCRYPTION_KEY.encode("ascii"))
        encrypted = cipher.encrypt(json.dumps({
            "access_token": "tok",
            "refresh_token": "ref",
            "expires_at": timezone.now().timestamp() + 3600,
        }).encode("utf-8"))
        conn = CalendarConnection.objects.create(
            user=self.candidate,
            provider=CalendarConnection.Provider.GOOGLE,
            provider_account_id="sub-1",
            state=CalendarConnection.State.ACTIVE,
            encrypted_credentials=encrypted,
        )

        with patch("domain.google_calendar.urlopen") as mocked:
            with self.assertRaises(GoogleCalendarError) as raised:
                sync_google_interview(conn.pk, interview.pk)
        mocked.assert_not_called()
        self.assertEqual(raised.exception.code, "provider_circuit_open")
        conn.refresh_from_db()
        self.assertEqual(conn.sync_status, "error")
        self.assertEqual(conn.last_sync_error, "provider_circuit_open")

        # User-visible disconnect endpoint fails fast with 503 while circuit is open, then recovers (204)
        self.client.force_authenticate(self.candidate)
        disconnect_url = reverse("google-calendar-disconnect")
        with patch("domain.google_calendar.urlopen") as mocked:
            failed_disconnect = self.client.delete(disconnect_url)
        self.assertEqual(failed_disconnect.status_code, 503)
        mocked.assert_not_called()

        reset_circuit("google_calendar")
        with patch("domain.google_calendar.urlopen", return_value=FakeHTTPResponse(b"{}", status=200)):
            recovered_disconnect = self.client.delete(disconnect_url)
        self.assertEqual(recovered_disconnect.status_code, 204)

    @override_settings(
        MICROSOFT_GRAPH_CLIENT_ID="ms-id",
        MICROSOFT_GRAPH_CLIENT_SECRET="ms-secret",
        MICROSOFT_GRAPH_TENANT="common",
        MICROSOFT_GRAPH_REDIRECT_URI="http://localhost:8000/api/calendar/microsoft/callback/",
        CALENDAR_CREDENTIALS_ENCRYPTION_KEY=Fernet.generate_key().decode("ascii"),
        HTTP_RESILIENCE_POLICIES={"microsoft_graph": {"max_attempts": 2, "base_delay": 0.0, "max_delay": 0.0, "failure_threshold": 2, "cooldown_seconds": 30.0}},
    )
    def test_microsoft_graph_non_retryable_oauth_code_and_circuit_breaker_sync(self):
        # Single-use authorization code exchange makes 1 attempt only
        with patch(
            "domain.microsoft_calendar.urlopen",
            side_effect=make_http_error("https://login.microsoftonline.com/common/oauth2/v2.0/token", 503),
        ) as mocked:
            with self.assertRaises(MicrosoftCalendarError) as raised:
                complete_microsoft_authorization("one-time-ms-code")
        self.assertEqual(raised.exception.code, "authorization_failed")
        self.assertEqual(mocked.call_count, 1)

        with patch("domain.microsoft_calendar.urlopen", side_effect=TimeoutError("ms down")):
            with self.assertRaises(MicrosoftCalendarError):
                complete_microsoft_authorization("second-ms-code")
        self.assertEqual(get_circuit_state("microsoft_graph")["state"], "open")

        doc = CandidateDocument.objects.create(
            user=self.candidate,
            object_key="candidate-documents/m",
            filename="cv.pdf",
            content_type="application/pdf",
            size=len(PDF),
        )
        application = Application.objects.create(candidate=self.candidate, vacancy=self.vacancy, cv_document=doc)
        interview = Interview.objects.create(
            application=application,
            created_by=self.employer,
            start_at=timezone.now() + timedelta(days=3),
            end_at=timezone.now() + timedelta(days=3, hours=1),
            timezone_name="Asia/Almaty",
        )
        cipher = Fernet(settings.CALENDAR_CREDENTIALS_ENCRYPTION_KEY.encode("ascii"))
        encrypted = cipher.encrypt(json.dumps({
            "access_token": "tok",
            "refresh_token": "ref",
            "expires_at": timezone.now().timestamp() + 3600,
        }).encode("utf-8"))
        conn = CalendarConnection.objects.create(
            user=self.candidate,
            provider=CalendarConnection.Provider.MICROSOFT,
            provider_account_id="ms-sub-1",
            state=CalendarConnection.State.ACTIVE,
            encrypted_credentials=encrypted,
        )

        with patch("domain.microsoft_calendar.urlopen") as mocked:
            with self.assertRaises(MicrosoftCalendarError) as raised:
                sync_microsoft_interview(conn.pk, interview.pk)
        mocked.assert_not_called()
        self.assertEqual(raised.exception.code, "provider_circuit_open")
        conn.refresh_from_db()
        self.assertEqual(conn.sync_status, "error")
        self.assertEqual(conn.last_sync_error, "provider_circuit_open")
