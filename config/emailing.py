"""Stable application mail boundary, ready for the provider adapter in issue #20."""

from django.conf import settings
from django.core.mail import send_mail


def send_account_email(*, recipient, subject, body):
    return send_mail(
        subject,
        body,
        settings.DEFAULT_FROM_EMAIL,
        [recipient],
        fail_silently=False,
    )
