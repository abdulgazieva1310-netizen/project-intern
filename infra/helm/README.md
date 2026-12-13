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
