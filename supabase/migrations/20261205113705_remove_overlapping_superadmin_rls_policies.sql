-- Applied to Mukorob-Core on 2026-12-05.
-- Replace overlapping ALL policies with command-specific Super Admin policies.
drop policy if exists "superadmins manage memberships" on public.organization_members;
create policy "superadmins insert memberships" on public.organization_members
  for insert to authenticated with check (private.is_superadmin());
create policy "superadmins update memberships" on public.organization_members
  for update to authenticated using (private.is_superadmin()) with check (private.is_superadmin());
create policy "superadmins delete memberships" on public.organization_members
  for delete to authenticated using (private.is_superadmin());

drop policy if exists "superadmins manage organizations" on public.organizations;
create policy "superadmins insert organizations" on public.organizations
  for insert to authenticated with check (private.is_superadmin());
create policy "superadmins update organizations" on public.organizations
  for update to authenticated using (private.is_superadmin()) with check (private.is_superadmin());
create policy "superadmins delete organizations" on public.organizations
  for delete to authenticated using (private.is_superadmin());

drop policy if exists "superadmins manage profiles" on public.profiles;
create policy "superadmins insert profiles" on public.profiles
  for insert to authenticated with check (private.is_superadmin());
create policy "superadmins update profiles" on public.profiles
  for update to authenticated using (private.is_superadmin()) with check (private.is_superadmin());
create policy "superadmins delete profiles" on public.profiles
  for delete to authenticated using (private.is_superadmin());
