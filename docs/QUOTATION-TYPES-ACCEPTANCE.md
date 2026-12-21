# Phase 0 — quotation types (development acceptance)
 
Target: the existing Mukorob App Back Office module on v0.15.1. This branch is not a release and must not be merged or deployed without product-owner acceptance.

## Changes
- Standard and unit-price quotation types are independent of Draft/Approved/Issued state and Indicative/Confirmed pricing. Existing quotations default to standard/confirmed.
- Rate-only lines have an explicit unit, category, specification, optional small image and price; the stored VAT, subtotal and total are NULL and individual rate lines have no quantity or amount. A duplicate warning requires explicit acknowledgement. No summed unlike rates.
- Desktop tabular line editor and mobile labelled cards, positive unit rates, actual PDF.js preview of the generated watermarked PDF, grouped PDF output, repeated table headings, editable company branding and a distinct private commercial-review record.
- Private commercial review covers supplier reference/date/validity, units/specifications, rates, authority to disclose and seller authority. Preview/export projections exclude the private review. Approval and issue reject unresolved assertions. The user must verify source documents; the application does not itself verify commercial facts.
- Rate-only records cannot become invoices (RPC guard, not just UI). A linked standard draft requires actual positive quantities and explicit VAT; the selected source line metadata and rate cannot be changed. Finance can invoice only eligible confirmed standard quotations. Linked/facilitator transactions require separately asserted invoicing authority. Existing standard invoice/payment workflow retained.
- Issued records remain immutable; a linked revision uses the root reference plus -R1, -R2, etc. Reuse starts another customer draft, clears approval/customer terms, quantities and private review and resets pricing to indicative.
- Parent company is pinned by existing identity; old customer/sales/audit rows are assigned to that parent without changing amounts, IDs, states or original issued PDF renderer. Other active member companies need explicit Central Super Admin sales grants. Their customer, quotation, payment and reporting queries are scoped to the selected company. Their branding is separate. No automatic entitlement, change to company registration, or broadening of existing support/group-sign access.
- Old cached app clients cannot edit, approve, issue, invoice or export after migration until updated; rate-only rows are not returned to old clients. This avoids their old numeric renderer displaying a fictitious zero total. Schema/API activation and client deployment must be coordinated.

## Migration and rollback
Migration: `supabase/migrations/20261221093939_quotation_types.sql`. It extends private mk_office tables, enables RLS on new private tables, retains the existing security-invoker public RPC wrapper, and replaces the guarded internal function. Original group-sign functions are untouched. No live records or schema were changed by Phase 0 development.

Before any separately approved deployment:
1. Confirm main/branch diff and CI. Take verified user-authorised backup of current database schema, sales/customer/payment/audit records and any stored PDFs. Verify restore locally. Confirm the pinned internal owner/parent ID exists, that the live previous migration matches the tested one, and the project has no untracked schema drift. Do not print private records in logs.
2. Run the migrations in an isolated Postgres/Supabase test instance; test multiple actual authenticated company roles, same-tenant/cross-tenant access, old client update gate, workflow and exported PDF. Run security advisors against the test instance and address findings. Do not purchase a paid preview branch. Verify free mode and billing are not modified.
3. Schedule an owner-approved maintenance window, apply the migration and matching frontend together, then retest while access is controlled. Record actual deployed commit, migration history, QA, installer hashes and rollback plan. Require refreshed web/Windows/Android client; old clients get update-required message.
4. Rollback before commercial writes: restore the verified pre-migration backup and prior client together (never replay a destructive down migration against live records). If new business records have been written, **do not drop fields, restore over them or convert unit rates to quantity 1**. Pause updates/issuance, retain the new schema and rows, export authorised backups, and prepare a forward-compatible fix or rehearsed preservation migration for owner approval. No automatic rollback against production.

## Test commands
- `npm ci`
- `npm test` (includes `tests/quotation-types-test.mjs`: disposable PGlite/Postgres fixture, pre-migration issued record preservation, legacy 3240.00, six grouped unit rates, no amount, no private review in export, unresolved review, direct-invoice denial, revision/reuse, conversion with 10 MT × 100 and 20 m² × 50 = 2000.00, separately authorised invoicing and reporting, PDF text/pagination, tenant denial and revocation).
- `npx playwright install --with-deps chromium`
- `npx playwright test tests/backoffice.spec.mjs` (desktop + Pixel 7 viewport, simulated central accounts, local DB; original standard invoicing/payments/support/group sign and new editor/preview/issue/convert).
- Full integrated workflow and native installer checks still required; do not call synthetic browser emulation a physical Windows or Android test.

## Owner acceptance: existing quotation Q-00004
Do not edit the live quotation until deployment is separately authorised. Once the owner approves deployment and verifies the buyer's requested units and the seller's written rate/authority:
1. In Bradz Back Office > Quotations, open the existing record; if still Draft, Edit draft; if issued, Create revision (original immutable). Do not assume current state or alter it during tests.
2. Choose Unit price quotation and appropriate pricing status. Confirm the draft-only switch; quantities, VAT and payment/order terms are cleared. Fill exact unit for each line; MT and block are not equivalents, m² and slab are not equivalents. Review duplicate warnings and manually correct the intended product, not automatically rename it.
3. Group raw blocks and processed slabs by grade/thickness; use the separately verified authorised price and currency. Apply the Bradz marble terms button only when FOB Walvis Bay and the agency disclosure are actually appropriate. Edit delivery terms, customer-facing commercial terms, tax note and signatory. Set the true validity. Do not infer zero-rated VAT.
4. Record private supplier reference/date/validity and attest only to verified units, rates, disclosure and seller authority. Remove explicitly any unconfirmed line or keep the draft. Inspect **Preview PDF**, which is watermarked and excludes the review. Save and reopen; authorised reviewer approves then issues only when all rates are resolved.
5. Download issued PDF. Use existing authorised document-sharing facilities with the PDF alone; no public quote-sharing endpoint is introduced. Test actual Cloud/Share delivery and confidentiality with non-production accounts before accepting live workflow.
6. If quantities are later confirmed, use Create quantity quotation, select lines, enter positive quantities and explicit tax; source remains unchanged. Invoicing requires an independently authorised standard commercial transaction; facilitator status does not confer authority.

## Known limits and acceptance gates
- Browser/PDF tests use fictional data; no live cross-company write or native device or Cloud delivery test is performed. Private metadata is not printed or returned by preview/export; customer-facing free text must still be inspected to avoid accidental confidential content. 
- Current PDF font is Helvetica/WinAnsi; m², m³, Incoterms® and em dash are supported, other scripts require a separately reviewed Unicode font. Optional logos/thumbnails are capped to keep existing request-size limit (60 KB/12 KB per image; cumulative payload capped).
- Direct commercial scope grants for other tenants are explicit by the pinned Central Super Admin. Existing parent admin audit stays private; authorised other-company approve scopes can inspect their own audit. No paid infrastructure introduced.
- Existing report contains issued invoices and recorded receipts, not quotes; no forecast is fabricated. Other quote-sharing/export pathways do not exist in this Back Office source and have not been deployed or end-to-end verified.
