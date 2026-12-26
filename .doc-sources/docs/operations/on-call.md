| | |
|---|---|
| **Status** | Template. No rota exists, nobody is on call, no paging tool is connected; every name is blank on purpose |
| **Owner** | Head of Engineering |
| **Version** | 0.1 |
| **Last updated** | 2026-12-22 |

# On-call

Related: [Runbooks](runbooks.md) · [SLOs and alerting](slos-and-alerting.md) · [Production cell runbook](production-cell-runbook.md) · [Go / no-go checklist](go-no-go-checklist.md)

Platform plan assumes a small team (key-person risk is in the project risk table: two owners for critical code and runbooks). A pager rota needs at least 4 people to be sustainable; with fewer, run business-hours-only coverage and say so to customers. Decide that before launch and record it in the go / no-go checklist.

## 1. Principles

- A page must be actionable by a human at any hour; everything else is a ticket (see the alert policy in the SLO document).
- Primary on-call owns the response; they do not need to fix it alone, they need to run it: assess, communicate, mitigate, escalate.
- Mitigate first, root cause later. Roll back before debugging.
- Every incident gets a timeline; every SEV1 and SEV2 gets a post-incident review. Blameless.
- Handover is written, not verbal.

## 2. Roles

| Role | Responsibility | Primary | Backup |
|---|---|---|---|
| Primary on-call | Receives pages, acknowledges within 5 minutes (SEV1/2), triages, runs the runbook, declares severity, pulls in others | | |
| Secondary on-call | Takes over if the primary does not acknowledge in 10 minutes; second pair of eyes for production changes | | |
| Incident commander (IC) | For SEV1 and SEV2: owns coordination, decisions and the timeline; does not debug. Primary on-call is IC by default and hands IC to the Head of Engineering or a delegate if debugging needs their hands | | |
| Communications lead | Customer and internal updates using the templates below; for SEV1 an engineer who is not debugging | | |
| Scribe | Keeps the timeline in the incident channel | | |
| Database lead | Escalation for database, backup and restore problems | | |
| Backend lead | Escalation for code defects, tenancy, stock and receivables | | |
| Frontend lead | Escalation for web app, portal and delivery PWA defects | | |
| Security owner | Escalation for any suspected leak, compromise or abuse | | |
| Head of Engineering | Escalation for SEV1, restores, customer-impacting decisions, release freezes | | |
| Product owner | Customer communication decisions, provider contracts, legal contact | | |

## 3. Severity levels

| Level | Definition | Examples | Acknowledge | First update | Update cadence | Who is engaged |
|---|---|---|---|---|---|---|
| SEV1 | Cell or core function down for all or many tenants; data loss or exposure; security incident | Cell unreachable; database down; cross-tenant leak suspicion; expired TLS certificate; multiple tenants with ledger mismatch | 5 min | 15 min | every 30 min | primary, secondary, IC, comms lead, Head of Engineering, relevant leads, product owner |
| SEV2 | Major function degraded for many tenants or one critical function down; SLO fast-burn page not recovering | OTP login down; sync failing for many drivers; 14.4x burn for 30 minutes; one tenant with ledger mismatch | 5 min | 30 min | every 60 min | primary, secondary, relevant lead |
| SEV3 | Limited impact, workaround exists, one or a few tenants | Outbox backlog; one tenant's import stuck; slow-burn ticket alert | 1 working hour | 4 working hours | daily | owner of the area |
| SEV4 | Minor, no customer impact | Cosmetic, a single dead letter, capacity warning | next working day | n/a | n/a | ticket |

Severity can be raised or lowered by the IC at any time; record the change and reason. When unsure, choose the higher level. Page-level alerts map to SEV2 by default and the primary raises it to SEV1 on the criteria above.

Customer-facing targets (to be agreed with the product owner before launch; not yet agreed): status updates per the cadence above, post-incident summary within 5 working days for SEV1 and SEV2.

## 4. Rota (template)

One row per week. Handover at a fixed time (proposed: Monday 10:00 local, with a 15-minute call). Timezone of the rota: to be set (the first market is Bangladesh, UTC+6; the infrastructure region is ap-south-1).

| Week starting (date) | Primary | Secondary | Handover done (initials / date) | Notes (leave, holidays) |
|---|---|---|---|---|
| | | | | |
| | | | | |
| | | | | |
| | | | | |

Rules to fill in and agree: holiday coverage and swaps (who approves), compensation or time off in lieu, maximum consecutive weeks, how new joiners shadow before joining the rota (two shifts), maximum pages per shift before the rota is reviewed (suggested 2 per night), follow-the-sun not applicable until a second region exists.

