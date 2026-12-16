"""One-time account token issuance and consumption."""

import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from config.emailing import queue_account_email
from domain.models import AccountActionToken, EmailDelivery


# Verification links expire after 24 hours; password-reset links expire after 1 hour.
TOKEN_LIFETIMES = {
    AccountActionToken.Purpose.VERIFY_EMAIL: timedelta(hours=24),
    AccountActionToken.Purpose.RESET_PASSWORD: timedelta(hours=1),
}


def _digest(raw_token):
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def issue_account_token(user, purpose):
    raw_token = secrets.token_urlsafe(32)
    AccountActionToken.objects.filter(user=user, purpose=purpose).delete()
    AccountActionToken.objects.create(
        user=user,
        purpose=purpose,
        token_digest=_digest(raw_token),
        expires_at=timezone.now() + TOKEN_LIFETIMES[purpose],
    )
    return raw_token


def _send_link(user, purpose, raw_token, *, event_key):
    if purpose == AccountActionToken.Purpose.VERIFY_EMAIL:
        subject = "Verify your InternRadar email"
        action = "verify-email"
        instruction = "Verify your email address"
    else:
        subject = "Reset your InternRadar password"
        action = "reset-password"
        instruction = "Reset your password"
    base_url = getattr(settings, "PUBLIC_APP_URL", "http://localhost:5173/").rstrip("/")
    link = f"{base_url}/auth/{action}?token={raw_token}"
    duration = "24 hours" if purpose == AccountActionToken.Purpose.VERIFY_EMAIL else "1 hour"
    event_type = (
        EmailDelivery.EventType.ACCOUNT_VERIFICATION
        if purpose == AccountActionToken.Purpose.VERIFY_EMAIL
        else EmailDelivery.EventType.ACCOUNT_RECOVERY
    )
    queue_account_email(
        recipient=user.email,
        event_type=event_type,
        event_key=event_key,
        subject=subject,
        body=f"{instruction} using this one-time link. It expires in {duration}:\n\n{link}\n",
    )


def send_account_link(user, purpose):
    event_type = (
        EmailDelivery.EventType.ACCOUNT_VERIFICATION
        if purpose == AccountActionToken.Purpose.VERIFY_EMAIL
        else EmailDelivery.EventType.ACCOUNT_RECOVERY
    )
    with transaction.atomic():
        # Lock active deliveries in primary-key order to serialize against worker claim/update.
        prior_ids = list(
            EmailDelivery.objects.select_for_update()
            .filter(
                recipient_email=user.email,
                event_type=event_type,
                status__in=(EmailDelivery.Status.PENDING, EmailDelivery.Status.RETRYING),
            )
            .order_by("pk")
            .values_list("pk", flat=True)
        )
        if prior_ids:
            EmailDelivery.objects.filter(pk__in=prior_ids).update(
                status=EmailDelivery.Status.FAILED,
                last_error_code="superseded_by_resend",
            )
        raw_token = issue_account_token(user, purpose)
        record = AccountActionToken.objects.get(token_digest=_digest(raw_token))
        _send_link(user, purpose, raw_token, event_key=record.pk)


def consume_verification_token(raw_token):
    if not isinstance(raw_token, str) or not raw_token:
        return False
    with transaction.atomic():
        token = AccountActionToken.objects.select_for_update().filter(
            token_digest=_digest(raw_token),
            purpose=AccountActionToken.Purpose.VERIFY_EMAIL,
            used_at__isnull=True,
            expires_at__gt=timezone.now(),
        ).select_related("user").first()
        if token is None:
            return False
        token.user.email_verified = True
        token.user.save(update_fields=["email_verified"])
        token.used_at = timezone.now()
        token.save(update_fields=["used_at"])
        return True


def consume_password_reset_token(raw_token, password):
    if not isinstance(raw_token, str) or not raw_token:
        return False, {"token": ["This password reset link is invalid or expired."]}
    if not isinstance(password, str) or not password:
        return False, {"password": ["This field is required."]}
    with transaction.atomic():
        token = AccountActionToken.objects.select_for_update().filter(
            token_digest=_digest(raw_token),
            purpose=AccountActionToken.Purpose.RESET_PASSWORD,
            used_at__isnull=True,
            expires_at__gt=timezone.now(),
        ).select_related("user").first()
        if token is None:
            return False, {"token": ["This password reset link is invalid or expired."]}
        try:
            validate_password(password, user=token.user)
        except ValidationError as error:
            return False, {"password": error.messages}
        token.user.set_password(password)
        token.user.save(update_fields=["password"])
        token.used_at = timezone.now()
        token.save(update_fields=["used_at"])
        return True, None
