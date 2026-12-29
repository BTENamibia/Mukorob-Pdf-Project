# Mukorob App v0.15.3 · Free Testing Mode

- Correct PDF export coordinates on rotated pages and scanned pages with oversized crop boxes. Preserve unchanged PDF bytes when no edits are needed.
- Preview the exported PDF and send a file via the device share sheet. Save a local copy where sharing is unavailable.
- Give the camera the full available width. Find document edges, wait for a steady page and correct perspective locally. Allow manual capture and recovery of the original frame.

# Mukorob App v0.15.2 · Free Testing Mode (release candidate)

- Enhanced Back Office quotation types, rate-only pricing, review and approved issue, quantity conversion, revisions and safe tenant isolation.
- Mitigated stale private Cloud PDF cache entries: new files have zero cache age; every download uses a fresh authenticated URL; Share rechecks current recipient access. Previously downloaded copies cannot be recalled.
- Free Testing Mode remains unchanged. Requires matching additive database migration and completed release gates.

## Mukorob App v0.15.1 · Free Testing Mode

[Open Mukorob App](https://btenamibia.github.io/Mukorob-Pdf-Project/) · [Mobile setup](ANDROID-SETUP.md)

**Mukorob PDF is now Mukorob App.** The name covers PDF and Office tools, Mukorob Share, Mukorob AI and Back Office. The blue M and Bradz business stationery stay the same.

- Reopen the web app online after saving work. Check the version in Download Centre. A pinned shortcut may keep its old label until you rename it or accept the browser update.
- On Windows, install the updated test build over the existing installation. The launcher, PDF association and update shortcut use the new name. The installation path stays the same.
- Android keeps the existing package ID. Its test builds require compatible signing keys for an upgrade. Keep existing app data and backups.
- Existing accounts, documents, settings, backups and custom organisation names use the same storage. Internal identifiers and release download keys retain their established names so earlier builds can find updates.

## Mukorob PDF v0.15.0 · Free Testing Mode

[Conversion, signing, mobile updates and testing guide](docs/RELEASE-0.15.0.md)

- Export Bradz-branded quotations, invoices, receipts and reports.
- Edit modern Office copies, convert legacy files locally on Windows with LibreOffice, and export visual Word and PowerPoint copies.
- Rewrite supported PDF text, encrypt copies, sign with digital IDs, inspect accessibility and make reading or archival copies.
- Review page citations in Mukorob AI and choose which text to share with ChatGPT.
- Refresh mobile launcher icons and check for updates while protecting work in progress.

## Mukorob PDF v0.14.0 · Free Testing Mode

[Setup and testing guide](docs/RELEASE-0.14.0.md)

- Sign in online on a trusted device to enable seven-day offline PDF unlock.
- Central Back Office for internal staff, tickets, quotations, invoices, receipts and reports.
- Share multiple PDFs, save a local draft or request typed acknowledgements in Group Sign.
- Import and export Office text, edit new PDF copies and analyse text privately with Mukorob AI.

## Mukorob PDF v0.13.0 · Free Testing Mode

- **Open PDFs from Windows.** Save your work, install the updated test build over the existing version, and restart Windows once to close the old local reader. In Settings → Apps → Default apps, choose Mukorob PDF for .pdf files. Double-click a PDF and sign in if prompted. The Windows launcher now waits for the reader and delivers the selected document once. The installed web app also keeps incoming files through sign-in.
- **Manage your organisation.** Sign in online as Central Super Admin. Open **Registered users** to edit staff and company administrator accounts, reset passwords, manage company membership and set PDF and workspace permissions. Open **Companies** to register, edit, suspend or reactivate a company. New companies have no automatic expiry during free testing. Existing dates are retained. Have users sign in again to load changes.
- **Local accounts.** A local administrator sees only this device’s users. Use **Account settings → Reconnect central account** for the central directory. Keep your existing browser data and local backups.
- **Mukorob Share** shows an unread count and filters for Inbox, Unread and Sent. **About & contact** lists Bradz Trading Enterprises CC’s registered details and contact links.

## Mukorob PDF v0.12.1 · Free Testing Mode

The dashboard shows your name, user ID and role after sign-in. Super Admins can select **Registered users** to search by name, ID or company. **Admin settings → Users & permissions** also includes management controls. The account settings gear remains available for personal settings.

- **Central Super Admin** shows centrally registered profiles, including disabled accounts. Refresh retries a failed lookup. A membership lookup failure leaves account details visible.
- **Local Super Admin** shows accounts stored on this device. Signing in centrally does not migrate local accounts or transfer local PDFs.
- The web app and Android test build now use the blue M launcher artwork. Open the web app online and relaunch it after updating. An existing home screen shortcut can retain the previous icon. Keep your installation and browser data intact. For a native update, check signing compatibility before installing.

## Mukorob PDF v0.12.0

[Release and testing guide](docs/RELEASE-v0.12.0.md) · [Migration checklist](docs/continuation.md)

This release adds the responsive workspace, department access, approval history, Support and Download Centres, verified backup import, searchable English OCR copies, redaction and optimisation. Native installers are controlled test builds.

## Previous releases

## 0.10.0 — responsive zoom and PDF copy tools

- Instant CSS zoom previews, anchor preservation, cancellation/coalescing and a two-render limit.
- Adaptive bitmap budgets, cached text, nearby-page rendering and mixed page dimensions.
- Percentage input, pointer-centred Ctrl/Cmd-wheel zoom, mobile pinch and hand panning.
- Combine PDF copies in a visible file order; extract edited pages with validated ranges.
- Original files, accounts, Recent PDFs, drafts and settings retained.
- Developed by Bradz Trading Enterprises CC.

## v0.9.2 — loading and recovery

- Keep repair navigation separate from the offline app shell.
- Show a retry page when the offline shell is missing.
- Serve successful downloads even if cache writes fail.
- Ship licensed PDF libraries locally for reliable startup and offline use.
- Preserve local accounts, documents, drafts, sessions and settings.

## v0.9.1 — installed app update recovery

- Fetch the opening page from the network with an offline fallback instead of retaining the previous release.
- Bound and parallelise local worker installation; third-party CDN requests no longer block activation.
- Verify the installed worker version before reloading, save drafts first, and show retryable errors.
- Retain IndexedDB/localStorage and unrelated caches; preserve cached PDF libraries.

## 0.9.0 — 2026-10-09

- Adopt the supplied official blue Mukorob logo throughout web/mobile branding and themes.
- Add valid PNG launcher, favicon, Apple and maskable icons; migrate built-in branding references without replacing custom uploads.
- Add PDF images, AcroForm filling/flattening, watermarks and page numbering.
- Unify rotation-aware Save As, annotation export and native printing.
- Fix draft recovery ordering, restore stored bytes and checkpoint before close/backgrounding.
- Resolve local writes only after database transaction commit; close the open document on central logout.
- Add real PDF-engine tests and desktop/mobile browser workflow regressions.
- Retain developer credit: Bradz Trading Enterprises CC.

# Mukorob PDF v0.7

## Bradz Internal Edition

### v0.7.1
- Added a backward-compatible IndexedDB schema upgrade without deleting existing local stores.
- Added encrypted Super Admin local backup and browser-migration support using PBKDF2-SHA256 and AES-256-GCM.
- Backup deliberately excludes the active browser session token.
- Added migration coverage for users, settings, legacy/scoped recent data, annotations, drafts, audit records, and supported local document/share stores.
- Added a Super Admin-only Backup & Migration control in the application interface.
- Added explicit restore confirmation and post-restore reload.
- Fixed runtime use of the scoped recent/annotation stores in the browser database layer.
- Added persistent on-screen Rotate Left/Rotate Right controls that remain available while a document is open.
- Fixed signature and company-stamp placement so they can be dragged and resized without being redrawn during the gesture.
- Added explicit delete controls and Delete/Backspace removal for signatures and company stamps.
- Fixed duplicate signature rendering caused by overlapping legacy and interactive annotation layers.
- Made signature/stamp overlays follow page rotation while preserving document coordinates for PDF export.
- Added mouse/touch document panning inside the viewer.
- Added mobile pinch-to-zoom support.
- Added four independent branding spaces: header logo, dashboard logo, login background logo, and login icon logo.
- Hardened the PWA cache/update path so Chrome and mobile installations can detect the latest application assets instead of remaining on an old service-worker cache.
- Version marker remains `0.7.1`.

### v0.7.0
- Reorganised the application entry point into a modular ES-module feature layer while preserving the stable v0.6 core.
- Replaced iframe-based printing with an in-app browser-native print surface using `window.print()`.
- Added interactive, draggable and resizable e-signature and company-stamp annotations.
- Signature/stamp positions and sizes persist locally and are included in edited PDF export.
- Added visual Page Organiser with drag-and-drop reordering and page deletion.
- Added local draft autosave and recovery.
- Added browser-test hooks and an automated Playwright test suite scaffold.
- Added print, annotation, page-organisation and autosave audit events.
