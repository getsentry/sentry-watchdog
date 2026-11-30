# ---------------------------------------------------------------------------
# Terraform CI service accounts (created by getsentry/security-as-code)
# ---------------------------------------------------------------------------
# These bindings give the CI terraformers the access they need to manage this
# stack. Terraform manages them itself, so a project owner must grant both
# SAs the roles below once (the apply SA's include projectIamAdmin and
# iam.roleAdmin) before the first CI plan/apply:
#
#   gcloud projects add-iam-policy-binding <PROJECT_ID> \
#     --member="serviceAccount:<APPLY_SA_EMAIL>" \
#     --role="roles/<ROLE>"
# ---------------------------------------------------------------------------

locals {
  tf_sa_member      = "serviceAccount:${var.terraformer}"
  tf_plan_sa_member = "serviceAccount:${var.terraformer_plan}"

  tf_apply_roles = [
    "roles/serviceusage.serviceUsageAdmin",  # services.tf
    "roles/resourcemanager.projectIamAdmin", # google_project_iam_member
    "roles/iam.roleAdmin",                   # google_project_iam_custom_role
    "roles/iam.serviceAccountAdmin",         # function, cronjob, pubsub, gcs service accounts and their IAM
    "roles/iam.serviceAccountUser",          # act as function / build service accounts when deploying
    "roles/storage.admin",                   # buckets, bucket IAM, function source zips
    "roles/cloudfunctions.admin",            # gen2 functions and function IAM
    "roles/run.admin",                       # IAM on the Cloud Run services backing gen2 functions
    "roles/pubsub.admin",                    # topics, subscriptions and their IAM
    "roles/cloudscheduler.admin",            # cron jobs
    "roles/eventarc.admin",                  # event triggers created for gen2 functions
  ]

  tf_plan_roles = [
    "roles/viewer",               # read resource metadata
    "roles/iam.securityReviewer", # read IAM policies on project, buckets, secrets, functions, SAs
    "roles/storage.bucketViewer", # read bucket metadata (roles/viewer lacks storage.buckets.get)
  ]
}

# Least-privilege replacement for roles/secretmanager.admin: manage secrets and
# their IAM, but never read secret payloads (no secretmanager.versions.access).
resource "google_project_iam_custom_role" "tf_secret_manager" {
  project     = var.project
  role_id     = "sentryWatchdogTfSecretManager"
  title       = "Sentry Watchdog TF Secret Manager"
  description = "Manage Secret Manager secrets and IAM for Terraform, without payload access."
  permissions = [
    "secretmanager.secrets.create",
    "secretmanager.secrets.get",
    "secretmanager.secrets.list",
    "secretmanager.secrets.update",
    "secretmanager.secrets.delete",
    "secretmanager.secrets.getIamPolicy",
    "secretmanager.secrets.setIamPolicy",
  ]
}

resource "google_project_iam_member" "tf_apply" {
  for_each = toset(local.tf_apply_roles)
  project  = var.project
  role     = each.value
  member   = local.tf_sa_member
}

resource "google_project_iam_member" "tf_apply_secret_manager" {
  project = var.project
  role    = google_project_iam_custom_role.tf_secret_manager.id
  member  = local.tf_sa_member
}

resource "google_project_iam_member" "tf_plan" {
  for_each = toset(local.tf_plan_roles)
  project  = var.project
  role     = each.value
  member   = local.tf_plan_sa_member
}

# roles/viewer does not include storage.objects.get, which plan needs to
# refresh the function source zips. Scoped to the staging bucket only.
resource "google_storage_bucket_iam_member" "tf_plan_staging_bucket_read" {
  bucket = google_storage_bucket.staging_bucket.name
  role   = "roles/storage.objectViewer"
  member = local.tf_plan_sa_member
}
