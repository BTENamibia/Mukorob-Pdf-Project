# Mukorob PDF 0.14.0 testing guide

## First sign-in and offline use

1. Save work, confirm your local backup and keep the original browser profile. Install the matching Windows build over your existing install or open the web app online. These installations use separate storage.
2. Sign out. On a private device, select **Enable offline access for 7 days** and sign in online with your usual central user ID and password. Let the app finish loading. A successful password sign-in renews an existing enrolment.
3. Sign out, disconnect, restart the same installation and sign in again. Check the **Offline** label. Open a local PDF, then try the Office and AI tools. A first-time account needs an online connection.
4. In Account settings, choose **Remove offline access on this device** to forget the unlock. Existing documents remain. Save work and sign out to close the session.

A password-derived AES-GCM key protects a limited permission snapshot. This does not encrypt every local file. Use a secured OS account. A disconnected device cannot receive immediate password, role or account changes. Offline access ends after seven days or earlier if removed. Reconnect and sign in for central management, Cloud, Share, tickets and Group Sign. English OCR may require its language files to be downloaded.

## Back Office

The active central owner opens **Back Office** from the dashboard. Under **Team**, grant only the duties required by each verified internal account. Bradz grants require active parent-company membership. Appointing someone to Mukorob is an explicit owner decision. Individuals get no access from their company administrator role alone. The owner can revoke privileges. Server checks apply on every request. The **Audit** view records management actions.

- **Customers → New customer → New quotation** supports up to 120 lines, NAD or USD, optional VAT, expiry dates and terms. Save a draft, review, approve, issue and download the PDF. Reuse copies the lines and terms into a new draft. Review all terms before reusing them. Company-specific commercial terms and attachments are not bundled with the public app.
- Finance can turn an issued quote into one invoice, enter a payment already received, reprint a receipt and view amounts invoiced, received, outstanding and overdue per currency. Test transactions persist. Payment recording does not move money. Subscriptions remain in Free Testing Mode.
- Customers use **My tickets** to open requests and reply. The owner assigns tickets. Support agents see their assignments. Back Office is online only.
- **Share → New message** accepts up to five original PDFs totalling 25 MB. Each attachment creates a separate Share entry per recipient. A text draft stays on that device. Uploaded copies remain in personal Cloud.
- **Group Sign** uses an existing Cloud snapshot. Specify verified user IDs or save a private recipient group. Each person reviews the original and confirms a typed signature, initials or both before the one-to-seven-day deadline. The owner downloads the completed copy with an appended acknowledgement record. Keep the original available. This is an electronic acknowledgement workflow. It does not apply a cryptographic digital signature or verify legal authority.

## Documents and local analysis

**Office documents** imports text from DOCX, XLSX, PPTX, ODT, ODS, ODP and common text files. It creates editable DOCX, XLSX, PPTX and plain text or a simple text PDF. Open a PDF and use **Office documents → Extract open PDF text** for conversion. Use a tab between cells, and a line containing three hyphens for a page or slide break. Check the output for reading order, missing images, missing formulas, dates and complex formatting. The PDF writer supports Latin text. Use the original Office software to preserve exact layout.

**PDF copies** provides crop, insert, replace, bookmarks, labels, attachments, title and author, new form fields, HTTPS links and PNG export. Cropping hides content. Use redaction for sensitive data. Editing a signed PDF may invalidate its signatures. Keep original files.

**Mukorob AI** ranks passages with BM25, extracts key sentences with weighted word vectors and suggests document types with a small classifier fitted to synthetic examples. It highlights possible dates, amounts and English clauses and compares text by line. Check the cited pages. Scans require OCR first. Text analysis excludes visual elements. No model service, training on customer documents or external AI account is used.

## Deployment and limits

The internal office migration depends on an existing verified single owner, parent company, active central profiles, subscriptions schema, private Cloud snapshots and Share policies. Run the disposable PostgreSQL tests and browser suites before deployment. Use only synthetic accounts in tests. Never migrate or grant real staff accounts for QA.

Outstanding work includes exact-layout Office editing, legacy binary Office formats, embedded PDF text rewriting, cryptographic signatures and certificate validation, PDF/A conformance, tagged accessibility remediation, additional OCR language packs, threaded message replies and payment-provider integrations. Keep checkout and recurring charges off in testing.
