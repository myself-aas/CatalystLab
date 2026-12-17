resource "aws_security_group" "app" {
  name        = "${var.environment}-catalystlab-assessment"
  description = "Assessment service; inbound is denied unless trusted CIDRs are explicitly configured."
  vpc_id      = var.vpc_id

  dynamic "ingress" {
    for_each = var.allowed_ingress_cidrs
    content {
      description = "Assessment HTTP from explicitly trusted source"
      from_port   = 3000
      to_port     = 3000
      protocol    = "tcp"
      cidr_blocks = [ingress.value]
    }
  }

  egress {
    description = "Outbound package/image/log delivery required during bootstrap and runtime"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.environment}-catalystlab-assessment" }
}
