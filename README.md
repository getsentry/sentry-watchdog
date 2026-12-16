# Sentry Watchdog
<img src="img/sentry_watchdog.png" alt="sentry_watchdog" width="200"/>

Sentry took a stand of removing all 3rd party cookies and trackers from our public websites in 2024.
- [We removed advertising cookies and here’s what happened - Matt Henderson](https://blog.sentry.io/we-removed-advertising-cookies-heres-what-happened/)
- [Navigating Cookies at Sentry: A Legal Perspective - Loretta Lau](https://blog.sentry.io/navigating-cookies-at-sentry-a-legal-perspective/)
- [Removing ad trackers and cookies - the technical perspective - Jeffrey Hung](https://blog.sentry.io/removing-ad-trackers-and-cookies-the-technical-perspective/)
- [Sentry Cookie Bounty](https://sentry.io/cookiebounty/)

Watchdog is a tool that we use to help us achieve the goal, which scans for cookies and trackers on our public sites on a weekly basis. Watchdog is built on top of [blacklight-collector from the Markup](https://github.com/the-markup/blacklight-collector/tree/main?tab=readme-ov-file). For more information about the `blacklight-collector` please read [their blog](https://themarkup.org/blacklight/2020/09/22/how-we-built-a-real-time-privacy-inspector).

## Configs

### Scanner Config
Scanner-related configurations are defined in [scanner_config.yaml](./scanner_config.yaml), which determines how the scanner will scan your page. You can find a list of all the [available configurations here](https://github.com/the-markup/blacklight-collector/tree/main?tab=readme-ov-file#collector-configuration) for scanner-related options. You can also control how many pages you want to scan simultaneously and how many pages each chunk should have. Default vaules will be used if configs are not provided.

You should adjust them accordingly, depends on how many pages you have and how much resource you want to spend on the cloud function.
```yaml
title: Sentry Cookie Scanner
scanner:
  headless: false
  numPages: 0
  captureHar: false
  saveScreenshots: false
  emulateDevice:
    viewport:
      height: 1920
      width: 1080
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.3"

# Note: pubsub message expires after 10 minutes, so we want to keep each chunk under 10 minutes
maxConcurrent: 40 # number of concurrent scans
chunkSize: 120 # number of pages to scan per chunk
```
### Target pages
[target.yaml](./target.yaml) is where you define the pages you want to scan, it can include sitemaps, rss feeds, or individual pages. 
```yaml
sitemaps:
  - https://sentry.io/sitemap/sitemap-0.xml
rss:
  - https://sentry.io/changelog/feed.xml
pages:
  - https://status.sentry.io
```
### Known Cookies
[known_cookies.json](./known_cookies.json) is where we define what we considered as known cookies. Any cookie(s) or tracker(s) in the list is consided as authorized and will not be triggering any alert. The URL list under each cookie item doesn't matter, it's just a snapshot of the URLs that has that cookie when the json file is generated.

```json
{
  "cookies":{
    "cookie_name/domain":[
      "page1.com",
      "page2.com"
    ]
  },
  "third_party_trackers":{
    "tracker_1":[
      "page1.com"
    ],
    "tracker_2":[
      "page2.com"
    ]
  }
}
```


## Infrastructure
The infrastructure is build using the template from [secure-cloud-function-template](https://github.com/getsentry/secure-cloud-functions-template) using terraform.

Watchdog contains 3 cloud functions, each has their own readme file with more details
- [sitemap-collector](./functions/sitemap-collector/)
- [cookie-scanner](./functions/cookie-scanner/)
- [cookie-auditor](./functions/cookie-auditor/)

Besides cloud functions, terraform also creates [Pub/Sub Subscription and topic](./pubsubs/page-scanning-pubsub/) and a [GCS bucket](./gcs/aggregated_reports_storage/) for triggering events and storing reports.

### Flow
![infrastrucre_diagram](img/sentry_watchdog_infra.png)

### Deployement

Infrastructure and cloud functions are deployed by GitHub Actions:

| Workflow | Trigger | Identity | Action |
|----------|---------|----------|--------|
| [`tf-plan.yaml`](.github/workflows/tf-plan.yaml) | Pull request to `main` | Plan SA (read-only, WIF) | `terraform plan`, posts the diff as a PR comment |
| [`tf-apply.yaml`](.github/workflows/tf-apply.yaml) | Push to `main` | Apply SA (write, WIF) | `terraform apply -auto-approve` in the `production` environment |
| [`test.yaml`](.github/workflows/test.yaml) | Pull request, push to `main` | None | Tests for all three functions (see [Testing](#testing)) |

Resources managed outside of this repo:

| Resource | Source |
|----------|--------|
| State bucket `sac-prod-tf--sentry-watchdog` | [security-as-code](https://github.com/getsentry/security-as-code) |
| Service accounts `sentry-watchdog-tf-plan` / `sentry-watchdog-tf-apply` `@sac-prod-sa.iam.gserviceaccount.com` | [security-as-code](https://github.com/getsentry/security-as-code) |
| Workload Identity Provider (repo variables `WIF_PROVIDER`, `WIF_PLAN_SERVICE_ACCOUNT`, `WIF_APPLY_SERVICE_ACCOUNT`) | [security-as-code](https://github.com/getsentry/security-as-code) |

The project roles for both service accounts are managed in [`planner.tf`](planner.tf) (read-only custom role, no secret payload access) and [`deployer.tf`](deployer.tf). The apply SA's `projectIamAdmin` is conditioned to the few roles the modules grant to function and pubsub SAs, so it cannot change its own roles, the plan SA's, or the legacy deploy SA's in [`infrastructure/permissions.tf`](infrastructure/permissions.tf). Changes to those files, and new buckets, must be applied once by a project Owner with their own credentials; the next CI apply is then a no-op.

To apply a change to those files, as a project Owner, using the state-admin SA only for the state bucket:

```
terraform init -reconfigure \
  -backend-config="impersonate_service_account=sentry-watchdog-tf-state-admin@sac-prod-sa.iam.gserviceaccount.com"
terraform apply \
  -target=google_project_iam_custom_role.tf_plan_reader \
  -target=google_project_iam_member.plan_sa_reader \
  -target=google_storage_bucket_iam_member.plan_sa_staging_objects \
  -target=google_project_iam_custom_role.tf_secret_manager \
  -target=google_project_iam_member.deploy_sa \
  -target=google_project_iam_member.deploy_sa_secret_manager \
  -target=google_project_iam_member.deploy_sa_project_iam_admin \
  -target=google_storage_bucket_iam_member.deploy_sa_buckets
```

The apply is targeted because project Owner cannot read objects in the uniform-access staging bucket, so a full apply as Owner fails on the function source zips.

To run Terraform locally, authenticate as the terraformer first, e.g. with [sudo-gcp](https://github.com/getsentry/sudo-gcp) or `eval "$(sac-terraform-auth sentry-watchdog-tf-apply@sac-prod-sa.iam.gserviceaccount.com)"`, then:

```
terraform init
terraform plan
terraform apply
```

> GCS bucket access: we enabled `uniform_bucket_level_access` for the GCS buckets created by terraform, hence your will need explicit access to the buckets to update it after they are created, being `owner` of the GCP project will not be sufficient. You can either:
> 1.  Add yourself as `maintainers` in `terraform.tfvars`, which will allow you to impersonate the deployment service account, and use the service account for deployment.
> 2. Update the terraform and grant yourself explicit access to the GCS buckets.

### Testing

[`test.yaml`](.github/workflows/test.yaml) runs on every pull request, including Dependabot's. It needs no network beyond package installs: browser tests load local fixture pages, and GCS, Pub/Sub and the SIEM webhook are faked with autospecs of the real client classes. If the `tests` check is green, a dependency bump didn't break any of these:

- **cookie-scanner**: `npm ci` (lockfile and peer-dependency conflicts), `tsc` plus a check that the committed `.js`/`.d.ts` in `src/` match a fresh build (that's what gets deployed), a smoke `require` of the entrypoint under plain Node 24, and the Jest suite. The Jest suite includes [`__tests__/handler.ts`](functions/cookie-scanner/__tests__/handler.ts), which runs the deployed `main` handler end to end with a real browser and checks the report it uploads.
- **cookie-auditor**, **sitemap-collector**: `pip install -r requirements.txt` on Python 3.11 (same as deploy, so it gets the same versions a deploy would), then pytest. That includes loading each function through the Functions Framework and running `sentry_sdk.init` with production options.

Run locally:

```
cd functions/cookie-scanner && npm ci && node node_modules/puppeteer/install.mjs
npm run build && npm run test:smoke && npx jest --runInBand

cd functions/cookie-auditor && pip install -r requirements-dev.txt && python -m pytest
cd functions/sitemap-collector && pip install -r requirements-dev.txt && python -m pytest
```

If you change any `.ts` in cookie-scanner, run `npm run build` and commit the regenerated `.js`/`.d.ts`, or CI will fail.

Browser tests must not load live sites. Use `launchFixtureBrowser()` and the URLs in [`__tests__/helpers/fixture-hosts.ts`](functions/cookie-scanner/__tests__/helpers/fixture-hosts.ts). That routes any hostname to the local test server, whose fixture routes are in [`config/test-server.js`](functions/cookie-scanner/config/test-server.js).

### Secrets Management
Secret is a tricky item, we don't want to hardcode the secret values in Terraform for obvious reasons, but we do want to manage everything else like access in code, hence we take a special approach. We create the secret in Terraform [here](/infrastructure/secrets.tf), but not the value, which will need to be added to GCP Secret Manager after the secret was created by Terraform.
Because of this, if you try to create a secret and add it to resources (e.g. cloud function) in one terraform apply, it will guarantee to fail because the secret has no value available. There's a few workarounds for this: 
1. Separate the changes to multiple terraform apply: First create the secret and apply changes, next manually add the value to it in GCP console, then make changes to resources that need access to the secret
2. Rerun terraform apply after failure: Do everything in one terraform apply and expect it to fail, even with the failure terraform should still create the secret. Manually add the secret value in GCP console, then re-run the same terraform apply, this time it should pass with no error.
3. [For people who are fast at clicking buttons] Add secret value during terraform apply: while terraform is applying, there will be a time gap between secret being created and resources getting access to it, depends on how big your terraform is it can be something like a few seconds to a few minutes. You can technically monitor the terraform apply log closely and once you see the secret is created, go to GCP console and add the value to it immediately, and if you are fast enough you will have the secret value ready before terraform gets to secret <> resource binding :) 