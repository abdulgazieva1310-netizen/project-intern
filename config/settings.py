"""Django settings for local development and the API smoke test."""

import os
from urllib.parse import urlsplit

from celery.schedules import crontab


DEVELOPMENT_SECRET_KEY = "development-only-internradar-secret-key"


def _env_bool(environ, name, default):
    value = environ.get(name)
    if value is None:
        return default
    normalized = value.strip().lower()
    if normalized in ("1", "true", "yes", "on"):
        return True
    if normalized in ("0", "false", "no", "off"):
        return False
    raise ValueError(f"{name} must be a boolean value.")


def _env_csv(environ, name, default=()):
    value = environ.get(name)
    if value is None:
        return list(default)
    return [item.strip() for item in value.split(",") if item.strip()]


def security_settings(environ=os.environ):
    debug = _env_bool(environ, "DJANGO_DEBUG", True)
    secret_key = environ.get("DJANGO_SECRET_KEY", DEVELOPMENT_SECRET_KEY)
    allowed_hosts = _env_csv(
        environ,
        "DJANGO_ALLOWED_HOSTS",
        ("localhost", "127.0.0.1", "testserver") if debug else (),
    )
    secure_ssl_redirect = _env_bool(environ, "SECURE_SSL_REDIRECT", not debug)
    session_cookie_secure = _env_bool(environ, "SESSION_COOKIE_SECURE", not debug)
    csrf_cookie_secure = _env_bool(environ, "CSRF_COOKIE_SECURE", not debug)
    trust_proxy = _env_bool(environ, "TRUST_PROXY_SSL_HEADER", False)
    try:
        hsts_seconds = int(environ.get("SECURE_HSTS_SECONDS", "0" if debug else "3600"))
    except ValueError as error:
        raise ValueError("SECURE_HSTS_SECONDS must be a non-negative integer.") from error
    if hsts_seconds < 0:
        raise ValueError("SECURE_HSTS_SECONDS must be a non-negative integer.")

    if not debug:
        if len(secret_key) < 32 or secret_key == DEVELOPMENT_SECRET_KEY:
            raise ValueError("DJANGO_SECRET_KEY must be a unique secret in production.")
        if not allowed_hosts or "*" in allowed_hosts:
            raise ValueError("DJANGO_ALLOWED_HOSTS must list production host names.")
        if not secure_ssl_redirect or not session_cookie_secure or not csrf_cookie_secure:
            raise ValueError("Production HTTPS redirect and secure session/CSRF cookies are required.")
        if hsts_seconds < 1:
            raise ValueError("SECURE_HSTS_SECONDS must be enabled in production.")

    same_site = environ.get("SESSION_COOKIE_SAMESITE", "Lax").strip().capitalize()
    if same_site not in ("Lax", "Strict", "None"):
        raise ValueError("SESSION_COOKIE_SAMESITE must be Lax, Strict, or None.")
    if same_site == "None" and not session_cookie_secure:
        raise ValueError("SameSite=None requires SESSION_COOKIE_SECURE.")
    csrf_same_site = environ.get("CSRF_COOKIE_SAMESITE", same_site).strip().capitalize()
    if csrf_same_site not in ("Lax", "Strict", "None"):
        raise ValueError("CSRF_COOKIE_SAMESITE must be Lax, Strict, or None.")
    if csrf_same_site == "None" and not csrf_cookie_secure:
        raise ValueError("CSRF_COOKIE_SAMESITE=None requires CSRF_COOKIE_SECURE.")
    trusted_origins = _env_csv(environ, "CSRF_TRUSTED_ORIGINS")
    for origin in trusted_origins:
        parsed_origin = urlsplit(origin)
        if (
            parsed_origin.scheme not in ("http", "https")
            or not parsed_origin.netloc
            or parsed_origin.path
            or parsed_origin.query
            or parsed_origin.fragment
            or parsed_origin.username
            or parsed_origin.password
            or "*" in parsed_origin.netloc
        ):
            raise ValueError("CSRF_TRUSTED_ORIGINS must contain exact HTTP(S) origins without paths.")

    return {
        "SECRET_KEY": secret_key,
        "DEBUG": debug,
        "ALLOWED_HOSTS": allowed_hosts,
        "CSRF_TRUSTED_ORIGINS": trusted_origins,
        "SECURE_SSL_REDIRECT": secure_ssl_redirect,
        "SECURE_PROXY_SSL_HEADER": ("HTTP_X_FORWARDED_PROTO", "https") if trust_proxy else None,
        "SECURE_HSTS_SECONDS": hsts_seconds,
        "SECURE_HSTS_INCLUDE_SUBDOMAINS": _env_bool(
            environ, "SECURE_HSTS_INCLUDE_SUBDOMAINS", False
        ),
        "SECURE_HSTS_PRELOAD": _env_bool(environ, "SECURE_HSTS_PRELOAD", False),
        "SESSION_COOKIE_SECURE": session_cookie_secure,
        "CSRF_COOKIE_SECURE": csrf_cookie_secure,
        "SESSION_COOKIE_SAMESITE": same_site,
        "CSRF_COOKIE_SAMESITE": csrf_same_site,
    }


