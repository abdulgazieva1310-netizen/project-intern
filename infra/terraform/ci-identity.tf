# Keyless CI (#124): GitHub Actions trades its OIDC token for a short-lived
# Yandex IAM token of the "terraform" service account, so no long-lived key
# sits in GitHub. Flow: GitHub token (aud below) -> kz.auth.yandex.cloud
# token exchange -> IAM token (YC_TOKEN / YC_IAM_TOKEN in the workflow).

locals {
  github_owner = "abdulgazieva1310-netizen"
  github_repo  = "project-intern"
  github_aud   = "https://github.com/${local.github_owner}"
  # Numeric GitHub ids, from the OIDC token's "sub" claim.
  github_owner_id = "332606930"
  github_repo_id  = "1493850014"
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
# GitHub now puts immutable ids into the subject
# ("repo:<owner>@<owner id>/<repo>@<repo id>:..."), seen in the token of run
# 49824131907. Both forms are trusted so either works.
locals {
  github_subject_prefixes = [
    "repo:${local.github_owner}/${local.github_repo}",
    "repo:${local.github_owner}@${local.github_owner_id}/${local.github_repo}@${local.github_repo_id}",
  ]
  github_subjects = toset(flatten([
    for p in local.github_subject_prefixes : ["${p}:ref:refs/heads/main", "${p}:pull_request"]
  ]))
}

resource "yandex_iam_workload_identity_federated_credential" "github" {
  for_each            = local.github_subjects
  federation_id       = yandex_iam_workload_identity_oidc_federation.github.id
  service_account_id  = data.yandex_iam_service_account.terraform.id
  external_subject_id = each.value
}

moved {
  from = yandex_iam_workload_identity_federated_credential.github_main
  to   = yandex_iam_workload_identity_federated_credential.github["repo:abdulgazieva1310-netizen/project-intern:ref:refs/heads/main"]
}

moved {
  from = yandex_iam_workload_identity_federated_credential.github_pr
  to   = yandex_iam_workload_identity_federated_credential.github["repo:abdulgazieva1310-netizen/project-intern:pull_request"]
}
