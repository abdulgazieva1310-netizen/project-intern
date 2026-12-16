terraform {
  required_version = ">= 1.10"
  required_providers {
    yandex = {
      source  = "yandex-cloud/yandex"
      version = "0.266.0"
    }
    tls = {
      source  = "hashicorp/tls"
      version = "4.1.0"
    }
  }

  # State in Yandex Object Storage (Kazakhstan), locked with a lock file next
  # to it (S3 conditional writes, Terraform 1.10+). The bucket and the access
  # key come from the workflow (.github/workflows/terraform.yml), not from Git.
  backend "s3" {
    key          = "internradar/terraform.tfstate"
    region       = "kz1"
    use_lockfile = true
    endpoints = {
      s3 = "https://storage.yandexcloud.kz"
    }
    skip_region_validation      = true
    skip_credentials_validation = true
    skip_requesting_account_id  = true
    skip_s3_checksum            = true
    use_path_style              = true
  }
}

provider "yandex" {
  endpoint         = "api.yandexcloud.kz:443"
  storage_endpoint = "storage.yandexcloud.kz"
  cloud_id         = var.cloud_id
  folder_id        = var.folder_id
  zone             = var.zone
  # Credentials from the workflow: YC_TOKEN (keyless OIDC login, #124) or
  # YC_SERVICE_ACCOUNT_KEY_FILE (authorized key, first setup only).
}
