-- Extends the existing Mukorob workspace. Empty department_id retains company visibility.
-- Execute as one migration. Do not backfill or copy document contents.
set local lock_timeout = '3s';

create table public.mk_workspace_departments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 70 and name = btrim(name) and name !~ '[[:cntrl:]]'),
  created_at timestamptz not null default now(),
  unique (organization_id,id)
);
create unique index mk_department_name on public.mk_workspace_departments(organization_id,lower(name));
alter table public.mk_workspace_departments enable row level security;
revoke all on public.mk_workspace_departments from public, anon, authenticated;
grant select, insert (organization_id,name) on public.mk_workspace_departments to authenticated;

-- The existing superadmin-only membership editor controls the array of folder UUIDs.
create function mk_private.in_department(org uuid, folder uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id=org and m.user_id=(select auth.uid()) and m.active
      and jsonb_typeof(m.permissions->'workspace_departments')='array'
      and (m.permissions->'workspace_departments') ? folder::text
  )
$$;
revoke all on function mk_private.in_department(uuid,uuid) from public, anon;
grant execute on function mk_private.in_department(uuid,uuid) to authenticated;

create policy mk_department_list on public.mk_workspace_departments for select to authenticated
  using ((select private.is_superadmin()) or
    (mk_private.workspace_allowed(organization_id,'workspace_read') and mk_private.in_department(organization_id,id)));
create policy mk_department_create on public.mk_workspace_departments for insert to authenticated
  with check ((select private.is_superadmin()) and exists (
    select 1 from public.organizations o where o.id=organization_id and o.status='active'));

alter table public.mk_workspace_documents add column department_id uuid,
  add constraint mk_department_same_company foreign key (organization_id,department_id)
    references public.mk_workspace_departments(organization_id,id);
create index mk_workspace_folder_time on public.mk_workspace_documents(organization_id,department_id,created_at desc,id);
grant insert (department_id) on public.mk_workspace_documents to authenticated;
-- Keep the existing read, publish and object-owner checks. Storage checks document visibility via RLS.
create policy mk_department_boundary on public.mk_workspace_documents as restrictive for all to authenticated
  using (department_id is null or mk_private.in_department(organization_id,department_id))
  with check (department_id is null or mk_private.in_department(organization_id,department_id));

-- Reviews describe one published snapshot. A new file always needs its own review.
create table public.mk_workspace_reviews (
  document_id uuid not null references public.mk_workspace_documents(id),
  revision integer not null check (revision > 0),
  action text not null check (action in ('requested','approved','returned')),
  note text not null default '' check (char_length(note)<=500),
  actor_id uuid not null default auth.uid(),
  actor_label text not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(document_id,revision)
);
alter table public.mk_workspace_reviews enable row level security;
revoke all on public.mk_workspace_reviews from public, anon, authenticated;
grant select,insert (document_id,revision,action,note) on public.mk_workspace_reviews to authenticated;
create policy mk_review_visible on public.mk_workspace_reviews for select to authenticated
  using (exists (select 1 from public.mk_workspace_documents d where d.id=document_id));
create policy mk_review_actor on public.mk_workspace_reviews for insert to authenticated
  with check (actor_id=(select auth.uid()) and
    exists (select 1 from public.mk_workspace_documents d where d.id=document_id));

create function mk_private.validate_workspace_review()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  doc public.mk_workspace_documents%rowtype;
  previous public.mk_workspace_reviews%rowtype;
begin
  select * into doc from public.mk_workspace_documents where id=new.document_id;
  if not found then raise exception 'Workspace document unavailable'; end if;
  new.actor_id := auth.uid();
  select user_id into new.actor_label from public.profiles where id=new.actor_id and active;
  if not found then raise exception 'Active account required'; end if;
  new.note := btrim(new.note);
  select * into previous from public.mk_workspace_reviews
    where document_id=new.document_id order by revision desc limit 1;
  -- Concurrent decisions for the same revision cannot both commit (composite primary key).
  if new.revision <> coalesce(previous.revision,0)+1 then
    raise exception 'Review changed. Reload the history.';
  end if;
  if new.action='requested' then
    if doc.owner_id <> new.actor_id or not mk_private.workspace_allowed(doc.organization_id,'workspace_publish')
       or coalesce(previous.action,'returned') <> 'returned' then
      raise exception 'Only the publisher may request review of a new or returned document';
    end if;
  else
    if previous.action is distinct from 'requested' or doc.owner_id=new.actor_id
       or not exists (select 1 from public.organization_members m where m.organization_id=doc.organization_id
         and m.user_id=new.actor_id and m.active and m.permissions->'workspace_approve'='true'::jsonb) then
      raise exception 'An independent approver and pending request are required';
    end if;
    if new.action='returned' and new.note !~ '[^[:space:]]' then raise exception 'Give a reason for returning the document'; end if;
  end if;
  return new;
end $$;
revoke all on function mk_private.validate_workspace_review() from public, anon, authenticated;
create trigger mk_validate_review before insert on public.mk_workspace_reviews
  for each row execute function mk_private.validate_workspace_review();
