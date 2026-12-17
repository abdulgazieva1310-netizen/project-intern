# DNS for internradar.kz (#64)

The domain is registered at PS.kz and its DNS stays there for now (the PS.kz
name servers that came with the domain).

## Hosting rule for .kz

The rules for the .kz zone require the servers a .kz site runs on to be in
Kazakhstan: the A records of the domain and every subdomain must point to Kazakh
IP addresses. Hiding a foreign server behind a proxy is also a violation, and
either one can get the domain suspended
([nic.kz reminder](https://nic.kz/docs/domains/reminder-domain-violation-ru.pdf), item 6).
Name servers and e-mail may be anywhere.

That is why InternRadar runs in **Yandex Cloud, Kazakhstan region (zone kz1-a,
Almaty)** and not on DigitalOcean, which has no region in Kazakhstan.

## Records

All names point at one static address, the k3s node's ingress IP from
`terraform output public_ip` (the Terraform workflow prints the full list after
`apply`).

| Name | Type | Value | Serves |
|---|---|---|---|
| `internradar.kz` | A | ingress IP | prod web app |
| `www.internradar.kz` | CNAME | `internradar.kz.` | prod web app (PS.kz adds it with the zone) |
| `app.internradar.kz` | A | ingress IP | prod web app (same as above) |
| `api.internradar.kz` | A | ingress IP | prod API |
| `dev.internradar.kz` | A | ingress IP | dev web app |
| `api.dev.internradar.kz` | A | ingress IP | dev API |
| `obs.internradar.kz` | A | ingress IP | Grafana |
| `internradar.kz` | CAA | `0 issue "letsencrypt.org"` | only Let's Encrypt may issue certificates |

TTL 300 while we are setting up, 3600 once stable. PS.kz also creates `mail`, `MX`
and an SPF `TXT` record with the zone; we send mail through Resend, so they are
unused but harmless.

The web hosts send `/api/` to the API on the same origin, so the browser never
makes a cross-site request and the session and CSRF cookies stay first-party.
`api.*` is for API clients (the Telegram bot, curl, the load tests).

## How to enter them at PS.kz

1. PS.kz → My domains → `internradar.kz` → DNS management (the zone editor).
2. Add the six A records from the table with the IP from the workflow summary.
   For `api.dev` the host field is `api.dev`.
3. Add the CAA record if the editor offers the type.
4. Check: `dig +short app.internradar.kz` returns the IP (minutes to an hour).
5. Then run the Terraform workflow with `bootstrap`: cert-manager can only get
   the certificates once the names resolve.

If DNSSEC is switched on at the registrar, leave it as it is: we do not move the
zone. (Moving the zone to another DNS provider with DNSSEC on is what usually
breaks resolution for .kz domains.)

## Checks once live

- `curl -sI http://app.internradar.kz` → `308` to `https://`.
- [SSL Labs](https://www.ssllabs.com/ssltest/analyze.html?d=app.internradar.kz):
  target A or A+; save the result as `docs/infra/tls-proof.png` (#68).
  Result on 16 Dec 2026 (Actions -> Live evidence, run by hand): **A+** on
  internradar.kz, app, api, dev and obs; TLS 1.3, HSTS with a long max-age,
  Let's Encrypt RSA 2048 valid until 15 Mar 2027.

  ![SSL Labs A+ for internradar.kz](tls-proof.png)
- Every host in the table answers over HTTPS with a Let's Encrypt certificate.

## E-mail: SPF, DKIM and DMARC (#126)

Transactional mail goes through Resend (`config/emailing.py`). The domain was added to Resend
on 17 Dec 2026 in region Tokyo (`ap-northeast-1`) with Resend Forge, which serves SPF and the
bounce domain itself, so PS.kz only needs CNAMEs pointing at Resend instead of MX + SPF TXT.
Records added at PS.kz next to the A records:

| Type | Name (in PS.kz) | Value | Why |
|---|---|---|---|
| TXT | `resend._domainkey` | `p=MIGfMA0GCSqG...NGESy7wIDAQAB` (public key from Resend) | DKIM signature, `d=internradar.kz` |
| CNAME | `send` | `send.forge.rmta.net` | sending subdomain: Resend keeps SPF and the return path |
| CNAME | `rsend` | `rsend-apne1.forge.rmta.net` | Forge tracking/bounce host for the Tokyo region |
| TXT | `_dmarc` | `v=DMARC1; p=none;` | DMARC: monitor first |

Resend status 17 Dec, 17:12 Almaty: DNS verified; 17:13: **domain verified, Forge ready**.

![Resend: internradar.kz verified](img/resend-verified.png)

### Live check on prod, 17 Dec 2026 (#233)

`RESEND_API_KEY` was added as a GitHub secret and deployed by `bootstrap`. The first sends
failed: before the key existed with `missing_api_key`, then with `resend_http_403`, because
Cloudflare in front of the Resend API rejects urllib's default `Python-urllib` User-Agent
(#235, fixed in #236). After bootstrap 78 the `status` action (run 50070833453, read-only,
prints no addresses) shows the prod e-mail queue:

| Created (UTC) | Event | Status | Attempts | Sent (UTC) |
|---|---|---|---|---|
| 14:00:54 | account_verification | sent | 1 | 14:00:56 |
| 14:01:01 | account_verification | sent | 1 | 14:01:03 |
| 14:01:15 | account_verification | sent | 1 | 14:01:16 |
| 14:03:01 | account_verification | sent | 1 | 14:03:02 |

Totals: 4 `sent`, 8 `failed` (all of the failures are from before the fixes). The messages
arrived in a Gmail inbox, not spam, about 2 s after sign-up (19:00-19:01 Almaty). The
one-time tokens are covered in the screenshot:

![Verification e-mails received in Gmail](img/verification-email-received.jpg)

Follow-up production diagnostics recorded by [status run 96](https://github.com/abdulgazieva1310-netizen/project-intern/actions/runs/50107344168)
(2026-12-17T16:58Z, `internradar-prod` revision `17`, SHA `f448b75`) showed `config issue: none`,
`from: InternRadar <notifications@internradar.kz>`, `public url: https://internradar.kz`, `key set: True`,
and `by status: {'sent': 36, 'failed': 8}` (the 8 failures are pre-fix historical rows; the latest 10
deliveries across `account_verification`, `application_submitted`, `application_status_changed`, and
`interview_invitation` were recorded as sent on `attempts=1`). Separately, the team manually reported on 2026-12-17
that PROD registration and email verification work end to end; that end-to-end confirmation is the team's report,
not a result captured by status run 96.

Still to record: Gmail "Show original" for one of them should say `SPF: PASS`, `DKIM: PASS`,
`DMARC: PASS`.
After a week of clean reports, raise DMARC to `p=quarantine`. The root domain sends no mail;
a `TXT @ v=spf1 -all` record would also stop others from spoofing it (optional).
