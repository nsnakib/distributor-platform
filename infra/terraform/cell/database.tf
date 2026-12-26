# The cell's PostgreSQL 18 (Multi-AZ, 30-day PITR, alarms): existing module, not duplicated here.
# Backups, PITR and the restore drill: database/runbooks/backup-restore.md.

module "db" {
  source = "../modules/cell-database"

  cell_id                = var.cell_id
  vpc_id                 = aws_vpc.cell.id
  subnet_ids             = aws_subnet.private[*].id
  app_security_group_ids = [aws_security_group.api.id, aws_security_group.workers.id, aws_security_group.ops.id]
  alarm_topic_arn        = aws_sns_topic.oncall.arn

  instance_class             = var.db_instance_class
  allocated_storage_gb       = var.db_allocated_storage_gb
  max_allocated_storage_gb   = var.db_max_allocated_storage_gb
  max_connections            = var.db_max_connections
  replica_count              = var.db_replica_count
  cross_region_backup_region = var.db_cross_region_backup_region
  tags                       = local.tags
}
