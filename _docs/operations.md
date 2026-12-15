# Deployment, monitoring, and recovery

This guide describes an operator-run deployment and a recovery rehearsal for
the InternRadar MVP. Hosting and object-storage providers are deployment
choices; replace the example host names and secret-manager references with the
values for each environment. Do not use local `.env` values in production.

## Production components

| Component | Responsibility | Configuration |
|---|---|---|
| React browser client (`frontend/`) | Static browser application built with Vite; calls the API over HTTPS | Public API base URL (empty for same-origin `/api/` routing) and client-side feature settings only. Never place provider keys or database credentials in a browser bundle. |
| Django API | Authentication, permissions, product rules, and REST endpoints | HTTPS origin, database, Redis, private object storage, and provider settings. Production requires a unique secret key, explicit hosts and browser origins, secure cookies, and HSTS. |
| Celery worker | Email and calendar synchronization plus other retryable jobs | Same application release and server-side settings as the API; access to Redis, PostgreSQL, and required providers. |
| Celery Beat | Schedules vacancy expiration and deadline reminders | One active scheduler per environment; use the same release and configuration as the worker. |
| PostgreSQL | Durable product data and provider metadata | Managed database, encrypted storage, restricted network access, and automated backups. |
| Redis | Celery broker and shared API throttle cache | Private network access. Redis is transient queue/cache state, not the source of truth. |
| Private object storage | CV document bytes | Private bucket, encryption, versioning or a separate backup, and server-only credentials. |
| Secret manager | Provider credentials and encryption keys | Separate values per environment with access limited to the API and worker identities. |

The sample Compose file is for local development. For production, deploy the
API, worker, and scheduler as separate processes or services, and serve the
client from a static host or CDN. Set the client API base URL to the deployed
API origin. Keep API and client origins consistent with the configured session
and CSRF policy.

## Environment values and secrets

Environment-specific values include public host names, API/client origins,
database host and name, Redis URL, object-storage endpoint, bucket name, region,
file-size limits, and the Google OAuth redirect URL. Keep these in the
deployment environment configuration.

Treat the following as secrets: Django `DJANGO_SECRET_KEY`, database password,
Resend/OpenAI/Google/Microsoft credentials, S3 access credentials, and
`CALENDAR_CREDENTIALS_ENCRYPTION_KEY`. Store them in the deployment secret
manager, inject them only into server processes that need them, and never put
them in a repository, image, support ticket, command history, or client bundle.
Keep the calendar encryption key stable across restarts and backups; changing
it makes stored calendar credentials unreadable.

Use separate credentials for local, staging, and production. The production
API and worker must share the same Django, provider, database, Redis, and
storage settings. Set `REDIS_CACHE_URL` to a shared Redis database so rate
limits are consistent across API instances. The in-memory cache fallback is
for local development and isolated tests only.

Set `DJANGO_DEBUG=False`, a unique `DJANGO_SECRET_KEY`, and explicit
`DJANGO_ALLOWED_HOSTS` in production. Set `CSRF_TRUSTED_ORIGINS` to the exact
HTTPS origins of browser clients. The API rejects other browser origins and
requires CSRF tokens for cookie-authenticated state changes. Keep the client
and API on the same site where possible; truly cross-site session cookies
require `SESSION_COOKIE_SAMESITE=None` and `CSRF_COOKIE_SAMESITE=None`, both
with secure cookies enabled, and may be restricted by browser third-party
cookie policy.

The application redirects HTTP to HTTPS and requires secure session and CSRF
cookies when `DJANGO_DEBUG=False`. If TLS terminates at a reverse proxy, set
`TRUST_PROXY_SSL_HEADER=True` only when that trusted proxy removes any inbound
`X-Forwarded-Proto` supplied by clients and writes its own value. Restrict
direct access to the Django service so clients cannot spoof that header. If
traffic reaches Django directly over HTTPS, leave this setting false.

## Release and database migrations

1. Build and identify one immutable application release. Keep its migration
   files and matching client assets available for rollback.
2. Before a schema change, review `uv run python manage.py migrate --plan` and
   confirm a recent database backup is restorable.
3. Run `uv run python manage.py migrate` once as a controlled release step,
   before routing traffic to code that requires the new schema.
4. Check `uv run python manage.py check`, the public health endpoint, and
   representative authenticated and public API flows. Then start or roll the
   API, workers, and scheduler onto the same release.
5. Watch API errors, worker failures, queue depth, and provider delivery state
   during the release window.

