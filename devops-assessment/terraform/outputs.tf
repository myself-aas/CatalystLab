output "instance_id" {
  description = "EC2 instance identifier."
  value       = aws_instance.app.id
}

output "private_ip" {
  description = "Private IP; connect through SSM or the approved network path."
  value       = aws_instance.app.private_ip
}

output "public_ip" {
  description = "Public IP is assigned by the selected subnet; inbound is denied unless allowed_ingress_cidrs is set."
  value       = aws_instance.app.public_ip
}

output "log_group_name" {
  description = "CloudWatch Logs group with configured retention."
  value       = aws_cloudwatch_log_group.app.name
}
