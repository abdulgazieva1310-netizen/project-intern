"""Microsoft OAuth and idempotent Outlook event synchronization."""

import hashlib
import http.client
import json
import logging
import time
import uuid
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, quote
from urllib.request import Request, urlopen

from celery import shared_task
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from datetime import timezone as datetime_timezone

from domain.google_calendar import GoogleCalendarError, _decrypt_credentials, _encrypt_credentials
from domain.models import CalendarConnection, CalendarEventLink, Interview


from config.telemetry import provider_calls
from domain.http_resilience import CircuitOpenError, resilient_urlopen

logger = logging.getLogger(__name__)
MICROSOFT_OAUTH_SESSION_KEY = "microsoft_calendar_oauth_state"
GRAPH_ROOT = "https://graph.microsoft.com/v1.0"
MICROSOFT_SCOPES = "User.Read Calendars.ReadWrite offline_access"


class MicrosoftCalendarError(Exception):
    def __init__(self, code, status=None):
        super().__init__(code)
        self.code = code
        self.status = status


def _encrypt(credentials):
    try:
        return _encrypt_credentials(credentials)
    except GoogleCalendarError as error:
        raise MicrosoftCalendarError(error.code) from error


def _decrypt(connection):
    try:
        return _decrypt_credentials(connection)
    except GoogleCalendarError as error:
        raise MicrosoftCalendarError(error.code) from error


def _authority():
    tenant = quote(settings.MICROSOFT_GRAPH_TENANT, safe="")
    return f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0"


def _provider_configured():
    values = (
        settings.MICROSOFT_GRAPH_CLIENT_ID,
        settings.MICROSOFT_GRAPH_CLIENT_SECRET,
        settings.MICROSOFT_GRAPH_TENANT,
        settings.MICROSOFT_GRAPH_REDIRECT_URI,
    )
    return all(value and not value.startswith("replace-with-") for value in values)


def microsoft_authorization_url(state):
    if not _provider_configured():
        raise MicrosoftCalendarError("provider_not_configured")
    params = {
        "client_id": settings.MICROSOFT_GRAPH_CLIENT_ID,
        "response_type": "code",
        "redirect_uri": settings.MICROSOFT_GRAPH_REDIRECT_URI,
        "response_mode": "query",
        "scope": MICROSOFT_SCOPES,
        "state": state,
        "prompt": "consent",
    }
    return f"{_authority()}/authorize?{urlencode(params)}"


def _form_post(url, values, *, retryable=None):
    request = Request(
        url,
        data=urlencode(values).encode("ascii"),
        headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"},
        method="POST",
    )
    try:
        response = resilient_urlopen(
            "microsoft_graph", request, opener=urlopen, retryable=retryable
        )
        raw = response.body
        try:
            body = json.loads(raw) if raw else {}
        except (ValueError, TypeError):
            raise MicrosoftCalendarError("invalid_provider_response", response.status) from None
        return response.status, body
    except CircuitOpenError:
        raise MicrosoftCalendarError("provider_circuit_open") from None
    except HTTPError as error:
        try:
            raw = error.read()
        finally:
            error.close()
        try:
            body = json.loads(raw) if raw else {}
        except (ValueError, TypeError):
            body = {}
        return error.code, body
    except (URLError, TimeoutError, OSError, http.client.HTTPException):
        raise MicrosoftCalendarError("provider_unavailable") from None


def _request(method, url, *, access_token=None, data=None, retryable=None):
    headers = {"Accept": "application/json", "Prefer": 'IdType="ImmutableId"'}
    payload = None
    if data is not None:
        payload = json.dumps(data).encode("utf-8")
        headers["Content-Type"] = "application/json"
    if access_token:
        headers["Authorization"] = f"Bearer {access_token}"
    request = Request(url, data=payload, headers=headers, method=method)
    try:
        response = resilient_urlopen(
            "microsoft_graph", request, opener=urlopen, retryable=retryable
        )
        raw = response.body
        try:
            body = json.loads(raw) if raw else {}
        except (ValueError, TypeError):
            raise MicrosoftCalendarError("invalid_provider_response", response.status) from None
        return response.status, body
    except CircuitOpenError:
        raise MicrosoftCalendarError("provider_circuit_open") from None
    except HTTPError as error:
        try:
            raw = error.read()
        finally:
            error.close()
        try:
            body = json.loads(raw) if raw else {}
        except (ValueError, TypeError):
            body = {}
        return error.code, body
    except (URLError, TimeoutError, OSError, http.client.HTTPException):
        raise MicrosoftCalendarError("provider_unavailable") from None