Prefer additive migrations that remain compatible with the previous release.
For a failed release, roll application services back to the previous image
only when that image supports the migrated schema. Do not assume a migration
can be reversed: inspect its operations and data effects first. If a migration
is reversible and rollback is necessary, pause writes and workers, take a
fresh backup, review `migrate --plan <app> <previous_migration>`, then run the
approved reverse migration. For destructive or irreversible changes, restore
the database backup into a new database and recover through the restore
procedure below instead of guessing at a reverse migration.

## Health and task monitoring

The Django readiness endpoint is `GET /api/health/`. It confirms the API
process is serving requests; it is not a full dependency check. Also monitor
the managed database, Redis, object-storage availability, API error rates,
Celery worker heartbeats, and the Celery Beat process with the hosting
platform's health checks.

Send API and Celery logs to the environment's centralized log service. Alert
on repeated worker exits, sustained queue growth, and task failures. Inspect
the durable delivery and calendar state in PostgreSQL when a provider fails:
`EmailDelivery` records retain delivery status and a bounded error code, while
calendar connections expose sync status and a bounded error code. Logs should
contain operational identifiers and error codes only; do not log passwords,
OAuth/API tokens, CV bytes, or candidate profile content. Provider credentials
must be rotated through the secret manager, not copied into logs.

Redis may lose queued work when its failure policy or storage is lost. It may
be flushed during a recovery. After Redis returns, restart the worker and
scheduler, inspect pending/retrying `EmailDelivery` rows and calendar
connections in error state, and use the product's retry/reconnect flows or the
operator's approved requeue procedure. Do not delete durable product records
to clear a queue problem.

## PostgreSQL backup and restore

Use the managed database's encrypted automated backups and point-in-time
recovery where available. Keep an additional encrypted logical backup outside
the database account. Choose backup frequency and retention to meet the
environment's recovery-point and recovery-time objectives, and rehearse restore
before relying on the backup. Never store a database password in the backup
command itself; use the provider's short-lived credentials or a protected
password file.

For a logical backup, use a restricted operator host and a destination with
enough free space:

```sh
export PGPASSFILE="/run/secrets/postgres-pgpass"
export BACKUP_FILE="/secure-backup-path/internradar-YYYYMMDDTHHMMSSZ.dump"
pg_dump --format=custom --no-owner \
  --host="$DB_HOST" --port="$DB_PORT" --username="$DB_USER" \
  --dbname="$DB_NAME" \
  --file="$BACKUP_FILE"
pg_restore --list "$BACKUP_FILE"
```

Encrypt the resulting file before transferring it to the backup location, and
record its checksum, timestamp, database release, and storage snapshot
identifier. Do not print connection strings or secret values in logs.

For a recovery rehearsal or an incident:

1. Isolate a new restore environment and create an empty PostgreSQL database.
   Do not restore over the live production database as the first attempt.
2. Restore the selected database snapshot or logical dump into that database.
   For a logical dump, use the matching database role and an empty target:

   ```sh
   pg_restore --no-owner --role="$DB_USER" \
     --dbname="$RESTORE_DATABASE_URL" "$BACKUP_FILE"
   ```

3. Restore the matching private object-storage snapshot or version set. The
   database contains object keys and metadata, not CV bytes; both stores must
   represent a compatible recovery point.
4. Inject the matching environment's secrets, including the calendar
   encryption key, then deploy the application release compatible with the
   restored schema.
5. Run `uv run python manage.py check`, inspect
   `uv run python manage.py showmigrations`, and call `GET /api/health/`.
   Verify a non-sensitive sample document and database record through the
   authorized application paths before opening the environment to users.
6. Start Redis, workers, and Beat. Review pending email deliveries, failed
   calendar syncs, and task queues; use approved retry/reconnect operations
   for work that was queued after the selected recovery point.
7. Record the restore point, missing or replayed work, elapsed recovery time,
   and any failed checks. Keep the environment isolated until an operator has
   approved switching traffic.

## CV document retention and recovery assumptions

CV bytes live in private object storage; PostgreSQL stores metadata and opaque
object keys. A candidate can delete an unreferenced document. A CV referenced
by an application is protected from deletion so the application record remains
reviewable. The current MVP does not define automatic CV expiration or account
deletion retention. The product owner must set those policies before
production and implement any required automated purge.

Object-storage backups and PostgreSQL backups can preserve deleted CVs until
their backup retention period expires. Restrict backup access, apply the same
privacy controls as the live bucket, and include backup expiration in any
deletion policy. Never restore CVs into a public bucket. If an object is missing
after restore, keep it unavailable and investigate the storage snapshot; do not
substitute another candidate's document or expose the raw object key.
