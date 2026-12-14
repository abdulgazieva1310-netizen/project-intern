# Google Calendar setup

> **Release scope note (#40 / #59):** External Google Calendar synchronization is **Post-MVP (Deferred)** per CEO Review ([`docs/product/ceo-review.md`](../docs/product/ceo-review.md)). Internal interview scheduling remains in the MVP; this document preserves the historical backend implementation from #24 (see [ADR 0008](../docs/adr/0008-internal-interview-scheduling-and-post-mvp-calendar-sync.md)).

Google Calendar sync uses a Google OAuth web client. Enable the Google Calendar API in the Google Cloud project, configure the OAuth consent screen, and add the callback URL below as an authorized redirect URI for the web client:

```text
http://localhost:8000/api/calendar/google/callback/
```

For production, set `GOOGLE_CALENDAR_REDIRECT_URI` to the HTTPS callback URL on the API host and register that exact URL with Google. Set `PUBLIC_APP_URL` to the frontend URL so the OAuth callback can return the user to the app.

Configure these server-side environment values:

- `GOOGLE_CALENDAR_CLIENT_ID`
- `GOOGLE_CALENDAR_CLIENT_SECRET`
- `GOOGLE_CALENDAR_REDIRECT_URI`
- `CALENDAR_CREDENTIALS_ENCRYPTION_KEY`

Generate a Fernet key once for the deployment and store it in the secret manager:

```sh
uv run python -c 'from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())'
```

Keep the same key across application restarts and workers. Existing calendar credentials cannot be decrypted after the key changes. Never commit real OAuth credentials or the Fernet key.

The authorization asks for OpenID account identity and the `calendar.events` scope. Refresh tokens remain encrypted in the database. Interview creation, changes, and cancellation enqueue provider sync through Celery; transient provider errors are retried, and the calendar connection shows the latest sync outcome with a manual retry action.
