# cell-database

The production PostgreSQL 18 instance for one cell (DB-9.03, database design 10):
- Multi-AZ
- 30-day PITR with encrypted backups (per-cell KMS key)
- deletion protection
- Performance Insights and Enhanced Monitoring
- CloudWatch alarms and RDS event subscription
- optional read replicas (stage 2)
- optional cross-region backup replication

```hcl
module "db" {
  source                 = "../../modules/cell-database"
  cell_id                = "ap-south-1-c1"
  vpc_id                 = module.network.vpc_id
  subnet_ids             = module.network.private_subnet_ids
  app_security_group_ids = [module.api.security_group_id, module.workers.security_group_id, module.ops.security_group_id]
  alarm_topic_arn        = aws_sns_topic.oncall.arn
}
```

After `apply`, the ops pipeline:
1. Runs `database/bootstrap/cell-roles.sql` and `cell-database.sql` as the master user. Role passwords come from Secrets Manager.
2. Runs Flyway as `migrator`.

The app connects as `app` only.

Validated with `terraform validate` (Terraform 1.10, AWS provider ≥ 5.70). It has not been applied: a plan needs the platform team's AWS account and network module.
