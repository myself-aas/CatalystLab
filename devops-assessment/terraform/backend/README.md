# Terraform remote state bootstrap (opt-in, AWS-billable)

The repository intentionally does not create an S3 bucket or enable a backend during local validation. This avoids surprise AWS resources and does not require an AWS account/card for the local assessment path. S3, KMS and requests may incur charges; AWS Free Tier eligibility varies.

For an explicitly authorized AWS deployment, bootstrap a dedicated state bucket and locking configuration in a separate security-reviewed step before initializing the application workspace:

- Enable S3 bucket versioning and server-side encryption (prefer a customer-managed KMS key when operationally justified).
- Block all public access; enforce TLS; restrict `s3:GetObject`, `PutObject`, `ListBucket` to the Terraform role and this exact state key/prefix.
- Enable Terraform S3 backend lockfile support (`use_lockfile = true`; Terraform >= 1.10). Do not use DynamoDB locking for new configurations.
- Keep backend bucket/key/region values in a private local backend config or approved CI variables; never commit them or credentials.
- The EC2 instance role is not the Terraform execution role. Use a human/CI deployment identity with least privilege and short-lived federation, never static access keys.

Example private `backend.hcl` (outside Git):

```hcl
bucket       = "your-unique-state-bucket"
key          = "catalystlab/assessment/staging.tfstate"
region       = "us-east-1"
encrypt      = true
use_lockfile = true
```

Initialize only after reviewing the cost and bucket policy:

```bash
terraform -chdir=devops-assessment/terraform init -backend-config=/secure/path/backend.hcl
terraform -chdir=devops-assessment/terraform plan -var-file=environments/staging.tfvars
```

Local no-cloud validation instead uses `terraform init -backend=false`; it does not prove remote locking, AWS permissions, a successful plan against an account, or a successful apply. Never run `apply` in the assessment default path. If an explicitly approved test is performed, capture evidence and destroy the compute/log resources; clean up the backend bucket only after state is no longer required and its deletion is approved.
