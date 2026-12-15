# Unit economics (#49)

**Planning scenario, 15 December 2026.** Amounts are USD per month before tax. Candidate use is free; employer payments are post-MVP. The price, activity, conversion, acquisition and retention inputs below are **assumptions**, not observations, approved pricing or a revenue forecast. No employer willingness to pay has been established ([research status](lois.md)).

## Sources and assumed usage

| Input | Source or planning assumption |
| --- | --- |
| Infrastructure | [Infrastructure FinOps](../infra/finops.md) estimates shared dev and production at $95/month idle, including $5 Spaces, and approximately $160/month for a planned 100K load-test configuration. Its baseline lists 2 × $24 nodes, $15.15 PostgreSQL, $15 Valkey, $12 load balancer and $5 storage, totaling $95.15 before rounding. Current DigitalOcean list pages show [$24 per 2-vCPU/4-GiB node](https://www.digitalocean.com/pricing/droplets), [$12 per regional HTTP load balancer node](https://docs.digitalocean.com/products/networking/load-balancers/details/pricing/), and starting prices of [$15 for 1-GiB PostgreSQL](https://docs.digitalocean.com/products/databases/postgresql/details/pricing/) and [$15 for 1-GiB Valkey](https://docs.digitalocean.com/products/databases/valkey/details/pricing/). The PostgreSQL list price differs by $0.15 from the FinOps estimate; both round to the $95 scenario baseline. The FinOps values are estimates, not invoices; provider choice remains open. |
| Object storage | [Spaces pricing](https://docs.digitalocean.com/products/spaces/details/pricing/) lists $5/month including 250 GiB and $0.02/GiB-month above that. The $5 is already in infrastructure, not an extra charge. Assume retained CVs, backups and transfer fit included allowances; verify actual storage, egress and retention. |
| AI | The example `.env.example` selects `gpt-6.2-astra`; the deployed model is unconfirmed. [OpenAI's model pricing](https://developers.openai.com/api/docs/models/gpt-6.2-astra) lists standard short-context input at $8 and output at $40 per million tokens. Assume 1,000 uncached input and 200 output tokens per match, five matches per active user, no failed billable calls, and no other AI features. The code caps output at 300 tokens (`domain/skills_matching.py`); actual usage is unmeasured. |
| Email | [Resend transactional pricing](https://resend.com/pricing) lists Pro at $20 for 50,000 emails and $0.90 per additional 1,000-email bucket with overages enabled. Assume five total transactional emails per active user, including recipients on both sides, and Pro with overages. The free plan's 100/day limit makes it unsuitable for this evenly distributed scenario. Confirm plan, actual volume, bursts and other charges before purchase. |
| Active users | Unique candidates and employers who use the service in a month. Five matches and five emails per active user are deliberately simple scenario inputs, not measured usage. |

The $160 infrastructure figure is an estimate for a planned cluster configuration; the [load report](../load-testing/REPORT.md) records a saturated single-machine 100K test and a pending cluster rerun, not demonstrated 100K capacity. The source does not provide a full line-item breakdown for $160. Monthly active users also differ from the load-test tier's user model. Applying $95 at both 1K and 10K and $160 at 100K assumes these configurations can handle each tier. It includes dev costs and cannot be interpreted as marginal cost. Confirm production sizing and allocation with the infrastructure owner; no new confirmation or actual bill is claimed here.

## Monthly cost calculation

One assumed match costs `(1,000 × $8 + 200 × $40) / 1,000,000 = $0.016`; five cost $0.08 per active user. Email costs `20 + 0.90 × ceil(max(0, emails − 50,000) / 1,000)` on the assumed Pro plan. Monthly modeled cost is infrastructure + matches + email; cost per active user divides that total by monthly active users.

| Monthly active users | Matches | Emails | Infrastructure incl. storage | AI | Email | Total | Cost / active user |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 5,000 | 5,000 | $95 | $80 | $20 | $195 | $0.195 |
| 10,000 | 50,000 | 50,000 | $95 | $800 | $20 | $915 | $0.0915 |
| 100,000 | 500,000 | 500,000 | $160 | $8,000 | $425 | $8,585 | $0.08585 |

For example, the 100K email estimate is `$20 + 450 × $0.90 = $425`. It models Pro overages rather than asserting the cheapest available tier. OpenAI bills actual tokens, so a different deployed model, token count, cached input, retries or CV-assessment workload changes the result. These totals exclude payment processing, support, staff, taxes, other AI workflows and excess storage/egress; they are incomplete costs.

## Revenue, contribution and acquisition hypothesis

For a future price test, assume **$10 per Featured Listing**, and purchases each month equal **1% of total active users**, with one listing per paying employer. This implies target revenue per active user (ARPU) of `$10 × 1% = $0.10/month`. Using the mixed candidate/employer denominator is a simplifying assumption, not an estimate of employer conversion. The proposed price and target have not been approved or validated.

| Monthly active users | Assumed listings | Revenue | Revenue less modeled costs | Contribution / revenue |
| ---: | ---: | ---: | ---: | ---: |
| 1,000 | 10 | $100 | -$95 | -95% |
| 10,000 | 100 | $1,000 | $85 | 8.5% |
| 100,000 | 1,000 | $10,000 | $1,415 | 14.15% |

The ratio is not a complete gross margin because cost-of-revenue items are missing. A **hypothetical target** is 70% gross margin after all cost of revenue; the scenario does not demonstrate it. For a sensitivity calculation, assume $5 CAC per acquired paying employer, one listing per buyer each month, and constant costs and buying behavior. Dividing the whole month's contribution by its buyers gives $0.85 per buyer at 10K and $1.415 at 100K; simple payback is therefore about 5.88 and 3.53 months respectively. At 1K, contribution is negative, so there is no payback. This allocation includes costs of free users and assumes buyers return every month; it is not observed cohort payback and excludes churn, sales cycles and unmodeled costs.

## Growth loop and next evidence

A possible loop: an employer shares a public vacancy, candidates discover and share it, and relevant applicant interest encourages employers to post more vacancies. Public vacancy pages exist; referral attribution and the loop's effectiveness remain unverified.

1. Confirm infrastructure sizing, provider, storage/egress and invoices with the infrastructure owner. The shared dev/prod estimate should be replaced with production cost allocation and measured peak demand.
2. Measure actual billable tokens per match and CV assessment, sends per active user, retries, and the configured model; update the provider rates and plan at the time of use.
3. Test the proposed listing price with employers; record real purchases, paying employers and active candidates separately. Track acquisition spending, repeat purchases and churn by cohort, then calculate observed CAC, margin and payback.
4. Add payment fees, support and other missing cost of revenue before using the figures for a pricing decision.
