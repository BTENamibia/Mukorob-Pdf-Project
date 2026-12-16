# Mukorob PDF 0.15.0

Free Testing Mode continues. No new cloud service, database migration or subscription is needed. Keep your original documents and backups. Try the tools with non-confidential copies before using business records.

## Where to start

- **Document tools** lets you create a PDF from images or combine PDFs. Extract pages, Watermarks & page numbers, Fill PDF form, Recognise text (OCR), Redact a copy and Optimise a PDF now ask for a PDF if you have not opened one. Permissions still apply. OCR needs its language resources.
- **Back Office** produces quotations, invoices, receipts and financial report PDFs with the Bradz Trading Enterprises CC letterhead logo and colour scheme. Existing PDFs are unchanged. Re-export from the original record to use the new design. The blue Mukorob logo remains on the app.
- **Office documents → Convert** creates editable text copies. To preserve complex formatting and media, choose **Keep layout**.

## Working with Office files

1. Select a DOCX, XLSX or PPTX file under **Keep layout**. Find and replace text within individual text runs. A phrase split across styles may need shorter searches. A change in length can affect wrapping.
2. For a spreadsheet, select the worksheet part, check its formulas, then specify an existing cell and a formula. Arithmetic, local cell references, SUM, ROUND, AVERAGE, COUNT, MIN and MAX are supported. Excel recalculates when it opens the result. Check dependent cells. Macro-enabled documents, signed packages and edits to shared or array formulas are unsupported.
3. Save an Office copy and check its charts, pictures, fonts and page breaks. Untouched package parts are kept. The app does not recreate an Office layout engine.
4. With a PDF open, **Visual Word** and **Visual PowerPoint** place page images in the exported document. Choose **JPEG archive** for separate images or **Text as CSV** for delimited text. Check table boundaries manually.

### Windows conversion

Install the latest stable 64-bit [LibreOffice](https://www.libreoffice.org/download/download-libreoffice/) in the standard Program Files location and restart the updated Windows reader. Under **Keep layout → Office and legacy conversion**, select a trusted file up to 32 MB and confirm local conversion. The reader at 127.0.0.1 port 8787 calls LibreOffice on your PC with a temporary profile. Do not use untrusted files or rely on this as isolation from hostile documents.

DOC, XLS, PPT, DOCX, XLSX, PPTX, ODT, ODS, ODP and RTF can be converted to their modern Office equivalents, PDF or PDF/A-2b. Fonts and application-specific features may differ. Large workbooks may time out. This desktop integration is unavailable on the hosted web and mobile apps.

## PDF copies and digital IDs

Save pending edits and reopen the saved copy before using **Document tools → Rewrite, encrypt or sign**.

- **Rewrite** changes matching PDF text instructions on one page in supported simple Latin fonts. It does not reflow paragraphs, edit scans or securely remove confidential data. Use **Redact a copy** for sensitive material and inspect the output.
- **Encrypt** saves an AES-256 password-protected copy. Protect backups separately. Lost passwords cannot be recovered. Keep signed originals unchanged.
- **Sign** uses your own .p12 or .pfx digital ID locally. Keep the file and password private. Check the exact document before authorising a signature. Check signature integrity distinguishes complete coverage from an earlier revision. Verify signer identity, certificate chain, revocation and timestamps separately with a trusted verifier.
- **Group Sign** records typed acknowledgements. A reviewer can sign a separate local PDF with a certificate and return it through Share. For multiple certificates on one file, pass the latest signed copy to each signer in turn. Independently signed copies are not merged.

## Accessibility and archiving

Open **Document tools → Accessibility and PDF/A** to inspect the document, save a reflowed HTML or tagged PDF reading copy, or export a visual PDF/A-2b copy. OCR scans first for reading copies. Check headings, reading order, image alternatives, tables and language manually. Use HTML for text outside the reading PDF's Latin character set. These checks do not certify PDF/UA.

Visual archives are image-only. Search, links, form interactions, structure and cryptographic signatures do not carry over. Retain the source and check each required archive with a PDF/A validator such as [veraPDF](https://verapdf.org/).

## Mukorob AI

Choose **Mukorob AI → Workspace**, select pages and a task, then **Prepare brief**. Check each cited passage in the PDF. You can export evidence to Excel. Where a supported browser model is already available, you can generate a local draft and save it in Word. Otherwise, review and remove confidential information before copying the brief and opening ChatGPT separately. No API credential is required. Pasting content into ChatGPT shares it with that service. Verify generated content against the original.

## Updates on phones

- Web and installed web apps check at launch, on reconnect, on returning to the app and periodically. The app can reload when idle after a published version is available. Save your work and close open documents and forms if prompted. Older versions may need an initial online refresh.
- Launcher and Apple touch icons use versioned URLs. A phone may retain the original shortcut image. Open the updated site in the browser and add a fresh Home Screen shortcut if needed. Keep the existing app and its data until you have verified access and backups.
- The Android test APK can check for a newer build and open the Download Centre. Android requires approval and matching signing keys. CI debug builds may have different keys. If Android refuses the update, keep the installed app and use the web version for testing. Never clear storage or uninstall to force an upgrade. Production in-place updates need a stable private release key and distribution channel.
- Windows and Android test packages are GitHub Actions downloads. Sign in to GitHub to download them. The Windows installer has no publisher code signature. Verify the source before use.

## Build and verification

Run `npm ci`, `npm test` and `npm run test:browser` with the matching Playwright Chromium installed. The Windows build also tests the PDF launcher and conversion input guard. To rebuild the bundled PDF security module run `npm ci --prefix tools/pdf` followed by `npm run build --prefix tools/pdf`. See vendor/security-licenses.txt. Keep all private signing credentials and customer files outside the repository.
