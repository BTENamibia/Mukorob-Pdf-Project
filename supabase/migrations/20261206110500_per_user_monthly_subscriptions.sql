-- Mukorob PDF: one monthly NAD subscription per central Auth user.
-- The Super Admin exemption is enforced by mukorob_has_entitlement(), not by client metadata.

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  plan_code text not null default 'individual_monthly' check (plan_code = 'individual_monthly'),
  amount_minor integer not null default 2999 check (amount_minor = 2999),
  currency text not null default 'NAD' check (currency = 'NAD'),
  billing_interval text not null default 'month' check (billing_interval = 'month'),
  status text not null default 'pending' check (status in ('pending','active','past_due','cancelled','expired')),
  provider text,
  provider_customer_id text,
  provider_subscription_id text,
  checkout_reference text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  cancelled_at timestamptz,
  grace_period_end timestamptz,
  last_payment_at timestamptz,
  next_payment_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscriptions_period_order check (
    current_period_start is null or current_period_end is null or current_period_end > current_period_start
  )
);

create unique index if not exists subscriptions_provider_subscription_unique
  on public.subscriptions(provider, provider_subscription_id)
  where provider is not null and provider_subscription_id is not null;
create index if not exists subscriptions_status_period_end_idx
  on public.subscriptions(status, current_period_end);

create table if not exists public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_event_id text not null,
  event_type text not null,
  user_id uuid references auth.users(id) on delete set null,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  checkout_reference text,
  payload jsonb not null default '{}'::jsonb,
  signature_verified boolean not null default false,
  processed_at timestamptz,
  processing_error text,
  received_at timestamptz not null default now(),
  unique(provider, provider_event_id)
);
create index if not exists payment_events_user_received_idx
  on public.payment_events(user_id, received_at desc);
create index if not exists payment_events_subscription_id_idx
  on public.payment_events(subscription_id);

alter table public.subscriptions enable row level security;
alter table public.payment_events enable row level security;
revoke all on public.subscriptions from anon, authenticated;
revoke all on public.payment_events from anon, authenticated;
grant select on public.subscriptions to authenticated;

drop policy if exists "Users can read own subscription" on public.subscriptions;
create policy "Users can read own subscription"
  on public.subscriptions for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.role = 'superadmin' and p.active = true
    )
  );

drop policy if exists "No client access to payment events" on public.payment_events;
create policy "No client access to payment events"
  on public.payment_events for all to authenticated
  using (false)
  with check (false);

create or replace function public.mukorob_has_entitlement()
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.active = true
      and (
        p.role = 'superadmin'
        or exists (
          select 1 from public.subscriptions s
          where s.user_id = p.id
            and (
              (s.status = 'active' and s.current_period_end > now())
              or (s.status = 'past_due' and s.grace_period_end > now())
            )
        )
      )
  );
$$;
revoke all on function public.mukorob_has_entitlement() from public, anon;
grant execute on function public.mukorob_has_entitlement() to authenticated;

create or replace function public.set_subscription_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists subscriptions_set_updated_at on public.subscriptions;
create trigger subscriptions_set_updated_at
before update on public.subscriptions
for each row execute function public.set_subscription_updated_at();
