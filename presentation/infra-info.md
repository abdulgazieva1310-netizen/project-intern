# InternRadar: infrastructure at a glance

Owner: sabinasuleimenn-ss (Platform, SRE & Load). For grading, not for the 7-minute talk.

## Map

Live since 15 Dec 2026: https://internradar.kz (prod), https://dev.internradar.kz (dev),
https://api.internradar.kz, https://obs.internradar.kz (Grafana).

```mermaid
flowchart TB
  U[Users] --> DNS["internradar.kz, A records at PS.kz (#64)"]
  DNS --> TR["Traefik ingress + cert-manager, Let's Encrypt, HSTS, rate limit (#68)"]
  subgraph YC["Yandex Cloud Kazakhstan, one VM, k3s (Terraform #67)"]
    subgraph K8s["Helm chart infra/helm/internradar, dev and prod namespaces (#66)"]
      TR --> WEB["web (nginx, React build)"]
      TR --> API["API pods, prod HPA 2-3, PDB, probes, non-root, read-only FS"]
      API --> PGB["PgBouncer x2 (transaction pooling)"]
      API --> RQ[Redis]
      W["Celery workers (HPA 1-2)"] --> RQ
      W --> PGB
      MJ["Migrate job (pre-upgrade hook)"]
      BK["Backup CronJob (nightly pg_dump)"]
    end
    PG[(PostgreSQL 16 StatefulSet, namespace data)]
  end
  PGB --> PG
  MJ --> PG
  BK --> PG
  BK --> S3[(Yandex Object Storage: CVs, dumps, Terraform state)]
  API -. OTLP .-> G["Grafana LGTM: traces, metrics, logs"]
  G -- alerts --> TG[Telegram]
  GH["GitHub Actions: tests, gitleaks, Trivy, Helm lint, terraform plan/apply"] --> GHCR[GHCR image] --> K8s
```

## What is done and where the proof is

| Requirement | Status | Evidence |
|---|---|---|
| Hardened container, Trivy in CI | done (#65) | `Dockerfile`, `.github/workflows/image.yml`: uid 10001, pinned base, fails on fixable CRITICAL |
| Kubernetes manifests, HPA, probes, zero-downtime | done, live (#66) | `infra/helm/`; migrations as a pre-upgrade hook; prod replaces one api pod at a time (one node, no room for a surge pod, #136); `kubectl get hpa,pdb -A` in the Terraform `status` run |
| OTel traces, metrics, logs | done (#69) | `config/telemetry.py`, JSON logs with `trace_id`, dashboard `infra/observability/` |
| Phone alerts in under 2 minutes | done (#69, #72) | API down: 82 s; AI provider degraded: 75 s (`docs/infra/chaos-game-day.md`) |
| 1K to 100K load simulation | done (#70) | `load-testing/k6`, `docs/load-testing/REPORT.md` |
| Bottleneck tuning | done (#70, #72) | search 116 -> 7 ms, feed 17.6 -> 0.5 ms, DB connections 9,378 -> 382, Redis outage 19.2 s -> 0.03 s |
| DB pooling, backups, restore drill | done (#71) | PgBouncer: 0% errors at 25K on 5 DB connections; restore of 200K rows in 1.5 s (`docs/infra/backup-restore-drill.md`) |
| Chaos game day, postmortem, runbooks | done (#72) | 4 scenarios, `postmortem-01.md`, 6 runbooks in `RUNBOOKS.md` |
| FinOps | done (#72) | `docs/infra/finops.md`: about $95/month idle, under $1 per 100K test |
| `.kz` domain, TLS A/A+ | done (#64, #68) | SSL Labs **A+** on internradar.kz, app, api, dev, obs (`docs/infra/tls-proof.png`); Traefik rate limit and security headers; WAF: see #125 |
| Live cluster, Terraform (zero ClickOps) | done (#66, #67) | `infra/terraform/` (Yandex Cloud KZ, remote state in Object Storage), `.github/workflows/terraform.yml`: plan on PR, apply/bootstrap/status/backup by hand; GitHub OIDC login instead of a stored key (#124) |
| Browser users (LCP/FCP) under load | done locally (#131) | `load-testing/k6/browser.js`; rerun on internradar.kz in #122 |

## Load results (one API pod, 3 workers)

| Tier | 10K | 25K | 50K | 75K | 100K |
|---|---|---|---|---|---|
| p95 before | 145 ms | 269 ms | 9,087 ms | 25,165 ms | 31,624 ms |
| p95 after | 85 ms | 100 ms | **187 ms** | 4,830 ms | 11,737 ms |
| Replicas needed (60 RPS/pod) | 2 | 2 | 3 | 4 | 5 |

Little's Law: tier N = active users in the peak hour, λ = N / 3600 visits/s, L = λ x 120 s,
RPS = λ x 9 requests per visit. 100K -> 27.8 visits/s, 3,333 users at once, 250 RPS.

## Security

- Zero secrets in Git: gitleaks scans the full history on every PR; `.env.example` holds placeholders only.
- Secrets reach pods only from a Kubernetes Secret (`secrets.existingSecret`), created outside Git.
- Containers: non-root, read-only root file system, all capabilities dropped, seccomp `RuntimeDefault`.
- Metered APIs are off in load tests and drills (fake provider in `infra/chaos/`).

## Honest limits

The load tests, game day and restore drill ran on one machine with the same images and
scripts the cluster uses, before the cluster existed (each document says so). Reruns on
the live cluster: load #122, game day #123. The cluster is one 2-vCPU VM on the free
Yandex Cloud grant, so prod and dev share 2,000m CPU; a node failure takes the site down
until the VM is back (Terraform recreates it). The nightly backup failed on the cluster
until #142: a new pod is blocked by the NetworkPolicy for its first ~3 s.
