# Alarms (design 10, runbooks/connection-budget.md). All page the on-call topic.
locals {
  alarms = {
    cpu = {
      metric = "CPUUtilization", stat = "Average", op = "GreaterThanThreshold", threshold = 80, periods = 3
      text   = "CPU above 80% for 15 minutes"
    }
    storage = {
      metric = "FreeStorageSpace", stat = "Minimum", op = "LessThanThreshold", threshold = var.allocated_storage_gb * 1073741824 * 0.15, periods = 1
      text   = "Free storage below 15% of allocated"
    }
    memory = {
      metric = "FreeableMemory", stat = "Minimum", op = "LessThanThreshold", threshold = 1073741824, periods = 3
      text   = "Freeable memory below 1 GiB"
    }
    connections = {
      metric = "DatabaseConnections", stat = "Maximum", op = "GreaterThanThreshold", threshold = floor(var.max_connections * 0.8), periods = 1
      text   = "Connections above 80% of max_connections (budget exhausted)"
    }
    write_latency = {
      metric = "WriteLatency", stat = "Average", op = "GreaterThanThreshold", threshold = 0.02, periods = 3
      text   = "Write latency above 20 ms"
    }
    read_latency = {
      metric = "ReadLatency", stat = "Average", op = "GreaterThanThreshold", threshold = 0.02, periods = 3
      text   = "Read latency above 20 ms"
    }
    disk_queue = {
      metric = "DiskQueueDepth", stat = "Average", op = "GreaterThanThreshold", threshold = 64, periods = 3
      text   = "Disk queue depth above 64"
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "primary" {
  for_each            = local.alarms
  alarm_name          = "${local.name}-${each.key}"
  alarm_description   = each.value.text
  namespace           = "AWS/RDS"
  metric_name         = each.value.metric
  statistic           = each.value.stat
  comparison_operator = each.value.op
  threshold           = each.value.threshold
  period              = 300
  evaluation_periods  = each.value.periods
  treat_missing_data  = "breaching"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.primary.identifier }
  alarm_actions       = [var.alarm_topic_arn]
  ok_actions          = [var.alarm_topic_arn]
  tags                = local.tags
}

resource "aws_cloudwatch_metric_alarm" "replica_lag" {
  count               = var.replica_count
  alarm_name          = "${local.name}-replica-${count.index + 1}-lag"
  alarm_description   = "Replica lag above 30 s for 5 minutes (router falls back to primary, design 8.6)"
  namespace           = "AWS/RDS"
  metric_name         = "ReplicaLag"
  statistic           = "Maximum"
  comparison_operator = "GreaterThanThreshold"
  threshold           = 30
  period              = 60
  evaluation_periods  = 5
  treat_missing_data  = "breaching"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.replica[count.index].identifier }
  alarm_actions       = [var.alarm_topic_arn]
  ok_actions          = [var.alarm_topic_arn]
  tags                = local.tags
}

# Failover, restarts, backup failures and storage events.
resource "aws_db_event_subscription" "primary" {
  name             = "${local.name}-events"
  sns_topic        = var.alarm_topic_arn
  source_type      = "db-instance"
  source_ids       = concat([aws_db_instance.primary.identifier], aws_db_instance.replica[*].identifier)
  event_categories = ["availability", "backup", "failover", "failure", "low storage", "maintenance", "recovery", "restoration"]
  tags             = local.tags
}
