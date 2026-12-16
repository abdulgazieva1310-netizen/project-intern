from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core import mail
from django.test import Client, SimpleTestCase, TestCase
from django.test.utils import override_settings
from django.urls import path
from rest_framework.test import APIClient

from config.celery import app as celery_app
from config.settings import database_config, email_delivery_settings, security_settings
from domain.models import EmailDelivery


def _unexpected_error_view(request):
    raise RuntimeError("private traceback sentinel")


urlpatterns = [path("test-error/", _unexpected_error_view)]


class HealthEndpointTests(SimpleTestCase):
    def test_health_endpoint_is_public_and_returns_expected_json(self):
        response = APIClient().get("/api/health/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})


class OpenAPISchemaTests(SimpleTestCase):
    def test_openapi_schema_is_reachable_and_documents_private_session_api(self):
        response = APIClient().get("/api/openapi.json")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["openapi"], "3.1.0")
        self.assertIn("/api/vacancies/", response.data["paths"])
        self.assertIn("/api/candidate/profile/", response.data["paths"])
        self.assertIn("patch", response.data["paths"]["/api/candidate/profile/"])
        self.assertIn("/api/candidate/vacancies/{vacancy_id}/match/", response.data["paths"])
        self.assertIn("/api/candidate/applications/", response.data["paths"])
        self.assertIn("/api/candidate/saved-searches/", response.data["paths"])
        self.assertIn("/api/admin/dashboard/summary/", response.data["paths"])
        self.assertIn("/api/admin/dashboard/users/", response.data["paths"])
        self.assertIn("/api/admin/dashboard/employers/", response.data["paths"])
        self.assertIn("/api/admin/dashboard/vacancies/", response.data["paths"])
        self.assertIn("sessionCookie", response.data["components"]["securitySchemes"])
        self.assertIn("ValidationError", response.data["components"]["responses"])


