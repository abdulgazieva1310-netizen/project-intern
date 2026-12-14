# Microsoft Outlook Calendar setup

> **Release scope note (#40 / #59):** External Microsoft Outlook synchronization is **Post-MVP (Deferred)** per CEO Review ([`docs/product/ceo-review.md`](../docs/product/ceo-review.md)). Internal interview scheduling remains in the MVP; this document preserves the historical backend implementation from #25 (see [ADR 0008](../docs/adr/0008-internal-interview-scheduling-and-post-mvp-calendar-sync.md)).

Microsoft calendar synchronization uses Microsoft identity platform OAuth and
Microsoft Graph delegated permissions. Register a web application in Microsoft
Entra ID, add the exact API callback as a web redirect URI, and select the
account types the product should support. The default tenant value `common`
supports work/school and personal Microsoft accounts; deployments can select a
specific tenant.

Register this local redirect URI for development:

```text
http://localhost:8000/api/calendar/microsoft/callback/
```

For production, configure `MICROSOFT_GRAPH_REDIRECT_URI` to the HTTPS API
callback and register the exact same value in Entra ID. Configure these server
environment values:

- `MICROSOFT_GRAPH_CLIENT_ID`
- `MICROSOFT_GRAPH_CLIENT_SECRET`
- `MICROSOFT_GRAPH_TENANT`
- `MICROSOFT_GRAPH_REDIRECT_URI`
- `CALENDAR_CREDENTIALS_ENCRYPTION_KEY`
- `PUBLIC_APP_URL`

The delegated consent asks for `User.Read`, `Calendars.ReadWrite`, and
`offline_access`. `Calendars.ReadWrite` is required to create, update, and
delete the signed-in user's default-calendar events. `offline_access` enables
server-side refresh tokens. Tokens are encrypted before storage; the encryption
key must stay stable across API and worker restarts.

The authenticated client starts OAuth by navigating to
`GET /api/calendar/microsoft/connect/`. Microsoft returns to the registered
callback; the API verifies session-bound state, stores encrypted credentials,
and queues existing interview syncs. The client can read connection and sync
state from `GET /api/calendar/connections/`, retry with
`POST /api/calendar/microsoft/retry/`, and disconnect locally with
`DELETE /api/calendar/microsoft/disconnect/`.

Events are created in the signed-in user's default calendar and use UTC
instants. Graph event IDs are stored with the internal interview. Stable
`transactionId` values make create retries safe; later changes update the
stored event, and cancellation removes it. Provider errors stay on the calendar
connection and leave the internal interview unchanged.

Disconnecting clears InternRadar's locally stored tokens and stops future
synchronization; existing Outlook events remain in the user's calendar. The
user can also remove InternRadar's consent from their Microsoft account's app
permissions. Microsoft account or organization administrators may revoke
consent at any time; expired or revoked refresh tokens move the connection to
an error/reconnect state without deleting interview records.
