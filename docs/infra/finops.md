# Cloud cost (#72)

Monthly cost of running InternRadar, idle versus during load tests. Target provider:
DigitalOcean (managed Kubernetes, PostgreSQL, Valkey and Spaces in one account; the
decision is still open in #66/#67). Prices were read on 13 Dec 2026 from the provider's
pricing pages and exclude tax. Product unit economics per user are in #49.

## What runs today: Yandex Cloud Kazakhstan (#125)

The plan below was written for DigitalOcean on 13 Dec. On 15 Dec the team chose Yandex Cloud
Kazakhstan instead: `.kz` rules require servers in Kazakhstan, and a starter grant
(38,400 KZT) pays for the first months. Prices were read on 17 Dec 2026 from
[Compute Cloud pricing](https://yandex.cloud/ru-kz/docs/compute/pricing) and
[VPC pricing](https://yandex.cloud/ru-kz/docs/vpc/pricing), in tenge with VAT.

| Item | Size | KZT/hour | KZT/month (730 h) |
|---|---|---|---|
| k3s node, Intel Ice Lake 100% | 2 vCPU x 8.70 | 17.40 | 12,702 |
| k3s node memory | 8 GB x 2.33 | 18.64 | 13,607 |
| Public static IP, in use | 1 | 2.02 | 1,474 |
| Boot disk 40 GB network-ssd, Object Storage (CVs, dumps, Terraform state) | size-capped buckets: 5 + 5 + 10 GiB | not on the pages above | check in the console bill |
| **Compute + IP** | | **38.06** | **about 27,800** |

One node runs dev, prod, Postgres, Redis and Grafana, which is why it costs less than the
DigitalOcean plan below ($95): no managed control plane, database or cache. The price is a
single point of failure (see `presentation/infra-info.md`, "Honest limits"). Load tests cost
nothing extra: they run from a GitHub runner against the same node (`terraform.yml`, action
`load`).

### Guardrails on Yandex Cloud

- **Budget alert:** usage notification `internradar-monthly` (id `dt058d3v2hifjh9u9r76`) on
  the billing account: 30,000 KZT a month (the node alone is about 27,800), threshold 100%,
  counted as usage including discounts, e-mail to the account owner. Created 17 Dec 2026 in
  Cloud Center -> Billing -> Usage notifications; it lives on the billing account, not in the
  folder that the `terraform` service account manages. Usage on that day: 0 KZT (the starter
  grant covers it).

  ![Yandex Cloud usage notification](img/yandex-budget.png)

- **Hard caps in code:** Object Storage buckets have `max_size` (5 GiB per CV bucket, 10 GiB
  for backups, 100 MiB for state); prod HPA stops at 3 api and 2 worker pods because the node
  has no more CPU; the node size is fixed in `infra/terraform/variables.tf`.
- **Abuse and DDoS at the edge:** Traefik limits each client IP to 20 requests/s (burst 60)
  and the body to 12 MiB; the app adds per-IP throttles on sign-in, registration, search and
  AI matching (`config/settings.py`). A managed WAF (Yandex Smart Web Security) only attaches
  to an Application Load Balancer, which would cost more than the node itself, so it is a
  documented next step, not part of this budget.
- **No standing cloud key in CI:** GitHub Actions logs in with OIDC (#124), so a leaked
  secret cannot start new machines.

## Earlier plan: DigitalOcean, idle baseline (dev + prod, no load)

| Item | Size | $/month |
|---|---|---|
| Kubernetes control plane | free tier (HA adds $40) | 0 |
| Worker nodes | 2 x Basic 2 vCPU / 4 GB ($24) | 48 |
| Managed PostgreSQL | 1 GB / 1 vCPU (daily backups and 7-day PITR included) | 15.15 |
| Managed Valkey (Redis-compatible) | 1 GB | 15.00 |
| Load balancer (ingress) | 1 | 12.00 |
| Object storage for CVs and dumps | Spaces base plan | 5.00 |
| Observability | Grafana Cloud free tier | 0 |
| **Total** | | **about $95** |

dev and prod share the nodes as namespaces; dev runs 1 API pod, 1 worker and 1 PgBouncer
(`values-dev.yaml`).

## Peak: during a 100K load test

From `docs/load-testing/REPORT.md`: about 60 RPS per API pod with headroom, 250 RPS target at 100K.

| Item | Change | Cost of a 2-hour test |
|---|---|---|
| API pods 2 -> 5 (HPA) | 2 more nodes for 2 h at $24/month (~$0.033/h each) | ~$0.15 |
| PostgreSQL 1 GB -> 4 GB for the test | resize, then back ($60.90/month, ~$0.083/h) | ~$0.20 |
| k6 load generator | 1 x 4 vCPU droplet ($48/month) for 2 h | ~$0.13 |
| **Total for the test** | | **under $1** |

Kept at the 100K size all month it would be about $160 (see the load report's cost column).

## Guardrails

- **Billing alert** in the provider account at $50 and $100 (email to the team).
- HPA `maxReplicas: 10` in prod and 3 in dev caps how far autoscaling can spend.
- Metered APIs: load tests and chaos drills run without real OpenAI/Resend keys
  (`load-testing/README.md`, `infra/chaos/`); OpenAI calls have a 20 s timeout, no blind retries,
  and a rule-based fallback, so an outage does not multiply spend.
- Backups keep 14 days only (`backup.retentionDays`).

## Saving more

- Scale dev to zero at night (a CronJob running `kubectl scale --replicas=0` at 23:00, back at 08:00
  Almaty): about 40% off dev's share of the nodes.
- DigitalOcean has no spot nodes. On AWS or GCP the stateless API and worker pools could run on
  spot or preemptible nodes (60-90% cheaper), with the PDB and 2 replicas covering a reclaimed node;
  the database stays on-demand and managed.
- Keep the 1 GB database until the connection count, not CPU, forces a bigger plan; PgBouncer
  (#71) is what lets a small plan serve many pods.
