output "public_ip" {
  description = "Point the DNS A records here"
  value       = yandex_vpc_address.ingress.external_ipv4_address[0].address
}

output "dns_records" {
  description = "A records to create at the DNS host (PS.kz), see docs/infra/dns.md"
  value = {
    for host in ["@", "app", "api", "dev", "api.dev", "obs"] :
    (host == "@" ? var.domain : "${host}.${var.domain}") => yandex_vpc_address.ingress.external_ipv4_address[0].address
  }
}

output "ssh_private_key" {
  value     = tls_private_key.node.private_key_openssh
  sensitive = true
}

output "ssh_user_host" {
  value = "ops@${yandex_vpc_address.ingress.external_ipv4_address[0].address}"
}

output "s3_bucket_prefix" {
  value = local.bucket_prefix
}

output "s3_access_key_id" {
  value     = yandex_iam_service_account_static_access_key.app.access_key
  sensitive = true
}

output "s3_secret_access_key" {
  value     = yandex_iam_service_account_static_access_key.app.secret_key
  sensitive = true
}

output "ci_service_account_id" {
  description = "Set as the repository variable YC_SA_ID to switch CI to OIDC (#124)"
  value       = data.yandex_iam_service_account.terraform.id
}
