# Mukorob PDF subscription foundation

**Approved commercial rule (6 December 2026):** N$29.99 (2,999 cents) per central user per month, auto-renewing. One subscription belongs to one Supabase Auth user, regardless of how many organisations that user belongs to. The active Super Admin profile is exempt.

## Database foundation deployed

- `public.subscriptions`: one row per Auth user, monthly NAD price fixed to 2,999 minor units, provider identifiers, lifecycle status, current billing period, cancellation and grace-period fields.
- `public.payment_events`: provider event inbox with a unique provider/event ID for idempotency. Client roles cannot read or write it.
- `public.mukorob_has_entitlement()`: server-side SQL entitlement predicate. It grants access to an active Super Admin, an active subscription within its paid period, or a past-due subscription still within an explicitly set grace period.
- RLS is enabled. Users can read only their own subscription; the Super Admin can inspect subscriptions. No client-side subscription writes are granted.
- Subscription update timestamps are maintained by a database trigger.

## Not yet enabled / launch blockers

This is a schema and entitlement foundation, **not a live payment integration**. No gateway has been selected or merchant account credentials supplied. Checkout creation, signed webhook verification, recurring-token handling, payment retries, cancellation UX, and customer receipts remain to be implemented after the merchant/provider confirms the integration contract.

The application still needs its login flow to call `mukorob_has_entitlement()` and block non-entitled accounts, public signup/checkout, and production removal of the local-only login fallback. Do not enable paid public registration or claim paid access is active until those controls and provider webhooks are implemented and tested.

Existing company-level `trial_end` checks also remain in the current app/admin code pending the entitlement-gate release. Do not extend trial dates as a workaround. The Super Admin bypass must remain role-based on the server, never based on user-editable metadata.

## Provider onboarding

Mpay Namibia / Mobipaid remains the first provider to request a technical and commercial confirmation from. Before implementation, obtain written confirmation of Namibian merchant eligibility, NAD settlement, recurring card tokenisation/charging, webhook signature scheme, event types, refunds/cancellations, and fees. iVeri remains the fallback pending the same confirmation.

## Verification

The production Supabase project was checked after deployment: both new tables exist with RLS enabled, the subscription columns/defaults match the approved N$29.99 monthly plan, and the security advisor reported no high/medium security finding. The payment-events no-client-access policy is explicit (deny-all for authenticated clients).
