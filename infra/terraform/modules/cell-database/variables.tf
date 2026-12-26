variable "cell_id" {
  description = "Cell identifier, e.g. ap-south-1-c1. Used in every resource name."
  type        = string
}

variable "vpc_id" {
  type = string
}

variable "subnet_ids" {
  description = "Private subnets in at least two AZs."
  type        = list(string)
}

variable "app_security_group_ids" {
  description = "Security groups of the API, workers and ops runners allowed to connect on 5432."
  type        = list(string)
}

variable "instance_class" {
  description = "Stage 1 sizing: db.r7g.large (2 vCPU, 16 GiB)."
  type        = string
  default     = "db.r7g.large"
}

variable "engine_version" {
  type    = string
  default = "18"
}

variable "allocated_storage_gb" {
  type    = number
  default = 100
}

variable "max_allocated_storage_gb" {
  type    = number
  default = 1000
}

variable "max_connections" {
  description = "Connection budget: 80% of this is the sum of all pools (runbooks/connection-budget.md)."
  type        = number
  default     = 200
}

variable "backup_retention_days" {
  description = "PITR window. Design 10: 30 days."
  type        = number
  default     = 30
  validation {
    condition     = var.backup_retention_days >= 30 && var.backup_retention_days <= 35
    error_message = "Design 10 requires a 30-day PITR window (RDS maximum is 35)."
  }
}

variable "replica_count" {
  description = "Read replicas (stage 2, design 8.6). 0 at launch."
  type        = number
  default     = 0
}

variable "cross_region_backup_region" {
  description = "Region for replicated automated backups (same jurisdiction). Null disables (GA target)."
  type        = string
  default     = null
}

variable "alarm_topic_arn" {
  description = "SNS topic that pages the on-call."
  type        = string
}

variable "tags" {
  type    = map(string)
  default = {}
}
