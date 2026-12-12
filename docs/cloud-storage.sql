-- Review and test in staging before applying. Private, append-only PDF snapshots.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('mukorob-cloud','mukorob-cloud',false,52428800,array['application/pdf']);
create policy mk_cloud_read on storage.objects for select to authenticated
using (bucket_id='mukorob-cloud' and (storage.foldername(name))[1]=(select auth.uid())::text
and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.active));
create policy mk_cloud_insert on storage.objects for insert to authenticated
with check (bucket_id='mukorob-cloud' and (storage.foldername(name))[1]=(select auth.uid())::text
and array_length(storage.foldername(name),1)=1 and storage.extension(name)='pdf'
and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.active));
commit;
