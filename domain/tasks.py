"""Asynchronous transactional email delivery through Resend."""

import logging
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
from domain.models import EmailDelivery, Vacancy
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


@shared_task(bind=True, name="domain.send_email_delivery", max_retries=5)
def send_email_delivery(self, delivery_id, subject, body):
    with transaction.atomic():
        delivery = EmailDelivery.objects.select_for_update().filter(pk=delivery_id).first()
        if delivery is None or delivery.status in (EmailDelivery.Status.SENT, EmailDelivery.Status.FAILED):
            return None
        delivery.attempt_count += 1
        delivery.save(update_fields=("attempt_count",))

    try:
        provider_message_id = send_with_resend(
            recipient=delivery.recipient_email,
            subject=subject,
            body=body,
            idempotency_key=delivery.idempotency_key,
        )
    except EmailProviderError as error:
        delivery.last_error_code = error.code[:80]
        if error.transient and self.request.retries < self.max_retries:
            delivery.status = EmailDelivery.Status.RETRYING
            delivery.save(update_fields=("status", "last_error_code"))
            delay = min(60 * (2 ** self.request.retries), 3600)
            logger.warning(
                "Transactional email delivery retrying delivery_id=%s event_type=%s attempt=%s error_code=%s countdown=%s",
                delivery.pk,
                delivery.event_type,
                delivery.attempt_count,
                delivery.last_error_code,
                delay,
                extra={
                    "delivery_id": delivery.pk,
                    "event_type": delivery.event_type,
                    "attempt_count": delivery.attempt_count,
                    "error_code": delivery.last_error_code,
                    "transient": True,
                    "status": EmailDelivery.Status.RETRYING,
                    "countdown_seconds": delay,
                },
            )
            raise self.retry(exc=error, countdown=delay, max_retries=self.max_retries)
        delivery.status = EmailDelivery.Status.FAILED
        delivery.save(update_fields=("status", "last_error_code"))
        logger.error(
            "Transactional email delivery failed delivery_id=%s event_type=%s attempt=%s error_code=%s transient=%s",
            delivery.pk,
            delivery.event_type,
            delivery.attempt_count,
            delivery.last_error_code,
            error.transient,
            extra={
                "delivery_id": delivery.pk,
                "event_type": delivery.event_type,
                "attempt_count": delivery.attempt_count,
                "error_code": delivery.last_error_code,
                "transient": error.transient,
                "status": EmailDelivery.Status.FAILED,
            },
        )
        return None

    delivery.status = EmailDelivery.Status.SENT
    delivery.provider_message_id = provider_message_id[:255]
    delivery.last_error_code = ""
    delivery.sent_at = timezone.now()
    delivery.save(update_fields=("status", "provider_message_id", "last_error_code", "sent_at"))
    return delivery.pk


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
