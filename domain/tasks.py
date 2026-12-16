"""Asynchronous transactional email delivery through Resend."""

import logging
import secrets
from datetime import timedelta

from celery import shared_task
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from config.emailing import (
    EmailProviderError,
    queue_vacancy_reminder_email,
    send_with_resend,
)
from domain.models import AccountActionToken, EmailDelivery, Vacancy
from domain.google_calendar import sync_google_calendar_interview  # noqa: F401
from domain.microsoft_calendar import sync_microsoft_calendar_interview  # noqa: F401


logger = logging.getLogger(__name__)


@shared_task(name="domain.schedule_ats")
def schedule_ats():
    from domain.models import VacancySource

    if settings.ATS_IMPORT_ENABLED:
        for pk in VacancySource.objects.exclude(permission_verified_at=None).values_list("pk", flat=True):
            refresh_ats.delay(pk)


@shared_task(name="domain.refresh_ats", autoretry_for=(OSError,), retry_backoff=5,
             retry_jitter=True, max_retries=3)
def refresh_ats(source_id):
    from domain.ats import synchronize

    if settings.ATS_IMPORT_ENABLED:
        return synchronize(source_id)
    return 0


_IN_FLIGHT_PREFIX = "in_flight:"
_SUPERSEDED_MARKER = "superseded_by_resend"
_SENT_AFTER_SUPERSEDED_MARKER = "sent_after_superseded"
DELIVERY_CLAIM_LEASE_SECONDS = 120


def _make_claim_marker(now=None):
    current_time = now or timezone.now()
    expires_ts = int((current_time + timedelta(seconds=DELIVERY_CLAIM_LEASE_SECONDS)).timestamp())
    return f"{_IN_FLIGHT_PREFIX}{expires_ts}:{secrets.token_hex(6)}"


def _claim_is_active(marker, *, now=None):
    if not marker or not marker.startswith(_IN_FLIGHT_PREFIX):
        return False
    parts = marker.split(":")
    if len(parts) < 2:
        return False
    try:
        expires_ts = int(parts[1])
    except ValueError:
        return False
    current_ts = int((now or timezone.now()).timestamp())
    return expires_ts > current_ts


def _account_token_is_superseded(delivery):
    if delivery.event_type not in (
        EmailDelivery.EventType.ACCOUNT_VERIFICATION,
        EmailDelivery.EventType.ACCOUNT_RECOVERY,
    ):
        return False
    if not delivery.event_key or not delivery.event_key.isdigit():
        return False
    return not AccountActionToken.objects.filter(
        pk=int(delivery.event_key),
        used_at__isnull=True,
    ).exists()


