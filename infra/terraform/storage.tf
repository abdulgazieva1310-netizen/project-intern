# Object Storage for the app: CV files per environment and the nightly database
# dumps (#71). One service account with a static key that the app and the
# backup job use (bootstrap.sh puts it into the app Secrets).
resource "yandex_iam_service_account" "app" {
  name        = "${var.name}-app"
  description = "InternRadar app and backups: Object Storage only"
}

resource "yandex_resourcemanager_folder_iam_member" "app_storage" {
  folder_id = var.folder_id
  role      = "storage.editor"
  member    = "serviceAccount:${yandex_iam_service_account.app.id}"
}

resource "yandex_iam_service_account_static_access_key" "app" {
  service_account_id = yandex_iam_service_account.app.id
  description        = "S3 key for the app and db-backup"
}

locals {
  bucket_prefix = "${var.name}-${substr(var.folder_id, 0, 8)}"
}

resource "yandex_storage_bucket" "cv" {
  for_each              = toset(["dev", "prod"])
  bucket                = "${local.bucket_prefix}-${each.key}-cv"
  default_storage_class = "STANDARD"
  max_size              = 5368709120 # 5 GiB cap per environment
  anonymous_access_flags {
    read        = false
    list        = false
    config_read = false
  }
  versioning {
    enabled = true
  }
  depends_on = [yandex_resourcemanager_folder_iam_member.app_storage]
}

resource "yandex_storage_bucket" "backups" {
  bucket                = "${local.bucket_prefix}-backups"
  default_storage_class = "STANDARD"
  max_size              = 10737418240 # 10 GiB
  anonymous_access_flags {
    read        = false
    list        = false
    config_read = false
  }
  # The CronJob prunes after 14 days; this is the backstop.
  lifecycle_rule {
    id      = "expire-old-dumps"
    enabled = true
    expiration {
      days = 30
    }
  }
  depends_on = [yandex_resourcemanager_folder_iam_member.app_storage]
}
