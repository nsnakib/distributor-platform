output "vpc_id" {
  value = aws_vpc.cell.id
}

output "private_subnet_ids" {
  value = aws_subnet.private[*].id
}

output "alb_dns_name" {
  description = "Origin the edge (CDN/WAF) forwards to."
  value       = aws_lb.api.dns_name
}

output "api_service_name" {
  value = aws_ecs_service.api.name
}

output "cluster_name" {
  value = aws_ecs_cluster.cell.name
}

output "ops_security_group_id" {
  description = "Security group for one-off ops tasks (bootstrap SQL, Flyway, restore drill)."
  value       = aws_security_group.ops.id
}

output "db_endpoint" {
  value = module.db.endpoint
}

output "db_master_user_secret_arn" {
  description = "Bootstrap only; the application never uses it."
  value       = module.db.master_user_secret_arn
}

output "secret_arns" {
  description = "Secret containers to populate before the first deploy."
  value       = { for k, s in aws_secretsmanager_secret.app : k => s.arn }
}

output "bucket_names" {
  value = { for k, b in aws_s3_bucket.cell : k => b.bucket }
}

output "oncall_topic_arn" {
  value = aws_sns_topic.oncall.arn
}

output "kms_key_arn" {
  value = aws_kms_key.cell.arn
}
