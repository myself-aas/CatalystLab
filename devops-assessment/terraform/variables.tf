variable "environment" {
  description = "Deployment environment."
  type        = string
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment must be staging or production."
  }
}

variable "aws_region" {
  description = "AWS region for the target resources."
  type        = string
  default     = "us-east-1"
}

variable "instance_type" {
  description = "EC2 instance type; AWS pricing and free-tier eligibility vary by account and region."
  type        = string
  default     = "t3.micro"
}

variable "vpc_id" {
  description = "Existing VPC ID (the default VPC is acceptable for an assessment)."
  type        = string
  validation {
    condition     = can(regex("^vpc-[0-9a-f]+$", var.vpc_id))
    error_message = "vpc_id must be an existing VPC ID."
  }
}

variable "subnet_id" {
  description = "Existing subnet in vpc_id. No networking is created by default."
  type        = string
  validation {
    condition     = can(regex("^subnet-[0-9a-f]+$", var.subnet_id))
    error_message = "subnet_id must be an existing subnet ID."
  }
}

variable "allowed_ingress_cidrs" {
  description = "Explicit trusted IPv4 CIDRs permitted to reach the assessment HTTP port. Empty means no inbound access."
  type        = list(string)
  default     = []
  validation {
    condition     = alltrue([for cidr in var.allowed_ingress_cidrs : can(cidrnetmask(cidr))])
    error_message = "Every allowed_ingress_cidrs entry must be a valid IPv4 CIDR."
  }
}

variable "image_uri" {
  description = "Public or accessible immutable OCI image reference pinned by sha256 digest."
  type        = string
  validation {
    condition     = can(regex("@sha256:[0-9a-f]{64}$", var.image_uri))
    error_message = "image_uri must end in @sha256:<64 lowercase hex characters>."
  }
}

variable "log_retention_days" {
  description = "CloudWatch Logs retention period."
  type        = number
  default     = 14
  validation {
    condition     = contains([1, 3, 5, 7, 14, 30, 60, 90], var.log_retention_days)
    error_message = "log_retention_days must be an allowed CloudWatch retention value."
  }
}
