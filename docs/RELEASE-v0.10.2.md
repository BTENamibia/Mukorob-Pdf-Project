# Mukorob PDF v0.10.2 — release notes

## Changes
- Bumped the app version and service-worker cache namespace to refresh installed clients.
- Updated versioned icon references in the app shell and web manifest.
- Expanded the mobile scanner preview while keeping the camera image uncropped.
- Preserved the aspect ratio of scanned/uploaded pages in generated PDFs instead of forcing every page into A4.
- Kept Free Testing Mode: all existing tools remain available, with no daily quota, paywall, or checkout enforcement.

## Deferred
- The two-document daily limit and upgrade lockout remain disabled until payment gateway readiness is confirmed.
- Plus checkout remains unavailable until provider credentials and webhook integration are configured.
- Internal team administrator provisioning requires a reviewed server-side role/permission change and is not enabled through a front-end-only change.
- Dashboard identity wording and replacement logo binary require further verification.

## Verification
The source changes are prepared for CI review. Do not treat this as a production release until the GitHub workflow passes and the pull request is reviewed/merged.
