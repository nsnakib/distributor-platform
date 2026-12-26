# ---- Identity of the cell -----------------------------------------------------------------------
variable "cell_id" {
  description = "Cell identifier, e.g. ap-south-1-c1. Used in every resource name (same value as the API's CELL_ID)."
  type        = string
}

variable "environment" {
  description = "production or staging. Staging is rebuilt from this same root module (PQ-3.01)."
  type        = string
  default     = "production"
  validation {
    condition     = contains(["production", "staging"], var.environment)
    error_message = "environment must be production or staging."
  }
}

variable "region" {
  description = "AWS region (ADR 0011: ap-south-1 is provisional until gate G3)."
  type        = string
  default     = "ap-south-1"
}

variable "tags" {
  type    = map(string)
  default = {}
}

# ---- Network ------------------------------------------------------------------------------------
variable "vpc_cidr" {
  type    = string
  default = "10.20.0.0/16"
}

variable "az_count" {
  description = "Availability zones used (at least 2: the architecture requires API tasks and the database in different zones)."
  type        = number
  default     = 2
  validation {
    condition     = var.az_count >= 2 && var.az_count <= 3
    error_message = "Use 2 or 3 availability zones."
  }
}

variable "nat_gateway_count" {
  description = "NAT gateways (1 = cheaper, single point of failure for egress; az_count = one per zone)."
  type        = number
  default     = 2
}

variable "alb_ingress_cidrs" {
  description = "Who may reach the load balancer. Production: the edge's address ranges only (CloudFront prefix list or WAF-fronted CIDRs), not the internet."
  type        = list(string)
  default     = []
}

variable "alb_ingress_prefix_list_ids" {
  description = "Managed prefix lists allowed to reach the load balancer (for example the CloudFront origin-facing list)."
  type        = list(string)
  default     = []
}

# ---- Hostnames and TLS (the edge and DNS live in the global control-plane stack) -----------------
variable "staff_domain" {
  description = "Staff host suffix, tenants are {slug}.<staff_domain> (API app.hosts.staff-domain)."
  type        = string
}

variable "portal_domain" {
  type = string
}

variable "console_host" {
  description = "Platform console host (API app.hosts.console-host)."
  type        = string
}

variable "certificate_arn" {
  description = "ACM certificate for *.staff_domain, *.portal_domain and console_host, in this region."
  type        = string
}

# ---- Compute ------------------------------------------------------------------------------------
variable "image_uri" {
  description = "API image, pinned by digest: <account>.dkr.ecr.<region>.amazonaws.com/distributor-api@sha256:..."
  type        = string
}

variable "api_cpu" {
  description = "Fargate vCPU units (1024 = 1 vCPU). Cost model stage 1: 1 vCPU / 2 GB."
  type        = number
  default     = 1024
}

variable "api_memory" {
  type    = number
  default = 2048
}

variable "api_min_count" {
  description = "At least 2 tasks in different zones (PRD availability NFR)."
  type        = number
  default     = 2
  validation {
    condition     = var.api_min_count >= 2
    error_message = "Production needs at least 2 API tasks."
  }
}

variable "api_max_count" {
  description = "Autoscaling ceiling. Must satisfy the connection budget (see check in compute.tf and database/runbooks/connection-budget.md)."
  type        = number
  default     = 6
}

variable "db_pool_size" {
  description = "HikariCP maximumPoolSize per API task (DB_POOL_SIZE)."
  type        = number
  default     = 10
}

variable "app_role_connection_limit" {
  description = "CONNECTION LIMIT of the app role (database/bootstrap/cell-roles.sql: 120)."
  type        = number
  default     = 120
}

variable "worker_count" {
  description = "Dedicated worker tasks. 0 today: the backend has no worker mode, every API task runs the @Scheduled jobs under ShedLock. Raise only after the backend can start without serving HTTP."
  type        = number
  default     = 0
}

variable "autoscale_cpu_target" {
  description = "Target tracking CPU % (architecture section 6: scale on CPU or latency above target for 10 minutes)."
  type        = number
  default     = 60
}

variable "access_token_ttl" {
  description = "API ACCESS_TOKEN_TTL. Keep the 10 minute default in production."
  type        = string
  default     = "10m"
}

variable "log_retention_days" {
  description = "Hot log retention (cost model: 14-30 days)."
  type        = number
  default     = 30
}

variable "extra_environment" {
  description = "Additional plain environment variables for the API container (for example the management port once the backend exposes one)."
  type        = map(string)
  default     = {}
}

# ---- Database (module cell-database) ------------------------------------------------------------
variable "db_name" {
  description = "Database created by database/bootstrap/cell-database.sql."
  type        = string
  default     = "distributor"
}

variable "db_instance_class" {
  description = "Stage 1: db.r7g.large. Set from the capacity report once it exists."
  type        = string
  default     = "db.r7g.large"
}

variable "db_allocated_storage_gb" {
  type    = number
  default = 100
}

variable "db_max_allocated_storage_gb" {
  type    = number
  default = 1000
}

variable "db_max_connections" {
  type    = number
  default = 200
}

variable "db_replica_count" {
  description = "Stage 2 (0 at launch)."
  type        = number
  default     = 0
}

variable "db_cross_region_backup_region" {
  description = "Same-jurisdiction region for replicated backups. Null disables (GA target)."
  type        = string
  default     = null
}

# ---- Observability and on-call ------------------------------------------------------------------
variable "oncall_emails" {
  description = "E-mail endpoints subscribed to the on-call SNS topic. The paging tool (webhook / chatops) is attached outside Terraform until chosen."
  type        = list(string)
  default     = []
}

variable "prometheus_remote_write_url" {
  description = "PLACEHOLDER: where the metrics collector forwards /actuator/prometheus. Not used by any resource yet."
  type        = string
  default     = ""
}
