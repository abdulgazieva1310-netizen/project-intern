"""Google Calendar OAuth and event synchronization without exposing credentials."""

import base64
import hashlib
import http.client
import json
import logging
import secrets
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from celery import shared_task
from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from domain.models import CalendarConnection, CalendarEventLink, EmployerMembership, Interview


from config.telemetry import provider_calls
from domain.http_resilience import CircuitOpenError, resilient_urlopen

logger = logging.getLogger(__name__)

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
CALENDAR_API = "https://www.googleapis.com/calendar/v3"
GOOGLE_SCOPES = "openid email https://www.googleapis.com/auth/calendar.events"
OAUTH_SESSION_KEY = "google_calendar_oauth_state"


class GoogleCalendarError(Exception):
    def __init__(self, code="provider_error", status=None):
        super().__init__(code)
        self.code = code
        self.status = status


def _credentials_cipher():
    key = settings.CALENDAR_CREDENTIALS_ENCRYPTION_KEY
    if not key:
        raise GoogleCalendarError("encryption_not_configured")
    try:
        return Fernet(key.encode("ascii"))
    except (ValueError, TypeError, UnicodeEncodeError) as error:
        raise GoogleCalendarError("encryption_not_configured") from error


def _encrypt_credentials(credentials):
    return _credentials_cipher().encrypt(json.dumps(credentials).encode("utf-8"))


def _decrypt_credentials(connection):
    try:
        return json.loads(_credentials_cipher().decrypt(bytes(connection.encrypted_credentials)))
    except (InvalidToken, ValueError, TypeError) as error:
        raise GoogleCalendarError("credentials_unavailable") from error


def _request(method, url, *, data=None, access_token=None, retryable=None):
    headers = {"Accept": "application/json"}
    payload = None
    if data is not None:
        payload = json.dumps(data).encode("utf-8")
        headers["Content-Type"] = "application/json"
    if access_token:
        headers["Authorization"] = f"Bearer {access_token}"
    request = Request(url, data=payload, headers=headers, method=method)
    try:
        response = resilient_urlopen(
            "google_calendar", request, opener=urlopen, retryable=retryable
        )
        raw = response.body
        try:
            body = json.loads(raw) if raw else {}
        except (ValueError, TypeError) as error:
            raise GoogleCalendarError("invalid_provider_response", response.status) from error
        return response.status, body
    except CircuitOpenError as error:
        raise GoogleCalendarError("provider_circuit_open") from error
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
    except (URLError, TimeoutError, OSError, http.client.HTTPException) as error:
        raise GoogleCalendarError("provider_unavailable") from error


def _form_post(url, values, *, retryable=None):
    payload = urlencode(values).encode("ascii")
    request = Request(url, data=payload, headers={"Content-Type": "application/x-www-form-urlencoded"})
    try:
        response = resilient_urlopen(
            "google_calendar", request, opener=urlopen, retryable=retryable
        )
        try:
            body = json.loads(response.body or b"{}")
        except (ValueError, TypeError) as error:
            raise GoogleCalendarError("invalid_provider_response", response.status) from error
        return response.status, body
    except CircuitOpenError as error:
        raise GoogleCalendarError("provider_circuit_open") from error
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
    except (URLError, TimeoutError, OSError, http.client.HTTPException) as error:
        raise GoogleCalendarError("provider_unavailable") from error


def authorization_url(state):
    if not settings.GOOGLE_CALENDAR_CLIENT_ID or not settings.GOOGLE_CALENDAR_CLIENT_SECRET:
        raise GoogleCalendarError("provider_not_configured")
    _credentials_cipher()
    params = {
        "client_id": settings.GOOGLE_CALENDAR_CLIENT_ID,
        "redirect_uri": settings.GOOGLE_CALENDAR_REDIRECT_URI,
        "response_type": "code",
        "scope": GOOGLE_SCOPES,
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
        "state": state,
    }
    return f"{AUTH_URL}?{urlencode(params)}"