def complete_microsoft_authorization(code):
    if not _provider_configured():
        raise MicrosoftCalendarError("provider_not_configured")
    status, tokens = _form_post(f"{_authority()}/token", {
        "client_id": settings.MICROSOFT_GRAPH_CLIENT_ID,
        "client_secret": settings.MICROSOFT_GRAPH_CLIENT_SECRET,
        "code": code,
        "redirect_uri": settings.MICROSOFT_GRAPH_REDIRECT_URI,
        "grant_type": "authorization_code",
        "scope": MICROSOFT_SCOPES,
    }, retryable=False)
    if status != 200 or not tokens.get("access_token") or not tokens.get("refresh_token"):
        raise MicrosoftCalendarError("authorization_failed", status)
    profile_status, profile = _request(
        "GET", f"{GRAPH_ROOT}/me?$select=id", access_token=tokens["access_token"]
    )
    if profile_status != 200 or not profile.get("id"):
        raise MicrosoftCalendarError("account_lookup_failed", profile_status)
    credentials = {
        "access_token": tokens["access_token"],
        "refresh_token": tokens["refresh_token"],
        "expires_at": time.time() + int(tokens.get("expires_in", 3600)),
    }
    return profile["id"], _encrypt(credentials)


def _access_token(connection):
    if not _provider_configured():
        raise MicrosoftCalendarError("provider_not_configured")
    credentials = _decrypt(connection)
    if credentials.get("expires_at", 0) > time.time() + 60:
        return credentials["access_token"]
    # Microsoft Entra ID rotates refresh tokens on use (single-use / reuse
    # detection); retrying POST /token after an ambiguous timeout risks
    # invalid_grant and unintended connection revocation.
    status, renewed = _form_post(f"{_authority()}/token", {
        "client_id": settings.MICROSOFT_GRAPH_CLIENT_ID,
        "client_secret": settings.MICROSOFT_GRAPH_CLIENT_SECRET,
        "refresh_token": credentials["refresh_token"],
        "grant_type": "refresh_token",
        "scope": MICROSOFT_SCOPES,
    }, retryable=False)
    if status != 200 or not renewed.get("access_token"):
        if status in (400, 401):
            connection.state = CalendarConnection.State.REVOKED
            connection.revoked_at = timezone.now()
            connection.encrypted_credentials = b""
            connection.sync_status = "error"
            connection.last_sync_error = "authorization_revoked"
            connection.save(update_fields=(
                "state", "revoked_at", "encrypted_credentials", "sync_status", "last_sync_error",
            ))
            raise MicrosoftCalendarError("authorization_revoked", status)
        raise MicrosoftCalendarError("token_refresh_failed", status)
    credentials["access_token"] = renewed["access_token"]
    credentials["refresh_token"] = renewed.get("refresh_token", credentials["refresh_token"])
    credentials["expires_at"] = time.time() + int(renewed.get("expires_in", 3600))
    connection.encrypted_credentials = _encrypt(credentials)
    connection.save(update_fields=("encrypted_credentials",))
    return credentials["access_token"]


def disconnect_microsoft_connection(connection):
    # Microsoft exposes no delegated OAuth token-revocation endpoint for this
    # flow. Locally remove the saved tokens and stop future background syncs.
    connection.state = CalendarConnection.State.REVOKED
    connection.revoked_at = timezone.now()
    connection.encrypted_credentials = b""
    connection.sync_status = "pending"
    connection.last_sync_error = ""
    connection.save(update_fields=(
        "state", "revoked_at", "encrypted_credentials", "sync_status", "last_sync_error",
    ))


def _graph_request(connection, method, url, *, data=None):
    # Graph POST is retryable only with a deterministic transactionId; PATCH updates replace known fields.
    upper_method = method.upper()
    if upper_method == "POST":
        retryable = True if (isinstance(data, dict) and data.get("transactionId")) else False
    elif upper_method == "PATCH":
        retryable = True
    else:
        retryable = None
    token = _access_token(connection)
    status, body = _request(method, url, access_token=token, data=data, retryable=retryable)
    if status == 401:
        credentials = _decrypt(connection)
        credentials["expires_at"] = 0
        connection.encrypted_credentials = _encrypt(credentials)
        connection.save(update_fields=("encrypted_credentials",))
        token = _access_token(connection)
        status, body = _request(method, url, access_token=token, data=data, retryable=retryable)
    return status, body


