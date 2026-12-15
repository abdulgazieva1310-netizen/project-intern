# InternRadar Helm chart (#66)

`internradar/` deploys the API (gunicorn), the Celery worker and a migration
job from the image that `.github/workflows/image.yml` pushes to GHCR.

| What | How |
| --- | --- |
| dev / prod separation | one release per namespace: `dev` with `values-dev.yaml`, `prod` with `values-prod.yaml` |
| Probes | API: `startupProbe`, `readinessProbe`, `livenessProbe` on `/api/health/` with the real `Host` and `X-Forwarded-Proto: https`, so `ALLOWED_HOSTS` and the HTTPS redirect behave as for users. Worker: `celery inspect ping` on its own node |
| Resources | explicit `requests` and `limits` for every container |
| Autoscaling | HPA on CPU and memory for the API (dev 1-3, prod 2-10) and the worker in prod (2-6) |
| Disruption | PodDisruptionBudget `minAvailable: 1` for the API and worker in prod |
| Rollout | `RollingUpdate` with `maxUnavailable: 0`; a pod gets traffic only after readiness passes, so a broken release never replaces a healthy one |
| Migrations | `manage.py migrate` as a Helm `pre-install,pre-upgrade` hook Job: a failed migration stops the release before new pods start |
| Security | non-root uid 10001, read-only root filesystem (writable `/tmp` only), all capabilities dropped, `RuntimeDefault` seccomp |
| Secrets | never in values: the chart reads the Secret named in `secrets.existingSecret`, created by Sealed Secrets or External Secrets |
| Ingress / TLS | `ingress.enabled` with cert-manager; switched on in #68 |

## Install

```sh
kubectl create namespace dev
# create the internradar-secrets Secret in dev (Sealed Secrets / External Secrets)
helm upgrade --install internradar infra/helm/internradar -n dev \
  -f infra/helm/internradar/values-dev.yaml --set image.tag=<date>-<sha> --atomic --timeout 10m

kubectl create namespace prod
helm upgrade --install internradar infra/helm/internradar -n prod \
  -f infra/helm/internradar/values-prod.yaml --set image.tag=<same tag as dev> --atomic --timeout 10m
```

`--atomic` rolls the release back automatically if the pods do not become
ready. Replace the `internradar.example` host names once the `.kz` domain is
bought (#64).

## Check

```sh
helm lint infra/helm/internradar -f infra/helm/internradar/values-prod.yaml
helm template t infra/helm/internradar -f infra/helm/internradar/values-prod.yaml | kubeconform -strict -summary
kubectl get deploy,hpa,pdb,pods -n prod
```

CI runs the first two on every PR (`.github/workflows/helm.yml`).

## Connection pooling and backups (#71)

- **PgBouncer** (`templates/pgbouncer.yaml`, on by default, 2 replicas and a PDB in prod).
  The API and worker get `DB_HOST=<release>-pgbouncer`, `DB_PORT=6432` and
  `DB_BEHIND_PGBOUNCER=true` (Django then turns off server-side cursors, which do not survive
  transaction pooling). The migration job and the backup still connect directly.
  Checked locally: the 25K load tier through PgBouncer in transaction mode with
  `MAX_PREPARED_STATEMENTS=200`, 6 gunicorn workers and 2 Celery processes: 7,253 requests,
  0% errors, p95 69 ms, and the whole run used 5 real Postgres connections.
- **Connection budget**: each PgBouncer pod opens at most `defaultPoolSize + reservePoolSize`
  server connections (also enforced with `MAX_DB_CONNECTIONS`). The chart fails to render if
  `replicas x that` is more than `database.maxConnections - database.reservedConnections`.
  The defaults fit the smallest DigitalOcean plan (22 connections: 2 x 10, 2 kept for the
  migration job and the backup). Set `database.maxConnections` and `config.DB_PORT` from the
  provider's page and connection string once the cloud is chosen.
- **TLS and secrets**: PgBouncer and the backup use `sslmode=verify-full` against the CA in the
  `database.caSecret` Secret (download it from the provider). Both pods get only the keys they
  need (`DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`; the uploader only `BACKUP_S3_*`), not
  the whole app Secret.
- **Shutdown**: a 10 s `preStop` lets the Service drop the pod first, then PgBouncer waits for
  clients to finish (90 s grace).
- **Backups** (`templates/backup-cronjob.yaml`): daily `pg_dump` to S3-compatible storage,
  14 days kept. Each dump has a `.manifest` with row counts, index count and the last
  migration, read in the same snapshot as the dump, so a restore can be checked even when the
  original database is gone. A failed prune fails the job (the new dump is kept). The Secret needs the `BACKUP_S3_*` keys. Drill and restore steps:
  `docs/infra/backup-restore-drill.md`.
