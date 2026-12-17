"""Static regression checks for the Jooble Helm wiring (#211).

`templates/configmap.yaml` renders only `.Values.config`, so an environment
variable placed at the root of a values file is silently ignored. These checks
need neither Helm nor PyYAML; CI additionally renders the chart (helm.yml).
"""

from pathlib import Path
import re

from django.test import SimpleTestCase

CHART = Path(__file__).resolve().parent.parent / "infra" / "helm" / "internradar"
ENV_KEY = re.compile(r"^[A-Z][A-Z0-9_]*\s*:")


def _read(path):
    return path.read_text(encoding="utf-8")


def _config_block(text):
    lines, inside = [], False
    for line in text.splitlines():
        if re.match(r"^config:\s*(#.*)?$", line):
            inside = True
            continue
        if inside:
            if line.strip() and not line.startswith((" ", "#")):
                break
            lines.append(line)
    return lines


def _config_value(text, key):
    for line in _config_block(text):
        match = re.match(rf"^\s+{key}:\s*\"?([^\"#\s]*)\"?", line)
        if match:
            return match.group(1)
    return None


class HelmJoobleWiringTests(SimpleTestCase):
    def test_dev_deploy_verifies_and_restarts_jooble_dependencies(self):
        workflow = _read(CHART.parent.parent.parent / ".github" / "workflows" / "terraform.yml")
        self.assertIn("kubectl -n dev patch secret internradar-secrets", workflow)
        self.assertIn("printf '%s' \"$JOOBLE_API_KEY\"", workflow)
        self.assertIn("--patch-file \"$patch_file\"", workflow)
        self.assertIn('umask 077', workflow)
        self.assertIn('mktemp', workflow)
        self.assertIn('trap', workflow)
        self.assertNotIn("--patch -", workflow)
        self.assertNotIn("-p \"$patch_payload\"", workflow)
        self.assertIn("kubectl -n dev rollout restart deployment/internradar-dev-api", workflow)
        self.assertIn("kubectl -n dev rollout status deployment/internradar-dev-api", workflow)
        self.assertLess(workflow.index('initial_prod_flag="$(read_prod_flag)"'),
                        workflow.index('helm upgrade --install internradar-dev'))
        self.assertGreater(workflow.index('[ "$prod_flag" = "$initial_prod_flag" ]'),
                           workflow.index('kubectl -n dev rollout status'))
        self.assertIn('[[ "$initial_prod_flag" =~ ^[01]$ ]]', workflow)
        self.assertIn(".flag == true", workflow)
        self.assertIn(".api_key_present == true", workflow)
        self.assertIn(".redis_url_present == true", workflow)
        self.assertIn(".redis_ok == true", workflow)
        self.assertIn(".jooble_enabled == true", workflow)

    def test_no_env_style_key_at_the_root_of_any_values_file(self):
        for path in sorted(CHART.glob("values*.yaml")):
            stray = [line for line in _read(path).splitlines() if ENV_KEY.match(line)]
            with self.subTest(file=path.name):
                self.assertEqual(stray, [], "env vars must be nested under `config:`")

    def test_jooble_flag_is_defined_under_config_and_off_by_default(self):
        self.assertEqual(_config_value(_read(CHART / "values.yaml"), "JOOBLE_SEARCH_ENABLED"), "0")

    def test_prod_and_dev_enable_jooble_after_signoff(self):
        # Flip prod deliberately, with the sign-off recorded in docs/specs/ATS.md.
        prod = _read(CHART / "values-prod.yaml")
        dev = _read(CHART / "values-dev.yaml")
        self.assertEqual(_config_value(prod, "JOOBLE_SEARCH_ENABLED"), "1")
        self.assertEqual(_config_value(dev, "JOOBLE_SEARCH_ENABLED"), "1")

    def test_configmap_renders_only_values_config(self):
        template = _read(CHART / "templates" / "configmap.yaml")
        self.assertIn("range $k, $v := .Values.config", template)

    def test_secrets_reach_pods_only_through_the_existing_secret(self):
        helpers = _read(CHART / "templates" / "_helpers.tpl")
        self.assertIn("secretRef:", helpers)
        self.assertIn("name: {{ .Values.secrets.existingSecret }}", helpers)
        self.assertIn("configMapRef:", helpers)
        # The key and Redis URL are never templated into manifests or values.
        for path in [*CHART.glob("values*.yaml"), *(CHART / "templates").glob("*")]:
            text = _read(path)
            with self.subTest(file=path.name):
                self.assertNotRegex(text, r"JOOBLE_API_KEY\s*[:=]\s*\S")
                self.assertNotRegex(text, r"REDIS_CACHE_URL\s*[:=]\s*\S")

    def test_api_worker_and_migrate_use_the_shared_env(self):
        for name in ("api.yaml", "worker.yaml", "migrate-job.yaml"):
            with self.subTest(template=name):
                self.assertIn('include "internradar.', _read(CHART / "templates" / name))
        for name in ("api.yaml", "worker.yaml"):
            self.assertIn('include "internradar.appEnv"', _read(CHART / "templates" / name))
