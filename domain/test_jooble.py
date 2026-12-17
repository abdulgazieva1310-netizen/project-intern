from concurrent.futures import ThreadPoolExecutor
import json
from threading import Barrier
from time import monotonic
from unittest.mock import patch
from urllib.error import HTTPError

from django.core.cache import caches

from config.settings import jooble_cache_config
from django.test import TestCase, override_settings

from domain import jooble
from django.core.cache.backends.redis import RedisCache
from domain.http_resilience import HttpResponse


def posting(id=42, title="Стажер QA Engineer", location="Алматы", **fields):
    return {
        "id": id, "title": title, "company": "Example Co", "location": location,
        "link": f"https://kz.jooble.org/jdp/{id}?ref=partner", "snippet": "private fixture text",
        **fields,
    }


@override_settings(
    JOOBLE_SEARCH_ENABLED=True, JOOBLE_API_KEY="fixture-secret-for-tests",
    REDIS_CACHE_URL="redis://fixture.invalid/0",
)
class JoobleSearchTests(TestCase):
    path = "/api/vacancies/jooble/"

    def setUp(self):
        self.addCleanup(caches['jooble'].clear)
        caches['jooble'].clear()
        caches['default'].clear()

    def test_namespaces_share_existing_provider_ledger(self):
        for db in (2, 5):
            config = {"BACKEND": "django.core.cache.backends.redis.RedisCache",
                      "LOCATION": f"redis://fixture.invalid/{db}", "KEY_PREFIX": "internradar"}
            shared = jooble_cache_config(config)
            self.assertEqual(shared["LOCATION"], "redis://fixture.invalid/2")
            self.assertEqual(shared["KEY_PREFIX"], "internradar")
            self.assertEqual(config["LOCATION"], f"redis://fixture.invalid/{db}")

    @patch("domain.jooble.resilient_urlopen")
    def test_search_projects_only_eligible_discovery_metadata(self, transport):
        rows = [
            posting(), posting(), posting(43, "Graduate Software Engineer", "Astana"),
            posting(44, "Trainee Developer", "Astana"), posting(45, "Junior Backend Developer", "Astana"),
            posting(46, location="Remote"), posting(47, "Senior QA Engineer"),
            posting(48, "Junior Sales Manager"),
            posting(49, link="https://kz.jooble.org.evil.test/jdp/49"),
            posting(50, link="https://kz.jooble.org/jdp/50#fragment"),
            posting(51, location="Алматы, Moscow"),
        ]
        transport.return_value = HttpResponse(200, json.dumps({"jobs": rows}).encode())
        response = self.client.get(self.path, {"q": "QA"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        results = response.json()["results"]
        self.assertEqual([item["id"] for item in results], ["42", "43", "44", "45"])
        self.assertEqual([item["opportunity_type"] for item in results], [
            "internship", "graduate", "trainee", "junior",
        ])
        self.assertEqual(results[0], {
            "id": "42", "title": "Стажер QA Engineer", "company": "Example Co",
            "location": "Алматы", "opportunity_type": "internship", "source": "Jooble",
            "source_url": "https://kz.jooble.org/jdp/42?ref=partner",
        })
        self.assertEqual(json.loads(transport.call_args.args[1].data)["location"], "Казахстан")
        city_results = self.client.get(self.path, {"city": "Almaty", "opportunity_type": "internship"})
        self.assertEqual(city_results.json()["results"], [results[0]])
        self.assertEqual(self.client.get("/api/vacancies/").json()["count"], 0)
        self.assertEqual(self.client.get("/api/vacancies/42/").status_code, 404)

    @patch("domain.jooble.resilient_urlopen")
    def test_disabled_and_unsupported_geography_do_not_call_provider(self, transport):
        with self.settings(JOOBLE_SEARCH_ENABLED=False):
            self.assertEqual(self.client.get(self.path).status_code, 404)
            self.assertNotIn("jooble_available", self.client.get("/api/vacancies/").json())
        self.assertTrue(self.client.get("/api/vacancies/").json()["jooble_available"])
        self.assertEqual(self.client.get(self.path, {"country": "Poland"}).json(), {"results": []})
        self.assertEqual(self.client.get(self.path, {"work_format": "remote"}).status_code, 400)
        transport.assert_not_called()

    def remaining_pause(self):
        cache = jooble.cache
        if isinstance(cache, RedisCache):
            key = cache.make_and_validate_key(jooble.PAUSE_KEY)
            return cache._cache.get_client(key, write=True).ttl(key)
        return cache.get(jooble.PAUSE_KEY) - monotonic()

    @patch("domain.jooble.resilient_urlopen")
    def test_overlapping_provider_responses_keep_longest_pause(self, transport):
        for short_status in (401, 403):
            for statuses in ((short_status, 429), (429, short_status)):
                with self.subTest(statuses=statuses):
                    jooble.cache.delete(jooble.PAUSE_KEY)
                    for status in statuses:
                        transport.side_effect = HTTPError("https://example.test", status, "", {}, None)
                        self.assertEqual(self.client.get(self.path).status_code, 503)
                    self.assertGreater(self.remaining_pause(), 86390)

    def test_concurrent_pause_updates_keep_longest_pause(self):
        durations = [900, 86400, 900, 900]
        barrier = Barrier(len(durations))

        def update(seconds):
            barrier.wait(timeout=10)
            jooble._extend_provider_pause(seconds)

        with ThreadPoolExecutor(max_workers=len(durations)) as pool:
            list(pool.map(update, durations))
        self.assertGreater(self.remaining_pause(), 86390)
        self.assertFalse(jooble._reserve_attempt())

    @patch("domain.jooble._extend_provider_pause", side_effect=ConnectionError("Redis unavailable"))
    @patch("domain.jooble._open")
    def test_pause_write_failure_returns_unavailable(self, opener, extend):
        opener.side_effect = HTTPError("https://example.test", 429, "", {}, None)
        self.assertEqual(self.client.get(self.path).status_code, 503)
        extend.assert_called_once_with(86400)
        opener.assert_called_once()

    @patch("domain.jooble._open")
    def test_403_pauses_provider_and_does_not_expose_secret(self, opener):
        opener.side_effect = HTTPError(
            "https://kz.jooble.org/api/fixture-secret-for-tests",
            403, "fixture-secret-for-tests", None, None,
        )
        for _ in range(2):
            response = self.client.get(self.path)
            self.assertEqual(response.status_code, 503)
            self.assertNotContains(response, "fixture-secret-for-tests", status_code=503)
        opener.assert_called_once()
        self.assertEqual(self.client.get("/api/vacancies/").status_code, 200)

    @patch("domain.jooble._open")
    @patch("domain.jooble.DAILY_ATTEMPT_LIMIT", 1)
    def test_retry_consumes_same_daily_attempt_budget(self, opener):
        opener.side_effect = HTTPError("https://example.test", 502, "", None, None)
        self.assertEqual(self.client.get(self.path).status_code, 503)
        self.assertEqual(self.client.get(self.path).status_code, 503)
        opener.assert_called_once()

    @patch("domain.jooble._open")
    def test_production_without_redis_and_cache_failure_fail_closed(self, opener):
        with self.settings(DEBUG=False, REDIS_CACHE_URL=""):
            self.assertEqual(self.client.get(self.path).status_code, 404)
            self.assertNotIn("jooble_available", self.client.get("/api/vacancies/").json())
        broken_cache = type("BrokenCache", (), {"get": staticmethod(lambda *a, **kw: (_ for _ in ()).throw(RuntimeError("redis down")))})()
        with patch("domain.jooble.cache", broken_cache):
            self.assertEqual(self.client.get(self.path).status_code, 503)
            self.assertEqual(self.client.get("/api/vacancies/").status_code, 200)
        opener.assert_not_called()

    @patch("domain.jooble._open")
    def test_429_pauses_without_retry_and_echoed_secret_is_blocked(self, opener):
        opener.side_effect = HTTPError("https://kz.jooble.org/api/fixture-secret-for-tests", 429, "", None, None)
        for _ in range(2):
            response = self.client.get(self.path)
            self.assertEqual(response.status_code, 503)
            self.assertNotContains(response, "fixture-secret-for-tests", status_code=503)
        opener.assert_called_once()

        caches['jooble'].clear()
        with patch(
            "domain.jooble.resilient_urlopen",
            return_value=HttpResponse(200, b'{"jobs": [], "debug": "fixture-secret-for-tests"}'),
        ):
            response = self.client.get(self.path)
            self.assertEqual(response.status_code, 503)
            self.assertNotContains(response, "fixture-secret-for-tests", status_code=503)
