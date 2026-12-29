# Mukorob App 0.15.3 | Mobile PDF checks

This release continues the quotation version of 0.15.2 at d6686d9. It preserves Free Testing Mode, company permissions, branding, the existing app IDs and local records. It requires no Supabase deployment or new paid service.

## Sign and check a copy

Use a synthetic PDF with two signature lines. Place a mark on the lower line, zoom, and download a copy. Reopen that copy in another reader. Repeat on a rotated page and a scan with a crop box extending beyond the media box. The mark should remain on the same line. Test a page rotated back to zero as well.

The exporter uses the reader's visible page coordinates. The previous conversions for quarter turns and half turns used incorrect axes. Existing PDFs with misplaced marks cannot be corrected automatically. Start with the original or editable draft. Check any earlier copies before sending them. A handwritten mark is an electronic annotation. This feature does not issue a certificate signature.

## Share a PDF

Open a document, tap the share icon or choose **PDF tools → Share PDF to…**. The app renders the final copy. Select a signed page and tap **Zoom in** to inspect the mark. **Save PDF** saves the same copy. **Share to…** opens the device share sheet. Choose an installed app and confirm the recipient yourself. If the browser cannot share PDF files, use **Save PDF** and attach the saved file. The previous internal Mukorob Share workflow remains available.

Test a cancelled share and a user without download permission. No document should be sent automatically. Android builds use the system chooser with a read-only URI for one temporary file. Temporary files older than a day are removed at the next app startup or share. An older installed APK retains its bundled UI until updated. Preserve existing installations when test signing keys differ.

## Scan a document

Use **Scan document** and place light paper on a contrasting, darker surface with all four corners visible. Auto mode outlines the sheet in blue and captures after about a second of steady framing. Remove that page before placing the next one. Tap the shutter for a full-frame capture. Tap **Auto** to switch to manual mode.

Open **Review**. Check the edges, switch between the cropped image and the full frame, rotate or remove pages, then create the PDF. Enhancement and edge trimming apply to the output. Keep scans on the device until you choose to share or upload them.

## Verification

Use synthetic documents and isolated browser profiles. With Node 24, Python 3 and Chromium available, run the following commands.

```sh
npm ci
npx playwright install chromium
npm test && npm run test:browser
```

The browser tests use synthetic video, simulated system sharing and a real rendered PDF export. Manually verify permission prompts, camera focus, portrait and landscape capture, and receipt of a test attachment on a physical device. The GitHub Pages release updates the web app. Native installers are separate test builds.
