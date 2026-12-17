# Mukorob App 0.15.2 • Review checklist

This local candidate is based on GitHub revision `c806f77a5e73fb50d0e4bbb2ae763bf12abfb676`. The web app, Windows installer, Android build and central function have separate release steps. No database upgrade, new paid service or change to Free Testing Mode is required.

## What changed

- **Restore.** On an installation with no local users, expand **Restore an encrypted backup** on the sign-in screen. Use a trusted backup. No new owner is created by the setup screen. A signed-in Super Admin must use Backup & Migration for existing installations. The importer checks the account and current user count inside the write transaction. A bad password, altered file or newly created account aborts the first-run import. The file still uses AES-256-GCM and 250,000 PBKDF2 rounds when exported. Positive integer round counts on import are bounded to 100,000–2,000,000. Missing or invalid values use 250,000.
- **Windows.** The loopback server serves only the specified app files and runtime directories. Headers disable MIME sniffing, framing and referrer disclosure. PDF ticket delivery and the Office converter stay local.
- **Sign-in and OCR.** Supabase JS 2.120.1 is bundled locally. See [the exact build commands and digest](../vendor/README.md). The page runs scripts from its own origin, without inline JS or eval. Inline styles remain necessary. The two additional network paths point only to the project's GitHub version marker and Actions metadata for Download Centre. English OCR loads on demand from the same origin. Allow about 7 MB on first use. The Windows and Android bundles contain these assets. No document is sent to a CDN.
- **Offline unlock.** Five failed attempts start a 30-second wait. The next failed attempts after each wait increase it to two minutes and then ten minutes. Counts are per normalized ID and persist across reloads. A successful unlock or online renewal clears them. Forget removes both the lock and the encrypted seven-day snapshot. This deters casual guessing. A person with control of device storage can edit local counters. Central revocation only reaches a device after it reconnects and verifies access.
- **Updates.** Navigation and VERSION.txt try the network first with a three-second fallback. Cached static files can render immediately while they refresh. Local API responses stay outside Cache Storage. The app keeps its existing IDs, blue launcher artwork, Bradz stationery, IndexedDB version 3, store names and offline snapshot format.
- **Older profiles.** The browser cannot add missing stores without a schema upgrade. A profile created with the earlier eight-store layout receives a specific library warning. Use Save to PC for copies. Keep the existing browser profile and data. A separate additive migration is needed to make the three missing stores available.

## Verify locally

Use Node 24 or later. Install browser support once if needed.

```sh
npm ci
npx playwright install chromium
npm test && npm run test:browser
```

The suites use synthetic records and simulated central responses. On an isolated Windows runner with RUNNER_TEMP set, run `powershell.exe -NoProfile -File .\tests\windows-launch.ps1`. The launcher uses port 8787. Avoid running it alongside a live Mukorob installation. For Deno type checks, run `deno check --node-modules-dir=none --no-lock supabase/functions/mukorob-admin/index.ts`.

- [ ] Restore a synthetic encrypted backup on a blank profile. Check the restored draft and user. Verify that a wrong password and a modified file import nothing.
- [ ] In an isolated profile, enable offline access online. Sign out and disconnect. Enter the wrong password five times. Refresh and immediately try the correct password. The remaining wait should still be shown. After the wait, unlock successfully, sign out, and check the next unlock. Offline access must not grant central or Back Office rights.
- [ ] On Windows, verify cold start and repeat double-click, a one-use PDF launch, and DOCX conversion with LibreOffice. Validate security headers on errors and successful responses.
- [ ] On Android, check launch, offline reopen, file handling, OCR and the blue icon on a compatible test build. Keep the existing installation and its data if the signing key differs.
- [ ] Open and render a PDF, run English OCR, verify selectable text, check a storage download and look for unexpected CSP violations. Test cached startup on a slow connection. Confirm the GitHub update and download checks work.

## Central administration • review before deployment

The proposed code is in `supabase/functions/mukorob-admin/index.ts`. Keep the current function in production pending review. Do not run the following mutation checks against real accounts or companies.

- [ ] Compare the deployed revision and its gateway JWT settings. Keep service-role credentials on the server. Confirm the central owner can still sign in. The one-time activation action must reject an initialized directory.
- [ ] Check OPTIONS and POST for `https://btenamibia.github.io`, `http://127.0.0.1:8787`, `http://localhost:4173`, and `https://appassets.androidplatform.net`. Other browser origins, including the literal origin `null`, must be refused without an allow-origin header. Requests without an Origin header still require normal authentication or the one-time bootstrap checks.
- [ ] Verify 401 for missing or invalid credentials, 403 for forbidden callers, 400 for invalid data, 409 for conflicts and a generic 500 for internal failures. Avoid logging tokens, passwords or raw database errors.
- [ ] Verify passwords of 12–72 characters for activation, provisioning and resets. The policy applies to those actions only. Preserve existing login passwords. Check the nine document flags, three workspace flags and UUID-only department list. Reject unknown or nested values.
- [ ] Confirm new companies have `trial_end: null`. Test active and inactive memberships and workspace documents separately. Each must stop deletion. Prefer suspension for actual companies. The function reads history and deletes in separate database calls. Check database constraints or add a transactional guard before permitting concurrent company deletion and membership creation.
- [ ] Simulate a failed audit write. Confirm the mutation returns success with `auditWarning: true`, the caller receives a warning and the error code is logged. Record the missing audit entry manually. Do not repeat a successful mutation.
- [ ] Retain the previous function source and web revision for rollback. Review database policy coverage and actual Auth settings separately. No production deployment or schema migration is part of these checks.

## GitHub protection

GitHub Pages publishes the repository root on `main`. A direct push can therefore change the web app. Protect the default branch with a pull request requirement, block deletion and force pushes, and require GitHub Actions checks `qa`, `windows` and `android`. All three ran on pull request 13. Do not require Pages deployment jobs that run only after a merge. With a single maintainer, use zero mandatory peer approvals until a second reviewer is available. Keep the checks mandatory. See [repository rules](https://github.com/BTENamibia/Mukorob-Pdf-Project/settings/rules). No repository settings were changed.

## Follow-up priorities from the audits

1. Test a separately authorized additive database upgrade on older profiles and confirm all original records survive. Reconcile the backend schema and access policies with version-controlled migrations before disaster recovery work.
2. Strengthen local session validation. Review concurrent company deletion and local conversion handling. Add Unicode document tests and native Android printing. Correct and test the dormant daily quota before introducing any limits.
3. Improve selectable text and layout in OCR, optimisation and Office conversion. Keep signature integrity distinct from verified identity and trusted timestamps. Evaluate document AI against a fixed, privacy-safe set of examples before expanding it.
