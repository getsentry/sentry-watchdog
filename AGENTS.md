# Agent and contributor notes

## Cookie Bounty changes touch three repos

Any change to the [Cookie Bounty](https://sentry.io/cookiebounty/), such as its in-scope
sites, the Essential Cookies list, or the award terms, must land in all three repos:

- `getsentry/marketing-sites`: the published policy,
  `apps/web/src/content/security/cookiebounty.mdx`. This copy is authoritative.
- `getsentry/sentry-watchdog` (this repo): the scan scope in `target.yaml`, and the
  cookie allowlist in `functions/cookie-auditor/main.py` and `known_cookies.json`.
- `getsentry/skeptic`: the triage skill's policy copy in `cookie-bounty-policy.md`,
  plus `SKILL.md` and `patterns/cookie-bounty.md`.

Open a pull request in each repo and link them to each other. Substantive policy
changes need Legal sign-off before the `marketing-sites` pull request merges.
