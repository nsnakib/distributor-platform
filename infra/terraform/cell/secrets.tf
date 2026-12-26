# Secrets Manager entries (containers only). Values are NEVER in Terraform or its state:
# the ops pipeline writes them (see .doc-sources/docs/operations/production-cell-runbook.md, step 5),
# and rotates them (runbooks.md, "certificate and secret rotation").
# The database master secret is managed by RDS (module cell-database, manage_master_user_password).

locals {
  app_secrets = {
    "jwt-signing-keys"          = "JWT_SIGNING_KEYS: ES256 JWK set of the cell (access tokens)"
    "platform-jwt-signing-keys" = "PLATFORM_JWT_SIGNING_KEYS: separate key set for platform admin tokens"
    "otp-pepper"                = "OTP_PEPPER: HMAC pepper for OTP codes"
    "totp-encryption-key"       = "TOTP_ENCRYPTION_KEY: base64 key encrypting platform admin TOTP secrets"
    "sms-primary-url"           = "SMS_PRIMARY_URL: primary gateway endpoint (contains credentials)"
    "sms-fallback-url"          = "SMS_FALLBACK_URL: fallback gateway endpoint (contains credentials)"
    "db-app-password"           = "DB_PASSWORD: password of the app role (database/bootstrap/cell-roles.sql)"
    "db-console-password"       = "DB_CONSOLE_PASSWORD: password of the platform_console role"
  }
}

resource "aws_secretsmanager_secret" "app" {
  for_each                = local.app_secrets
  name                    = "${local.name}/${each.key}"
  description             = each.value
  kms_key_id              = aws_kms_key.cell.arn
  recovery_window_in_days = 30
}