def _format_utc(value):
    return value.astimezone(datetime_timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")


def _event_payload(interview, connection_id):
    vacancy = interview.application.vacancy
    body = interview.notes.strip()
    if interview.meeting_url:
        body = f"{body}\n\nMeeting link: {interview.meeting_url}".strip()
    event = {
        "subject": f"Interview: {vacancy.title}",
        "body": {"contentType": "text", "content": body},
        "start": {"dateTime": _format_utc(interview.start_at), "timeZone": "UTC"},
        "end": {"dateTime": _format_utc(interview.end_at), "timeZone": "UTC"},
        "transactionId": str(uuid.uuid5(
            uuid.NAMESPACE_URL, f"internradar:{connection_id}:{interview.pk}"
        )),
    }
    if interview.location:
        event["location"] = {"displayName": interview.location}
    return event


def sync_interview(connection_id, interview_id):
    connection = CalendarConnection.objects.filter(
        pk=connection_id,
        provider=CalendarConnection.Provider.MICROSOFT,
        state=CalendarConnection.State.ACTIVE,
    ).first()
    if connection is None:
        return
    interview = Interview.objects.select_related("application__vacancy").filter(pk=interview_id).first()
    if interview is None:
        return
    link = CalendarEventLink.objects.filter(connection=connection, interview=interview).first()
    event_url = f"{GRAPH_ROOT}/me/events/{quote(link.provider_event_id, safe='')}" if link else None
    try:
        if interview.is_cancelled:
            if link:
                status, _ = _graph_request(connection, "DELETE", event_url)
                if status not in (204, 404):
                    raise MicrosoftCalendarError("event_delete_failed", status)
                link.delete()
        else:
            event = _event_payload(interview, connection.pk)
            if link:
                update_data = {key: value for key, value in event.items() if key != "transactionId"}
                status, _ = _graph_request(connection, "PATCH", event_url, data=update_data)
                if status == 404:
                    status, created = _graph_request(
                        connection, "POST", f"{GRAPH_ROOT}/me/events", data=event
                    )
                    if status == 201 and created.get("id"):
                        link.provider_event_id = created["id"]
                        link.save(update_fields=("provider_event_id", "updated_at"))
                    else:
                        raise MicrosoftCalendarError("event_recreate_failed", status)
            else:
                status, created = _graph_request(
                    connection, "POST", f"{GRAPH_ROOT}/me/events", data=event
                )
                if status != 201 or not created.get("id"):
                    raise MicrosoftCalendarError("event_create_failed", status)
                CalendarEventLink.objects.get_or_create(
                    connection=connection,
                    interview=interview,
                    defaults={"provider_event_id": created["id"]},
                )
            if status not in (200, 201, 204):
                raise MicrosoftCalendarError("event_update_failed", status)
        connection.sync_status = "synced"
        connection.last_sync_error = ""
        connection.last_synced_at = timezone.now()
        connection.save(update_fields=("sync_status", "last_sync_error", "last_synced_at"))
    except MicrosoftCalendarError as error:
        connection.refresh_from_db()
        connection.sync_status = "error"
        connection.last_sync_error = error.code[:80]
        connection.save(update_fields=("sync_status", "last_sync_error"))
        if (
            error.status in (408, 429, 500, 502, 503, 504)
            or error.code in ("provider_unavailable", "provider_circuit_open")
        ):
            raise
        logger.warning("Microsoft Calendar interview sync failed (connection=%s, code=%s)", connection.pk, error.code)
        provider_calls.add(1, {"provider": "microsoft_graph", "outcome": "error", "code": error.code})


@shared_task(bind=True, name="domain.sync_microsoft_calendar_interview", max_retries=5)
def sync_microsoft_calendar_interview(self, connection_id, interview_id):
    try:
        return sync_interview(connection_id, interview_id)
    except MicrosoftCalendarError as error:
        delay = min(60 * (2 ** self.request.retries), 3600)
        raise self.retry(exc=error, countdown=delay, max_retries=self.max_retries)
