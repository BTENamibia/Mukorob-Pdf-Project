-- Applied to Mukorob-Core on 2026-12-05.
-- Keep user self-registration for staff while allowing Super Admin provisioning,
-- without two permissive INSERT policies.
drop policy if exists "superadmins insert profiles" on public.profiles;
drop policy if exists "users create own profile" on public.profiles;
create policy "profiles insert self or superadmin" on public.profiles
  for insert to authenticated
  with check (
    private.is_superadmin()
    or ((id = (select auth.uid())) and role = 'staff' and active = true)
  );
