"""Django settings for local development and the API smoke test."""

import os

from celery.schedules import crontab

SECRET_KEY = "development-only-internradar-secret-key"
DEBUG = True
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver"]

INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.auth",
    "django.contrib.sessions",
    "rest_framework",
    "domain.apps.DomainConfig",
]

AUTH_USER_MODEL = "domain.User"

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = []

WSGI_APPLICATION = "config.wsgi.application"

def database_config(environ=os.environ):
    """Build the database config from environment, defaulting to test-friendly SQLite."""
    engine = environ.get("DB_ENGINE", "django.db.backends.sqlite3")
    if engine == "django.db.backends.postgresql":
        return {
            "ENGINE": engine,
            "NAME": environ.get("DB_NAME", "internradar"),
            "USER": environ.get("DB_USER", "internradar"),
            "PASSWORD": environ.get("DB_PASSWORD", ""),
            "HOST": environ.get("DB_HOST", "localhost"),
            "PORT": environ.get("DB_PORT", "5432"),
        }
    return {"ENGINE": engine, "NAME": environ.get("DB_NAME", ":memory:")}


DATABASES = {"default": database_config()}

CELERY_BROKER_URL = os.environ.get("CELERY_BROKER_URL", "redis://localhost:6379/0")
CELERY_RESULT_BACKEND = os.environ.get("CELERY_RESULT_BACKEND", CELERY_BROKER_URL)
RESEND_API_KEY = os.environ.get("RESEND_API_KEY", "")
EMAIL_PROVIDER_BACKEND = "resend"
DEFAULT_FROM_EMAIL = os.environ.get(
    "RESEND_FROM_EMAIL",
    os.environ.get("DEFAULT_FROM_EMAIL", "InternRadar <notifications@internradar.example>"),
)
VACANCY_REMINDER_DAYS = tuple(sorted({
    int(value.strip()) for value in os.environ.get("VACANCY_REMINDER_DAYS", "7,3,1").split(",")
    if value.strip()
}, reverse=True))
if not VACANCY_REMINDER_DAYS or any(days <= 0 for days in VACANCY_REMINDER_DAYS):
    raise ValueError("VACANCY_REMINDER_DAYS must contain positive day counts.")
CELERY_ENABLE_UTC = True
CELERY_TIMEZONE = "UTC"
CELERY_BEAT_SCHEDULE = {
    "expire-past-deadline-vacancies-hourly": {
        "task": "domain.expire_vacancies",
        "schedule": crontab(minute=0),
    },
    "queue-vacancy-deadline-reminders-daily": {
        "task": "domain.queue_vacancy_deadline_reminders",
        "schedule": crontab(hour=9, minute=0),
    },
}
PUBLIC_APP_URL = os.environ.get("PUBLIC_APP_URL", "http://localhost:5173")
CV_MAX_FILE_SIZE = int(os.environ.get("CV_MAX_FILE_SIZE", str(10 * 1024 * 1024)))
S3_ENDPOINT_URL = os.environ.get("S3_ENDPOINT_URL", "")
S3_BUCKET = os.environ.get("S3_BUCKET", "")
S3_ACCESS_KEY_ID = os.environ.get("S3_ACCESS_KEY_ID", "")
S3_SECRET_ACCESS_KEY = os.environ.get("S3_SECRET_ACCESS_KEY", "")
S3_REGION = os.environ.get("S3_REGION", "us-east-1")

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "domain.authentication.SessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "UNAUTHENTICATED_USER": None,
}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SAMESITE = "Lax"
