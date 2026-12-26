# Object storage: S3 (portable: any S3-compatible store per ADR 0011). Buckets match the local
# docker-compose object-storage service: imports, exports, proofs, archive.
# NOTE: the backend today only has LocalFileStore (backend/.../common/storage); an S3 FileStore adapter
# is a launch blocker (see README "Known gaps"). The buckets and the task role grants are ready for it.

resource "aws_kms_key" "cell" {
  description             = "Per-cell key for ${local.name} object storage and secrets"
  deletion_window_in_days = 30
  enable_key_rotation     = true
}

resource "aws_kms_alias" "cell" {
  name          = "alias/${local.name}"
  target_key_id = aws_kms_key.cell.key_id
}

locals {
  buckets = {
    imports = { expire_days = 30 }   # uploaded CSVs and error reports
    exports = { expire_days = 7 }    # export files expire after 7 days (API design 5.10)
    proofs  = { expire_days = null } # delivery proofs, kept
    archive = { expire_days = null } # detached ledger partitions (database/runbooks/partitioning.md)
  }
}

resource "aws_s3_bucket" "cell" {
  for_each = local.buckets
  bucket   = "${local.name}-${each.key}"
}

resource "aws_s3_bucket_public_access_block" "cell" {
  for_each                = aws_s3_bucket.cell
  bucket                  = each.value.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "cell" {
  for_each = aws_s3_bucket.cell
  bucket   = each.value.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "cell" {
  for_each = aws_s3_bucket.cell
  bucket   = each.value.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.cell.arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "cell" {
  for_each = { for k, v in local.buckets : k => v if v.expire_days != null }
  bucket   = aws_s3_bucket.cell[each.key].id
  rule {
    id     = "expire"
    status = "Enabled"
    filter {}
    expiration {
      days = each.value.expire_days
    }
    noncurrent_version_expiration {
      noncurrent_days = 7
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 2
    }
  }
}

data "aws_iam_policy_document" "tls_only" {
  for_each = aws_s3_bucket.cell
  statement {
    sid       = "DenyInsecureTransport"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [each.value.arn, "${each.value.arn}/*"]
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "tls_only" {
  for_each = aws_s3_bucket.cell
  bucket   = each.value.id
  policy   = data.aws_iam_policy_document.tls_only[each.key].json
}
