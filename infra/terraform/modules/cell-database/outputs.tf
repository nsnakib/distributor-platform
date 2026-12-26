output "endpoint" {
  description = "Primary writer endpoint (host:port)."
  value       = aws_db_instance.primary.endpoint
}

output "replica_endpoints" {
  value = aws_db_instance.replica[*].endpoint
}

output "master_user_secret_arn" {
  description = "Secrets Manager secret of the master user (bootstrap only; the app never uses it)."
  value       = aws_db_instance.primary.master_user_secret[0].secret_arn
}

output "security_group_id" {
  value = aws_security_group.db.id
}

output "kms_key_arn" {
  value = aws_kms_key.db.arn
}