_SECURITY_SETTINGS = security_settings()
SECRET_KEY = _SECURITY_SETTINGS["SECRET_KEY"]
DEBUG = _SECURITY_SETTINGS["DEBUG"]
ALLOWED_HOSTS = _SECURITY_SETTINGS["ALLOWED_HOSTS"]
CSRF_TRUSTED_ORIGINS = _SECURITY_SETTINGS["CSRF_TRUSTED_ORIGINS"]
SECURE_SSL_REDIRECT = _SECURITY_SETTINGS["SECURE_SSL_REDIRECT"]
SECURE_PROXY_SSL_HEADER = _SECURITY_SETTINGS["SECURE_PROXY_SSL_HEADER"]
SECURE_HSTS_SECONDS = _SECURITY_SETTINGS["SECURE_HSTS_SECONDS"]
SECURE_HSTS_INCLUDE_SUBDOMAINS = _SECURITY_SETTINGS["SECURE_HSTS_INCLUDE_SUBDOMAINS"]
SECURE_HSTS_PRELOAD = _SECURITY_SETTINGS["SECURE_HSTS_PRELOAD"]
SESSION_COOKIE_SECURE = _SECURITY_SETTINGS["SESSION_COOKIE_SECURE"]
CSRF_COOKIE_SECURE = _SECURITY_SETTINGS["CSRF_COOKIE_SECURE"]
SESSION_COOKIE_SAMESITE = _SECURITY_SETTINGS["SESSION_COOKIE_SAMESITE"]
CSRF_COOKIE_SAMESITE = _SECURITY_SETTINGS["CSRF_COOKIE_SAMESITE"]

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
    "config.middleware.AllowedOriginMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "config.telemetry.UserContextMiddleware",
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
            # Keep a worker's connection open between requests instead of opening a
            # new one (a new Postgres backend process) for every request (#70).
            "CONN_MAX_AGE": int(environ.get("DB_CONN_MAX_AGE", "60")),
            "CONN_HEALTH_CHECKS": True,
            # Behind PgBouncer in transaction mode (#71) a server-side cursor can land
            # on another backend between fetches, so Django must not use them.
            "DISABLE_SERVER_SIDE_CURSORS": _env_bool(environ, "DB_BEHIND_PGBOUNCER", False),
        }
    return {"ENGINE": engine, "NAME": environ.get("DB_NAME", ":memory:")}


DATABASES = {"default": database_config()}

CELERY_BROKER_URL = os.environ.get("CELERY_BROKER_URL", "redis://localhost:6379/0")
CELERY_RESULT_BACKEND = os.environ.get("CELERY_RESULT_BACKEND", CELERY_BROKER_URL)
# A request that queues a task must not hang when Redis is down (#72, postmortem-01):
# nothing reads task results, and publishing gives up after about 2 seconds. The
# EmailDelivery row is already saved, so the failure is visible and can be re-sent.
CELERY_TASK_IGNORE_RESULT = True
CELERY_BROKER_CONNECTION_TIMEOUT = 2
CELERY_BROKER_TRANSPORT_OPTIONS = {"socket_connect_timeout": 2, "socket_timeout": 2}
CELERY_TASK_PUBLISH_RETRY_POLICY = {
    "max_retries": 1, "interval_start": 0, "interval_step": 0.5, "interval_max": 0.5,
}
CELERY_REDIS_SOCKET_CONNECT_TIMEOUT = 2
CELERY_REDIS_SOCKET_TIMEOUT = 2
REDIS_CACHE_URL = os.environ.get("REDIS_CACHE_URL", "")
CACHES = {
    "default": (
        {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": REDIS_CACHE_URL,
            "KEY_PREFIX": "internradar",
        }
        if REDIS_CACHE_URL
        else {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "internradar-local",
        }
    ),
}
# Both namespaces use the existing DEV Jooble ledger (Redis DB 2). Only
# provider quota and pause keys go through this alias. App caches stay isolated.
def jooble_cache_config(default):
    config = default.copy()
    if config["BACKEND"] == "django.core.cache.backends.redis.RedisCache":
        config["LOCATION"] = urlsplit(config["LOCATION"])._replace(path="/2").geturl()
    return config


