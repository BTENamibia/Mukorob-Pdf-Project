# Mukorob PDF pilot checklist

Baseline [7303cf3](https://github.com/BTENamibia/Mukorob-Pdf-Project/commit/7303cf36ad4c7f9b8c7601333b2af5fb5a7a1d77). Keep Free Testing Mode and existing free infrastructure. Preserve local browser storage, accounts, drafts, signatures and PDFs. Use synthetic files and dedicated test identities for QA.

## Independent review for each version

Keep a tested revision on a review branch. Give the owner one versioned ZIP to share with independent reviewers. Include tracked source and licenses, the changes since the previous release, commit IDs, test results, limitations, a review prompt and a checksum list. Use a separate export with placeholder project details, keys, invitation codes and pilot names. Exclude credentials, databases, personal records, real documents, signing material, installer binaries and debug logs. Verify the exported copy and record every substitution. Keep the original branch unchanged by export.

Check the actual APK's language assets, launcher artwork and signing certificate against the previous test release. A different signing key prevents an in-place update. Keep the existing installation and its data. Verify submitted findings on synthetic data, record which issues are reproducible and add regression tests for accepted fixes.

## Release checks

Run npm ci, npm test and npm run test:browser with Chromium installed. The continuation spec uses simulated clients. Confirm the deployed revision and service worker cache on a fresh browser and an upgraded browser. Check mobile download, offline reopen and installer results separately. Record the revision and actual results before approving a pilot.

1. On the original device verify a recoverable encrypted backup. A central registration leaves local files on that browser. Never clear that browser to test migration.
2. With a central Super Admin, open Migrate local users. Verify existing IDs separately. Review one eligible test user's workplace, role and minimum permissions before registration. Verify independent sign-in and local data retention. If a request times out, recheck the central list before retrying.
3. Send a synthetic PDF to the verified recipient. Confirm inbox, unread count, read state after reopening, and revocation of future downloads. Verify a third account cannot retrieve the file or read receipt. Revocation cannot recall downloaded copies.
4. Check same-company access and cross-company denial with test memberships. Verify storage and database enforcement independently of UI controls. Confirm removing workspace access prevents opening a previously listed file.
5. Test odd, even and custom extraction on a rotated annotated PDF. Compare the exported copy to the preview and confirm the source stays intact.

## Remaining work to verify

Track department folders, enterprise permissions, audit history, approvals, support centre, UI 2.0, advanced editing, download and registration centre, and integrated deployment QA separately. Account counts alone cannot establish migration completion. Record missing requirements from the original project when available.

## Department and approval rollout

The workspace review migration is additive. Run npm ci and npm test first. The policy suite uses a disposable PostgreSQL engine with simulated identity, membership and storage contracts. The app uses the original company workspace when the department column is absent. No permission or folder is assigned automatically.

Migration 20261214221713 is applied on Mukorob Core. For a separate compatible Supabase environment apply supabase/migrations/20261214221713_workspace_review.sql as a single transaction. Confirm the existing workspace read, publish and storage policies match the foundation and that the two new tables have RLS enabled. Do not run a second copy if already applied. The REST schema cache must include the review relationship before enabling the feature. Keep the old application available during verification.

1. In Admin → Users & permissions, use Workspace permissions for an active member. Create a folder, select it, enable read access and save. Give publish and review rights to separate test users. Check a third reader outside the folder and a user from another company.
2. Upload a fresh, synthetic snapshot to personal Cloud. Publish to company → Department. Confirm no existing company-wide publication, personal share, or saved download of this file. Folder restrictions apply to that publication only. An independent Share grant or existing company publication still allows access to the same source PDF.
3. Check folder listings, the document endpoint, storage download and review history for each identity. Remove a folder grant and verify access stops on the next request. Repeat with an inactive profile and company. The owner retains the original personal copy.
4. Use Review & history to request approval. The publisher cannot approve their own publication. A reviewer can approve or return with a reason. The publisher can request review again after a return. A changed PDF requires publishing a new snapshot. Decisions record the central staff ID, timestamp and note for authorised readers. This is an audit of review actions, not a digital signature or a gate on reading the PDF.
5. For a client rollback, restore the previous app build. Preserve the database restrictions and review rows. Older clients can only publish company-wide, so suspend departmental publishing during rollback.

## Support and document tools

- Support Centre is available from PDF tools and the sign-in screen. Use Install for browser installation instructions. Native packages are separate testing artifacts.
- Staff can download a request containing their name, preferred ID and company. A Central Super Admin can import the request into an empty form after verifying identity. Company, password and permissions require manual entry. No email, ticket or access grant is generated.
- Download diagnostics exports only version, app name, online flag, offline worker status and installation state. Treat staff requests as private.
- In Watermarks & page numbers, expand Bates numbering & placement. Verify the prefix, minimum width and starting number on the selected pages. Use a new output filename and inspect the copy before distribution.
