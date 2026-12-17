import json
from io import BytesIO
from unittest.mock import MagicMock, patch
from urllib.error import HTTPError

from celery.exceptions import Retry
from django.test import TestCase, override_settings

from config.emailing import (
    EmailProviderError,
    queue_job_alert_email,
    queue_transactional_email,
    queue_vacancy_reminder_email,
    send_with_resend,
)
from domain.models import EmailDelivery
from domain.tasks import send_email_delivery


class EmailDeliveryTests(TestCase):
    def make_delivery(self, **overrides):
        fields = {
            "recipient_email": "candidate@example.test",
            "event_type": EmailDelivery.EventType.APPLICATION_STATUS_CHANGED,
            "event_key": "status-event-17",
        }
        fields.update(overrides)
        return EmailDelivery.objects.create(**fields)

    def test_delivery_task_records_success_and_reuses_provider_idempotency_key(self):
        delivery = self.make_delivery()
        with patch("domain.tasks.send_with_resend", return_value="resend-message-17") as provider:
            result = send_email_delivery.run(delivery.pk, "Status updated", "Your application changed.")
            delivery.refresh_from_db()
            self.assertEqual(result, delivery.pk)
            self.assertEqual(delivery.status, EmailDelivery.Status.SENT)
            self.assertEqual(delivery.attempt_count, 1)
            self.assertEqual(delivery.provider_message_id, "resend-message-17")
            self.assertIsNotNone(delivery.sent_at)
            self.assertEqual(provider.call_args.kwargs["idempotency_key"], delivery.idempotency_key)
            self.assertNotIn("body", {field.name for field in EmailDelivery._meta.fields})
            self.assertIsNone(send_email_delivery.run(delivery.pk, "ignored", "ignored"))
            provider.assert_called_once()

    def test_transient_provider_failure_records_retry_state_and_backoff(self):
        delivery = self.make_delivery()
        transient = EmailProviderError("resend_http_503", transient=True)
        with (
            patch("domain.tasks.send_with_resend", side_effect=transient),
            patch("domain.tasks.send_email_delivery.retry", side_effect=Retry()) as retry,
        ):
            with self.assertRaises(Retry):
                send_email_delivery.run(delivery.pk, "Subject", "Body")
        delivery.refresh_from_db()
        self.assertEqual(delivery.status, EmailDelivery.Status.RETRYING)
        self.assertEqual(delivery.attempt_count, 1)
        self.assertEqual(delivery.last_error_code, "resend_http_503")
        self.assertEqual(retry.call_args.kwargs["countdown"], 60)

    def test_permanent_provider_failure_is_recorded_without_retrying(self):
        delivery = self.make_delivery()
        permanent = EmailProviderError("resend_http_400", transient=False)
        with self.assertLogs("domain.tasks", level="ERROR") as logs:
            with (
                patch("domain.tasks.send_with_resend", side_effect=permanent),
                patch("domain.tasks.send_email_delivery.retry") as retry,
            ):
                self.assertIsNone(
                    send_email_delivery.run(delivery.pk, "Subject", "Secret verify token=abc123")
                )
        delivery.refresh_from_db()
        self.assertEqual(delivery.status, EmailDelivery.Status.FAILED)
        self.assertEqual(delivery.last_error_code, "resend_http_400")
        retry.assert_not_called()
        joined = "\n".join(logs.output)
        self.assertIn(f"delivery_id={delivery.pk}", joined)
        self.assertIn("error_code=resend_http_400", joined)
        self.assertNotIn("candidate@example.test", joined)
        self.assertNotIn("abc123", joined)

    def test_broker_dispatch_failure_logs_sanitized_error_and_leaves_delivery_pending(self):
        with self.assertLogs("config.emailing", level="ERROR") as logs:
            with patch(
                "domain.tasks.send_email_delivery.apply_async",
                side_effect=OSError("redis://:super-secret-redis-pw@redis:6379/0"),
            ):
                with self.captureOnCommitCallbacks(execute=True):
                    delivery = queue_transactional_email(
                        recipient="private-user@example.test",
                        event_type=EmailDelivery.EventType.ACCOUNT_VERIFICATION,
                        event_key="broker-fail-1",
                        subject="Verify account",
                        body="https://internradar.kz/auth/verify-email?token=sensitive-token-99",
                    )
        delivery.refresh_from_db()
        self.assertEqual(delivery.status, EmailDelivery.Status.PENDING)
        self.assertEqual(delivery.last_error_code, "broker_dispatch_failed")
        joined = "\n".join(logs.output)
        self.assertIn(f"delivery_id={delivery.pk}", joined)
        self.assertIn("event_type=account_verification", joined)
        self.assertIn("error_type=OSError", joined)
        self.assertNotIn("private-user@example.test", joined)
        self.assertNotIn("sensitive-token-99", joined)
        self.assertNotIn("super-secret-redis-pw", joined)

    def test_transient_failures_become_permanent_after_retry_limit(self):
        delivery = self.make_delivery()
        transient = EmailProviderError("resend_unreachable", transient=True)
        with (
            patch("domain.tasks.send_with_resend", side_effect=transient),
            patch.object(send_email_delivery.request, "retries", send_email_delivery.max_retries),
            patch("domain.tasks.send_email_delivery.retry") as retry,
        ):
            self.assertIsNone(send_email_delivery.run(delivery.pk, "Subject", "Body"))
        delivery.refresh_from_db()
        self.assertEqual(delivery.status, EmailDelivery.Status.FAILED)
        retry.assert_not_called()

    def test_queue_dispatches_after_commit_and_is_idempotent_per_event_and_recipient(self):
        with patch("domain.tasks.send_email_delivery.apply_async") as dispatch:
            with self.captureOnCommitCallbacks(execute=True):
                delivery = queue_transactional_email(
                    recipient="candidate@example.test",
                    event_type=EmailDelivery.EventType.ACCOUNT_VERIFICATION,
                    event_key="token-5",
                    subject="Verify account",
                    body="Sensitive link token",
                )
            self.assertEqual(delivery.status, EmailDelivery.Status.PENDING)
            dispatch.assert_called_once()
            self.assertEqual(dispatch.call_args.kwargs["argsrepr"], f"({delivery.pk}, <redacted>)")
            duplicate = queue_transactional_email(
                recipient="candidate@example.test",
                event_type=EmailDelivery.EventType.ACCOUNT_VERIFICATION,
                event_key="token-5",
                subject="Verify account",
                body="Sensitive link token",
            )
            self.assertEqual(duplicate.pk, delivery.pk)
            dispatch.assert_called_once()

    def test_reminder_and_job_alert_event_mappings_are_available_to_scheduled_producers(self):
        reminder = queue_vacancy_reminder_email(
            recipient="candidate@example.test",
            event_key="vacancy-17:deadline-3d",
            subject="Vacancy deadline",
            body="A saved vacancy deadline is approaching.",
        )
        alert = queue_job_alert_email(
            recipient="candidate@example.test",
            event_key="saved-search-7:vacancy-17",
            subject="Matching vacancy",
            body="A vacancy matches a saved search.",
        )
        self.assertEqual(reminder.event_type, EmailDelivery.EventType.VACANCY_REMINDER)
        self.assertEqual(alert.event_type, EmailDelivery.EventType.JOB_ALERT)

    @override_settings(RESEND_API_KEY="server-side-test-key", DEFAULT_FROM_EMAIL="InternRadar <test@example.test>")
    def test_resend_adapter_sends_server_authorized_idempotent_json(self):
        response = MagicMock()
        response.__enter__.return_value.read.return_value = b'{"id":"resend-1"}'
        with patch("config.emailing.urlopen", return_value=response) as urlopen:
            message_id = send_with_resend(
                recipient="candidate@example.test",
                subject="Status changed",
                body="Your status changed.",
                idempotency_key="delivery-key",
            )
        self.assertEqual(message_id, "resend-1")
        request = urlopen.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.resend.com/emails")
        self.assertEqual(request.get_header("Authorization"), "Bearer server-side-test-key")
        self.assertEqual(request.get_header("Idempotency-key"), "delivery-key")
        self.assertTrue(request.get_header("User-agent").startswith("InternRadar/"))
        self.assertEqual(json.loads(request.data)["to"], ["candidate@example.test"])

    @override_settings(RESEND_API_KEY="server-side-test-key")
    def test_resend_http_failures_are_classified_without_provider_body(self):
        error = HTTPError(
            "https://api.resend.com/emails", 503, "Unavailable", {}, BytesIO(b"private body")
        )
        with patch("config.emailing.urlopen", side_effect=error):
            with self.assertRaises(EmailProviderError) as raised:
                send_with_resend(
                    recipient="candidate@example.test",
                    subject="Status changed",
                    body="Sensitive message",
                    idempotency_key="delivery-key",
                )
        self.assertTrue(raised.exception.transient)
        self.assertEqual(raised.exception.code, "resend_http_503")
        self.assertNotIn("private body", str(raised.exception))

    def test_concurrent_worker_skips_already_claimed_in_flight_delivery(self):
        delivery = self.make_delivery()
        nested_results = []

        def provider_with_concurrent_worker(**kwargs):
            # Simulate a second worker attempting to process the same delivery while in-flight.
            nested_results.append(send_email_delivery.run(delivery.pk, "Status updated", "Body"))
            return "resend-msg-once"

        with patch("domain.tasks.send_with_resend", side_effect=provider_with_concurrent_worker) as provider:
            result = send_email_delivery.run(delivery.pk, "Status updated", "Body")

        delivery.refresh_from_db()
        self.assertEqual(result, delivery.pk)
        self.assertEqual(nested_results, [None])
        self.assertEqual(provider.call_count, 1)
        self.assertEqual(delivery.attempt_count, 1)
        self.assertEqual(delivery.status, EmailDelivery.Status.SENT)
        self.assertEqual(delivery.provider_message_id, "resend-msg-once")
        self.assertEqual(delivery.last_error_code, "")

    def test_superseded_in_flight_transient_failure_does_not_schedule_stale_retry(self):
        delivery = self.make_delivery(event_type=EmailDelivery.EventType.ACCOUNT_VERIFICATION)

        def fail_after_resend_supersedes(**kwargs):
            EmailDelivery.objects.filter(pk=delivery.pk).update(
                status=EmailDelivery.Status.FAILED,
                last_error_code="superseded_by_resend",
            )
            raise EmailProviderError("resend_http_503", transient=True)

        with (
            patch("domain.tasks.send_with_resend", side_effect=fail_after_resend_supersedes),
            patch("domain.tasks.send_email_delivery.retry") as retry,
        ):
            self.assertIsNone(send_email_delivery.run(delivery.pk, "Verify", "old token"))

        delivery.refresh_from_db()
        self.assertEqual(delivery.status, EmailDelivery.Status.FAILED)
        self.assertEqual(delivery.last_error_code, "superseded_by_resend")
        retry.assert_not_called()

    def test_superseded_in_flight_provider_success_records_sent_without_claiming_recall(self):
        delivery = self.make_delivery(event_type=EmailDelivery.EventType.ACCOUNT_VERIFICATION)

        def succeed_after_resend_supersedes(**kwargs):
            EmailDelivery.objects.filter(pk=delivery.pk).update(
                status=EmailDelivery.Status.FAILED,
                last_error_code="superseded_by_resend",
            )
            return "resend-already-sent-42"

        with self.assertLogs("domain.tasks", level="WARNING") as logs:
            with patch("domain.tasks.send_with_resend", side_effect=succeed_after_resend_supersedes):
                result = send_email_delivery.run(delivery.pk, "Verify", "old token")

        delivery.refresh_from_db()
        self.assertEqual(result, delivery.pk)
        self.assertEqual(delivery.status, EmailDelivery.Status.SENT)
        self.assertEqual(delivery.provider_message_id, "resend-already-sent-42")
        self.assertEqual(delivery.last_error_code, "sent_after_superseded")
        self.assertIsNotNone(delivery.sent_at)
        joined = "\n".join(logs.output)
        self.assertIn(f"delivery_id={delivery.pk}", joined)
        self.assertNotIn("candidate@example.test", joined)
        self.assertNotIn("old token", joined)

    def test_expired_in_flight_claim_is_safely_reclaimed_with_same_idempotency_key(self):
        from datetime import timedelta
        from django.utils import timezone
        from domain.tasks import _make_claim_marker

        expired_marker = _make_claim_marker(now=timezone.now() - timedelta(minutes=10))
        delivery = self.make_delivery(
            status=EmailDelivery.Status.PENDING,
            attempt_count=1,
            last_error_code=expired_marker,
        )
        with patch("domain.tasks.send_with_resend", return_value="resend-recovered-1") as provider:
            result = send_email_delivery.run(delivery.pk, "Status updated", "Body")

        delivery.refresh_from_db()
        self.assertEqual(result, delivery.pk)
        self.assertEqual(delivery.status, EmailDelivery.Status.SENT)
        self.assertEqual(delivery.attempt_count, 2)
        self.assertEqual(delivery.provider_message_id, "resend-recovered-1")
        self.assertEqual(delivery.last_error_code, "")
        provider.assert_called_once()
        self.assertEqual(provider.call_args.kwargs["idempotency_key"], delivery.idempotency_key)

    def test_expired_claim_stops_cleanly_once_max_attempts_reached(self):
        from datetime import timedelta
        from django.utils import timezone
        from domain.tasks import _make_claim_marker

        expired_marker = _make_claim_marker(now=timezone.now() - timedelta(minutes=10))
        delivery = self.make_delivery(
            status=EmailDelivery.Status.RETRYING,
            attempt_count=send_email_delivery.max_retries + 1,
            last_error_code=expired_marker,
        )
        with self.assertLogs("domain.tasks", level="ERROR") as logs:
            with patch("domain.tasks.send_with_resend") as provider:
                self.assertIsNone(send_email_delivery.run(delivery.pk, "Status updated", "Body"))

        delivery.refresh_from_db()
        self.assertEqual(delivery.status, EmailDelivery.Status.FAILED)
        self.assertEqual(delivery.last_error_code, "max_attempts_exceeded")
        provider.assert_not_called()
        self.assertIn("max_attempts_exceeded", "\n".join(logs.output))

    def test_worker_crash_clears_in_flight_claim_and_marks_delivery_failed(self):
        delivery = self.make_delivery()
        with patch("domain.tasks.send_with_resend", side_effect=RuntimeError("unexpected crash")):
            with self.assertRaises(RuntimeError):
                send_email_delivery.run(delivery.pk, "Status updated", "Body")

        delivery.refresh_from_db()
        self.assertEqual(delivery.status, EmailDelivery.Status.FAILED)
        self.assertEqual(delivery.last_error_code, "unexpected_RuntimeError")

    def test_stale_worker_after_lease_reclaim_does_not_clobber_active_claim_or_retry(self):
        from domain.tasks import _make_claim_marker

        delivery = self.make_delivery()
        new_active_claim = _make_claim_marker()

        def fail_after_another_worker_reclaimed(**kwargs):
            EmailDelivery.objects.filter(pk=delivery.pk).update(
                attempt_count=2,
                last_error_code=new_active_claim,
            )
            raise EmailProviderError("resend_http_503", transient=True)

        with (
            patch("domain.tasks.send_with_resend", side_effect=fail_after_another_worker_reclaimed),
            patch("domain.tasks.send_email_delivery.retry") as retry,
        ):
            self.assertIsNone(send_email_delivery.run(delivery.pk, "Status updated", "Body"))

        delivery.refresh_from_db()
        self.assertEqual(delivery.status, EmailDelivery.Status.PENDING)
        self.assertEqual(delivery.last_error_code, new_active_claim)
        retry.assert_not_called()
