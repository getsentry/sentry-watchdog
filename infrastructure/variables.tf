
variable "project_id" {
  type        = string
  description = "project id for deployment"
}

variable "project" {
  type        = string
  description = "project for deployment"
}

variable "region" {
  type        = string
  description = "region for deployment"
}

variable "deploy_sa_email" {
  type        = string
  description = "service account for deployment"
  default     = null
}

variable "owner" {
  type        = string
  description = "The owner of the project, used for tagging resources and future ownership tracking"
}

variable "terraformer" {
  type        = string
  description = "Terraform apply service account (write)"
}

variable "terraformer_plan" {
  type        = string
  description = "Terraform plan service account (read-only)"
}

variable "maintainers" {
  type        = list(string)
  description = "The maintainers of the project, have access to impersonate service account to deploy infrastructure"
}
