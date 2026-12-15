"""Small AWS Signature V4 client for the configured private S3 bucket.

Keeping this adapter on the standard library avoids requiring a new S3 SDK. It
uses path-style requests, which work with the local MinIO configuration.
"""

from datetime import datetime, timezone
import hashlib
import hmac
import http.client
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

from config.telemetry import provider_calls
from domain.http_resilience import CircuitOpenError, resilient_urlopen


class ObjectStorageError(Exception):
    pass


def _sha256(value):
    return hashlib.sha256(value).hexdigest()


def _sign(key, value):
    return hmac.new(key, value.encode("utf-8"), hashlib.sha256).digest()


def _build_signed_request(method, endpoint, path, body):
    url = f"{endpoint.scheme}://{endpoint.netloc}{path}"
    payload_hash = _sha256(body)
    now = datetime.now(timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    region = settings.S3_REGION
    service = "s3"
    headers = {
        "host": endpoint.netloc,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    canonical_headers = "".join(f"{name}:{headers[name]}\n" for name in sorted(headers))
    signed_headers = ";".join(sorted(headers))
    canonical_request = "\n".join((method, path, "", canonical_headers, signed_headers, payload_hash))
    scope = f"{date_stamp}/{region}/{service}/aws4_request"
    string_to_sign = "\n".join(("AWS4-HMAC-SHA256", amz_date, scope, _sha256(canonical_request.encode())))
    date_key = _sign(("AWS4" + settings.S3_SECRET_ACCESS_KEY).encode(), date_stamp)
    region_key = _sign(date_key, region)
    service_key = _sign(region_key, service)
    signing_key = _sign(service_key, "aws4_request")
    signature = hmac.new(signing_key, string_to_sign.encode(), hashlib.sha256).hexdigest()
    authorization = (
        f"AWS4-HMAC-SHA256 Credential={settings.S3_ACCESS_KEY_ID}/{scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )
    request = Request(url, data=body if method in ("PUT", "POST") else None, method=method)
    for name, value in headers.items():
        request.add_header(name, value)
    request.add_header("Authorization", authorization)
    return request


def _storage_request(method, key, body=b"", stream=False):
    if not all((settings.S3_ENDPOINT_URL, settings.S3_BUCKET,
                settings.S3_ACCESS_KEY_ID, settings.S3_SECRET_ACCESS_KEY)):
        raise ImproperlyConfigured("S3-compatible storage is not fully configured.")

    endpoint = urlsplit(settings.S3_ENDPOINT_URL)
    if endpoint.scheme not in ("http", "https") or not endpoint.netloc:
        raise ImproperlyConfigured("S3_ENDPOINT_URL must be an absolute HTTP(S) URL.")
    path = f"{endpoint.path.rstrip('/')}/{quote(settings.S3_BUCKET, safe='-_.~')}/{quote(key, safe='/-_.~')}"
    try:
        response = resilient_urlopen(
            "s3",
            lambda: _build_signed_request(method, endpoint, path, body),
            opener=urlopen,
            stream=stream,
        )
    except CircuitOpenError as error:
        raise ObjectStorageError(f"Private object storage {method} failed.") from error
    except HTTPError as error:
        code = f"s3_http_{error.code}"
        error.close()
        provider_calls.add(1, {"provider": "s3", "outcome": "error", "code": code})
        raise ObjectStorageError(f"Private object storage {method} failed.") from error
    except (URLError, TimeoutError, OSError, http.client.HTTPException) as error:
        provider_calls.add(1, {"provider": "s3", "outcome": "error", "code": "s3_unavailable"})
        raise ObjectStorageError(f"Private object storage {method} failed.") from error
    provider_calls.add(1, {"provider": "s3", "outcome": "ok"})
    return response if stream else response.body


def put_object(key, content):
    _storage_request("PUT", key, content)


def open_object(key):
    """Open a private object response for bounded, incremental reads."""
    return _storage_request("GET", key, stream=True)


def delete_object(key):
    _storage_request("DELETE", key)
