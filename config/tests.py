from django.conf import settings
from django.test import SimpleTestCase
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
