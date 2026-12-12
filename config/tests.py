from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase
from rest_framework.test import APIClient

from config.celery import app as celery_app
from config.settings import database_config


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


class AccountApiTests(TestCase):
    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        response = self.client.get("/api/auth/csrf/")
        self.csrf_token = response.json()["csrfToken"]

    def post(self, url, payload):
        self.csrf_token = self.client.get("/api/auth/csrf/").json()["csrfToken"]
        return self.client.post(
            url,
            payload,
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token,
        )

    def post_raw_json(self, url, body):
        self.csrf_token = self.client.get("/api/auth/csrf/").json()["csrfToken"]
        return self.client.post(
            url,
            body,
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf_token,
        )

    def test_registration_defaults_to_candidate_and_starts_session(self):
        response = self.post(
            "/api/auth/register/",
            {"email": "Candidate@Example.com", "password": "A-unique-password-947!"},
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["user"]["role"], "candidate")
        self.assertEqual(response.json()["user"]["email"], "candidate@example.com")
        self.assertTrue(response.cookies["sessionid"]["httponly"])
        self.assertEqual(response.cookies["sessionid"]["samesite"], "Lax")
        self.assertEqual(
            self.client.get("/api/auth/me/").json()["user"]["email"],
            "candidate@example.com",
        )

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
        )
        self.client.force_login(user)
        self.client.cookies.pop("csrftoken", None)
        response = self.client.post("/api/auth/sign-out/", {}, format="json")
        self.assertEqual(response.status_code, 403)

    def test_signed_out_logout_is_idempotent_with_valid_csrf(self):
        response = self.post("/api/auth/sign-out/", {})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"authenticated": False})
