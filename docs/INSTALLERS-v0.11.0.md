# Mukorob PDF v0.11.0 native integration — testing instructions

## Windows
The Windows test installer is built by GitHub Actions (`native-build.yml`) using Inno Setup.
An unsigned setup.exe may display a Windows SmartScreen warning. Do not distribute as production-signed software.
The installer registers **MukorobPDF** as an available PDF Open With application, a PDF document icon, and shortcuts; it does **not** hijack the Windows default PDF program. To show Mukorob's icon for all .pdf files, choose Mukorob PDF as the default app for .pdf in Windows Settings.
Installed PDF file launching uses `open-pdf.ps1` and a loopback-only local server, then opens the document in a standalone Microsoft Edge window. The selected PDF remains on the local machine.

## Android
The Android testing APK is a native WebView wrapper that bundles the Mukorob web application offline. It registers Android ACTION_VIEW for `application/pdf` `content://`/file URIs, then securely streams the selected PDF through a private HTTPS app-asset route to the existing JavaScript reader. The user can select Mukorob from Android's PDF chooser and optionally select Always. Android cannot be made the default remotely.
The GitHub Actions artifact is a **debug-signed APK**, suitable only for controlled installation testing. Production distribution requires an owner-controlled release keystore and signed release build. Auth credentials are not shared between browser and native app, but Supabase central user identity can be shared when an account is securely provisioned.

## Super Admin
DO NOT create a second Super Admin or bypass backend authorization. Provision the existing owner account through the one-time central Supabase bootstrap endpoint with a secure activation token. The owner enters the token on their device; do not put it in GitHub, chat or scripts. Until that operation succeeds, the central Supabase identity is not active. Local fallback does not equal cross-device authentication.

## Acceptance tests
1. Windows Open With menu displays Mukorob; selecting it opens a selected file.
2. Windows default selection (user action) applies Mukorob icon to PDF documents.
3. Android launcher displays the approved logo and PDF files appear in Open With.
4. Same central Super Admin User ID/password authenticates on Windows and Android after owner-authorized central activation.
5. Rotate left/right repeatedly, save PDF, reopen and verify.
6. Draw and upload signature and stamp, drag/resize/delete, undo, export PDF and inspect saved output.
7. Compare text sharpness at 100%, 125%, 144%, 173%, 200% on mobile and Windows.
8. All tools remain unrestricted under Free Testing Mode; payment gateway remains disconnected.

## Current release gate (December 10, 2026)
GitHub Actions can produce Windows and Android **test** artifacts. These are not production-certified. The UI and export tests must pass at the latest commit, and a physical Windows PC and Android phone must verify operating-system file associations, install behavior, rendering quality and camera/file-picker permissions before distribution. Central Supabase Super Admin activation is still pending: the existing owner must enter the privately held one-time bootstrap code on the original installation. No second Super Admin or bypass should be created. The public GitHub Pages deployment remains on v0.10.2 until the PR is reviewed and merged.