def complete_authorization(code):
    status, tokens = _form_post(TOKEN_URL, {
        "code": code,
        "client_id": settings.GOOGLE_CALENDAR_CLIENT_ID,
        "client_secret": settings.GOOGLE_CALENDAR_CLIENT_SECRET,
        "redirect_uri": settings.GOOGLE_CALENDAR_REDIRECT_URI,
        "grant_type": "authorization_code",
    }, retryable=False)
    if status != 200 or not tokens.get("access_token") or not tokens.get("refresh_token"):
        raise GoogleCalendarError("authorization_failed", status)
    info_status, info = _request("GET", USERINFO_URL, access_token=tokens["access_token"])
    if info_status != 200 or not info.get("sub"):
        raise GoogleCalendarError("account_lookup_failed", info_status)
    credentials = {
        "access_token": tokens["access_token"],
        "refresh_token": tokens["refresh_token"],
        "expires_at": time.time() + int(tokens.get("expires_in", 3600)),
        "token_type": tokens.get("token_type", "Bearer"),
    }
    return info["sub"], _encrypt_credentials(credentials)


def _access_token(connection):
    credentials = _decrypt_credentials(connection)
    if credentials.get("expires_at", 0) > time.time() + 60:
        return credentials, credentials["access_token"]
    # OAuth POST /token has no Idempotency-Key and RFC 6749 permits token
    # rotation; disable HTTP-level retries and let Celery retry transient errors.
    status, renewed = _form_post(TOKEN_URL, {
        "client_id": settings.GOOGLE_CALENDAR_CLIENT_ID,
        "client_secret": settings.GOOGLE_CALENDAR_CLIENT_SECRET,
        "refresh_token": credentials["refresh_token"],
        "grant_type": "refresh_token",
    }, retryable=False)
    if status != 200 or not renewed.get("access_token"):
        if status in (400, 401):
            connection.state = CalendarConnection.State.REVOKED
            connection.revoked_at = timezone.now()
            connection.encrypted_credentials = b""
            connection.sync_status = "error"
            connection.last_sync_error = "authorization_revoked"
            connection.save(update_fields=("state", "revoked_at", "encrypted_credentials", "sync_status", "last_sync_error"))
            raise GoogleCalendarError("authorization_revoked", status)
        raise GoogleCalendarError("token_refresh_failed", status)
    credentials["access_token"] = renewed["access_token"]
    credentials["expires_at"] = time.time() + int(renewed.get("expires_in", 3600))
    credentials["refresh_token"] = renewed.get("refresh_token", credentials["refresh_token"])
    connection.encrypted_credentials = _encrypt_credentials(credentials)
    connection.save(update_fields=("encrypted_credentials",))
    return credentials, credentials["access_token"]


def revoke_connection(connection):
    credentials = _decrypt_credentials(connection)
    status, _ = _form_post(REVOKE_URL, {"token": credentials["refresh_token"]}, retryable=True)
    if status not in (200, 400):
        raise GoogleCalendarError("revocation_failed", status)
    connection.state = CalendarConnection.State.REVOKED
    connection.revoked_at = timezone.now()
    connection.encrypted_credentials = b""
    connection.sync_status = "pending"
    connection.last_sync_error = ""
    connection.save(update_fields=("state", "revoked_at", "encrypted_credentials", "sync_status", "last_sync_error"))


def _event_body(interview):
    vacancy = interview.application.vacancy
    description = interview.notes.strip()
    if interview.meeting_url:
        description = f"{description}\n\nMeeting link: {interview.meeting_url}".strip()
    body = {
        "summary": f"Interview: {vacancy.title}",
        "start": {"dateTime": interview.start_at.isoformat(), "timeZone": interview.timezone_name},
        "end": {"dateTime": interview.end_at.isoformat(), "timeZone": interview.timezone_name},
        "status": "confirmed",
        "description": description,
        "location": interview.location,
    }
    return body


def _google_request(connection, method, url, *, data=None):
    # POST to Google Calendar is retryable only when carrying a deterministic event id.
    retryable = True if (method.upper() == "POST" and isinstance(data, dict) and data.get("id")) else None
    _, token = _access_token(connection)
    status, body = _request(method, url, data=data, access_token=token, retryable=retryable)
    if status == 401:
        connection.encrypted_credentials = _encrypt_credentials({**_decrypt_credentials(connection), "expires_at": 0})
        connection.save(update_fields=("encrypted_credentials",))
        _, token = _access_token(connection)
        status, body = _request(method, url, data=data, access_token=token, retryable=retryable)
    return status, body