@shared_task(bind=True, name="domain.send_email_delivery", max_retries=5)
def send_email_delivery(self, delivery_id, subject, body):
    max_attempts = self.max_retries + 1
    claim_marker = _make_claim_marker()
    with transaction.atomic():
        delivery = EmailDelivery.objects.select_for_update().filter(pk=delivery_id).first()
        if delivery is None or delivery.status in (EmailDelivery.Status.SENT, EmailDelivery.Status.FAILED):
            return None
        if _account_token_is_superseded(delivery):
            delivery.status = EmailDelivery.Status.FAILED
            delivery.last_error_code = _SUPERSEDED_MARKER
            delivery.save(update_fields=("status", "last_error_code"))
            return None
        if _claim_is_active(delivery.last_error_code):
            return None
        if delivery.attempt_count >= max_attempts:
            delivery.status = EmailDelivery.Status.FAILED
            delivery.last_error_code = "max_attempts_exceeded"
            delivery.save(update_fields=("status", "last_error_code"))
            logger.error(
                "Transactional email delivery failed delivery_id=%s event_type=%s attempt=%s error_code=max_attempts_exceeded",
                delivery.pk,
                delivery.event_type,
                delivery.attempt_count,
                extra={
                    "delivery_id": delivery.pk,
                    "event_type": delivery.event_type,
                    "attempt_count": delivery.attempt_count,
                    "error_code": "max_attempts_exceeded",
                    "status": EmailDelivery.Status.FAILED,
                },
            )
            return None
        delivery.attempt_count += 1
        delivery.last_error_code = claim_marker
        delivery.save(update_fields=("attempt_count", "last_error_code"))
        recipient_email = delivery.recipient_email
        event_type = delivery.event_type
        idempotency_key = delivery.idempotency_key
        attempt_count = delivery.attempt_count

    try:
        provider_message_id = send_with_resend(
            recipient=recipient_email,
            subject=subject,
            body=body,
            idempotency_key=idempotency_key,
        )
    except EmailProviderError as error:
        error_code = error.code[:80]
        should_retry = False
        delay = 0
        with transaction.atomic():
            current = EmailDelivery.objects.select_for_update().filter(pk=delivery_id).first()
            if (
                current is None
                or current.status in (EmailDelivery.Status.SENT, EmailDelivery.Status.FAILED)
                or current.last_error_code != claim_marker
            ):
                logger.info(
                    "Ignoring provider error for superseded or reclaimed email delivery_id=%s event_type=%s attempt=%s error_code=%s status=%s",
                    delivery_id,
                    event_type,
                    attempt_count,
                    error_code,
                    current.status if current is not None else "missing",
                    extra={
                        "delivery_id": delivery_id,
                        "event_type": event_type,
                        "attempt_count": attempt_count,
                        "error_code": error_code,
                        "status": current.status if current is not None else "missing",
                    },
                )
                return None
            current.last_error_code = error_code
            if error.transient and self.request.retries < self.max_retries and current.attempt_count < max_attempts:
                current.status = EmailDelivery.Status.RETRYING
                current.save(update_fields=("status", "last_error_code"))
                delay = min(60 * (2 ** self.request.retries), 3600)
                should_retry = True
            else:
                current.status = EmailDelivery.Status.FAILED
                current.save(update_fields=("status", "last_error_code"))
        if should_retry:
            logger.warning(
                "Transactional email delivery retrying delivery_id=%s event_type=%s attempt=%s error_code=%s countdown=%s",
                delivery_id,
                event_type,
                attempt_count,
                error_code,
                delay,
                extra={
                    "delivery_id": delivery_id,
                    "event_type": event_type,
                    "attempt_count": attempt_count,
                    "error_code": error_code,
                    "transient": True,
                    "status": EmailDelivery.Status.RETRYING,
                    "countdown_seconds": delay,
                },
            )
            raise self.retry(exc=error, countdown=delay, max_retries=self.max_retries)
        logger.error(
            "Transactional email delivery failed delivery_id=%s event_type=%s attempt=%s error_code=%s transient=%s",
            delivery_id,
            event_type,
            attempt_count,
            error_code,
            error.transient,
            extra={
                "delivery_id": delivery_id,
                "event_type": event_type,
                "attempt_count": attempt_count,
                "error_code": error_code,
                "transient": error.transient,
                "status": EmailDelivery.Status.FAILED,
            },
        )
        return None
    except Exception as exc:
        with transaction.atomic():
            current = EmailDelivery.objects.select_for_update().filter(pk=delivery_id).first()
            if (
                current is not None
                and current.last_error_code == claim_marker
                and current.status not in (EmailDelivery.Status.SENT, EmailDelivery.Status.FAILED)
            ):
                current.status = EmailDelivery.Status.FAILED
                current.last_error_code = f"unexpected_{type(exc).__name__}"[:80]
                current.save(update_fields=("status", "last_error_code"))
        raise

    sent_after_superseded = False
    with transaction.atomic():
        current = EmailDelivery.objects.select_for_update().filter(pk=delivery_id).first()
        if current is None or current.status == EmailDelivery.Status.SENT:
            return delivery_id if current is not None else None
        sent_after_superseded = (
            current.status == EmailDelivery.Status.FAILED
            and current.last_error_code == _SUPERSEDED_MARKER
        )
        current.status = EmailDelivery.Status.SENT
        current.provider_message_id = provider_message_id[:255]
        current.last_error_code = _SENT_AFTER_SUPERSEDED_MARKER if sent_after_superseded else ""
        current.sent_at = timezone.now()
        current.save(update_fields=("status", "provider_message_id", "last_error_code", "sent_at"))
    if sent_after_superseded:
        logger.warning(
            "In-flight transactional email delivery completed at provider after resend superseded it delivery_id=%s event_type=%s attempt=%s",
            delivery_id,
            event_type,
            attempt_count,
            extra={
                "delivery_id": delivery_id,
                "event_type": event_type,
                "attempt_count": attempt_count,
                "status": EmailDelivery.Status.SENT,
                "last_error_code": _SENT_AFTER_SUPERSEDED_MARKER,
            },
        )
    return delivery_id


@shared_task(name="domain.expire_vacancies")
def expire_vacancies(today=None):
    as_of = today or timezone.localdate()
    try:
        with transaction.atomic():
            return Vacancy.objects.filter(
                status=Vacancy.Status.APPROVED,
                application_deadline__lt=as_of,
            ).update(status=Vacancy.Status.EXPIRED, updated_at=timezone.now())
    except Exception:
        logger.exception("Vacancy expiry task failed")
        raise


@shared_task(name="domain.queue_vacancy_deadline_reminders")
def queue_vacancy_deadline_reminders(today=None):
    as_of = today or timezone.localdate()
    queued = 0
    try:
        for days in settings.VACANCY_REMINDER_DAYS:
            deadline = as_of + timedelta(days=days)
            vacancies = Vacancy.objects.filter(
                status=Vacancy.Status.APPROVED,
                is_demo=False,
                application_deadline=deadline,
            ).select_related("created_by")
            for vacancy in vacancies.iterator():
                queue_vacancy_reminder_email(
                    recipient=vacancy.created_by.email,
                    event_key=f"vacancy:{vacancy.pk}:deadline:{deadline.isoformat()}:window:{days}",
                    subject=f"Application deadline in {days} day(s)",
                    body=(
                        f"The application deadline for {vacancy.title} is "
                        f"{deadline.isoformat()}. Review your vacancy in InternRadar."
                    ),
                )
                queued += 1
        return queued
    except Exception:
        logger.exception("Vacancy deadline reminder task failed")
        raise
