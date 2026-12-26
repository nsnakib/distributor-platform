# Observability placeholders. Alert RULES live in infra/observability/slo-alerts.yml (Prometheus);
# this file only provisions the paging topic and infrastructure-level CloudWatch alarms that do not
# depend on the metrics stack. The metrics stack itself (Prometheus-compatible store, Grafana, collector,
# error tracking) is NOT provisioned here yet: var.prometheus_remote_write_url is a placeholder.

resource "aws_sns_topic" "oncall" {
  name              = "${local.name}-oncall"
  kms_master_key_id = aws_kms_key.cell.id
}

# Alarm services must be allowed to use the key to publish to an encrypted topic.
data "aws_caller_identity" "current" {}

data "aws_iam_policy_document" "cell_key" {
  statement {
    sid       = "AccountAdmin"
    actions   = ["kms:*"]
    resources = ["*"]
    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"]
    }
  }
  statement {
    sid       = "AlarmsAndEventsPublish"
    actions   = ["kms:Decrypt", "kms:GenerateDataKey*"]
    resources = ["*"]
    principals {
      type        = "Service"
      identifiers = ["cloudwatch.amazonaws.com", "events.amazonaws.com", "rds.amazonaws.com"]
    }
  }
}

resource "aws_kms_key_policy" "cell" {
  key_id = aws_kms_key.cell.id
  policy = data.aws_iam_policy_document.cell_key.json
}

resource "aws_sns_topic_subscription" "oncall_email" {
  for_each  = toset(var.oncall_emails)
  topic_arn = aws_sns_topic.oncall.arn
  protocol  = "email"
  endpoint  = each.value
}

# Infrastructure alarms. Thresholds are first guesses until the capacity report exists.
resource "aws_cloudwatch_metric_alarm" "alb_5xx" {
  alarm_name          = "${local.name}-alb-target-5xx"
  alarm_description   = "API targets returned 5xx. Runbook: API high error rate / latency"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HTTPCode_Target_5XX_Count"
  statistic           = "Sum"
  period              = 60
  evaluation_periods  = 5
  threshold           = 20
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  dimensions          = { LoadBalancer = aws_lb.api.arn_suffix }
  alarm_actions       = [aws_sns_topic.oncall.arn]
  ok_actions          = [aws_sns_topic.oncall.arn]
}

resource "aws_cloudwatch_metric_alarm" "alb_unhealthy" {
  alarm_name          = "${local.name}-alb-unhealthy-hosts"
  alarm_description   = "A target is failing readiness checks. Runbook: failed deploy / rollback"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "UnHealthyHostCount"
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  dimensions = {
    LoadBalancer = aws_lb.api.arn_suffix
    TargetGroup  = aws_lb_target_group.api.arn_suffix
  }
  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

resource "aws_cloudwatch_metric_alarm" "api_running_low" {
  alarm_name          = "${local.name}-api-running-tasks-low"
  alarm_description   = "Fewer running API tasks than the minimum (availability NFR needs 2+)"
  namespace           = "ECS/ContainerInsights"
  metric_name         = "RunningTaskCount"
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 3
  threshold           = var.api_min_count
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  dimensions = {
    ClusterName = aws_ecs_cluster.cell.name
    ServiceName = aws_ecs_service.api.name
  }
  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}