## 5. Handover

Written handover, posted in the on-call channel by the outgoing primary before the call:

| Item | Content |
|---|---|
| Open incidents and tickets | links, severity, owner, next step |
| Pages in the last shift | alert, time, cause, fixed or noisy (flag alerts to tune or delete) |
| Changes in flight | deploys, migrations, feature flags, provider maintenance windows, planned scaling |
| Known risks this week | for example "SMS provider degraded", "budget at 30% remaining" |
| Error budget | remaining % per SLO, trend |
| Things to watch | dashboards or queries to look at once a day |
| Credentials and access check | incoming primary confirmed: pager works, VPN or SSO, AWS role, ops-runner access, Grafana |

On-call readiness checklist (each new primary, before the first shift): can acknowledge a test page; can open the SLO dashboard, CloudWatch logs and RDS Performance Insights; can run an ops-runner task and a read-only SQL query; has read every runbook section once; knows how to roll back a deploy; knows the escalation contacts; has the incident template.

## 6. Communication templates

Channels (to be created): `#incident-<yyyymmdd>-<slug>` per incident, `#oncall`, `#status-drafts`. Status page: not yet chosen. Do not put customer data, secrets or personal data in channels or tickets.

**Internal: incident declared**
```
INCIDENT DECLARED  SEV<n>  <short title>
Time (UTC): <hh:mm>      Cell: <cell>      IC: <name>      Comms: <name>      Scribe: <name>
Impact: <who cannot do what, since when, how many tenants>
What we know: <facts only>
What we are doing: <current mitigation>
Next update: <hh:mm UTC>
Channel: #incident-<...>
```

**Internal: update**
```
UPDATE <n>  SEV<n>  <title>   <hh:mm UTC>
Status: investigating | mitigating | monitoring | resolved
Impact now: <...>
Done since last update: <...>
Next steps / owner: <...>
Next update: <hh:mm UTC>
```

**Customer: initial notice (tenant owners)**
```
Subject: [Service notice] <short plain description>
We are aware of an issue affecting <function, for example "order approval"> for some customers since <time, tenant time zone>.
What you may notice: <symptoms>. What you can do meanwhile: <workaround, for example "orders taken on paper can be entered later; the delivery app keeps your work and syncs when the service is back">.
We are working on it and will update you by <time>.
```

**Customer: resolved**
```
Subject: [Resolved] <short description>
The issue affecting <function> is resolved as of <time>. Duration: <from-to>.
Impact: <what was affected, whether any data needs re-entering>.
Cause (short, plain language): <one or two sentences>. We will share a summary of what we are changing within <5 working days>.
```

**Security incident (draft only; the Head of Engineering, product owner and legal counsel decide whether and when it is sent)**
```
Subject: Security notice for <business name>
On <date> we identified <what happened, factual>. <Whether your data was affected, what kind, how many records, what is not affected>.
We have <containment actions>. We recommend you <actions for the customer, for example sign out all users, review the audit log between X and Y>.
Contact: <security contact>. We will update you by <time>.
```

## 7. Post-incident review template

Complete within 5 working days for SEV1 and SEV2. Blameless: describe systems and decisions, not people.

| Field | Content |
|---|---|
| Title / ID | |
| Severity, duration, start and end (UTC) | |
| Detected by (alert, customer, engineer) and time to detect | |
| Time to acknowledge / mitigate / resolve | |
| Impact (tenants, users, requests failed, SLO budget spent in %, data affected, money or SMS cost) | |
| Summary (three sentences) | |

**Timeline (UTC)**

| Time | Event | Who / source |
|---|---|---|
| | | |

**Analysis**

| Question | Answer |
|---|---|
| What was the trigger? | |
| What was the root cause (technical and organisational)? Use "five whys" | |
| Why was it not caught earlier (tests, review, staging, alerts)? | |
| What went well? | |
| What went badly or by luck? | |
| Did the runbook help? What was missing or wrong? | |
| Was the alert timely and actionable? | |

**Actions**

| # | Action | Type (prevent / detect / mitigate / process) | Owner | Due | Ticket | Done |
|---|---|---|---|---|---|---|
| | | | | | | |

| Reviewed in operations meeting on | Approved by (Head of Engineering) |
|---|---|
| | |

## 8. Contacts and tools (fill in)

| Item | Value |
|---|---|
| Paging tool and escalation policy | not yet chosen |
| SNS topic subscribers | |
| Incident channel workspace | |
| Status page | not yet chosen |
| AWS break-glass procedure | |
| Provider support contacts (SMS primary, SMS fallback, mail, AWS support plan, pen-test vendor) | |
| Legal contact for data-protection notices | |
