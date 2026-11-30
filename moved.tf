# The terraformer IAM used to live in infrastructure/terraformer.tf and was
# applied from there. These moves keep the bindings that exist in both layouts:
# without them Terraform would create the root copy and then destroy the module
# copy, and since both are the same (role, member) pair the destroy would
# remove the grant the new resource expects. The custom role's role_id is also
# unchanged, so creating it again would fail with "already exists".
# Bindings that are no longer wanted (unconditioned projectIamAdmin,
# iam.roleAdmin, project-wide storage.admin, eventarc.admin, and the plan
# account's viewer and securityReviewer) are left to be destroyed.
# Remove this file once the moves have been applied.

moved {
  from = module.infrastructure.google_project_iam_custom_role.tf_secret_manager
  to   = google_project_iam_custom_role.tf_secret_manager
}

moved {
  from = module.infrastructure.google_project_iam_member.tf_apply_secret_manager
  to   = google_project_iam_member.deploy_sa_secret_manager
}

moved {
  from = module.infrastructure.google_storage_bucket_iam_member.tf_plan_staging_bucket_read
  to   = google_storage_bucket_iam_member.plan_sa_staging_objects
}

moved {
  from = module.infrastructure.google_project_iam_member.tf_apply["roles/cloudfunctions.admin"]
  to   = google_project_iam_member.deploy_sa["roles/cloudfunctions.admin"]
}

moved {
  from = module.infrastructure.google_project_iam_member.tf_apply["roles/cloudscheduler.admin"]
  to   = google_project_iam_member.deploy_sa["roles/cloudscheduler.admin"]
}

moved {
  from = module.infrastructure.google_project_iam_member.tf_apply["roles/iam.serviceAccountAdmin"]
  to   = google_project_iam_member.deploy_sa["roles/iam.serviceAccountAdmin"]
}

moved {
  from = module.infrastructure.google_project_iam_member.tf_apply["roles/iam.serviceAccountUser"]
  to   = google_project_iam_member.deploy_sa["roles/iam.serviceAccountUser"]
}

moved {
  from = module.infrastructure.google_project_iam_member.tf_apply["roles/pubsub.admin"]
  to   = google_project_iam_member.deploy_sa["roles/pubsub.admin"]
}

moved {
  from = module.infrastructure.google_project_iam_member.tf_apply["roles/run.admin"]
  to   = google_project_iam_member.deploy_sa["roles/run.admin"]
}

moved {
  from = module.infrastructure.google_project_iam_member.tf_apply["roles/serviceusage.serviceUsageAdmin"]
  to   = google_project_iam_member.deploy_sa["roles/serviceusage.serviceUsageAdmin"]
}
