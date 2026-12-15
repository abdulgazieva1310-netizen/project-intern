# InternRadar: infrastructure at a glance

Owner: sabinasuleimenn-ss (Platform, SRE & Load). For grading, not for the 7-minute talk.

## Map

```mermaid
flowchart TB
  U[Users] --> CF[".kz domain, Cloudflare WAF/DNS (#64, #68)"]
  CF --> ING["Ingress + cert-manager TLS"]
  subgraph K8s["Managed Kubernetes, Helm chart infra/helm/internradar, dev and prod namespaces"]
    ING --> API["API pods 2-10 (HPA, PDB, probes, non-root, read-only FS)"]
    API --> PGB["PgBouncer x2 (transaction pooling)"]
    API --> RQ[Redis]
    W["Celery workers (HPA)"] --> RQ
    W --> PGB
    MJ["Migrate job (pre-upgrade hook)"]
    BK["Backup CronJob (daily pg_dump)"]
  end
  PGB --> PG[(Managed PostgreSQL 16)]
  MJ --> PG
  BK --> PG
  BK --> S3[(Object storage: CVs, dumps)]
  API -. OTLP .-> G["Grafana LGTM: traces, metrics, logs"]
  G -- 4 alerts --> TG[Telegram]
  GH["GitHub Actions: tests, gitleaks, Trivy, Helm lint"] --> GHCR[GHCR image] --> K8s
```

## What is done and where the proof is

| Requirement | Status | Evidence |
|---|---|---|
| Hardened container, Trivy in CI | done (#65) | `Dockerfile`, `.github/workflows/image.yml`: uid 10001, pinned base, fails on fixable CRITICAL |
| Kubernetes manifests, HPA, probes, zero-downtime | done as Helm chart (#66) | `infra/helm/`; `helm upgrade --atomic`, `maxUnavailable: 0`, migrations as a hook |
| OTel traces, metrics, logs | done (#69) | `config/telemetry.py`, JSON logs with `trace_id`, dashboard `infra/observability/` |
| Phone alerts in under 2 minutes | done (#69, #72) | API down: 82 s; AI provider degraded: 75 s (`docs/infra/chaos-game-day.md`) |
| 1K to 100K load simulation | done (#70) | `load-testing/k6`, `docs/load-testing/REPORT.md` |
| Bottleneck tuning | done (#70, #72) | search 116 -> 7 ms, feed 17.6 -> 0.5 ms, DB connections 9,378 -> 382, Redis outage 19.2 s -> 0.03 s |
| DB pooling, backups, restore drill | done (#71) | PgBouncer: 0% errors at 25K on 5 DB connections; restore of 200K rows in 1.5 s (`docs/infra/backup-restore-drill.md`) |
| Chaos game day, postmortem, runbooks | done (#72) | 4 scenarios, `postmortem-01.md`, 6 runbooks in `RUNBOOKS.md` |
| FinOps | done (#72) | `docs/infra/finops.md`: about $95/month idle, under $1 per 100K test |
| `.kz` domain, TLS A/A+, WAF | pending (#64, #68) | |
| Live cluster, Terraform (zero ClickOps) | pending (#66, #67) | the chart and the drills are ready to run against it |
| Browser users (LCP/FCP) under load | script ready | `load-testing/k6/browser.js`; frontend landed in #89, run with the cluster |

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
scripts the cluster will use, because the cloud account and domain are not ready yet. Each
document says so and lists the cluster rerun as the next step.
