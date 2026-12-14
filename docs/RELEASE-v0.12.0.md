# Mukorob PDF 0.12.0 · Free Testing Mode

[Web app](https://btenamibia.github.io/Mukorob-Pdf-Project/) · [QA](https://github.com/BTENamibia/Mukorob-Pdf-Project/actions/workflows/qa.yml) · [Installer builds](https://github.com/BTENamibia/Mukorob-Pdf-Project/actions/workflows/native-build.yml)

## Pilot

- Keep the original installation and browser profile. As Super Admin, open Backup & Migration, choose a long backup password, create an encrypted backup and verify the downloaded file. Keep the password separately. Verification checks decryption and record structure. Test a restore in a separate, authorised browser profile before relying on a backup. Restoring replaces matching records. It never recreates a central password.
- Use the [pilot checklist](continuation.md) with synthetic accounts and a disposable PDF first. Super Admin can grant workspace permissions per company. No user gains department access on upgrade. Review history records published snapshots, staff IDs and decisions. It is not a cryptographic signature.
- On a staff device, use Download Centre for web installation and successful main-branch test builds. Test packages require GitHub sign-in and expire. Windows is unsigned and Android is debug signed. Never uninstall a prior build to get past a signing mismatch while data is stored on it. An owner-controlled release signing key and physical device tests are required before production distribution.
- Test Windows Open With and saving, Android camera, multiple file selection, save picker and system file associations. Check cancellation and verify the resulting PDF on another device. Browser emulation does not exercise the OS picker or physical camera.

## Document tools

Choose PDF tools → Document tools with a document open. Operations create separate PDF copies. The OCR, redaction and optimisation tools render every page. Image copies lose original links, interactive forms, bookmarks, accessibility tags and digital signatures. Page size, image clarity and file size can change. Preserve the original securely.

- English OCR downloads about 7 MB on first use from jsDelivr. Tesseract.js 6.0.1, its LSTM core 6.0.0 and English data 1.0.0 are checked against pinned SHA-256 digests before use. The browser caches them when available. PDF pages are processed locally. The text layer targets printable English ASCII. Inspect recognition errors before relying on search results.
- Redaction permanently replaces pixels in marked regions of the new copy and excludes original text and metadata. It cannot detect other occurrences. Inspect every page before sending. Keep the source and any earlier shared copies private.
- Optimisation compresses rendered pages with JPEG. It can increase the size of a document that already contains compact text.
- For normal text PDFs use extraction or Bates numbering to retain the original text where supported. Fill forms before flattening.

## Deployment notes

The department and review migration has version 20261214221713. It extends the existing private workspace and storage policies. Do not apply that migration twice or replay older migrations into production. Keep Free Testing Mode and payment integrations unchanged. For a web rollback, revert the client release with an updated service worker cache identifier. Keep the restrictions and review data in place.
