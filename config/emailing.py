"""Resend adapter and event-keyed transactional email queue."""

import http.client
import json
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction

from config.telemetry import provider_calls
from domain.http_resilience import CircuitOpenError, resilient_urlopen
from domain.models import EmailDelivery


class EmailProviderError(Exception):
    def __init__(self, code, *, transient):
        super().__init__(code)
        self.code = code
        self.transient = transient


def send_with_resend(*, recipient, subject, body, idempotency_key):
    # The account-flow tests opt into this local provider double explicitly.
    if getattr(settings, "EMAIL_PROVIDER_BACKEND", "resend") == "django-test":
        send_mail(subject, body, settings.DEFAULT_FROM_EMAIL, [recipient], fail_silently=False)
        return f"test-{idempotency_key}"
    api_key = getattr(settings, "RESEND_API_KEY", "")
    if not api_key:
        raise EmailProviderError("missing_api_key", transient=False)
    payload = json.dumps({
        "from": settings.DEFAULT_FROM_EMAIL,
        "to": [recipient],
        "subject": subject,
        "text": body,
    }).encode("utf-8")
    request = Request(
        "https://api.resend.com/emails",
        data=payload,
        method="POST",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Idempotency-Key": str(idempotency_key),
        },
    )
    try:
        response = resilient_urlopen("resend", request, opener=urlopen)
        response_payload = json.loads(response.body.decode("utf-8"))
        message_id = response_payload.get("id", "")
        provider_calls.add(1, {"provider": "resend", "outcome": "ok"})
        return message_id
    except CircuitOpenError:
        raise EmailProviderError("resend_circuit_open", transient=True) from None
    except HTTPError as error:
        transient = error.code in (408, 429) or error.code >= 500
        error.close()
        code = f"resend_http_{error.code}"
        provider_calls.add(1, {"provider": "resend", "outcome": "error", "code": code})
        raise EmailProviderError(code, transient=transient) from None
    except (URLError, TimeoutError, OSError, http.client.HTTPException):
        provider_calls.add(1, {"provider": "resend", "outcome": "error", "code": "resend_unreachable"})
        raise EmailProviderError("resend_unreachable", transient=True) from None
    except (UnicodeDecodeError, json.JSONDecodeError, AttributeError):
        provider_calls.add(1, {"provider": "resend", "outcome": "error", "code": "resend_invalid_response"})
        raise EmailProviderError("resend_invalid_response", transient=True) from None


def queue_transactional_email(*, recipient, event_type, event_key, subject, body):
    delivery, created = EmailDelivery.objects.get_or_create(
        recipient_email=recipient,
        event_type=event_type,
        event_key=str(event_key),
    )
    if created:
        from domain.tasks import send_email_delivery

        def dispatch():
            send_email_delivery.apply_async(
                args=(delivery.pk, subject, body),
                argsrepr=f"({delivery.pk}, <redacted>)",
                kwargsrepr="<redacted>",
            )

        transaction.on_commit(dispatch, robust=True)
    return delivery


def queue_account_email(*, recipient, event_type, event_key, subject, body):
    return queue_transactional_email(
        recipient=recipient,
        event_type=event_type,
        event_key=event_key,
        subject=subject,
        body=body,
    )


def queue_vacancy_reminder_email(*, recipient, event_key, subject, body):
    return queue_transactional_email(
        recipient=recipient,
        event_type=EmailDelivery.EventType.VACANCY_REMINDER,
        event_key=event_key,
        subject=subject,
        body=body,
    )


def queue_job_alert_email(*, recipient, event_key, subject, body):
    return queue_transactional_email(
        recipient=recipient,
        event_type=EmailDelivery.EventType.JOB_ALERT,
        event_key=event_key,
        subject=subject,
        body=body,
    )