CACHES["jooble"] = jooble_cache_config(CACHES["default"])
RESEND_API_KEY = os.environ.get("RESEND_API_KEY", "")
OPENAI_API_KEY = os.environ.get("OPENAI_API_KEY", "")
OPENAI_MODEL = os.environ.get("OPENAI_MODEL", "gpt-6.2-astra")
# Points the client at a fake provider in chaos drills (#72, infra/chaos/).
OPENAI_BASE_URL = os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1")
GOOGLE_CALENDAR_CLIENT_ID = os.environ.get("GOOGLE_CALENDAR_CLIENT_ID", "")
GOOGLE_CALENDAR_CLIENT_SECRET = os.environ.get("GOOGLE_CALENDAR_CLIENT_SECRET", "")
GOOGLE_CALENDAR_REDIRECT_URI = os.environ.get(
    "GOOGLE_CALENDAR_REDIRECT_URI", "http://localhost:8000/api/calendar/google/callback/"
)
CALENDAR_CREDENTIALS_ENCRYPTION_KEY = os.environ.get("CALENDAR_CREDENTIALS_ENCRYPTION_KEY", "")
MICROSOFT_GRAPH_TENANT = os.environ.get("MICROSOFT_GRAPH_TENANT", "common")
MICROSOFT_GRAPH_REDIRECT_URI = os.environ.get(
    "MICROSOFT_GRAPH_REDIRECT_URI", "http://localhost:8000/api/calendar/microsoft/callback/"
)
def email_delivery_settings(environ=os.environ, *, debug=DEBUG):
    """Allow local file/locmem email capture only when DEBUG is enabled."""
    if debug and environ.get("EMAIL_PROVIDER_BACKEND") == "django-test":
        result = {
            "EMAIL_PROVIDER_BACKEND": "django-test",
            "EMAIL_BACKEND": environ.get(
                "EMAIL_BACKEND", "django.core.mail.backends.locmem.EmailBackend"
            ),
            "CELERY_TASK_ALWAYS_EAGER": _env_bool(environ, "CELERY_TASK_ALWAYS_EAGER", False),
        }
        if environ.get("EMAIL_FILE_PATH"):
            result["EMAIL_FILE_PATH"] = environ["EMAIL_FILE_PATH"]
        return result
    return {
        "EMAIL_PROVIDER_BACKEND": "resend",
        "CELERY_TASK_ALWAYS_EAGER": debug and _env_bool(environ, "CELERY_TASK_ALWAYS_EAGER", False),
    }


def default_public_app_url(environ=os.environ, *, debug=DEBUG, csrf_trusted_origins=None):
    """Derive a production PUBLIC_APP_URL from CSRF_TRUSTED_ORIGINS when not explicitly set."""
    from urllib.parse import urlparse

    explicit = (environ.get("PUBLIC_APP_URL") or "").strip()
    if explicit:
        return explicit
    if not debug:
        origins = (
            csrf_trusted_origins
            if csrf_trusted_origins is not None
            else [item.strip() for item in (environ.get("CSRF_TRUSTED_ORIGINS") or "").split(",") if item.strip()]
        )
        for origin in origins:
            parsed = urlparse(origin.strip())
            hostname = (parsed.hostname or "").lower()
            if parsed.scheme == "https" and hostname and hostname not in {"localhost", "127.0.0.1", "::1"}:
                return f"{parsed.scheme}://{parsed.netloc}"
    return "http://localhost:5173"


def default_from_email(environ=os.environ, *, debug=DEBUG, public_app_url=None):
    """Derive a production sender address from PUBLIC_APP_URL when not explicitly set."""
    from urllib.parse import urlparse

    explicit = (environ.get("RESEND_FROM_EMAIL") or environ.get("DEFAULT_FROM_EMAIL") or "").strip()
    if explicit:
        return explicit
    if not debug and public_app_url:
        hostname = (urlparse(public_app_url.strip()).hostname or "").lower()
        if hostname.startswith("www."):
            hostname = hostname[4:]
        if (
            hostname
            and "." in hostname
            and hostname not in {"localhost", "example.com", "example.org", "example.net"}
            and not hostname.endswith((".example", ".invalid", ".localhost"))
        ):
            return f"InternRadar <notifications@{hostname}>"
    return "InternRadar <notifications@internradar.example>"


