"""Offline tests for alert filtering, read-only diagnosis, and safe delivery."""

from __future__ import annotations

from unittest import TestCase

from .service import EvidenceReader, OnCallResponder, ResponderError, Settings, normalize_alerts


class FakeResponse:
    def __init__(self, payload):
        self.payload = payload

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self, _size=-1):
        import json
        return json.dumps(self.payload).encode()


class FakeEvidence:
    def __init__(self):
        self.calls = []

    def prometheus(self):
        self.calls.append("prometheus")
        return {"api_5xx_rate": ["0.12"], "api_p95_ms": ["920"]}

    def loki(self):
        self.calls.append("loki")
        return [{"trace_id": "aabbccddeeff0011", "http_route": "/api/vacancies/"}]

    def tempo(self, trace_id):
        self.calls.append(("tempo", trace_id))
        return {"spans": [{"service": "internradar-api", "name": "GET /api/vacancies/", "status": "ERROR"}]}

    def deployments(self):
        self.calls.append("deployments")
        return {"recent_deploy_diff": {"commits": ["Example release"], "files": ["domain/vacancy_api.py"]}}


class OnCallResponderTests(TestCase):
    def test_normalize_alerts_redacts_secrets_and_ignores_extra_fields(self):
        alerts = normalize_alerts({"alerts": [{
            "status": "firing",
            "labels": {"alertname": "API down", "route": "/api/"},
            "annotations": {"summary": "Failure for jane@example.com", "description": "token=abc123"},
            "generatorURL": "https://grafana.example/alert",
            "values": {"secret": "ignored"},
        }]})
        self.assertEqual(alerts[0]["labels"], {"alertname": "API down", "route": "/api/"})
        self.assertNotIn("jane@example.com", alerts[0]["annotations"]["summary"])
        self.assertNotIn("abc123", alerts[0]["annotations"]["description"])
        self.assertNotIn("values", alerts[0])

    def test_rejects_missing_alert_array(self):
        with self.assertRaises(ResponderError):
            normalize_alerts({})

    def test_deployment_version_fallback_compares_running_image_to_main(self):
        responses = [
            [],
            [{"sha": "bbbbbbb000000000000000000000000000000000"}],
            {
                "base_commit": {"sha": "aaaaaaa000000000000000000000000000000000"},
                "head_commit": {"sha": "bbbbbbb000000000000000000000000000000000"},
                "commits": [{"commit": {"message": "Fix vacancy query\nDetails"}}],
                "files": [{"filename": "domain/vacancy_api.py"}],
            },
        ]
        requests = []

        def opener(request, timeout):
            requests.append(request)
            return FakeResponse(responses.pop(0))

        reader = EvidenceReader(Settings(
            webhook_token="w" * 32, telegram_token="bot", telegram_chat_id="42", openai_api_key="key",
            github_repository="example/project", github_token="read-only",
            deployed_version="sha-aaaaaaa000000000000000000000000000000000",
        ), opener=opener)
        result = reader.deployments()

        self.assertEqual(result["recent_deploy_diff"]["base"], "aaaaaaa000000000000000000000000000000000")
        self.assertEqual(result["recent_deploy_diff"]["head"], "bbbbbbb000000000000000000000000000000000")
        self.assertEqual(result["recent_deploy_diff"]["commits"], ["Fix vacancy query"])
        self.assertTrue(all(request.get_method() == "GET" for request in requests))
        self.assertTrue(all(request.get_header("Authorization") == "Bearer read-only" for request in requests))

    def test_firing_alert_sends_diagnosis_with_evidence_and_no_remediation(self):
        evidence = FakeEvidence()
        telegram_messages = []
        requests = []

        def opener(request, timeout):
            requests.append((request, timeout))
            if "/responses" in request.full_url:
                return FakeResponse({"output": [{"content": [{"type": "output_text", "text": "Suspected cause: recent API change. Confidence: medium. Rollback only after operator review."}]}]})
            if "/sendMessage" in request.full_url:
                import json
                telegram_messages.append(json.loads(request.data)["text"])
                return FakeResponse({"ok": True})
            raise AssertionError("unexpected outbound request")

        responder = OnCallResponder(Settings(
            webhook_token="hook", telegram_token="bot", telegram_chat_id="42", openai_api_key="key",
        ), opener=opener, evidence=evidence)
        delivered = responder.handle({"alerts": [{
            "status": "firing",
            "labels": {"alertname": "High 5xx", "severity": "critical", "environment": "prod", "trace_id": "aabbccddeeff0011"},
            "annotations": {"summary": "5xx error rate above threshold", "description": "Inspect recent deploys"},
            "startsAt": "2026-12-16T10:00:00Z",
        }]})

        self.assertEqual(delivered, 1)
        self.assertEqual(evidence.calls, ["prometheus", "loki", "deployments", ("tempo", "aabbccddeeff0011")])
        self.assertIn("Endpoint: /api/vacancies/", telegram_messages[0])
        self.assertIn("recent_deploy_diff", telegram_messages[0])
        self.assertIn("no rollback or production action was run", telegram_messages[0])
        self.assertEqual([request.get_method() for request, _ in requests], ["POST", "POST"])
        self.assertTrue(all(timeout <= 12 for _, timeout in requests))

    def test_resolved_alert_does_not_create_ai_or_telegram_actions(self):
        requests = []
        responder = OnCallResponder(
            Settings(webhook_token="hook", telegram_token="bot", telegram_chat_id="42", openai_api_key="key"),
            opener=lambda request, timeout: requests.append(request),
            evidence=FakeEvidence(),
        )
        self.assertEqual(responder.handle({"alerts": [{"status": "resolved", "labels": {"alertname": "API down"}}]}), 0)
        self.assertEqual(requests, [])


if __name__ == "__main__":
    import unittest
    unittest.main()
