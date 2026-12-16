# Cluster (#66, #68)

One k3s node in Yandex Cloud Kazakhstan (zone kz1-a), created by
`infra/terraform/`. Why Kazakhstan and why one node: `docs/infra/dns.md` and the
cost note below.

```
internet ──80/443──▶ Traefik (traefik ns) ──▶ dev:  dev.internradar.kz, api.dev.internradar.kz
   │                     │ TLS 1.2/1.3,           prod: internradar.kz, app., api.
   │                     │ cert-manager LE        obs.: Grafana (observability ns)
   └─22 (SSH, key only)  ▼
                    web (nginx) / api (gunicorn) / worker (Celery) / PgBouncer
                         ▼
                    data ns: Postgres 16, Redis 7  (only dev and prod may connect)
```

| File | What |
|---|---|
| `traefik-values.yaml` | Traefik chart values: TLS 1.2+ with forward-secret AEAD ciphers, strict SNI, `externalTrafficPolicy: Local` (real client IPs for the rate limit), JSON access logs, metrics |
| `cluster-issuers.yaml` | Let's Encrypt staging and prod, HTTP-01 through Traefik |
| `data.yaml` | Postgres and Redis StatefulSets on the node disk, NetworkPolicy, one database and role per environment |
| `observability.yaml` | grafana/otel-lgtm with the InternRadar dashboard and alerts, on `obs.internradar.kz` |
| `bootstrap.sh` | installs all of the above and the app Secrets; idempotent |

Bootstrap requires `OPENAI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`,
`ONCALL_WEBHOOK_TOKEN`, and a read-only `ONCALL_GITHUB_TOKEN` in the ignored
`.secrets.env`. It provisions the same webhook token in Grafana and the prod app
Secret. The on-call responder reads Prometheus, Loki, and Tempo through the
in-cluster `lgtm.observability` service and posts its read-only diagnosis to the
configured Telegram chat.

Per-app edge rules (HSTS, security headers, per-IP rate limit 20 r/s with burst
60, 12 MiB body cap, gzip, HTTP→HTTPS) are Traefik middlewares in the app chart:
`infra/helm/internradar/templates/middlewares.yaml`. The web image adds a strict
CSP (`frontend/deploy/`).

## How it is created

Everything runs from GitHub Actions (`.github/workflows/terraform.yml`), nothing
by hand in the console:

1. Secret `YC_SA_KEY_JSON` (authorized key of the `terraform` service account).
2. Actions → Terraform → Run workflow → `apply`: network, static IP, VM with
   k3s, buckets. The summary lists the DNS records.
3. Enter the records at PS.kz (`docs/infra/dns.md`).
4. Run workflow → `bootstrap`: Traefik, cert-manager, Postgres, Redis, Grafana,
   Secrets, then `helm upgrade --install` for dev and prod.
5. Keyless CI (#124): the first `apply` also creates the GitHub OIDC
   federation (`infra/terraform/ci-identity.tf`). Copy the output
   `ci_service_account_id` into the repository variable `YC_SA_ID`
   (Settings → Secrets and variables → Actions → Variables). From then on the
   workflow trades its GitHub OIDC token at `kz.auth.yandex.cloud` for a
   12-hour IAM token. Then delete the `YC_SA_KEY_JSON` secret and the
   authorized key of the `terraform` account in the console.

By hand instead: `terraform output -raw ssh_private_key > key`, fetch
`/etc/rancher/k3s/k3s.yaml` over SSH, tunnel `-L 16443:127.0.0.1:6443`, then
`infra/cluster/bootstrap.sh` (with `.secrets.env`, see `secrets.env.example`).

## Checked before the cloud existed (15 Dec)

Traefik v3.8.2 with the same TLS options and middlewares (file provider, Docker),
the web image and the API image behind it:

| Check | Result |
|---|---|
| `http://app.…/vacancies` | `308` → `https://app.…/vacancies` |
| `app.…/vacancies/3` | web app, HSTS 1 year + includeSubDomains, CSP with script hashes, `X-Frame-Options: DENY` |
| `app.…/api/health/`, `api.…/api/health/` | `{"status":"ok"}` from the API |
| JS bundle with `Accept-Encoding: gzip` | 95 KB, `content-encoding: gzip` |
| TLS 1.1 / 1.2 / 1.3 | refused / 200 / 200 |
| unknown host name (SNI) | handshake refused |
| 13 MB POST | `413` |
| 200 requests at once from one IP | 74 × 200, 126 × 429 |
| Web app in Chromium | no CSP violations in the console |

Not checked here: cert-manager issuing real certificates and SSL Labs (need the
DNS records), and the k8s CRD wiring (kind cannot start in this sandbox). Both
are part of the `bootstrap` run.

## Cost

Starter grant of the Kazakhstan installation: at least 38,400 ₸ for 60 days
([conditions](https://yandex.cloud/ru-kz/docs/getting-started/usage-grant)). One
2 vCPU / 8 GB VM with a 40 GB SSD and a static IP stays inside it for the weeks we
need; a managed Kubernetes master alone would use up most of it. Stop the VM
after the defense (`terraform destroy`, or stop it in the console) so nothing is
charged when the grant ends.
