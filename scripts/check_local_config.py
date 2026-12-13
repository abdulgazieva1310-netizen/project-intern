"""Validate the placeholder environment sample and Compose configuration."""

from pathlib import Path
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]
REQUIRED_KEYS = {
    "DB_ENGINE",
    "DB_NAME",
    "DB_USER",
    "DB_PASSWORD",
    "DB_HOST",
    "DB_PORT",
    "DJANGO_DEBUG",
    "DJANGO_ALLOWED_HOSTS",
    "CSRF_TRUSTED_ORIGINS",
    "TRUST_PROXY_SSL_HEADER",
    "POSTGRES_PORT",
    "CELERY_BROKER_URL",
    "CELERY_RESULT_BACKEND",
    "REDIS_CACHE_URL",
    "REDIS_PORT",
    "MINIO_ROOT_USER",
    "MINIO_ROOT_PASSWORD",
    "MINIO_API_PORT",
    "MINIO_CONSOLE_PORT",
    "S3_ENDPOINT_URL",
    "S3_BUCKET",
    "S3_ACCESS_KEY_ID",
    "S3_SECRET_ACCESS_KEY",
    "S3_REGION",
    "RESEND_API_KEY",
    "RESEND_FROM_EMAIL",
    "OPENAI_API_KEY",
    "GOOGLE_CALENDAR_CLIENT_ID",
    "GOOGLE_CALENDAR_CLIENT_SECRET",
    "GOOGLE_CALENDAR_REDIRECT_URI",
    "CALENDAR_CREDENTIALS_ENCRYPTION_KEY",
    "MICROSOFT_GRAPH_CLIENT_ID",
    "MICROSOFT_GRAPH_CLIENT_SECRET",
    "MICROSOFT_GRAPH_TENANT",
    "MICROSOFT_GRAPH_REDIRECT_URI",
}
PROVIDER_PLACEHOLDER_KEYS = {
    "RESEND_API_KEY",
    "OPENAI_API_KEY",
    "GOOGLE_CALENDAR_CLIENT_ID",
    "GOOGLE_CALENDAR_CLIENT_SECRET",
    "CALENDAR_CREDENTIALS_ENCRYPTION_KEY",
    "MICROSOFT_GRAPH_CLIENT_ID",
    "MICROSOFT_GRAPH_CLIENT_SECRET",
}


def read_sample(path):
    values = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        key, separator, value = line.partition("=")
        if not separator:
            raise ValueError(f"Invalid environment entry: {line}")
        values[key] = value
    return values


def main():
    env_file = ROOT / ".env.example"
    values = read_sample(env_file)
    missing = REQUIRED_KEYS - values.keys()
    if missing:
        raise SystemExit(f"Missing sample environment keys: {', '.join(sorted(missing))}")
    if any(not values[key] for key in REQUIRED_KEYS):
        raise SystemExit("Sample environment contains an empty required value")
    non_placeholder = [
        key
        for key in PROVIDER_PLACEHOLDER_KEYS
        if not values[key].startswith("replace-with-")
    ]
    if non_placeholder:
        raise SystemExit(
            "Provider credentials must remain placeholders: "
            + ", ".join(sorted(non_placeholder))
        )

    command = [
        "docker",
        "compose",
        "--env-file",
        str(env_file),
        "-f",
        str(ROOT / "compose.yaml"),
        "config",
        "--quiet",
    ]
    try:
        subprocess.run(command, cwd=ROOT, check=True)
    except FileNotFoundError:
        raise SystemExit("Docker Compose v2 is required for the local configuration check")
    except subprocess.CalledProcessError as error:
        raise SystemExit(error.returncode)
    print("Sample environment and Compose configuration are valid.")


if __name__ == "__main__":
    sys.exit(main())
