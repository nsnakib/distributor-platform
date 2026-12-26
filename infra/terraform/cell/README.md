# cell (production cell root module, PQ-9.02)

One instance of this root module is one cell (system architecture section 3): network, ECS/Fargate API, the
existing [`cell-database`](../modules/cell-database/README.md) module, object storage, secrets and the paging
topic. Staging is rebuilt from the same module with `environment = "staging"` (PQ-3.01).

**Status: outline, validated, never planned or applied.**
- `terraform fmt -check -recursive` passed and `terraform validate` succeeded with Terraform 1.10 (local `hashicorp/terraform:1.10` image, AWS provider 6.75.0, `init -backend=false` in a scratch copy).
- No `terraform plan` was run: it needs the platform team's AWS account, a certificate, the image in a registry and the state bucket.
- Nothing was applied. Cost and sizing defaults are stage 1 guesses from the [cost model](../../../.doc-sources/docs/operations/cost-model.md) until the capacity report exists.

## Compute choice

ECS on Fargate, because ADR 0011 allows any portable container runtime inside a cell and the cost model prices Fargate tasks. Only these interfaces are cell-specific, so a Kubernetes or non-AWS cell replaces `compute.tf`, `network.tf`, `storage.tf` and `secrets.tf` and keeps the rest: image, environment variables, secret names, port 8080, `/actuator/health/readiness`.

## Files

| File | Contents |
|---|---|
| `versions.tf` | Terraform and provider constraints, empty S3 backend (configure at init) |
| `variables.tf` | Every input with defaults for stage 1 |
| `network.tf` | VPC, public and private subnets (2 or 3 zones), NAT, S3 endpoint, flow logs (rejects), security groups (alb, api, workers, ops) |
| `database.tf` | `module "db"` (existing `cell-database`) wired to the cell's network and paging topic |
| `storage.tf` | Per-cell KMS key, buckets `imports`, `exports` (7-day expiry), `proofs`, `archive`: private, versioned, KMS-encrypted, TLS-only |
| `secrets.tf` | Secret containers (no values) for the API's keys, pepper, SMS URLs and DB passwords |
| `compute.tf` | ECS cluster, task definition (read-only root, non-root user), service with circuit-breaker rollback, ALB (HTTPS 1.3 policy), CPU autoscaling, connection-budget `check` |
| `observability.tf` | Paging SNS topic (KMS), CloudWatch alarms for 5xx, unhealthy targets and low task count |
| `outputs.tf` | Endpoints, ARNs, bucket names |

## Placeholders (not built yet)

| Item | State |
|---|---|
| Metrics store, Grafana, collector, Sentry | not provisioned; `prometheus_remote_write_url` is unused. Rules are in `infra/observability/slo-alerts.yml` |
| Edge (DNS, CDN, WAF), certificate | belongs to the global control-plane stack; this module takes `certificate_arn` and `alb_ingress_*` |
| Web apps hosting (S3 + CDN for the two SPAs) | edge stack |
| Redis (stage 2) and PgBouncer | not included; the `check` block fails the plan when the pool budget needs PgBouncer |
| Dedicated worker service | `worker_count = 0`: the backend has no worker mode |
| Paging integration | topic only; connect the tool by hand and record it in `on-call.md` |
| Cost budgets and anomaly alerts | not in Terraform yet (cost model section 6) |

## Known gaps that block a real production cell

These are facts about the code at the time of writing, found while writing this module; the backend team owns them.

1. **No S3 file store.** Only `LocalFileStore` exists (`backend/.../common/storage`), so imports and exports would sit on a task's ephemeral disk and break across tasks. The buckets here are unused until an S3 adapter ships.
2. **`/actuator/prometheus` cannot be scraped.** `SecurityConfig` denies every `/actuator/**` path except health and info, and no management port is set. The collector needs a separate management port or a dedicated chain.
3. **Mail has no auth or TLS settings.** `application.yml` maps only `MAIL_HOST` and `MAIL_PORT`; a managed SMTP provider needs credentials and STARTTLS (`spring.mail.*`).
4. **No worker mode** (see above).
5. **Client IP is the TCP peer.** Behind the ALB every per-IP limit (login, OTP) sees one address; set the forwarded-header strategy in the backend before launch.

## Use

```bash
cd infra/terraform/cell
terraform init -backend-config=backend-<cell>.hcl      # bucket, key=<cell>/terraform.tfstate, region, dynamodb/lockfile
terraform plan  -var-file=<cell>.tfvars -out=plan.bin
# review, then apply from the pipeline (never from a laptop for production)
```

Provisioning order, DR and the restore drill: [production-cell-runbook.md](../../../.doc-sources/docs/operations/production-cell-runbook.md). Backups, PITR and restores: [database/runbooks/backup-restore.md](../../../database/runbooks/backup-restore.md).
