# Compute: ECS on Fargate (ADR 0011 requires only a portable container runtime; the cost model prices
# Fargate tasks). Rolling deploys with the deployment circuit breaker give automatic rollback (system
# architecture section 7). A Kubernetes cell would replace this file and keep the interfaces (image,
# environment, secrets, port 8080, /actuator/health/readiness).

check "connection_budget" {
  assert {
    condition     = var.api_max_count * var.db_pool_size + var.worker_count * 5 <= var.app_role_connection_limit
    error_message = "api_max_count x db_pool_size (+ workers x 5) exceeds the app role connection limit. Raise max_connections and the role limit together (database/runbooks/connection-budget.md) or add PgBouncer."
  }
}

resource "aws_ecs_cluster" "cell" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/cell/${local.name}/api"
  retention_in_days = var.log_retention_days
}

# ---- IAM ----------------------------------------------------------------------------------------
data "aws_iam_policy_document" "ecs_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

# Execution role: pull the image, write logs, read the secrets injected into the container.
resource "aws_iam_role" "execution" {
  name               = "${local.name}-ecs-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

data "aws_iam_policy_document" "execution_secrets" {
  statement {
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [for s in aws_secretsmanager_secret.app : s.arn]
  }
  statement {
    actions   = ["kms:Decrypt"]
    resources = [aws_kms_key.cell.arn]
  }
}

resource "aws_iam_role_policy" "execution_secrets" {
  name   = "read-app-secrets"
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution_secrets.json
}

# Task role: what the running application may do in AWS (object storage only; the database uses the
# password secret, not IAM authentication).
resource "aws_iam_role" "task" {
  name               = "${local.name}-ecs-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

data "aws_iam_policy_document" "task" {
  statement {
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:AbortMultipartUpload"]
    resources = [for b in aws_s3_bucket.cell : "${b.arn}/*"]
  }
  statement {
    actions   = ["s3:ListBucket"]
    resources = [for b in aws_s3_bucket.cell : b.arn]
  }
  statement {
    actions   = ["kms:Decrypt", "kms:GenerateDataKey"]
    resources = [aws_kms_key.cell.arn]
  }
}

resource "aws_iam_role_policy" "task" {
  name   = "object-storage"
  role   = aws_iam_role.task.id
  policy = data.aws_iam_policy_document.task.json
}

# ---- Load balancer ------------------------------------------------------------------------------
resource "aws_lb" "api" {
  name                       = substr(replace("${local.name}-api", "_", "-"), 0, 32)
  load_balancer_type         = "application"
  internal                   = false
  subnets                    = aws_subnet.public[*].id
  security_groups            = [aws_security_group.alb.id]
  drop_invalid_header_fields = true
  idle_timeout               = 60
  # The API trusts the Host header (tenant resolution): only the edge may reach this listener
  # (alb_ingress_*), and the edge must overwrite Host (architecture 3, "Request routing").
  enable_deletion_protection = var.environment == "production"
}

resource "aws_lb_target_group" "api" {
  name                 = substr(replace("${local.name}-api", "_", "-"), 0, 32)
  port                 = 8080
  protocol             = "HTTP"
  vpc_id               = aws_vpc.cell.id
  target_type          = "ip"
  deregistration_delay = 30 # the API shuts down gracefully (server.shutdown=graceful)

  health_check {
    path                = "/actuator/health/readiness"
    matcher             = "200"
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.api.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = var.certificate_arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
}

# ---- Task definition and service ----------------------------------------------------------------
locals {
  api_environment = merge(
    {
      CELL_ID          = var.cell_id
      REGION           = var.region
      TOKEN_ISSUER     = "https://${var.cell_id}.${var.staff_domain}"
      STAFF_DOMAIN     = var.staff_domain
      PORTAL_DOMAIN    = var.portal_domain
      CONSOLE_HOST     = var.console_host
      PUBLIC_SCHEME    = "https"
      DB_URL           = "jdbc:postgresql://${module.db.endpoint}/${var.db_name}?sslmode=require"
      DB_USER          = "app"
      DB_POOL_SIZE     = tostring(var.db_pool_size)
      DB_CONSOLE_URL   = "jdbc:postgresql://${module.db.endpoint}/${var.db_name}?sslmode=require"
      DB_CONSOLE_USER  = "platform_console"
      # Behind the ALB the client address comes from X-Forwarded-For (per-IP rate limits).
      FORWARD_HEADERS_STRATEGY = "native"
      ACCESS_TOKEN_TTL = var.access_token_ttl
      LOG_FORMAT       = "logstash"
      # MAIL_HOST / MAIL_PORT / MAIL_FROM: set through extra_environment once the provider is chosen.
    },
    var.extra_environment,
  )

  api_secret_env = {
    JWT_SIGNING_KEYS          = "jwt-signing-keys"
    PLATFORM_JWT_SIGNING_KEYS = "platform-jwt-signing-keys"
    OTP_PEPPER                = "otp-pepper"
    TOTP_ENCRYPTION_KEY       = "totp-encryption-key"
    SMS_PRIMARY_URL           = "sms-primary-url"
    SMS_FALLBACK_URL          = "sms-fallback-url"
    DB_PASSWORD               = "db-app-password"
    DB_CONSOLE_PASSWORD       = "db-console-password"
  }
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${local.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.api_cpu
  memory                   = var.api_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64" # image must be built for arm64 (Graviton, cheaper); change both together
  }

  container_definitions = jsonencode([
    {
      name         = "api"
      image        = var.image_uri
      essential    = true
      portMappings = [{ containerPort = 8080, protocol = "tcp" }]
      environment  = [for k, v in local.api_environment : { name = k, value = v }]
      secrets = [
        for env_name, secret in local.api_secret_env :
        { name = env_name, valueFrom = aws_secretsmanager_secret.app[secret].arn }
      ]
      readonlyRootFilesystem = true
      user                   = "10001:10001"
      stopTimeout            = 60
      linuxParameters        = { initProcessEnabled = true }
      mountPoints            = [{ sourceVolume = "tmp", containerPath = "/tmp" }]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.api.name
          awslogs-region        = var.region
          awslogs-stream-prefix = "api"
        }
      }
    }
  ])

  volume {
    name = "tmp"
  }
}

resource "aws_ecs_service" "api" {
  name                               = "api"
  cluster                            = aws_ecs_cluster.cell.id
  task_definition                    = aws_ecs_task_definition.api.arn
  desired_count                      = var.api_min_count
  launch_type                        = "FARGATE"
  health_check_grace_period_seconds  = 120
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  enable_execute_command             = false

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    subnets          = aws_subnet.private[*].id
    security_groups  = [aws_security_group.api.id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 8080
  }

  lifecycle {
    ignore_changes = [desired_count] # owned by autoscaling
  }

  depends_on = [aws_lb_listener.https]
}

resource "aws_appautoscaling_target" "api" {
  service_namespace  = "ecs"
  resource_id        = "service/${aws_ecs_cluster.cell.name}/${aws_ecs_service.api.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = var.api_min_count
  max_capacity       = var.api_max_count
}

resource "aws_appautoscaling_policy" "api_cpu" {
  name               = "${local.name}-api-cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.api.service_namespace
  resource_id        = aws_appautoscaling_target.api.resource_id
  scalable_dimension = aws_appautoscaling_target.api.scalable_dimension

  target_tracking_scaling_policy_configuration {
    target_value       = var.autoscale_cpu_target
    scale_in_cooldown  = 300
    scale_out_cooldown = 60
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}

# Dedicated workers: disabled (worker_count = 0) until the backend has a worker mode. Same image.
resource "aws_ecs_service" "worker" {
  count           = var.worker_count > 0 ? 1 : 0
  name            = "worker"
  cluster         = aws_ecs_cluster.cell.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = var.worker_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = aws_subnet.private[*].id
    security_groups  = [aws_security_group.workers.id]
    assign_public_ip = false
  }
}
