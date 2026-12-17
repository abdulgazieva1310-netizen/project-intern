"""Resend adapter and event-keyed transactional email queue."""

from email.utils import parseaddr
import http.client
import json
import logging
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction

from config.telemetry import provider_calls
from domain.http_resilience import CircuitOpenError, resilient_urlopen
from domain.models import EmailDelivery


logger = logging.getLogger(__name__)

_PLACEHOLDER_SENDER_DOMAINS = frozenset({"example.com", "example.org", "example.net", "localhost"})
_PLACEHOLDER_SENDER_SUFFIXES = (".example", ".invalid", ".localhost")
_LOCAL_APP_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})


class EmailProviderError(Exception):
    def __init__(self, code, *, transient):
        super().__init__(code)
        self.code = code
        self.transient = transient


def email_delivery_config_issue():
    """Return a sanitized error code when the active email provider is unconfigured."""
    if getattr(settings, "EMAIL_PROVIDER_BACKEND", "resend") == "django-test":
        return None
    api_key = (getattr(settings, "RESEND_API_KEY", "") or "").strip()
    if not api_key or api_key.startswith("replace-with-"):
        return "missing_api_key"
    from_addr = parseaddr(getattr(settings, "DEFAULT_FROM_EMAIL", "") or "")[1].strip().lower()
    if not from_addr or "@" not in from_addr:
        return "invalid_from_email"
    sender_domain = from_addr.rsplit("@", 1)[1]
    if sender_domain in _PLACEHOLDER_SENDER_DOMAINS or sender_domain.endswith(_PLACEHOLDER_SENDER_SUFFIXES):
        return "unverified_placeholder_sender"
    if not getattr(settings, "DEBUG", False):
        parsed_url = urlparse((getattr(settings, "PUBLIC_APP_URL", "") or "").strip())
        if (
            parsed_url.scheme != "https"
            or not parsed_url.hostname
            or parsed_url.hostname.lower() in _LOCAL_APP_HOSTS
        ):
            return "unconfigured_public_app_url"
    return None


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
            # Resend's edge rejects urllib's default agent with 403 before the API sees it.
            "User-Agent": "InternRadar/1.0 (+https://internradar.kz)",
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
            try:
                send_email_delivery.apply_async(
                    args=(delivery.pk, subject, body),
                    argsrepr=f"({delivery.pk}, <redacted>)",
                    kwargsrepr="<redacted>",
                )
            except Exception as error:
                try:
                    EmailDelivery.objects.filter(
                        pk=delivery.pk,
                        status=EmailDelivery.Status.PENDING,
                        attempt_count=0,
                    ).update(last_error_code="broker_dispatch_failed")
                except Exception:
                    pass
                logger.error(
                    "Transactional email broker dispatch failed delivery_id=%s event_type=%s error_type=%s",
                    delivery.pk,
                    event_type,
                    type(error).__name__,
                    extra={
                        "delivery_id": delivery.pk,
                        "event_type": event_type,
                        "error_type": type(error).__name__,
                    },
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
