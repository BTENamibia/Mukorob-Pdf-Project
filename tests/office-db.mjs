import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
export const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
export async function officeDb({beforeMigration}={}){
  const db=new PGlite();
  await db.exec(`
    create role authenticated;create role anon;create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select current_setting('test.uid')::uuid $$;
    create table profiles(id uuid primary key,user_id text,full_name text,role text,active boolean);
    create table organizations(id uuid primary key,name text,status text);
    create table organization_members(user_id uuid,organization_id uuid,active boolean,permissions jsonb default '{"signature":true,"open":true}');
    create schema mk_private;
    create function mk_private.owns_pdf_object(path text) returns boolean language sql as $$select path like auth.uid()::text||'/%'$$;
    create table mk_cloud_shares(id uuid primary key default gen_random_uuid(),sender_id uuid,recipient_id uuid,source_path text,name text,subject text,message text,expires_at timestamptz,revoked boolean default false);
    create table subscriptions(status text);
    insert into profiles values
      ('${uid(1)}','owner','Test Owner','superadmin',true),
      ('${uid(2)}','staff','Internal Test','staff',true),
      ('${uid(3)}','outside','Customer Test','org_admin',true),
      ('${uid(4)}','support','Agent Test','staff',true);
    insert into organizations values ('${uid(5)}','Bradz Trading Enterprises CC','active');
    insert into organization_members values ('${uid(2)}','${uid(5)}',true),('${uid(4)}','${uid(5)}',true);`);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261215222325_internal_office.sql',import.meta.url),'utf8'));
  async function as(id){await db.exec(`reset role;set role authenticated;set test.uid='${uid(id)}'`);}
  async function call(op,payload={}){
    return (await db.query('select public.mk_office_request($1,$2::jsonb) as result',[op,JSON.stringify({quotation_api:2,...payload})])).rows[0].result;
  }
  async function sign(op,payload={}){
    return (await db.query('select public.mk_group_sign($1,$2::jsonb) as result',[op,JSON.stringify(payload)])).rows[0].result;
  }
  if(beforeMigration){await beforeMigration({db,call,as});await db.exec('reset role');}
  await db.exec(readFileSync(new URL('../supabase/migrations/20261221093939_quotation_types.sql',import.meta.url),'utf8'));
  return {db,call,as,sign};
}
