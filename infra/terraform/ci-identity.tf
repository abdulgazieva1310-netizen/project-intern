# Keyless CI (#124): GitHub Actions trades its OIDC token for a short-lived
# Yandex IAM token of the "terraform" service account, so no long-lived key
# sits in GitHub. Flow: GitHub token (aud below) -> kz.auth.yandex.cloud
# token exchange -> IAM token (YC_TOKEN / YC_IAM_TOKEN in the workflow).

locals {
  github_owner = "abdulgazieva1310-netizen"
  github_repo  = "project-intern"
  github_aud   = "https://github.com/${local.github_owner}"
}

# Created once by hand when the folder was set up (the bootstrap identity).
data "yandex_iam_service_account" "terraform" {
  name      = "terraform"
  folder_id = var.folder_id
}

resource "yandex_iam_workload_identity_oidc_federation" "github" {
  name      = "${var.name}-github-actions"
  folder_id = var.folder_id
  issuer    = "https://token.actions.githubusercontent.com"
  jwks_url  = "https://token.actions.githubusercontent.com/.well-known/jwks"
  audiences = [local.github_aud]
  disabled  = false
}

# Subjects are matched exactly: runs started by hand on main (apply,
# bootstrap, status) and pull request plans. Nothing else can get a token.
resource "yandex_iam_workload_identity_federated_credential" "github_main" {
  federation_id       = yandex_iam_workload_identity_oidc_federation.github.id
  service_account_id  = data.yandex_iam_service_account.terraform.id
  external_subject_id = "repo:${local.github_owner}/${local.github_repo}:ref:refs/heads/main"
}

resource "yandex_iam_workload_identity_federated_credential" "github_pr" {
  federation_id       = yandex_iam_workload_identity_oidc_federation.github.id
  service_account_id  = data.yandex_iam_service_account.terraform.id
  external_subject_id = "repo:${local.github_owner}/${local.github_repo}:pull_request"
}
