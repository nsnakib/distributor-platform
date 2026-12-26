terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = ">= 5.70"
    }
  }

  # State: one state per cell, in a bucket of the platform account (never in the cell's own account).
  # Fill in per environment with `terraform init -backend-config=<file>`; see README.
  backend "s3" {}
}

provider "aws" {
  region = var.region

  default_tags {
    tags = local.tags
  }
}
