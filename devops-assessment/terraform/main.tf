locals {
  name            = "${var.environment}-catalystlab-assessment"
  log_group_name  = "/catalystlab/${var.environment}/assessment"
  immutable_image = var.image_uri
}

resource "aws_cloudwatch_log_group" "app" {
  name              = local.log_group_name
  retention_in_days = var.log_retention_days
  tags              = { Name = local.log_group_name }
}