class LocalConfigurationTests(SimpleTestCase):
    def test_postgres_configuration_uses_database_environment_variables(self):
        environment = {
            "DB_ENGINE": "django.db.backends.postgresql",
            "DB_NAME": "test_db",
            "DB_USER": "test_user",
            "DB_PASSWORD": "test_password",
            "DB_HOST": "db.example.test",
            "DB_PORT": "5544",
        }

        self.assertEqual(
            database_config(environment),
            {
                "ENGINE": "django.db.backends.postgresql",
                "NAME": "test_db",
                "USER": "test_user",
                "PASSWORD": "test_password",
                "HOST": "db.example.test",
                "PORT": "5544",
                "CONN_MAX_AGE": 60,
                "CONN_HEALTH_CHECKS": True,
                "DISABLE_SERVER_SIDE_CURSORS": False,
            },
        )

    def test_pgbouncer_switch_disables_server_side_cursors(self):
        config = database_config({
            "DB_ENGINE": "django.db.backends.postgresql",
            "DB_PORT": "6432",
            "DB_BEHIND_PGBOUNCER": "true",
        })

        self.assertTrue(config["DISABLE_SERVER_SIDE_CURSORS"])
        self.assertEqual(config["PORT"], "6432")

    def test_database_configuration_defaults_to_in_memory_sqlite(self):
        self.assertEqual(
            database_config({}),
            {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"},
        )

    def test_production_security_settings_require_secrets_hosts_and_https(self):
        configured = security_settings({
            "DJANGO_DEBUG": "false",
            "DJANGO_SECRET_KEY": "production-secret-key-that-is-long-enough-123",
            "DJANGO_ALLOWED_HOSTS": "api.example.test",
            "CSRF_TRUSTED_ORIGINS": "https://app.example.test",
            "TRUST_PROXY_SSL_HEADER": "true",
        })
        self.assertFalse(configured["DEBUG"])
        self.assertEqual(configured["ALLOWED_HOSTS"], ["api.example.test"])
        self.assertEqual(configured["CSRF_TRUSTED_ORIGINS"], ["https://app.example.test"])
        self.assertTrue(configured["SECURE_SSL_REDIRECT"])
        self.assertTrue(configured["SESSION_COOKIE_SECURE"])
        self.assertTrue(configured["CSRF_COOKIE_SECURE"])
        self.assertEqual(configured["SECURE_PROXY_SSL_HEADER"], ("HTTP_X_FORWARDED_PROTO", "https"))

    def test_production_security_settings_reject_development_secret_and_origin_paths(self):
        base = {
            "DJANGO_DEBUG": "false",
            "DJANGO_SECRET_KEY": "production-secret-key-that-is-long-enough-123",
            "DJANGO_ALLOWED_HOSTS": "api.example.test",
        }
        with self.assertRaisesRegex(ValueError, "CSRF_TRUSTED_ORIGINS"):
            security_settings({**base, "CSRF_TRUSTED_ORIGINS": "https://app.example.test/path"})
        with self.assertRaisesRegex(ValueError, "DJANGO_SECRET_KEY"):
            security_settings({**base, "DJANGO_SECRET_KEY": "development-only-internradar-secret-key"})

    def test_celery_application_uses_django_broker_configuration(self):
        self.assertEqual(celery_app.conf.broker_url, settings.CELERY_BROKER_URL)
        self.assertEqual(celery_app.main, "internradar")
        self.assertIn("expire-past-deadline-vacancies-hourly", settings.CELERY_BEAT_SCHEDULE)
        self.assertIn("queue-vacancy-deadline-reminders-daily", settings.CELERY_BEAT_SCHEDULE)
        celery_app.autodiscover_tasks(force=True)
        self.assertIn("domain.send_email_delivery", celery_app.tasks)
        self.assertIn("domain.expire_vacancies", celery_app.tasks)
        self.assertIn("domain.queue_vacancy_deadline_reminders", celery_app.tasks)
        self.assertIn("domain.sync_google_calendar_interview", celery_app.tasks)
        self.assertIn("domain.sync_microsoft_calendar_interview", celery_app.tasks)

    def test_placeholder_sample_has_no_real_provider_credentials(self):
        from scripts.check_local_config import REQUIRED_KEYS, ROOT, read_sample

        values = read_sample(ROOT / ".env.example")
        self.assertTrue(REQUIRED_KEYS.issubset(values))
        self.assertEqual(
            security_settings(values)["CSRF_TRUSTED_ORIGINS"],
            ["http://localhost:5173"],
        )
        for key in (
            "RESEND_API_KEY",
            "OPENAI_API_KEY",
            "GOOGLE_CALENDAR_CLIENT_ID",
            "GOOGLE_CALENDAR_CLIENT_SECRET",
            "MICROSOFT_GRAPH_CLIENT_ID",
            "MICROSOFT_GRAPH_CLIENT_SECRET",
        ):
            self.assertIn("replace-with-", values[key])
        self.assertEqual(values["MICROSOFT_GRAPH_TENANT"], "common")

    def test_email_delivery_settings_locks_resend_and_async_when_debug_is_false(self):
        env = {
            "EMAIL_PROVIDER_BACKEND": "django-test",
            "EMAIL_BACKEND": "django.core.mail.backends.filebased.EmailBackend",
            "EMAIL_FILE_PATH": "/tmp/e2e-mail",
            "CELERY_TASK_ALWAYS_EAGER": "true",
        }
        self.assertEqual(
            email_delivery_settings(env, debug=False),
            {"EMAIL_PROVIDER_BACKEND": "resend", "CELERY_TASK_ALWAYS_EAGER": False},
        )
        self.assertEqual(
            email_delivery_settings(env, debug=True),
            {
                "EMAIL_PROVIDER_BACKEND": "django-test",
                "EMAIL_BACKEND": "django.core.mail.backends.filebased.EmailBackend",
                "EMAIL_FILE_PATH": "/tmp/e2e-mail",
                "CELERY_TASK_ALWAYS_EAGER": True,
            },
        )


@override_settings(REST_FRAMEWORK={
    **settings.REST_FRAMEWORK,
    "DEFAULT_THROTTLE_RATES": {
        "sign_in": "1/minute",
        "registration": "1/minute",
        "account_recovery": "1/minute",
        "public_search": "1/minute",
        "matching": "10/minute",
    },
})
class ScopedRateLimitTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.throttle_rates = patch(
            "rest_framework.throttling.ScopedRateThrottle.THROTTLE_RATES",
            settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"],
        )
        self.throttle_rates.start()
        self.addCleanup(self.throttle_rates.stop)

    def test_sign_in_attempts_are_limited_with_a_clear_429_response(self):
        payload = {"email": "missing@example.test", "password": "not-a-password"}
        with self.assertNoLogs("config.views", level="DEBUG"):
            first = self.client.post("/api/auth/sign-in/", payload, format="json")
            second = self.client.post("/api/auth/sign-in/", payload, format="json")

        self.assertEqual(first.status_code, 400)
        self.assertEqual(second.status_code, 429)
        self.assertIn("throttled", second.data["detail"].lower())

    def test_public_vacancy_search_is_limited(self):
        first = self.client.get("/api/vacancies/")
        second = self.client.get("/api/vacancies/")

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 429)

    def test_ai_matching_rate_is_configured_for_the_matching_endpoint(self):
        self.assertEqual(settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]["matching"], "10/minute")


