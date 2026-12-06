-- Mukorob PDF Free: two distinct document views per Namibia calendar day.
-- A repeated opening of the same document on the same day does not consume another slot.
-- Plus and active Super Admin accounts have unlimited views.
-- This is the server-side quota ledger and atomic RPC foundation; UI gating is a separate release.

create table if not exists public.free_document_views (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  view_date date not null,
  document_fingerprint text not null check (length(document_fingerprint) between 16 and 128),
  first_viewed_at timestamptz not null default now(),
  unique(user_id, view_date, document_fingerprint)
);
create index if not exists free_document_views_user_date_idx
  on public.free_document_views(user_id, view_date desc);

alter table public.free_document_views enable row level security;
revoke all on public.free_document_views from anon, authenticated;
drop policy if exists "No client access to free document view ledger" on public.free_document_views;
create policy "No client access to free document view ledger"
  on public.free_document_views for all to authenticated
  using (false) with check (false);

create or replace function public.mukorob_consume_document_view(p_document_fingerprint text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_today date := (now() at time zone 'Africa/Windhoek')::date;
  v_role text;
  v_active boolean;
  v_paid boolean;
  v_inserted integer := 0;
  v_used integer := 0;
  v_limit integer := 2;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_document_fingerprint is null or length(p_document_fingerprint) < 16 or length(p_document_fingerprint) > 128 then
    raise exception 'Invalid document fingerprint' using errcode = '22023';
  end if;

  select role, active into v_role, v_active
  from public.profiles where id = v_user;

  if coalesce(v_active,false) is false then
    return jsonb_build_object('allowed',false,'reason','account_inactive','limit',v_limit,'used',0,'remaining',0,'reset_timezone','Africa/Windhoek');
  end if;

  if v_role = 'superadmin' then
    return jsonb_build_object('allowed',true,'tier','superadmin','unlimited',true,'remaining',null);
  end if;

  select exists (
    select 1 from public.subscriptions s
    where s.user_id = v_user and (
      (s.status = 'active' and s.current_period_end > now())
      or (s.status = 'past_due' and s.grace_period_end > now())
    )
  ) into v_paid;

  if v_paid then
    return jsonb_build_object('allowed',true,'tier','plus','unlimited',true,'remaining',null);
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user::text || ':' || v_today::text, 0));

  insert into public.free_document_views(user_id,view_date,document_fingerprint)
  values(v_user,v_today,p_document_fingerprint)
  on conflict(user_id,view_date,document_fingerprint) do nothing;
  get diagnostics v_inserted = row_count;

  select count(*)::integer into v_used
  from public.free_document_views
  where user_id = v_user and view_date = v_today;

  return jsonb_build_object(
    'allowed', (v_used <= v_limit),
    'tier','free',
    'limit',v_limit,
    'used',least(v_used,v_limit),
    'remaining',greatest(v_limit-v_used,0),
    'new_document',v_inserted = 1,
    'reset_timezone','Africa/Windhoek',
    'reset_at',(v_today + 1)::text || ' 00:00 Africa/Windhoek'
  );
end;
$$;

revoke all on function public.mukorob_consume_document_view(text) from public, anon;
grant execute on function public.mukorob_consume_document_view(text) to authenticated;
