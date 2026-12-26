| | |
|---|---|
| **Status** | Draft — estimates to be validated |
| **Owner** | Head of Engineering (with Product Owner) |
| **Version** | 1.0 |
| **Last updated** | 2026-12-15 |

# Cost Model

> Planning estimates for running the platform per scaling stage, the unit cost per distributor, and the controls that keep it in budget. **All figures are rough USD monthly estimates for AWS ap-south-1 (Mumbai) and must be validated with the AWS Pricing Calculator and real usage before pricing is set.** If the residency decision (D10) moves the launch cell to a local provider, this model is redone for that provider.

Related: [System Architecture](../architecture/system-architecture.md) · [Tech Stack](../architecture/tech-stack.md) · [Decisions](../reviews/2026-12-15-cto-review-resolution.md)

---

## 1. Stage 1 — MVP cell (up to ~100 distributors)

| Item | Sizing assumption | Monthly estimate (USD) |
|---|---|---|
| API containers | 2–3 tasks × 1 vCPU / 2 GB, always on | 70 – 120 |
| Worker container | 1 task × 0.5–1 vCPU | 20 – 40 |
| PostgreSQL | Multi-AZ, ~2 vCPU / 8 GB class, 200 GB gp3, 30-day PITR | 300 – 450 |
| Load balancer | 1 ALB | 25 – 40 |
| NAT / egress | 1–2 NAT gateways + data | 40 – 120 |
| Web hosting | S3 + CDN for two SPAs | 10 – 40 |
| Object storage | Imports, exports, invoices (< 100 GB) | 5 – 20 |
| Secrets, keys, DNS, registry | | 20 – 40 |
| Observability | Metrics, logs (14–30 day hot retention), traces | 100 – 300 |
| Error tracking | Hosted plan | 30 – 100 |
| Email | Transactional volume | < 10 |
| **Production subtotal (excl. SMS)** | | **~620 – 1,280** |
| Staging | Single-AZ database, 1 API task, scaled down nights/weekends | 200 – 400 |
| CI | Hosted runner minutes beyond free tier | 0 – 100 |
| **Total excl. SMS** | | **~820 – 1,780** |

**Unit cost:** at 100 distributors ≈ **USD 8 – 18 per distributor per month**, before SMS.

## 2. SMS — the largest variable cost

Retailer login uses SMS one-time codes (D2). Cost depends on retailer count and session length.

| Driver | Assumption | Effect |
|---|---|---|
| Retailer users at 100 tenants | ~50,000 | — |
| OTPs per retailer per month | 1–2 (sessions last weeks; re-login on new device) | 50,000 – 100,000 SMS |
| Price per SMS | Local gateway price to be confirmed; planning range USD 0.002 – 0.01 | **USD 100 – 1,000 / month** |

**Levers:** long-lived refresh sessions for retailer devices (with revocation), resend cooldown and attempt limits, per-tenant daily caps (D2), local gateway as primary, alerting on spend anomalies, WhatsApp delivery of codes later where cheaper.

## 3. Stage 2 — scaled cell (up to ~500 distributors)

| Item | Sizing assumption | Monthly estimate (USD) |
|---|---|---|
| API + workers | 6–10 tasks with autoscaling | 400 – 700 |
| PostgreSQL | Multi-AZ ~8 vCPU / 32–64 GB + 1 read replica, 1 TB | 1,200 – 2,500 |
| Redis | Small Multi-AZ cluster | 150 – 300 |
| Load balancer, NAT, CDN, storage | | 200 – 400 |
| Observability + error tracking | Higher volume | 300 – 800 |
| Staging + CI | | 300 – 600 |
| **Total excl. SMS** | | **~2,550 – 5,300** |

**Unit cost:** at 500 distributors ≈ **USD 5 – 11 per distributor per month**, before SMS. SMS scales roughly linearly with retailers.

## 4. Stages 3–4

Each additional cell costs roughly a stage-2 cell; the global control plane (directory, edge routing, onboarding) adds an estimated USD 300 – 800 per month. Unit cost stays roughly flat per cell, which is the point of the cell model.

## 5. Pricing guardrails

- Infrastructure + SMS cost per distributor should stay **below 15–20% of average revenue per distributor**, leaving room for support and development (target gross margin ≥ 75%).
- Plan limits (users, warehouses, retailers, SMS allowance) map to the dominant cost drivers; SMS above the allowance is billable or capped.
- Large tenants that need a dedicated cell are priced to cover a full cell.

## 6. Cost controls

| Control | Detail |
|---|---|
| Budgets and alerts | Monthly budget per environment and cell; alerts at 80% and 100%; SMS spend alert per tenant |
| Tagging | Every resource tagged `env`, `cell`, `service`; cost reports by tag |
| Right-sizing | Monthly review of CPU/memory/DB utilisation; scale down staging outside working hours |
| Commitments | Savings plans / reserved capacity once usage is stable for 3 months |
| Log retention | Hot 14–30 days, archive to object storage, sampling for high-volume debug logs |
| Data lifecycle | Ledger partitions archived after the retention period (see Database Design) |
| Review | Monthly cost review in the operations meeting; unit cost per distributor tracked as a KPI |

## 7. Open items

- Confirm SMS gateway prices and throughput with at least two local providers (before Sprint 1).
- Validate all figures in the AWS Pricing Calculator for ap-south-1 (Sprint 0).
- Re-run this model if the residency decision (end of Sprint 4) selects a local provider.
