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

Transactional mail goes through Resend (`config/emailing.py`). Resend sends from the
`send.internradar.kz` subdomain on Amazon SES, so the records below go into PS.kz next to the
A records. The exact MX host and DKIM key differ per account: copy them from Resend ->
Domains -> internradar.kz, not from this table.

| Type | Name (in PS.kz) | Value | Why |
|---|---|---|---|
| MX | `send` | `10 feedback-smtp.<region>.amazonses.com` (from Resend) | bounces; SPF domain |
| TXT | `send` | `v=spf1 include:amazonses.com ~all` | SPF for the sending subdomain |
| TXT | `resend._domainkey` | `p=...` (from Resend) | DKIM signature, `d=internradar.kz` |
| TXT | `_dmarc` | `v=DMARC1; p=none; adkim=r; aspf=r` | DMARC: monitor first |
| TXT | `@` | `v=spf1 -all` | the root domain sends no mail, so nobody can spoof it |

Order: add the records, press **Verify** in Resend, set `RESEND_API_KEY` (GitHub secret, then
`bootstrap`) and send one sign-up e-mail to a Gmail account. "Show original" there must say
`SPF: PASS`, `DKIM: PASS`, `DMARC: PASS`. After a week of clean reports, raise DMARC to
`p=quarantine`. Status on 17 Dec: records not added yet. They need the Resend account and
PS.kz access.
