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

## Dev-only immutable deployment

To deploy a commit to dev without changing prod, run the **Terraform (Yandex
Cloud KZ)** workflow on the `main` branch and select `deploy-dev`. Set
`image_sha` to the short or full commit SHA (for example, `c760cb0`). The
workflow verifies that the commit is on `main` and that both `api` and `web`
GHCR images tagged `sha-<full-commit-sha>` exist, then upgrades only the
`internradar-dev` release in namespace `dev`. It waits for the web rollout and
checks that the live dev bundle contains the requested Remote internships
button. The `bootstrap` action has a separate purpose and deploys both dev and
prod; do not select it for a dev-only release.

Equivalent CLI trigger:

```sh
gh workflow run terraform.yml --ref main -f action=deploy-dev -f image_sha=c760cb0
```

## Read-only on-call responder (#128)

`values-prod.yaml` enables a small ClusterIP responder service. Before rollout,
add these keys to `internradar-secrets`: `ONCALL_WEBHOOK_TOKEN`,
`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `OPENAI_API_KEY`, and
`ONCALL_GITHUB_TOKEN` (read-only access to repository deployments and commits).
Configure `oncallResponder.prometheusURL`, `lokiURL`, and `tempoURL` to the
read-only datasource API endpoints reachable from the prod namespace. These
addresses depend on where `obs.internradar.kz` and its data sources are hosted;
they are intentionally not guessed in the chart. The responder fails startup
when any datasource URL or required credential is missing, so set them before
enabling the prod release.

Configure Grafana's `ONCALL_WEBHOOK_URL` as
`http://internradar-prod-oncall-responder.prod.svc.cluster.local:8090/grafana` when
Grafana runs in the same cluster, and set its `ONCALL_WEBHOOK_TOKEN` to the same
secret value. For an external Grafana, use a private, authenticated route to the
ClusterIP service; do not expose the webhook publicly without equivalent access
controls. Keep the direct Telegram contact point alongside the webhook so the
original alert is delivered even if diagnosis is unavailable.

The responder only makes read queries and sends a diagnosis to Telegram. It has
no Kubernetes credentials. Rollback commands are suggestions only and require
operator verification and approval. `ONCALL_GITHUB_TOKEN` needs read-only access
to production deployment metadata and repository commits.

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
