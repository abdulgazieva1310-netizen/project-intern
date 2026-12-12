"""Asynchronous transactional email delivery through Resend."""

from celery import shared_task
from django.db import transaction
from django.utils import timezone

from config.emailing import EmailProviderError, send_with_resend
from domain.models import EmailDelivery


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
            raise self.retry(exc=error, countdown=delay, max_retries=self.max_retries)
        delivery.status = EmailDelivery.Status.FAILED
        delivery.save(update_fields=("status", "last_error_code"))
        return None

    delivery.status = EmailDelivery.Status.SENT
    delivery.provider_message_id = provider_message_id[:255]
    delivery.last_error_code = ""
    delivery.sent_at = timezone.now()
    delivery.save(update_fields=("status", "provider_message_id", "last_error_code", "sent_at"))
    return delivery.pk
