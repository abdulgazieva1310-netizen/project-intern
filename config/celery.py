"""Celery application entry point for the Django project."""

import os

from celery import Celery
from celery.signals import worker_process_init

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

app = Celery("internradar")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()


@worker_process_init.connect(weak=False)
def _start_telemetry(**_kwargs):
    # Each prefork child needs its own exporters (#69).
    from config import telemetry

    telemetry.setup("internradar-worker")