@override_settings(CSRF_TRUSTED_ORIGINS=["https://client.example.test"])
class BrowserOriginSecurityTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            "origin-candidate@example.test", password="A-unique-password-947!",
            role="candidate", email_verified=True,
        )
        self.client = APIClient(enforce_csrf_checks=True)
        self.client.force_login(self.user)
        csrf_response = self.client.get("/api/auth/csrf/")
        self.csrf_token = csrf_response.json()["csrfToken"]

    def test_untrusted_origin_is_denied_and_trusted_origin_is_cors_enabled(self):
        payload = {"city": "Astana"}
        untrusted = self.client.patch(
            "/api/candidate/profile/", payload, format="json",
            HTTP_ORIGIN="https://attacker.example.test",
            HTTP_X_CSRFTOKEN=self.csrf_token,
        )
        self.assertEqual(untrusted.status_code, 403)
        self.assertEqual(untrusted.json(), {"detail": "Origin not allowed."})

        trusted = self.client.patch(
            "/api/candidate/profile/", payload, format="json",
            HTTP_ORIGIN="https://client.example.test",
            HTTP_X_CSRFTOKEN=self.csrf_token,
        )
        self.assertEqual(trusted.status_code, 200, trusted.content)
        self.assertEqual(trusted["Access-Control-Allow-Origin"], "https://client.example.test")
        self.assertEqual(trusted["Access-Control-Allow-Credentials"], "true")

    def test_trusted_preflight_is_limited_to_supported_methods_and_headers(self):
        allowed = self.client.options(
            "/api/candidate/profile/",
            HTTP_ORIGIN="https://client.example.test",
            HTTP_ACCESS_CONTROL_REQUEST_METHOD="PATCH",
            HTTP_ACCESS_CONTROL_REQUEST_HEADERS="content-type,x-csrftoken",
        )
        self.assertEqual(allowed.status_code, 204)
        denied = self.client.options(
            "/api/candidate/profile/",
            HTTP_ORIGIN="https://client.example.test",
            HTTP_ACCESS_CONTROL_REQUEST_METHOD="PATCH",
            HTTP_ACCESS_CONTROL_REQUEST_HEADERS="authorization",
        )
        self.assertEqual(denied.status_code, 403)


