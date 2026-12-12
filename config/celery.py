"""Celery application entry point for the Django project."""

import os

from celery import Celery

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

app = Celery("internradar")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()
