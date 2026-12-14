# Mukorob PDF pilot checklist

Baseline [7303cf3](https://github.com/BTENamibia/Mukorob-Pdf-Project/commit/7303cf36ad4c7f9b8c7601333b2af5fb5a7a1d77). Keep Free Testing Mode and existing free infrastructure. Preserve local browser storage, accounts, drafts, signatures and PDFs. Use synthetic files and dedicated test identities for QA.

## Release checks

Run npm ci, npm test and npm run test:browser with Chromium installed. The continuation spec uses simulated clients. Confirm the deployed revision and service worker cache on a fresh browser and an upgraded browser. Check mobile download, offline reopen and installer results separately. Record the revision and actual results before approving a pilot.

1. On the original device verify a recoverable encrypted backup. A central registration leaves local files on that browser. Never clear that browser to test migration.
2. With a central Super Admin, open Migrate local users. Verify existing IDs separately. Review one eligible test user's workplace, role and minimum permissions before registration. Verify independent sign-in and local data retention. If a request times out, recheck the central list before retrying.
3. Send a synthetic PDF to the verified recipient. Confirm inbox, unread count, read state after reopening, and revocation of future downloads. Verify a third account cannot retrieve the file or read receipt. Revocation cannot recall downloaded copies.
4. Check same-company access and cross-company denial with test memberships. Verify storage and database enforcement independently of UI controls. Confirm removing workspace access prevents opening a previously listed file.
5. Test odd, even and custom extraction on a rotated annotated PDF. Compare the exported copy to the preview and confirm the source stays intact.

## Remaining work to verify

Track department folders, enterprise permissions, audit history, approvals, support centre, UI 2.0, advanced editing, download and registration centre, and integrated deployment QA separately. Account counts alone cannot establish migration completion. Record missing requirements from the original project when available.