def sync_interview(connection_id, interview_id):
    connection = CalendarConnection.objects.filter(
        pk=connection_id, state=CalendarConnection.State.ACTIVE,
        provider=CalendarConnection.Provider.GOOGLE,
    ).first()
    if connection is None:
        return
    interview = Interview.objects.select_related(
        "application__vacancy", "application__candidate", "created_by"
    ).filter(pk=interview_id).first()
    if interview is None:
        return
    link = CalendarEventLink.objects.filter(connection=connection, interview=interview).first()
    # Google event IDs use the base32hex alphabet (0-9, a-v). Hex IDs prefixed
    # with arbitrary text can contain characters Google rejects, so encode the
    # deterministic key using the provider's accepted alphabet.
    event_id = link.provider_event_id if link else base64.b32hexencode(
        hashlib.sha256(f"{connection.pk}:{interview.pk}".encode("ascii")).digest()
    ).decode("ascii").rstrip("=").lower()
    event_url = f"{CALENDAR_API}/calendars/primary/events/{event_id}"
    try:
        if interview.is_cancelled:
            if link:
                status, _ = _google_request(connection, "DELETE", event_url + "?sendUpdates=none")
                if status not in (200, 204, 404):
                    raise GoogleCalendarError("event_delete_failed", status)
                link.delete()
        else:
            body = _event_body(interview)
            body["id"] = event_id
            if link:
                status, _ = _google_request(connection, "PUT", event_url + "?sendUpdates=none", data=body)
                if status == 404:
                    status, _ = _google_request(
                        connection, "POST", f"{CALENDAR_API}/calendars/primary/events?sendUpdates=none", data=body
                    )
                    if status == 409:
                        status, _ = _google_request(connection, "PUT", event_url + "?sendUpdates=none", data=body)
            else:
                status, _ = _google_request(
                    connection, "POST", f"{CALENDAR_API}/calendars/primary/events?sendUpdates=none", data=body
                )
                if status == 409:
                    status, _ = _google_request(connection, "PUT", event_url + "?sendUpdates=none", data=body)
                if status in (200, 201):
                    CalendarEventLink.objects.get_or_create(
                        connection=connection,
                        interview=interview,
                        defaults={"provider_event_id": event_id},
                    )
            if status not in (200, 201):
                raise GoogleCalendarError("event_upsert_failed", status)
        connection.sync_status = "synced"
        connection.last_sync_error = ""
        connection.last_synced_at = timezone.now()
        connection.save(update_fields=("sync_status", "last_sync_error", "last_synced_at"))
    except GoogleCalendarError as error:
        connection.refresh_from_db()
        connection.sync_status = "error"
        connection.last_sync_error = error.code[:80]
        connection.save(update_fields=("sync_status", "last_sync_error"))
        if (
            error.status in (429, 500, 502, 503, 504)
            or error.code in ("provider_unavailable", "provider_circuit_open")
        ):
            raise
        logger.warning("Google Calendar interview sync failed (connection=%s, code=%s)", connection.pk, error.code)
        provider_calls.add(1, {"provider": "google_calendar", "outcome": "error", "code": error.code})


@shared_task(bind=True, name="domain.sync_google_calendar_interview", max_retries=5)
def sync_google_calendar_interview(self, connection_id, interview_id):
    try:
        return sync_interview(connection_id, interview_id)
    except GoogleCalendarError as error:
        delay = min(60 * (2 ** self.request.retries), 3600)
        raise self.retry(exc=error, countdown=delay, max_retries=self.max_retries)


def schedule_interview_sync(interview_id, user_ids, *, using="default"):
    unique_user_ids = tuple(set(user_ids))

    def enqueue():
        interview = Interview.objects.using(using).filter(pk=interview_id).first()
        user_ids_for_event = set(unique_user_ids)
        if interview:
            user_ids_for_event.update(EmployerMembership.objects.using(using).filter(
                company_id=interview.application.vacancy.company_id,
                is_active=True,
            ).values_list("user_id", flat=True))
        for provider in (CalendarConnection.Provider.GOOGLE, CalendarConnection.Provider.MICROSOFT):
            connections = CalendarConnection.objects.using(using).filter(
                user_id__in=user_ids_for_event,
                provider=provider,
                state=CalendarConnection.State.ACTIVE,
            ).values_list("pk", flat=True)
            if provider == CalendarConnection.Provider.GOOGLE:
                task = sync_google_calendar_interview
            else:
                from domain.microsoft_calendar import sync_microsoft_calendar_interview

                task = sync_microsoft_calendar_interview
            for connection_id in connections:
                task.delay(connection_id, interview_id)

    transaction.on_commit(enqueue, using=using)