@override_settings(DEBUG=False, ALLOWED_HOSTS=["testserver"], ROOT_URLCONF=__name__)
class SafeErrorResponseTests(SimpleTestCase):
    def test_server_error_response_does_not_include_traceback_or_exception_text(self):
        response = Client(raise_request_exception=False).get("/test-error/")

        self.assertEqual(response.status_code, 500)
        self.assertNotIn(b"private traceback sentinel", response.content)
        self.assertNotIn(b"Traceback", response.content)


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    EMAIL_PROVIDER_BACKEND="django-test",
    CELERY_TASK_ALWAYS_EAGER=True,
)
class AccountApiTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient(enforce_csrf_checks=True)
        response = self.client.get("/api/auth/csrf/")
        self.csrf_token = response.json()["csrfToken"]

    def post(self, url, payload):
        self.csrf_token = self.client.get("/api/auth/csrf/").json()["csrfToken"]
        with self.captureOnCommitCallbacks(execute=True):
            return self.client.post(
                url,
                payload,
                format="json",
                HTTP_X_CSRFTOKEN=self.csrf_token,
            )

    def post_raw_json(self, url, body):
        self.csrf_token = self.client.get("/api/auth/csrf/").json()["csrfToken"]
        with self.captureOnCommitCallbacks(execute=True):
            return self.client.post(
                url,
                body,
                content_type="application/json",
                HTTP_X_CSRFTOKEN=self.csrf_token,
            )

    def test_registration_defaults_to_candidate_and_requires_email_verification(self):
        response = self.post(
            "/api/auth/register/",
            {"email": "Candidate@Example.com", "password": "A-unique-password-947!"},
        )

        self.assertEqual(response.status_code, 202)
        self.assertEqual(
            response.json(),
            {"detail": "If this email address can be registered, check your inbox for next steps."},
        )
        user = get_user_model().objects.get(email="candidate@example.com")
        self.assertFalse(user.email_verified)
        self.assertFalse(self.client.get("/api/auth/me/").json()["authenticated"])
        self.assertEqual(len(mail.outbox), 1)
        self.assertTrue(EmailDelivery.objects.filter(
            event_type=EmailDelivery.EventType.ACCOUNT_VERIFICATION,
            recipient_email=user.email,
            status=EmailDelivery.Status.SENT,
        ).exists())
        self.assertIn("/auth/verify-email?token=", mail.outbox[0].body)

    def test_registration_stores_a_password_hash(self):
        response = self.post(
            "/api/auth/register/",
            {"email": "hashed@example.com", "password": "A-unique-password-947!"},
        )
        self.assertEqual(response.status_code, 202)
        user = get_user_model().objects.get(email="hashed@example.com")
        self.assertNotEqual(user.password, "A-unique-password-947!")
        self.assertTrue(user.check_password("A-unique-password-947!"))

    def test_employer_registration_is_supported(self):
        response = self.post(
            "/api/auth/register/",
            {
                "email": "employer@example.com",
                "password": "A-unique-password-947!",
                "role": "employer",
            },
        )
        self.assertEqual(response.status_code, 202)
        self.assertEqual(
            get_user_model().objects.get(email="employer@example.com").role,
            get_user_model().Role.EMPLOYER,
        )

    def test_registration_rejects_admin_unknown_and_privilege_fields(self):
        base = {"email": "new@example.com", "password": "A-unique-password-947!"}
        for payload, field in (
            ({**base, "role": "administrator"}, "role"),
            ({**base, "role": "visitor"}, "role"),
            ({**base, "is_staff": True}, "is_staff"),
            ({**base, "is_superuser": True}, "is_superuser"),
        ):
            with self.subTest(payload=payload):
                response = self.post("/api/auth/register/", payload)
                self.assertEqual(response.status_code, 400)
                self.assertIn(field, response.json())
        self.assertFalse(get_user_model().objects.exists())

    def test_registration_reports_django_validation(self):
        invalid = self.post(
            "/api/auth/register/",
            {"email": "not-an-email", "password": "123"},
        )
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("email", invalid.json())
        self.assertIn("password", invalid.json())

    def test_registration_response_does_not_reveal_existing_email_or_change_account(self):
        from domain.models import AccountActionToken

        User = get_user_model()
        existing = User.objects.create_user(
            email="member@example.com",
            password="A-different-password-238!",
            role=User.Role.EMPLOYER,
            email_verified=True,
        )
        original_password = existing.password
        original_role = existing.role

        created = self.post(
            "/api/auth/register/",
            {"email": "new-member@example.com", "password": "A-unique-password-947!"},
        )
        duplicate = self.post(
            "/api/auth/register/",
            {"email": "MEMBER@example.com", "password": "A-unique-password-947!"},
        )
        self.assertEqual((duplicate.status_code, duplicate.json()), (created.status_code, created.json()))
        self.assertEqual(
            created.json(),
            {"detail": "If this email address can be registered, check your inbox for next steps."},
        )

        existing.refresh_from_db()
        self.assertEqual(existing.password, original_password)
        self.assertEqual(existing.role, original_role)
        self.assertTrue(existing.email_verified)
        self.assertEqual(User.objects.filter(email__iexact="member@example.com").count(), 1)
        self.assertEqual(EmailDelivery.objects.filter(recipient_email="member@example.com").count(), 0)
        self.assertFalse(AccountActionToken.objects.filter(user=existing).exists())
        self.assertEqual(len(mail.outbox), 1)

    def test_signin_current_session_and_signout_flow(self):
        User = get_user_model()
        User.objects.create_user(
            email="member@example.com",
            password="A-unique-password-947!",
            role=User.Role.CANDIDATE,
            email_verified=True,
        )
        signed_in = self.post(
            "/api/auth/sign-in/",
            {"email": "MEMBER@example.com", "password": "A-unique-password-947!"},
        )
        self.assertEqual(signed_in.status_code, 200)
        self.assertTrue(self.client.get("/api/auth/me/").json()["authenticated"])

        signed_out = self.post("/api/auth/sign-out/", {})
        self.assertEqual(signed_out.status_code, 200)
        self.assertEqual(signed_out.json(), {"authenticated": False})
        self.assertEqual(
            self.client.get("/api/auth/me/").json(),
            {"authenticated": False, "user": None},
        )

    def test_bad_credentials_are_rejected(self):
        response = self.post(
            "/api/auth/sign-in/",
            {"email": "nobody@example.com", "password": "incorrect"},
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {"detail": "Invalid email or password."})

    def test_signin_rejects_non_object_json(self):
        response = self.post_raw_json("/api/auth/sign-in/", '["email", "password"]')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {"detail": "Expected a JSON object."})

    def test_csrf_is_required_for_register_signin_and_signout(self):
        self.client.cookies.pop("csrftoken", None)
        for url in (
            "/api/auth/register/",
            "/api/auth/sign-in/",
        ):
            with self.subTest(url=url):
                response = self.client.post(url, {}, format="json")
                self.assertEqual(response.status_code, 403)

        User = get_user_model()
        user = User.objects.create_user(
            email="signed-in@example.com",
            password="A-unique-password-947!",
            role=User.Role.CANDIDATE,
            email_verified=True,
        )
        self.client.force_login(user)
        self.client.cookies.pop("csrftoken", None)
        response = self.client.post("/api/auth/sign-out/", {}, format="json")
        self.assertEqual(response.status_code, 403)

    def test_signed_out_logout_is_idempotent_with_valid_csrf(self):
        response = self.post("/api/auth/sign-out/", {})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"authenticated": False})

    def _create_account_user(self, email="member@example.com", verified=False):
        User = get_user_model()
        return User.objects.create_user(
            email=email,
            password="A-unique-password-947!",
            role=User.Role.CANDIDATE,
            email_verified=verified,
        )

    def _token_from_last_email(self):
        from urllib.parse import parse_qs, urlparse

        return parse_qs(urlparse(mail.outbox[-1].body.splitlines()[-1]).query)["token"][0]

    def test_unverified_account_requires_single_use_verification_before_signin(self):
        user = self._create_account_user()
        denied = self.post("/api/auth/sign-in/", {"email": user.email, "password": "A-unique-password-947!"})
        self.assertEqual(denied.status_code, 403)
        self.post("/api/auth/verification/request/", {"email": user.email})
        token = self._token_from_last_email()
        self.assertEqual(self.post("/api/auth/verification/confirm/", {"token": token}).status_code, 200)
        self.assertTrue(get_user_model().objects.get(pk=user.pk).email_verified)
        self.assertEqual(self.post("/api/auth/verification/confirm/", {"token": token}).status_code, 400)
        self.assertEqual(self.post("/api/auth/sign-in/", {"email": user.email, "password": "A-unique-password-947!"}).status_code, 200)

    def test_verification_rejects_replaced_expired_and_malformed_tokens(self):
        from datetime import timedelta
        from django.utils import timezone
        from domain.models import AccountActionToken

        user = self._create_account_user()
        self.post("/api/auth/verification/request/", {"email": user.email})
        replaced = self._token_from_last_email()
        self.post("/api/auth/verification/request/", {"email": user.email})
        self.assertEqual(self.post("/api/auth/verification/confirm/", {"token": replaced}).status_code, 400)
        current = self._token_from_last_email()
        record = AccountActionToken.objects.get(user=user)
        record.expires_at = timezone.now() - timedelta(seconds=1)
        record.save(update_fields=["expires_at"])
        for token in (current, "malformed"):
            self.assertEqual(self.post("/api/auth/verification/confirm/", {"token": token}).status_code, 400)
        self.assertFalse(get_user_model().objects.get(pk=user.pk).email_verified)

    def test_verification_resend_has_neutral_response_for_unknown_and_verified_accounts(self):
        user = self._create_account_user(verified=True)
        unknown = self.post("/api/auth/verification/request/", {"email": "missing@example.com"})
        known = self.post("/api/auth/verification/request/", {"email": user.email})
        self.assertEqual((unknown.status_code, unknown.json()), (known.status_code, known.json()))
        self.assertEqual(mail.outbox, [])

    def test_account_verification_and_recovery_writes_require_csrf(self):
        self.client.cookies.pop("csrftoken", None)
        for url, payload in (
            ("/api/auth/verification/request/", {"email": "member@example.com"}),
            ("/api/auth/verification/confirm/", {"token": "opaque-token"}),
            ("/api/auth/password-reset/request/", {"email": "member@example.com"}),
            ("/api/auth/password-reset/confirm/", {"token": "opaque-token", "password": "A-new-unique-password-856!"}),
        ):
            with self.subTest(url=url):
                response = self.client.post(url, payload, format="json")
                self.assertEqual(response.status_code, 403)

    def test_tokens_are_stored_only_as_digests(self):
        from domain.models import AccountActionToken

        user = self._create_account_user()
        self.post("/api/auth/verification/request/", {"email": user.email})
        raw_token = self._token_from_last_email()
        record = AccountActionToken.objects.get(user=user)
        self.assertNotEqual(record.token_digest, raw_token)
        self.assertEqual(len(record.token_digest), 64)

    def test_recovery_request_has_response_parity_and_reset_token_is_single_use(self):
        user = self._create_account_user(verified=True)
        unknown = self.post("/api/auth/password-reset/request/", {"email": "missing@example.com"})
        self.assertEqual(len(mail.outbox), 0)
        known = self.post("/api/auth/password-reset/request/", {"email": user.email})
        self.assertEqual((unknown.status_code, unknown.json()), (known.status_code, known.json()))
        self.assertEqual(len(mail.outbox), 1)
        self.assertTrue(EmailDelivery.objects.filter(
            event_type=EmailDelivery.EventType.ACCOUNT_RECOVERY,
            recipient_email=user.email,
            status=EmailDelivery.Status.SENT,
        ).exists())
        token = self._token_from_last_email()
        invalid = self.post("/api/auth/password-reset/confirm/", {"token": token, "password": "123"})
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("password", invalid.json())
        new_password = "A-new-unique-password-856!"
        self.assertEqual(self.post("/api/auth/password-reset/confirm/", {"token": token, "password": new_password}).status_code, 200)
        self.assertEqual(self.post("/api/auth/password-reset/confirm/", {"token": token, "password": "Another-new-unique-928!"}).status_code, 400)
        self.assertEqual(self.post("/api/auth/sign-in/", {"email": user.email, "password": "A-unique-password-947!"}).status_code, 400)
        self.assertEqual(self.post("/api/auth/sign-in/", {"email": user.email, "password": new_password}).status_code, 200)

    def test_reset_rejects_malformed_and_expired_tokens_without_changing_password(self):
        from datetime import timedelta
        from django.utils import timezone
        from domain.models import AccountActionToken

        user = self._create_account_user(verified=True)
        self.post("/api/auth/password-reset/request/", {"email": user.email})
        token = self._token_from_last_email()
        record = AccountActionToken.objects.get(user=user)
        record.expires_at = timezone.now() - timedelta(seconds=1)
        record.save(update_fields=["expires_at"])
        for raw in (token, "malformed"):
            response = self.post("/api/auth/password-reset/confirm/", {"token": raw, "password": "A-new-unique-password-856!"})
            self.assertEqual(response.status_code, 400)
        self.assertTrue(get_user_model().objects.get(pk=user.pk).check_password("A-unique-password-947!"))

    def test_registration_blocks_orphaned_accounts_when_resend_config_is_missing_or_placeholder(self):
        from domain.models import AccountActionToken

        bad_configs = [
            {
                "DEBUG": False,
                "EMAIL_PROVIDER_BACKEND": "resend",
                "RESEND_API_KEY": "",
                "DEFAULT_FROM_EMAIL": "InternRadar <notifications@internradar.kz>",
                "PUBLIC_APP_URL": "https://internradar.kz",
                "expected_reason": "missing_api_key",
            },
            {
                "DEBUG": False,
                "EMAIL_PROVIDER_BACKEND": "resend",
                "RESEND_API_KEY": "re_live_123",
                "DEFAULT_FROM_EMAIL": "InternRadar <notifications@internradar.example>",
                "PUBLIC_APP_URL": "https://internradar.kz",
                "expected_reason": "unverified_placeholder_sender",
            },
            {
                "DEBUG": False,
                "EMAIL_PROVIDER_BACKEND": "resend",
                "RESEND_API_KEY": "re_live_123",
                "DEFAULT_FROM_EMAIL": "InternRadar <notifications@internradar.kz>",
                "PUBLIC_APP_URL": "http://localhost:5173",
                "expected_reason": "unconfigured_public_app_url",
            },
            {
                "DEBUG": False,
                "EMAIL_PROVIDER_BACKEND": "resend",
                "RESEND_API_KEY": "re_live_123",
                "DEFAULT_FROM_EMAIL": "InternRadar <notifications@internradar.kz>",
                "PUBLIC_APP_URL": "http://internradar.kz",
                "expected_reason": "unconfigured_public_app_url",
            },
        ]
        for cfg in bad_configs:
            expected_reason = cfg.pop("expected_reason")
            with self.subTest(reason=expected_reason), override_settings(**cfg):
                with self.assertLogs("config.views", level="ERROR") as logs:
                    response = self.post(
                        "/api/auth/register/",
                        {"email": "orphan@example.com", "password": "A-unique-password-947!"},
                    )
                self.assertEqual(response.status_code, 503)
                self.assertFalse(get_user_model().objects.filter(email="orphan@example.com").exists())
                self.assertFalse(AccountActionToken.objects.exists())
                self.assertFalse(EmailDelivery.objects.exists())
                joined = "\n".join(logs.output)
                self.assertIn(f"reason={expected_reason}", joined)
                self.assertNotIn("orphan@example.com", joined)

    def test_verification_resend_returns_uniform_503_when_provider_unconfigured(self):
        user = self._create_account_user(verified=False)
        with override_settings(
            DEBUG=False,
            EMAIL_PROVIDER_BACKEND="resend",
            RESEND_API_KEY="",
            DEFAULT_FROM_EMAIL="InternRadar <notifications@internradar.kz>",
            PUBLIC_APP_URL="https://internradar.kz",
        ):
            with self.assertLogs("config.views", level="ERROR"):
                unknown = self.post("/api/auth/verification/request/", {"email": "missing@example.com"})
                known = self.post("/api/auth/verification/request/", {"email": user.email})
        self.assertEqual(unknown.status_code, 503)
        self.assertEqual((unknown.status_code, unknown.json()), (known.status_code, known.json()))
        self.assertFalse(EmailDelivery.objects.exists())

    @override_settings(
        DEBUG=False,
        EMAIL_PROVIDER_BACKEND="resend",
        RESEND_API_KEY="re_live_valid_key",
        DEFAULT_FROM_EMAIL="InternRadar <notifications@internradar.kz>",
        PUBLIC_APP_URL="https://internradar.kz",
        CELERY_TASK_ALWAYS_EAGER=False,
    )
    def test_registration_succeeds_and_queues_production_link_when_resend_is_configured(self):
        from unittest.mock import patch

        with patch("domain.tasks.send_email_delivery.apply_async") as dispatch:
            response = self.post(
                "/api/auth/register/",
                {"email": "prod-user@example.com", "password": "A-unique-password-947!"},
            )
        self.assertEqual(response.status_code, 202)
        user = get_user_model().objects.get(email="prod-user@example.com")
        self.assertFalse(user.email_verified)
        delivery = EmailDelivery.objects.get(
            recipient_email="prod-user@example.com",
            event_type=EmailDelivery.EventType.ACCOUNT_VERIFICATION,
        )
        self.assertEqual(delivery.status, EmailDelivery.Status.PENDING)
        dispatch.assert_called_once()
        queued_args = dispatch.call_args.kwargs["args"]
        self.assertEqual(queued_args[0], delivery.pk)
        self.assertIn("https://internradar.kz/auth/verify-email?token=", queued_args[2])

    def test_helm_prod_defaults_derive_valid_public_url_and_sender_for_registration(self):
        from unittest.mock import patch
        from config.settings import default_from_email, default_public_app_url

        prod_env = {
            "CSRF_TRUSTED_ORIGINS": "https://internradar.kz,https://www.internradar.kz,https://app.internradar.kz",
        }
        derived_url = default_public_app_url(prod_env, debug=False)
        derived_from = default_from_email(prod_env, debug=False, public_app_url=derived_url)
        self.assertEqual(derived_url, "https://internradar.kz")
        self.assertEqual(derived_from, "InternRadar <notifications@internradar.kz>")

        with override_settings(
            DEBUG=False,
            EMAIL_PROVIDER_BACKEND="resend",
            RESEND_API_KEY="re_live_valid_key",
            DEFAULT_FROM_EMAIL=derived_from,
            PUBLIC_APP_URL=derived_url,
            CELERY_TASK_ALWAYS_EAGER=False,
        ), patch("domain.tasks.send_email_delivery.apply_async") as dispatch:
            response = self.post(
                "/api/auth/register/",
                {"email": "helm-prod@example.com", "password": "A-unique-password-947!"},
            )
        self.assertEqual(response.status_code, 202)
        dispatch.assert_called_once()
        self.assertIn("https://internradar.kz/auth/verify-email?token=", dispatch.call_args.kwargs["args"][2])

    def test_registration_rolls_back_user_when_link_creation_fails(self):
        from unittest.mock import patch
        from domain.models import AccountActionToken

        with patch("config.views.send_account_link", side_effect=RuntimeError("db write failed")):
            with self.assertRaises(RuntimeError):
                self.post(
                    "/api/auth/register/",
                    {"email": "rollback@example.com", "password": "A-unique-password-947!"},
                )
        self.assertFalse(get_user_model().objects.filter(email="rollback@example.com").exists())
        self.assertFalse(AccountActionToken.objects.exists())
        self.assertFalse(EmailDelivery.objects.exists())

    def test_resend_supersedes_broker_failed_pending_delivery_and_dispatches_replacement(self):
        from unittest.mock import patch

        with override_settings(
            DEBUG=False,
            EMAIL_PROVIDER_BACKEND="resend",
            RESEND_API_KEY="re_live_valid_key",
            DEFAULT_FROM_EMAIL="InternRadar <notifications@internradar.kz>",
            PUBLIC_APP_URL="https://internradar.kz",
            CELERY_TASK_ALWAYS_EAGER=False,
        ):
            with self.assertLogs("config.emailing", level="ERROR"):
                with patch("domain.tasks.send_email_delivery.apply_async", side_effect=OSError("broker down")):
                    reg = self.post(
                        "/api/auth/register/",
                        {"email": "recover@example.com", "password": "A-unique-password-947!"},
                    )
            self.assertEqual(reg.status_code, 202)
            stuck = EmailDelivery.objects.get(recipient_email="recover@example.com")
            self.assertEqual(stuck.status, EmailDelivery.Status.PENDING)
            self.assertEqual(stuck.last_error_code, "broker_dispatch_failed")

            with patch("domain.tasks.send_email_delivery.apply_async") as dispatch:
                resend = self.post("/api/auth/verification/request/", {"email": "recover@example.com"})
            self.assertEqual(resend.status_code, 200)
            stuck.refresh_from_db()
            self.assertEqual(stuck.status, EmailDelivery.Status.FAILED)
            self.assertEqual(stuck.last_error_code, "superseded_by_resend")
            replacement = EmailDelivery.objects.exclude(pk=stuck.pk).get(recipient_email="recover@example.com")
            self.assertEqual(replacement.status, EmailDelivery.Status.PENDING)
            dispatch.assert_called_once()
            self.assertEqual(dispatch.call_args.kwargs["args"][0], replacement.pk)

    def test_password_reset_request_returns_uniform_503_with_reset_message_when_unconfigured(self):
        user = self._create_account_user(verified=True)
        with override_settings(
            DEBUG=False,
            EMAIL_PROVIDER_BACKEND="resend",
            RESEND_API_KEY="",
            DEFAULT_FROM_EMAIL="InternRadar <notifications@internradar.kz>",
            PUBLIC_APP_URL="https://internradar.kz",
        ):
            with self.assertLogs("config.views", level="ERROR"):
                unknown = self.post("/api/auth/password-reset/request/", {"email": "missing@example.com"})
                known = self.post("/api/auth/password-reset/request/", {"email": user.email})
        self.assertEqual(unknown.status_code, 503)
        self.assertIn("Password reset email delivery", unknown.json()["detail"])
        self.assertEqual((unknown.status_code, unknown.json()), (known.status_code, known.json()))

    def test_local_http_public_app_url_remains_allowed_when_debug_is_true(self):
        from unittest.mock import patch

        with override_settings(
            DEBUG=True,
            EMAIL_PROVIDER_BACKEND="resend",
            RESEND_API_KEY="re_dev_valid_key",
            DEFAULT_FROM_EMAIL="InternRadar <notifications@internradar.kz>",
            PUBLIC_APP_URL="http://localhost:5173",
            CELERY_TASK_ALWAYS_EAGER=False,
        ), patch("domain.tasks.send_email_delivery.apply_async") as dispatch:
            response = self.post(
                "/api/auth/register/",
                {"email": "local-dev@example.com", "password": "A-unique-password-947!"},
            )
        self.assertEqual(response.status_code, 202)
        dispatch.assert_called_once()
        self.assertIn("http://localhost:5173/auth/verify-email?token=", dispatch.call_args.kwargs["args"][2])

    def test_resend_supersedes_retrying_delivery_and_prevents_stale_worker_send(self):
        from unittest.mock import patch
        from domain.tasks import send_email_delivery

        with override_settings(
            DEBUG=False,
            EMAIL_PROVIDER_BACKEND="resend",
            RESEND_API_KEY="re_live_valid_key",
            DEFAULT_FROM_EMAIL="InternRadar <notifications@internradar.kz>",
            PUBLIC_APP_URL="https://internradar.kz",
            CELERY_TASK_ALWAYS_EAGER=False,
        ):
            with patch("domain.tasks.send_email_delivery.apply_async"):
                reg = self.post(
                    "/api/auth/register/",
                    {"email": "retrying-user@example.com", "password": "A-unique-password-947!"},
                )
            self.assertEqual(reg.status_code, 202)
            retrying = EmailDelivery.objects.get(recipient_email="retrying-user@example.com")
            retrying.status = EmailDelivery.Status.RETRYING
            retrying.last_error_code = "resend_http_503"
            retrying.save(update_fields=("status", "last_error_code"))

            with patch("domain.tasks.send_email_delivery.apply_async") as dispatch:
                resend = self.post("/api/auth/verification/request/", {"email": "retrying-user@example.com"})
            self.assertEqual(resend.status_code, 200)
            retrying.refresh_from_db()
            self.assertEqual(retrying.status, EmailDelivery.Status.FAILED)
            self.assertEqual(retrying.last_error_code, "superseded_by_resend")
            replacement = EmailDelivery.objects.exclude(pk=retrying.pk).get(
                recipient_email="retrying-user@example.com"
            )
            self.assertEqual(replacement.status, EmailDelivery.Status.PENDING)
            dispatch.assert_called_once()
            self.assertEqual(dispatch.call_args.kwargs["args"][0], replacement.pk)

            # A stale Celery retry for the superseded delivery must not call the provider.
            with patch("domain.tasks.send_with_resend") as provider:
                self.assertIsNone(send_email_delivery.run(retrying.pk, "Verify", "old link"))
            provider.assert_not_called()

    def test_concurrent_resend_invalidates_old_token_and_blocks_stale_delivery_even_if_pending(self):
        from unittest.mock import patch
        from urllib.parse import parse_qs, urlparse
        from domain.tasks import send_email_delivery

        with override_settings(
            DEBUG=False,
            EMAIL_PROVIDER_BACKEND="resend",
            RESEND_API_KEY="re_live_valid_key",
            DEFAULT_FROM_EMAIL="InternRadar <notifications@internradar.kz>",
            PUBLIC_APP_URL="https://internradar.kz",
            CELERY_TASK_ALWAYS_EAGER=False,
        ):
            with patch("domain.tasks.send_email_delivery.apply_async") as dispatch1:
                reg = self.post(
                    "/api/auth/register/",
                    {"email": "race-resend@example.com", "password": "A-unique-password-947!"},
                )
            self.assertEqual(reg.status_code, 202)
            old_delivery_id, _, old_body = dispatch1.call_args.kwargs["args"]
            old_token = parse_qs(urlparse(old_body.strip().splitlines()[-1]).query)["token"][0]

            with patch("domain.tasks.send_email_delivery.apply_async") as dispatch2:
                resend = self.post("/api/auth/verification/request/", {"email": "race-resend@example.com"})
            self.assertEqual(resend.status_code, 200)
            new_delivery_id, _, new_body = dispatch2.call_args.kwargs["args"]
            new_token = parse_qs(urlparse(new_body.strip().splitlines()[-1]).query)["token"][0]
            self.assertNotEqual(old_delivery_id, new_delivery_id)

            # Even if the old delivery row were somehow still PENDING, its deleted token blocks dispatch.
            EmailDelivery.objects.filter(pk=old_delivery_id).update(
                status=EmailDelivery.Status.PENDING,
                last_error_code="",
            )
            with patch("domain.tasks.send_with_resend") as provider:
                self.assertIsNone(send_email_delivery.run(old_delivery_id, "Verify", old_body))
            provider.assert_not_called()
            old_delivery = EmailDelivery.objects.get(pk=old_delivery_id)
            self.assertEqual(old_delivery.status, EmailDelivery.Status.FAILED)
            self.assertEqual(old_delivery.last_error_code, "superseded_by_resend")

            # Old token stays invalidated while replacement token verifies the account.
            self.assertEqual(self.post("/api/auth/verification/confirm/", {"token": old_token}).status_code, 400)
            self.assertEqual(self.post("/api/auth/verification/confirm/", {"token": new_token}).status_code, 200)
