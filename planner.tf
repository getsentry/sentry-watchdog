##################################
# Terraform plan service account #
##################################

# Read-only account used by tf-plan.yaml on pull requests. It refreshes every
# resource in state but never writes, so it gets one custom role with only
# get/list/getIamPolicy permissions for the resource types this configuration
# manages. Its read access to the state bucket is managed in security-as-code.
#
# The apply account cannot create or change custom roles or its own grants, so
# a human with Owner on the project applies changes to this file (see README).

locals {
  plan_sa_member = "serviceAccount:${var.terraformer_plan}"
}

resource "google_project_iam_custom_role" "tf_plan_reader" {
  project     = var.project
  role_id     = "sentryWatchdogTfPlanReader"
  title       = "Sentry Watchdog TF Plan Reader"
  description = "Read-only refresh of every resource managed by the sentry-watchdog Terraform configuration."
  permissions = [
    # Project (provider setup, data.google_project, google_project_iam_member)
    "resourcemanager.projects.get",
    "resourcemanager.projects.getIamPolicy",
    # google_project_service
    "serviceusage.services.get",
    "serviceusage.services.list",
    # google_cloudfunctions2_function + google_cloudfunctions2_function_iam_member
    "cloudfunctions.functions.get",
    "cloudfunctions.functions.list",
    "cloudfunctions.functions.getIamPolicy",
    # google_cloud_run_service_iam_member on the gen2 services
    "run.services.get",
    "run.services.list",
    "run.services.getIamPolicy",
    # google_cloud_scheduler_job
    "cloudscheduler.jobs.get",
    "cloudscheduler.jobs.list",
    # google_pubsub_topic/subscription + their IAM members
    "pubsub.topics.get",
    "pubsub.topics.getIamPolicy",
    "pubsub.subscriptions.get",
    "pubsub.subscriptions.getIamPolicy",
    # google_secret_manager_secret + google_secret_manager_secret_iam_member
    # (metadata only; versions.access is deliberately absent)
    "secretmanager.secrets.get",
    "secretmanager.secrets.list",
    "secretmanager.secrets.getIamPolicy",
    # google_service_account + google_service_account_iam_member
    "iam.serviceAccounts.get",
    "iam.serviceAccounts.list",
    "iam.serviceAccounts.getIamPolicy",
    # google_project_iam_custom_role
    "iam.roles.get",
    "iam.roles.list",
    # google_storage_bucket + google_storage_bucket_iam_member
    # (object reads are granted on the staging bucket only, below)
    "storage.buckets.get",
    "storage.buckets.getIamPolicy",
  ]
}

resource "google_project_iam_member" "plan_sa_reader" {
  project = var.project
  role    = google_project_iam_custom_role.tf_plan_reader.id
  member  = local.plan_sa_member
}

# Refreshing google_storage_bucket_object (the function source zips) needs
# storage.objects.get. Scoped to the staging bucket so the plan account cannot
# read the scan reports.
resource "google_storage_bucket_iam_member" "plan_sa_staging_objects" {
  bucket = local.staging_bucket
  role   = "roles/storage.objectViewer"
  member = local.plan_sa_member
}
