terraform {
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.20.0"
    }
  }

  # State bucket is created by getsentry/security-as-code (sentry-watchdog terraformer)
  backend "gcs" {
    bucket = "sac-prod-tf--sentry-watchdog"
    prefix = "sentry-watchdog/state"
  }
}

provider "google" {
  project = var.project
  region  = var.region
  zone    = var.zone
}
