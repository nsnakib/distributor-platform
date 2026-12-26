# Production database for one cell (DB-9.03, database design 10).
# Multi-AZ PostgreSQL 18, 30-day encrypted PITR, deletion protection, Performance Insights, alarms.
# The application roles (migrator, app, ...) are created afterwards by database/bootstrap/*.sql,
# run by the ops pipeline as the master user, then Flyway migrates as migrator.

locals {
  name = "${var.cell_id}-db"
  tags = merge(var.tags, { cell = var.cell_id, component = "database" })
}

resource "aws_kms_key" "db" {
  description             = "Per-cell key for ${local.name} storage, backups and Performance Insights"
  deletion_window_in_days = 30
  enable_key_rotation     = true
  tags                    = local.tags
}

resource "aws_kms_alias" "db" {
  name          = "alias/${local.name}"
  target_key_id = aws_kms_key.db.key_id
}

resource "aws_db_subnet_group" "db" {
  name       = local.name
  subnet_ids = var.subnet_ids
  tags       = local.tags
}

resource "aws_security_group" "db" {
  name        = local.name
  description = "PostgreSQL for ${var.cell_id}: only the cell's workloads"
  vpc_id      = var.vpc_id
  tags        = local.tags
}

resource "aws_vpc_security_group_ingress_rule" "postgres" {
  for_each                     = toset(var.app_security_group_ids)
  security_group_id            = aws_security_group.db.id
  referenced_security_group_id = each.value
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}

resource "aws_db_parameter_group" "pg18" {
  name   = "${local.name}-pg18"
  family = "postgres18"
  tags   = local.tags

  # Same settings as the local docker-compose cell; static ones need a reboot.
  parameter {
    name         = "shared_preload_libraries"
    value        = "pg_stat_statements"
    apply_method = "pending-reboot"
  }
  parameter {
    name  = "pg_stat_statements.track"
    value = "all"
  }
  parameter {
    name         = "max_connections"
    value        = tostring(var.max_connections)
    apply_method = "pending-reboot"
  }
  parameter {
    name  = "track_io_timing"
    value = "1"
  }
  parameter {
    name  = "log_min_duration_statement"
    value = "500"
  }
  parameter {
    name  = "log_lock_waits"
    value = "1"
  }
  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }
  parameter {
    name  = "timezone"
    value = "UTC"
  }
}

resource "aws_db_instance" "primary" {
  identifier     = local.name
  engine         = "postgres"
  engine_version = var.engine_version
  instance_class = var.instance_class

  multi_az               = true
  db_subnet_group_name   = aws_db_subnet_group.db.name
  vpc_security_group_ids = [aws_security_group.db.id]
  publicly_accessible    = false
  parameter_group_name   = aws_db_parameter_group.pg18.name

  allocated_storage     = var.allocated_storage_gb
  max_allocated_storage = var.max_allocated_storage_gb
  storage_type          = "gp3"
  storage_encrypted     = true
  kms_key_id            = aws_kms_key.db.arn

  username                            = "postgres_admin"
  manage_master_user_password         = true # stored and rotated in Secrets Manager
  master_user_secret_kms_key_id       = aws_kms_key.db.arn
  iam_database_authentication_enabled = false

  backup_retention_period   = var.backup_retention_days
  backup_window             = "20:00-21:00" # UTC, before the nightly reconciliation
  maintenance_window        = "sun:21:30-sun:22:30"
  copy_tags_to_snapshot     = true
  delete_automated_backups  = false
  deletion_protection       = true
  skip_final_snapshot       = false
  final_snapshot_identifier = "${local.name}-final"

  auto_minor_version_upgrade            = true
  performance_insights_enabled          = true
  performance_insights_kms_key_id       = aws_kms_key.db.arn
  performance_insights_retention_period = 7
  monitoring_interval                   = 60
  monitoring_role_arn                   = aws_iam_role.monitoring.arn
  enabled_cloudwatch_logs_exports       = ["postgresql"]

  tags = local.tags
}

resource "aws_db_instance" "replica" {
  count                           = var.replica_count
  identifier                      = "${local.name}-replica-${count.index + 1}"
  replicate_source_db             = aws_db_instance.primary.identifier
  instance_class                  = var.instance_class
  parameter_group_name            = aws_db_parameter_group.pg18.name
  vpc_security_group_ids          = [aws_security_group.db.id]
  publicly_accessible             = false
  storage_encrypted               = true
  kms_key_id                      = aws_kms_key.db.arn
  performance_insights_enabled    = true
  performance_insights_kms_key_id = aws_kms_key.db.arn
  monitoring_interval             = 60
  monitoring_role_arn             = aws_iam_role.monitoring.arn
  skip_final_snapshot             = true
  backup_retention_period         = 0
  tags                            = merge(local.tags, { role = "read-replica" })
}

resource "aws_db_instance_automated_backups_replication" "cross_region" {
  count                  = var.cross_region_backup_region == null ? 0 : 1
  source_db_instance_arn = aws_db_instance.primary.arn
  retention_period       = var.backup_retention_days
  # kms_key_id must be a key in the destination region; pass it via a provider alias in the root module.
}

data "aws_iam_policy_document" "monitoring_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["monitoring.rds.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "monitoring" {
  name               = "${local.name}-monitoring"
  assume_role_policy = data.aws_iam_policy_document.monitoring_assume.json
  tags               = local.tags
}

resource "aws_iam_role_policy_attachment" "monitoring" {
  role       = aws_iam_role.monitoring.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonRDSEnhancedMonitoringRole"
}