_EMAIL_DELIVERY_SETTINGS = email_delivery_settings()
EMAIL_PROVIDER_BACKEND = _EMAIL_DELIVERY_SETTINGS["EMAIL_PROVIDER_BACKEND"]
if "EMAIL_BACKEND" in _EMAIL_DELIVERY_SETTINGS:
    EMAIL_BACKEND = _EMAIL_DELIVERY_SETTINGS["EMAIL_BACKEND"]
if "EMAIL_FILE_PATH" in _EMAIL_DELIVERY_SETTINGS:
    EMAIL_FILE_PATH = _EMAIL_DELIVERY_SETTINGS["EMAIL_FILE_PATH"]
CELERY_TASK_ALWAYS_EAGER = _EMAIL_DELIVERY_SETTINGS["CELERY_TASK_ALWAYS_EAGER"]
PUBLIC_APP_URL = default_public_app_url(csrf_trusted_origins=CSRF_TRUSTED_ORIGINS)
DEFAULT_FROM_EMAIL = default_from_email(public_app_url=PUBLIC_APP_URL)
VACANCY_REMINDER_DAYS = tuple(sorted({
    int(value.strip()) for value in os.environ.get("VACANCY_REMINDER_DAYS", "7,3,1").split(",")
    if value.strip()
}, reverse=True))
if not VACANCY_REMINDER_DAYS or any(days <= 0 for days in VACANCY_REMINDER_DAYS):
    raise ValueError("VACANCY_REMINDER_DAYS must contain positive day counts.")
CELERY_ENABLE_UTC = True
CELERY_TIMEZONE = "UTC"
ATS_IMPORT_ENABLED = os.environ.get("ATS_IMPORT_ENABLED") == "1"
JOOBLE_SEARCH_ENABLED = os.environ.get("JOOBLE_SEARCH_ENABLED") == "1"
JOOBLE_API_KEY = os.environ.get("JOOBLE_API_KEY", "").strip()
ATS_OPENAI_ENABLED = os.environ.get("ATS_OPENAI_ENABLED") == "1"
DEMO_VACANCIES_ENABLED = _env_bool(os.environ, "DEMO_VACANCIES_ENABLED", DEBUG)
CELERY_BEAT_SCHEDULE = {
    "refresh-approved-ats-boards": {
        "task": "domain.schedule_ats",
        "schedule": crontab(minute=15, hour="*/6"),
    },
    "expire-past-deadline-vacancies-hourly": {
        "task": "domain.expire_vacancies",
        "schedule": crontab(minute=0),
    },
    "queue-vacancy-deadline-reminders-daily": {
        "task": "domain.queue_vacancy_deadline_reminders",
        "schedule": crontab(hour=9, minute=0),
    },
}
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
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.ScopedRateThrottle",
    ],
    # Each rate can be raised per environment with THROTTLE_<SCOPE>, e.g.
    # THROTTLE_PUBLIC_SEARCH=100000/minute in the load-test environment (#70),
    # where every k6 virtual user comes from the same few IP addresses.
    "DEFAULT_THROTTLE_RATES": {
        scope: os.environ.get(f"THROTTLE_{scope.upper()}", rate)
        for scope, rate in {
            "sign_in": "10/minute",
            "registration": "5/hour",
            "account_recovery": "5/hour",
            "public_search": "120/minute",
            "matching": "10/minute",
        }.items()
    },
    "UNAUTHENTICATED_USER": None,
}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_HTTPONLY = True
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
SECURE_REFERRER_POLICY = "same-origin"

# Structured JSON logs on stdout with trace_id, span_id and user_id (#69).
# Messages never include e-mail addresses, names or CV contents.
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"json": {"()": "config.telemetry.JsonFormatter"}},
    "handlers": {"stdout": {"class": "logging.StreamHandler", "formatter": "json"}},
    "root": {"handlers": ["stdout"], "level": os.environ.get("LOG_LEVEL", "INFO")},
    "loggers": {"django.server": {"level": "WARNING"}},
}
