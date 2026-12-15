# syntax=docker/dockerfile:1
# InternRadar web image (#68): the Vite build served by unprivileged nginx.
# The browser calls /api/ on the same host; the ingress routes it to the API,
# so session cookies and CSRF stay same-origin.
# Build from the repository root (the build checks types against openapi.yaml):
#   docker build -f frontend/Dockerfile -t internradar-web .

ARG NODE_IMAGE=node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.29-alpine@sha256:0c79d56aee561a1d81c63f00eee5fb5fe29279560cdc55e91425133104c7fbe6

FROM ${NODE_IMAGE} AS build
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY openapi.yaml /src/openapi.yaml
COPY frontend/ ./
RUN mkdir -p /web && npm run build \
 && hashes="$(node deploy/csp-hashes.mjs dist/index.html)" \
 && sed "s|__CSP_SCRIPT_HASHES__|${hashes}|g" deploy/nginx.conf.template > /web/default.conf \
 && ! grep -q __CSP_SCRIPT_HASHES__ /web/default.conf

FROM ${NGINX_IMAGE} AS runtime
# Pick up Alpine security fixes released after the pinned base (Trivy gate).
USER root
RUN apk upgrade --no-cache
COPY --from=build /web/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/frontend/dist /usr/share/nginx/html
USER 101
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
