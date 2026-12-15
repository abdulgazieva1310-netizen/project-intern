# ADR 0005: Use HTTP-only session cookies, CSRF tokens, and exact-origin CORS

- **Status:** Accepted
- **Scope:** Implemented (MVP)
- **Related:** [ARCHITECTURE.md](../specs/ARCHITECTURE.md), `config/settings.py`, `config/middleware.py`, `config/views.py`, `domain/authentication.py`

## Context

InternRadar is a first-party browser application interacting with the Django REST API over HTTPS. It handles sensitive candidate CVs, employer applicant reviews, and administrator moderation actions. Third-party developer API access is deferred to post-MVP. Storing bearer tokens in browser `localStorage` exposes credentials to XSS exfiltration and requires custom token-rotation and revocation plumbing.

## Decision

Use **Django server-side session authentication** with **HTTP-only cookies**, **CSRF protection**, and **exact-origin CORS allowlisting**:

- Configure `domain.authentication.SessionAuthentication` (subclassing DRF's `SessionAuthentication` so unauthenticated calls return HTTP `401` instead of `403`).
- Set `SESSION_COOKIE_HTTPONLY = True` and `CSRF_COOKIE_HTTPONLY = True`; expose `GET /api/auth/csrf/` so the browser client fetches the token and sends `X-CSRFToken` on every state-changing request (`POST`, `PUT`, `PATCH`, `DELETE`), including public `register` and `sign-in`.
- Enforce exact browser origins in `config.middleware.AllowedOriginMiddleware` using `CSRF_TRUSTED_ORIGINS` (rejecting wildcards and untrusted origins with `403`, and sending `Access-Control-Allow-Credentials: true` only for explicitly trusted origins).
- Fail fast at startup when `DJANGO_DEBUG=False` (`security_settings()` in `config/settings.py`) unless `DJANGO_SECRET_KEY` is unique (≥ 32 chars), `DJANGO_ALLOWED_HOSTS` is explicit, HTTPS redirect, secure cookies, and HSTS are enabled.
- Apply DRF `ScopedRateThrottle` on `sign_in` (`10/minute`), `registration` (`5/hour`), and `account_recovery` (`5/hour`).

## Alternatives considered

- **Stateless JWTs in `localStorage`:** Eliminates CSRF tokens but exposes tokens to XSS, complicates immediate server-side sign-out/revocation, and adds refresh-token rotation complexity unnecessary for a first-party browser MVP.
- **Third-party auth provider (Auth0 / Clerk / Cognito):** Adds external vendor cost, lock-in, and sync complexity with `domain.User.role` and `EmployerMembership`.
- **Google OAuth sign-in in MVP:** Deferred to post-MVP so the team can verify a single reliable email/password + verification/recovery flow first.

## Consequences

- **Positive:** Immediate server-side session revocation on sign-out, reduced XSS credential-theft surface, native Django security middleware, and zero extra auth dependencies.
- **Negative / Trade-offs:** Browser clients must send credentials (`credentials: "include"`) and fetch/forward `X-CSRFToken`. Deploying the React client (`frontend/`, #58) on a different site than the API requires `SameSite=None` + HTTPS and careful testing against browser third-party cookie restrictions; keeping client and API on the same site (e.g., same-origin `/api/` reverse proxy as in `e2e/nginx.conf`, or sibling subdomains behind Ingress, #68) is strongly preferred.
