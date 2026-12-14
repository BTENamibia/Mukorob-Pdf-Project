// A disposable PostgreSQL database with the relevant Supabase contracts. No network or auth secrets.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const db=new PGlite();
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [admin,publisher,reviewer,other,staff,org,second,folder,doc,wide]=Array.from({length:10},(_,i)=>id(i+1));
const as=async(user)=>db.exec(`reset role;set role authenticated;set test.uid='${user}'`);
const count=async table=>(await db.query('select count(*)::int as n from '+table)).rows[0].n;
const migration=fs.readFileSync(new URL('../supabase/migrations/20261214221713_workspace_review.sql',import.meta.url),'utf8');
try{
await db.exec(`
create role authenticated;
create role anon;
create schema auth;create schema private;create schema mk_private;create schema storage;
grant usage on schema auth,private,mk_private,storage to authenticated;
create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid')::uuid$$;
create table profiles(id uuid primary key,user_id text,active boolean);
create table organizations(id uuid primary key,status text);
create table organization_members(organization_id uuid,user_id uuid,active boolean,permissions jsonb);
create table mk_workspace_documents(id uuid primary key default gen_random_uuid(), organization_id uuid,owner_id uuid default auth.uid(),source_path text,created_at timestamptz default now());
create table storage.objects(name text);
create function private.is_superadmin() returns boolean language sql stable as $$select auth.uid()='${admin}'::uuid$$;
create function mk_private.workspace_allowed(org uuid,capability text) returns boolean language sql stable as $$
  select exists(select from public.profiles where id=auth.uid() and active) and exists(
    select from public.organization_members m join public.organizations o on o.id=m.organization_id
    where m.user_id=auth.uid() and m.active and m.organization_id=org and o.status='active'
    and m.permissions->capability='true'::jsonb)$$;
grant select on profiles,organizations,organization_members,mk_workspace_documents,storage.objects to authenticated;
grant insert(organization_id,source_path) on mk_workspace_documents to authenticated;
alter table mk_workspace_documents enable row level security;
alter table storage.objects enable row level security;
create policy company_read on mk_workspace_documents for select using(mk_private.workspace_allowed(organization_id,'workspace_read'));
create policy company_insert on mk_workspace_documents for insert with check(owner_id=auth.uid()
  and mk_private.workspace_allowed(organization_id,'workspace_read') and mk_private.workspace_allowed(organization_id,'workspace_publish'));
create policy workspace_read on storage.objects for select using(exists(select from mk_workspace_documents w
  where w.source_path=objects.name and mk_private.workspace_allowed(w.organization_id,'workspace_read')));
insert into profiles values ${[admin,publisher,reviewer,other,staff].map((u,i)=>"('"+u+"','user"+i+"',true)").join(',')};
insert into organizations values ('${org}','active'),('${second}','active');
insert into organization_members values ${[publisher,reviewer,other,staff].map(u=>
  "('"+(u===other?second:org)+"','"+u+"',true,'"+JSON.stringify({workspace_read:true,workspace_publish:true,workspace_approve:u!==staff,workspace_departments:u===staff?[]:[folder]})+"')").join(',')};
insert into mk_workspace_documents(id,organization_id,owner_id,source_path) values ('${wide}','${org}','${publisher}','public.pdf');
insert into storage.objects values ('private.pdf');
begin;
${migration}
commit;
insert into mk_workspace_departments(id,organization_id,name) values ('${folder}','${org}','Finance');
insert into mk_workspace_documents(id,organization_id,owner_id,source_path,department_id)
  values ('${doc}','${org}','${publisher}','private.pdf','${folder}');
`);
const review=(n,action,note='')=>db.query('insert into mk_workspace_reviews(document_id,revision,action,note) values ($1,$2,$3,$4)',[doc,n,action,note]);
const addFolder=()=>db.query("insert into mk_workspace_departments(organization_id,name) values ($1,'Accounts')",[org]);
const publish=company=>db.query("insert into mk_workspace_documents(organization_id,source_path,department_id) values ($1,'other.pdf',$2)",[company,folder]);
await as(admin);
await addFolder();
await as(staff);
await assert.rejects(addFolder,/row-level security/);
await assert.rejects(()=>publish(org),/row-level security/);
assert.equal(await count('mk_workspace_documents'),1);
assert.equal(await count('mk_workspace_departments'),0);
assert.equal(await count('storage.objects'),0);
await as(other);
await assert.rejects(()=>publish(second),/foreign key/);
assert.equal(await count('mk_workspace_documents'),0);
await as(publisher);
await publish(org);
await review(1,'requested');
await assert.rejects(()=>review(2,'approved'),/independent/);
await as(reviewer);
assert.equal(await count('storage.objects'),1);
await assert.rejects(()=>review(2,'returned','   '),/reason/);
await review(2,'returned','Please confirm totals');
await assert.rejects(()=>review(2,'approved'),/changed/);
await as(publisher);
await review(3,'requested','Confirmed');
await db.exec(`reset role;update organization_members set permissions=jsonb_set(permissions,'{workspace_departments}','["${folder}"]') where user_id='${staff}'`);
await as(staff);
await assert.rejects(()=>review(4,'approved'),/independent/);
await as(reviewer);
await review(4,'approved');
await assert.rejects(()=>review(5,'returned','Late'),/independent/);
assert.equal(await count('mk_workspace_reviews'),4);
assert.equal((await db.query('select actor_label from mk_workspace_reviews where revision=4')).rows[0].actor_label,'user2');
await assert.rejects(()=>db.query("update mk_workspace_reviews set note='changed'"),/permission denied/);
await assert.rejects(()=>db.query("delete from mk_workspace_reviews"),/permission denied/);
await db.exec(`reset role;update organization_members set active=false where user_id='${reviewer}'`);
await as(reviewer);
assert.equal(await count('mk_workspace_reviews'),0);
assert.equal(await count('storage.objects'),0);
await as(other);
assert.equal(await count('mk_workspace_reviews'),0);
await db.exec('reset role;set role anon');
await assert.rejects(()=>count('mk_workspace_reviews'),/permission denied/);
console.log('Workspace PostgreSQL policies passed: tenant, department, document, storage, approvals, revocation and history.');
}finally{await db.close()}
