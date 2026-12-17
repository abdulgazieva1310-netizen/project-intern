#!/usr/bin/env bash
# One-time cluster set-up after `terraform apply` (#66, #68). Idempotent: safe
# to run again. Needs kubectl and helm, and KUBECONFIG pointing at the k3s node
# (`terraform output -raw kubeconfig_command` prints how to fetch it).
#
#   infra/cluster/bootstrap.sh
#
# It installs Traefik and cert-manager (pinned charts), the Let's Encrypt
# issuers, in-cluster Postgres and Redis, Grafana (otel-lgtm) and the app
# Secrets for dev and prod. Generated passwords live only in the cluster.
# Third-party keys are read from infra/cluster/.secrets.env (git-ignored; copy
# secrets.env.example) and from `terraform output` for the S3 buckets.
set -euo pipefail
cd "$(dirname "$0")"
TRAEFIK_CHART_VERSION=43.3.0      # Traefik v3.8.2
CERT_MANAGER_VERSION=v1.21.3

need() { command -v "$1" > /dev/null || { echo "need $1" >&2; exit 1; }; }
need kubectl; need helm; need openssl
[ -f .secrets.env ] || { echo "copy secrets.env.example to .secrets.env and fill it" >&2; exit 1; }
set -a; . ./.secrets.env; set +a

rand() { openssl rand -hex 24; }
# Keep an existing value so re-runs do not rotate passwords under running pods.
existing() { kubectl -n "$1" get secret "$2" -o "jsonpath={.data.$3}" 2>/dev/null | base64 -d || true; }
keep_or_new() { local v; v="$(existing "$1" "$2" "$3")"; echo "${v:-$(rand)}"; }

# Keys for the AI on-call responder (#128). An empty value keeps what the
# cluster already has, so a re-run never wipes a key (#206). The webhook token
# is ours to make. Whatever is still missing turns the responder off for this
# deploy (the workflow reads it from the Secret) instead of failing everything.
for k in OPENAI_API_KEY TELEGRAM_BOT_TOKEN TELEGRAM_CHAT_ID ONCALL_GITHUB_TOKEN; do
  [ -n "${!k:-}" ] || printf -v "$k" '%s' "$(existing prod internradar-secrets "$k")"
done
[ -n "${ONCALL_WEBHOOK_TOKEN:-}" ] || ONCALL_WEBHOOK_TOKEN="$(keep_or_new prod internradar-secrets ONCALL_WEBHOOK_TOKEN)"
[ "${#ONCALL_WEBHOOK_TOKEN}" -ge 32 ] || { echo "ONCALL_WEBHOOK_TOKEN must contain at least 32 characters" >&2; exit 1; }
for k in OPENAI_API_KEY TELEGRAM_BOT_TOKEN TELEGRAM_CHAT_ID ONCALL_GITHUB_TOKEN; do
  [ -n "${!k:-}" ] || echo "WARNING: $k is not set: AI matching falls back to rules, Telegram alerts and the on-call responder stay off" >&2
done

echo "== Traefik"
helm repo add traefik https://traefik.github.io/charts > /dev/null
helm repo add jetstack https://charts.jetstack.io > /dev/null
helm repo update > /dev/null
helm upgrade --install traefik traefik/traefik --version "$TRAEFIK_CHART_VERSION" \
  --namespace traefik --create-namespace -f traefik-values.yaml --wait

echo "== cert-manager"
helm upgrade --install cert-manager jetstack/cert-manager --version "$CERT_MANAGER_VERSION" \
  --namespace cert-manager --create-namespace --set crds.enabled=true --wait
kubectl apply -f cluster-issuers.yaml

echo "== Namespaces"
for ns in dev prod; do
  kubectl create namespace "$ns" --dry-run=client -o yaml | kubectl apply -f -
  kubectl label namespace "$ns" pod-security.kubernetes.io/enforce=restricted --overwrite > /dev/null
done

echo "== Postgres and Redis"
kubectl apply -f data.yaml
PG_ADMIN="$(keep_or_new data postgres-passwords POSTGRES_PASSWORD)"
PG_DEV="$(keep_or_new data postgres-passwords DEV_DB_PASSWORD)"
PG_PROD="$(keep_or_new data postgres-passwords PROD_DB_PASSWORD)"
REDIS_PW="$(keep_or_new data redis-password REDIS_PASSWORD)"
kubectl -n data create secret generic postgres-passwords \
  --from-literal=POSTGRES_PASSWORD="$PG_ADMIN" --from-literal=DEV_DB_PASSWORD="$PG_DEV" \
  --from-literal=PROD_DB_PASSWORD="$PG_PROD" --dry-run=client -o yaml | kubectl apply -f -
kubectl -n data create secret generic redis-password --from-literal=REDIS_PASSWORD="$REDIS_PW" \
  --dry-run=client -o yaml | kubectl apply -f -
kubectl -n data rollout status statefulset/postgres --timeout=180s
kubectl -n data rollout status statefulset/redis --timeout=120s

