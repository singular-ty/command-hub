# Bounty / Licensed Disclosure

Legal business channel for crowdsourced / bounty / licensed disclosure of worthy findings.

**Status workflow:** `draft` → `review` → `submitted`  
**Hold:** `HOLD_VYRNA_UNSYNC` · `lattice_sync: false`

## What this is

- UI: `/bounty`
- API: `GET/POST /api/bounty`
- Authorized disclosure drafts only

## What this is NOT

- Exploit binary / PoC / crash-trigger payload generation
- Unauthorized access tooling
- A claim of Vyrna lattice sync

Weaponized content is rejected by the store.

## Policy

Prefer coordinated / licensed disclosure with the asset owner. Keep Privacy Fortress: no prompt-body telemetry; no secrets in summaries.

## Engagement scope + report export (osec5)

- **Engagement link (optional):** pick an engagement from `/offsec/engagements`, then list your assets.
  - Every asset must sit inside that engagement's scope, or the submission is **refused** (fail-closed).
  - Scope rules: plain hosts match **exactly**; `*.example.com` matches subdomains only; `!host` excludes; IPv4 CIDR and exact IPs are supported; URLs reduce to their host.
- **Scope label:** a submission without an engagement still works (legacy lane) but is labelled **scope unverified**. Closed engagements accept no new submissions.
- **Export:** `GET /api/bounty/export?id=<id>&format=md|json` (hub-auth gated) renders the submission, asset scope status and related engagement findings from stored data only. Steps to reproduce are marked "not recorded" rather than invented.
- **Unchanged:** the weaponized-content filter still applies to every submission.

Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
