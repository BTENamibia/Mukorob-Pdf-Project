-- Applied to Mukorob-Core on 2026-12-05.
-- The admin Edge Function provisions company administrators as org_admin.
-- The live profile constraint previously rejected that role.
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role = any (array['superadmin'::text,'admin'::text,'org_admin'::text,'staff'::text]));