echo "== Grafana (otel-lgtm)"
kubectl apply -f observability.yaml
GRAFANA_PW="$(keep_or_new observability grafana-admin password)"
kubectl -n observability create secret generic grafana-admin --from-literal=password="$GRAFANA_PW" \
  --from-literal=telegram_bot_token="${TELEGRAM_BOT_TOKEN:-unset}" \
  --from-literal=telegram_chat_id="${TELEGRAM_CHAT_ID:-unset}" \
  --from-literal=oncall_webhook_token="${ONCALL_WEBHOOK_TOKEN:-unset}" --dry-run=client -o yaml | kubectl apply -f -
kubectl -n observability create configmap grafana-dashboards \
  --from-file=../observability/grafana/dashboards/ --dry-run=client -o yaml | kubectl apply -f -
# Grafana expands $TELEGRAM_CHAT_ID and then reads a numeric id like -100123 as a number,
# so the Telegram contact point fails validation and Grafana stops (#238). Write the chat id
# into the file as a quoted YAML string instead. It is an id, not a secret.
chat_id="${TELEGRAM_CHAT_ID:-unset}"
[[ "$chat_id" =~ ^(-?[0-9]+|@[A-Za-z0-9_]+)$ ]] || chat_id="unset"
alerting_file="$(mktemp)"
sed "s|chatid: \$TELEGRAM_CHAT_ID|chatid: \"$chat_id\"|" \
  ../observability/grafana/provisioning/alerting/internradar.yaml > "$alerting_file"
grep -q "chatid: \"$chat_id\"" "$alerting_file" || { echo "Could not render the Telegram chat id" >&2; exit 1; }
kubectl -n observability create configmap grafana-provisioning \
  --from-file=dashboards.yaml=../observability/grafana/provisioning/dashboards/internradar.yaml \
  --from-file=alerting.yaml="$alerting_file" \
  --dry-run=client -o yaml | kubectl apply -f -
kubectl -n observability rollout restart deployment/lgtm > /dev/null

echo "== App Secrets"
redis_db() { case "$1" in dev) echo "$2";; prod) echo $(( $2 + 3 ));; esac; }
for env in dev prod; do
  db_pw="$([ "$env" = dev ] && echo "$PG_DEV" || echo "$PG_PROD")"
  redis="redis://:${REDIS_PW}@redis.data.svc.cluster.local:6379"
  kubectl -n "$env" create secret generic internradar-secrets \
    --from-literal=DJANGO_SECRET_KEY="$(keep_or_new "$env" internradar-secrets DJANGO_SECRET_KEY)" \
    --from-literal=DB_HOST=postgres.data.svc.cluster.local \
    --from-literal=DB_NAME="internradar_$env" \
    --from-literal=DB_USER="internradar_$env" \
    --from-literal=DB_PASSWORD="$db_pw" \
    --from-literal=CELERY_BROKER_URL="$redis/$(redis_db "$env" 0)" \
    --from-literal=CELERY_RESULT_BACKEND="$redis/$(redis_db "$env" 1)" \
    --from-literal=REDIS_CACHE_URL="$redis/$(redis_db "$env" 2)" \
    --from-literal=S3_ENDPOINT_URL="$S3_ENDPOINT_URL" \
    --from-literal=S3_BUCKET="${S3_BUCKET_PREFIX}-${env}-cv" \
    --from-literal=S3_ACCESS_KEY_ID="$S3_ACCESS_KEY_ID" \
    --from-literal=S3_SECRET_ACCESS_KEY="$S3_SECRET_ACCESS_KEY" \
    --from-literal=BACKUP_S3_ENDPOINT="$S3_ENDPOINT_URL" \
    --from-literal=BACKUP_S3_BUCKET="${S3_BUCKET_PREFIX}-backups" \
    --from-literal=BACKUP_S3_ACCESS_KEY_ID="$S3_ACCESS_KEY_ID" \
    --from-literal=BACKUP_S3_SECRET_ACCESS_KEY="$S3_SECRET_ACCESS_KEY" \
    --from-literal=OPENAI_API_KEY="${OPENAI_API_KEY:-}" \
    --from-literal=TELEGRAM_BOT_TOKEN="${TELEGRAM_BOT_TOKEN:-}" \
    --from-literal=TELEGRAM_CHAT_ID="${TELEGRAM_CHAT_ID:-}" \
    --from-literal=ONCALL_WEBHOOK_TOKEN="${ONCALL_WEBHOOK_TOKEN:-}" \
    --from-literal=ONCALL_GITHUB_TOKEN="${ONCALL_GITHUB_TOKEN:-}" \
    --from-literal=RESEND_API_KEY="${RESEND_API_KEY:-}" \
    --from-literal=JOOBLE_API_KEY="${JOOBLE_API_KEY:-$(existing "$env" internradar-secrets JOOBLE_API_KEY)}" \
    --dry-run=client -o yaml | kubectl apply -f -
done

echo "== Done"
echo "Grafana: https://obs.internradar.kz  user admin, password: kubectl -n observability get secret grafana-admin -o jsonpath='{.data.password}' | base64 -d"
echo "Next: helm upgrade --install internradar-dev infra/helm/internradar -n dev -f infra/helm/internradar/values-dev.yaml"
