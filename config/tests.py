from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import mail
from django.test import SimpleTestCase, TestCase
from django.test.utils import override_settings
from rest_framework.test import APIClient

from config.celery import app as celery_app
from config.settings import database_config
from domain.models import EmailDelivery


class HealthEndpointTests(SimpleTestCase):
    def test_health_endpoint_is_public_and_returns_expected_json(self):
        response = APIClient().get("/api/health/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})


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
            },
        )

    def test_database_configuration_defaults_to_in_memory_sqlite(self):
        self.assertEqual(
            database_config({}),
            {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"},
        )

    def test_celery_application_uses_django_broker_configuration(self):
        self.assertEqual(celery_app.conf.broker_url, settings.CELERY_BROKER_URL)
        self.assertEqual(celery_app.main, "internradar")
        self.assertIn("expire-past-deadline-vacancies-hourly", settings.CELERY_BEAT_SCHEDULE)
        self.assertIn("queue-vacancy-deadline-reminders-daily", settings.CELERY_BEAT_SCHEDULE)
        celery_app.autodiscover_tasks(force=True)
        self.assertIn("domain.send_email_delivery", celery_app.tasks)
        self.assertIn("domain.expire_vacancies", celery_app.tasks)
        self.assertIn("domain.queue_vacancy_deadline_reminders", celery_app.tasks)

    def test_placeholder_sample_has_no_real_provider_credentials(self):
        from scripts.check_local_config import REQUIRED_KEYS, ROOT, read_sample

        values = read_sample(ROOT / ".env.example")
        self.assertTrue(REQUIRED_KEYS.issubset(values))
        for key in (
            "RESEND_API_KEY",
            "OPENAI_API_KEY",
            "GOOGLE_CALENDAR_CLIENT_ID",
            "GOOGLE_CALENDAR_CLIENT_SECRET",
            "MICROSOFT_GRAPH_CLIENT_ID",
            "MICROSOFT_GRAPH_CLIENT_SECRET",
        ):
            self.assertIn("replace-with-", values[key])


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    EMAIL_PROVIDER_BACKEND="django-test",
    CELERY_TASK_ALWAYS_EAGER=True,
)
class AccountApiTests(TestCase):
    def setUp(self):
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

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["user"]["role"], "candidate")
        self.assertEqual(response.json()["user"]["email"], "candidate@example.com")
        user = get_user_model().objects.get(email="candidate@example.com")
        self.assertFalse(user.email_verified)
        self.assertFalse(self.client.get("/api/auth/me/").json()["authenticated"])
        self.assertEqual(len(mail.outbox), 1)
        self.assertTrue(EmailDelivery.objects.filter(
            event_type=EmailDelivery.EventType.ACCOUNT_VERIFICATION,
            recipient_email=user.email,
            status=EmailDelivery.Status.SENT,
        ).exists())
        self.assertIn("verify-email", mail.outbox[0].body)

    def test_registration_stores_a_password_hash(self):
        response = self.post(
            "/api/auth/register/",
            {"email": "hashed@example.com", "password": "A-unique-password-947!"},
        )
        self.assertEqual(response.status_code, 201)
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
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["user"]["role"], "employer")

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

    def test_registration_reports_django_validation_and_case_insensitive_duplicate(self):
        invalid = self.post(
            "/api/auth/register/",
            {"email": "not-an-email", "password": "123"},
        )
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("email", invalid.json())
        self.assertIn("password", invalid.json())

        self.post(
            "/api/auth/register/",
            {"email": "member@example.com", "password": "A-unique-password-947!"},
        )
        duplicate = self.post(
            "/api/auth/register/",
            {"email": "MEMBER@example.com", "password": "A-unique-password-947!"},
        )
        self.assertEqual(duplicate.status_code, 400)
        self.assertIn("already exists", duplicate.json()["email"][0])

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
