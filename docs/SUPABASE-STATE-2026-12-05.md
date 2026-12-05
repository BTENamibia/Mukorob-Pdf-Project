# Mukorob-Core Supabase state — 5 December 2026

## Project
- Project: Mukorob-Core
- Project ref: `bitxwbayqnwyblkwqspy`
- Region: `eu-west-2`
- PostgreSQL: 17.6.1.166
- Status at inspection: `ACTIVE_HEALTHY`

## Live schema confirmed
The deployed application uses these public tables:
- `organizations`
- `profiles`
- `organization_members`
- `audit_events`
- `central_bootstrap`
- `user_assets`
- `feedback_reports`

The live schema matches the current application and `mukorob-admin` Edge Function. The old unversioned `supabase/migrations/001_mukorob_central_auth.sql` is a historical draft and does not describe the deployed production schema. Do not use it as a fresh-project baseline.

## Applied fixes on 5 December 2026
1. Replaced overlapping Super Admin `ALL` RLS policies with command-specific INSERT/UPDATE/DELETE policies on `organizations`, `organization_members`, and `profiles`.
2. Consolidated profile INSERT policy so a staff user can create only their own staff profile and a Super Admin can provision profiles, without overlapping permissive policies.
3. Added `org_admin` to the allowed `profiles.role` values. The deployed admin function provisions company administrators with this role; the former check constraint rejected it.

These migrations are recorded in Supabase and mirrored in `supabase/migrations/`.

## Edge Function
- Function: `mukorob-admin`
- Deployed version: 8
- Status: ACTIVE
- `verify_jwt=false` because the function implements its own Bearer-JWT authorization for administrative actions and a one-time bootstrap path. Do not enable or disable this setting without reviewing that code.
- The v8 source is mirrored at `supabase/functions/mukorob-admin/index.ts`.

## Current data and bootstrap
- Auth users: 0 at inspection
- Profiles: 0
- Memberships: 0
- Organizations: 2 (Hydraform Interlocking Solutions CC and Stratsure Insurance (Pty) Ltd.)
- The `central_bootstrap` row exists with a token hash and `used_at IS NULL`. The plaintext token cannot be recovered from the hash. No replacement code was generated during this repair.
- Both pilot organizations have `trial_end = 20 October 2026`. The current auth and user-provisioning logic still checks this date. Before public per-user subscriptions launch, replace organization-trial enforcement with per-user subscription entitlement checks; do not silently extend the company trials.

## Advisor checks
- Security checks: complete, no findings.
- Performance warnings: the four multiple-permissive-policy warnings were cleared.
- Six unused-index notices remain informational; no indexes were removed.

## Public launch work still required
- Create the owner Super Admin account using the approved one-time bootstrap process.
- Implement public self-registration and subscription checkout.
- Add subscription and payment-event tables, server-verified payment webhooks, idempotency and entitlement checks.
- Exempt the owner's Super Admin profile from billing.
- Confirm payment gateway onboarding, currency settlement and fees.
- Reconcile all historical migration source files. The original ten applied migration SQL files are not currently present in this repository; the three 5 December fixes are now mirrored. Do not run `supabase db push` against a fresh project until a complete baseline has been reconstructed.
