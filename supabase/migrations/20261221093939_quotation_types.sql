-- Phase 0: additive tenant-scoped rate-only quotations. Historic rows retain IDs, amounts and states.
-- Apply only after backup and owner acceptance; never run against live records for testing.
alter table mk_office.customers add column organization uuid;
alter table mk_office.sales add column organization uuid;
alter table mk_office.log add column organization uuid;
update mk_office.customers set organization=(select parent_id from mk_office.identity);
update mk_office.sales set organization=(select parent_id from mk_office.identity);
update mk_office.log set organization=(select parent_id from mk_office.identity);
alter table mk_office.customers alter column organization set not null, add foreign key(organization) references public.organizations(id);
alter table mk_office.sales alter column organization set not null, add foreign key(organization) references public.organizations(id);
alter table mk_office.log alter column organization set not null;
create index on mk_office.customers(organization,id);
create index on mk_office.sales(organization,kind,id);
create index on mk_office.log(organization,id);
alter table mk_office.sales
  add column quotation_type text not null default 'standard' check(quotation_type in ('standard','unit_price')),
  add column pricing_status text not null default 'confirmed' check(pricing_status in ('indicative','confirmed')),
  add column commercial jsonb not null default '{}',
  add column commercial_review jsonb not null default '{}',
  add column branding jsonb,
  add column rate_source bigint references mk_office.sales(id),
  add column reused_from bigint references mk_office.sales(id),
  add column revision_of bigint references mk_office.sales(id),
  add column revision_no int not null default 0,
  alter column vat drop not null, alter column subtotal drop not null, alter column total drop not null,
  drop constraint sales_total_check,
  add constraint sales_commercial_shape check(
    (quotation_type='standard' and vat is not null and subtotal is not null and total is not null and total between 1 and 9000000000000)
    or (quotation_type='unit_price' and kind='Quote' and vat is null and subtotal is null and total is null and source is null)),
  add constraint sales_revision_shape check((revision_of is null and revision_no=0) or (revision_of is not null and revision_no>0)),
  add constraint sales_revision_unique unique(revision_of,revision_no);
create table mk_office.tenant_grants(organization uuid references public.organizations(id),person uuid references public.profiles(id),
  scopes text[] not null check(scopes <@ array['quotes','approve','finance']),primary key(organization,person));
create table mk_office.tenant_branding(organization uuid primary key references public.organizations(id),settings jsonb not null);
alter table mk_office.tenant_grants enable row level security;
alter table mk_office.tenant_branding enable row level security;
revoke all on mk_office.tenant_grants,mk_office.tenant_branding from public,anon,authenticated;
create function mk_office.company_brand(tenant uuid) returns jsonb language sql stable set search_path='' as $$
  select case when o.id=(select parent_id from mk_office.identity) then
    jsonb_build_object('name',o.name,'accent','#bd4505','registered','Reg. No. CC/2015/05865',
      'contact','Banhof Street, Rehoboth, Hardap Region, Namibia | Tel / WhatsApp +264-81-467-1687 | info.btenamibia@gmail.com',
      'bradz_logo',true,'signatory','Johannes H. Isaak','designation','Founder & Managing Member',
      'delivery','','disclosure','')||coalesce(b.settings,'{}')
    else jsonb_build_object('name',o.name,'accent','#12365b','bradz_logo',false)||coalesce(b.settings,'{}') end
  from public.organizations o left join mk_office.tenant_branding b on b.organization=o.id where o.id=tenant
$$;
revoke all on function mk_office.company_brand(uuid) from public,anon,authenticated;
create or replace function mk_office.run(op text, payload jsonb) returns jsonb language plpgsql security definer
set search_path=pg_catalog,mk_office,pg_temp as $$
declare
  me uuid:=auth.uid(); boss boolean; rights text[]:='{}'; all_scopes text[]:=array['support','quotes','approve','finance'];
  who uuid; perms text[]; team_name text; num bigint; dest text; cur text; rate numeric; row_item jsonb;
  q numeric; price numeric; sub bigint:=0; gross bigint; lines jsonb:='[]'; until_day date;
  doc sales%rowtype; t tickets%rowtype; cust customers%rowtype; amount_in bigint;
  skip_count int:=greatest(0,least(1000000,coalesce((payload->>'offset')::int,0)));
  term text:=lower(left(coalesce(payload->>'search',''),100));
  scope text:=payload->>'scope';
  parent uuid; tenant uuid; internal_boss boolean; qt text; pricing text; review jsonb; brand jsonb; commercial_data jsonb;
  original sales%rowtype; rate_parent bigint; reuse_parent bigint; revision_parent bigint; rev_no int; item_idx int; seen int[]:='{}';
  key_text text; keys text[]:='{}'; thumbnail text; unit_name text; category text; spec text; grant_id uuid;
  choices jsonb; api_v2 boolean:=coalesce(payload->'quotation_api'='2'::jsonb,false);
begin
  if me is null or not exists(select from public.profiles where id=me and active) then raise exception 'Central sign-in required.';end if;
  if jsonb_typeof(payload) is distinct from 'object' or length(payload::text)>110000 then raise exception 'Invalid request.';end if;
  boss:=exists(select from identity i join public.profiles p on p.id=i.owner_id where p.id=me and p.role='superadmin' and p.active);
  select parent_id into parent from identity;
  internal_boss:=boss;
  tenant:=coalesce((payload->>'organization')::uuid,parent);
  if tenant<>parent then
    boss:=false;
    select g.scopes into rights from tenant_grants g
      join public.organization_members m on m.organization_id=g.organization and m.user_id=g.person
      join public.organizations o on o.id=g.organization
      where g.organization=tenant and g.person=me and m.active and o.status='active';
    rights:=coalesce(rights,'{}');
  elsif boss then rights:=all_scopes;
  else
    select scopes into rights from staff where person=me and eligible(person,team);
    rights:=coalesce(rights,'{}');
  end if;
  if not exists(select from public.organizations where id=tenant and status='active') then
    boss:=false; rights:='{}';
  end if;
  -- A cached pre-upgrade client cannot represent a unit rate or linked revision safely.
  -- Stop commercial mutations/exports until it updates; support and existing standard list reads remain available.
  if not api_v2 and op in ('save','detail','approve','issue','invoice','payment','export','return','preview','branding','save_branding','tenant_admin','tenant_grant')
    then raise exception 'Update Mukorob App for quotation access.';end if;
  if op='access' then
    insert into activity(person) values(me) on conflict do nothing;
    select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'name',o.name) order by o.name),'[]') into choices
      from public.organizations o where o.status='active' and (
        (o.id=parent and (internal_boss or exists(select from staff s where s.person=me and eligible(s.person,s.team) and cardinality(s.scopes)>0)))
        or exists(select from tenant_grants g join public.organization_members m on m.organization_id=g.organization and m.user_id=g.person
           where g.organization=o.id and g.person=me and cardinality(g.scopes)>0 and m.active));
    return jsonb_build_object('owner',boss,'scopes',rights,'organization',tenant,'companies',choices,'quotations_v2',true,'company_audit',boss or (tenant<>parent and 'approve'=any(rights)));
  end if;
  if op='tenant_admin' and internal_boss and tenant=parent then
    return coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'name',o.name) order by o.name) from public.organizations o where o.status='active' and o.id<>parent),'[]');
  elsif op='tenant_grant' and internal_boss and tenant=parent then
    grant_id:=(payload->>'target_organization')::uuid;
    select id into who from public.profiles where user_id=lower(trim(payload->>'user')) and active;
    select array(select distinct jsonb_array_elements_text(payload->'scopes')) into perms;
    if grant_id=parent or who is null or not exists(select from public.organizations o join public.organization_members m on m.organization_id=o.id
      where o.id=grant_id and o.status='active' and m.user_id=who and m.active)
      or jsonb_typeof(payload->'scopes') is distinct from 'array' or not (perms <@ array['quotes','approve','finance']) then
      raise exception 'Verify active company membership and permissions.';
    end if;
    insert into tenant_grants(organization,person,scopes) values(grant_id,who,perms)
      on conflict(organization,person) do update set scopes=excluded.scopes;
    dest:=grant_id::text||' / '||who::text;
  elsif op='branding' and rights && array['quotes','approve','finance'] then
    return mk_office.company_brand(tenant);
  elsif op='save_branding' and 'approve'=any(rights) then
    brand:=payload->'branding';
    if jsonb_typeof(brand) is distinct from 'object' or length(brand::text)>90000
       or length(coalesce(brand->>'registered',''))>160 or length(coalesce(brand->>'contact',''))>350
       or length(coalesce(brand->>'signatory',''))>120 or length(coalesce(brand->>'designation',''))>120
       or length(coalesce(brand->>'delivery',''))>350 or length(coalesce(brand->>'disclosure',''))>1200
       or coalesce(brand->>'accent','#12365b') !~ '^#[0-9a-fA-F]{6}$'
       or coalesce(brand->>'logo','') !~ '^(data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+)?$'
       then raise exception 'Check company branding fields and logo size.';end if;
    insert into tenant_branding(organization,settings) values(tenant,jsonb_build_object(
      'registered',coalesce(brand->>'registered',''),'contact',coalesce(brand->>'contact',''),
      'signatory',coalesce(brand->>'signatory',''),'designation',coalesce(brand->>'designation',''),
      'delivery',coalesce(brand->>'delivery',''),'disclosure',coalesce(brand->>'disclosure',''),
      'accent',coalesce(brand->>'accent','#12365b'),'logo',coalesce(brand->>'logo','')))
      on conflict(organization) do update set settings=excluded.settings;
    dest:=tenant::text;
  elsif op='overview' and boss then
    return jsonb_build_object('accounts',(select count(*) from public.profiles where active),
      'companies',(select count(*) from public.organizations where status='active'),
      'today',(select count(*) from activity where day=current_date),
      'tickets',(select count(*) from tickets where state<>'Resolved'),
      'subscriptions',(select coalesce(jsonb_object_agg(status,n),'{}') from
        (select status,count(*) n from public.subscriptions group by status) s));
  elsif op='team' and boss then
    return coalesce((select jsonb_agg(r) from (select p.user_id,p.full_name,s.team,s.scopes,eligible(person,team) as eligible,
      (select count(*) from tickets where agent=person and state='Resolved') as resolved,
      (select count(*) from tickets where agent=person and state<>'Resolved') as pending
      from staff s join public.profiles p on p.id=s.person order by p.user_id limit 50 offset skip_count) r),'[]');
  elsif op='audit' and (boss or (tenant<>parent and 'approve'=any(rights))) then
    return coalesce((select jsonb_agg(r) from (select p.user_id,l.event,l.target,l.at from log l
      left join public.profiles p on p.id=l.actor where l.organization=tenant order by l.id desc limit 50 offset skip_count) r),'[]');
  elsif op='grant' and boss then
    team_name:=payload->>'team';
    select id into who from public.profiles where user_id=lower(trim(payload->>'user'));
    select array(select distinct jsonb_array_elements_text(payload->'scopes')) into perms;
    if who is null or who=me or jsonb_typeof(payload->'scopes') is distinct from 'array' or
      not (perms <@ all_scopes) or (cardinality(perms)>0 and not eligible(who,team_name))
      then raise exception 'Verify the central user ID, active membership and permissions.';end if;
    insert into staff(person,team,scopes) values(who,team_name,perms)
       on conflict(person) do update set scopes=excluded.scopes,team=excluded.team,changed=now();
    dest:=concat(payload->>'user',' / ',team_name,' / ',array_to_string(perms,','));
  elsif op='tickets' and (scope='mine' or (scope='staff' and tenant=parent and 'support'=any(rights))) then
    return coalesce((select jsonb_agg(r) from (select k.id,k.subject,k.state,k.changed,
      case when scope='staff' then p.user_id end requester,case when scope='staff' then a.user_id end assignee
      from tickets k join public.profiles p on p.id=k.customer left join public.profiles a on a.id=k.agent
      where ((scope='mine' and k.customer=me) or (scope='staff' and (boss or k.agent=me)))
      and position(term in lower(k.subject||' '||k.state))>0 order by k.id desc limit 50 offset skip_count) r),'[]');
  elsif op='ticket' then
    insert into tickets(customer,subject) values(me,trim(payload->>'subject')) returning id into num;
    insert into messages(author,ticket,body) values(me,num,trim(payload->>'message'));
  elsif op in ('thread','reply','assign','status') then
    select * into t from tickets where id=(payload->>'id')::bigint for update;
    if not found or not (boss or ('support'=any(rights) and t.agent is not distinct from me)
       or (op in ('thread','reply') and t.customer=me)) then raise exception 'Ticket unavailable.';end if;
    num:=t.id;
    if op='thread' then
      return coalesce((select jsonb_agg(r) from (select body,author=me as own,author=t.customer as customer,created from messages
        where ticket=num order by id desc limit 50 offset skip_count) r),'[]');
    elsif op='reply' then
      insert into messages(author,ticket,body) values(me,num,trim(payload->>'message'));
      update tickets set changed=now(),state=case when state='Resolved' then 'Open' else state end,resolved=null where id=num;
    elsif op='assign' and boss then
      select p.id into who from public.profiles p join staff s on s.person=p.id where p.user_id=lower(trim(payload->>'user'))
        and 'support'=any(s.scopes) and eligible(s.person,s.team);
      if who is null then raise exception 'Select an active support agent.';end if;
      update tickets set agent=who,state='In progress',changed=now(),resolved=null where id=num;
      dest:=num::text||' / '||(payload->>'user');
    elsif op='status' then
      update tickets set state=payload->>'state',changed=now(),resolved=case when payload->>'state'='Resolved' then now() end where id=num;
    else raise exception 'Owner access required.';end if;
  elsif op='customers' and rights && array['quotes','approve','finance'] then
    return coalesce((select jsonb_agg(r) from (select * from customers c
      where c.organization=tenant and position(term in lower(c.name||' '||c.contact))>0 order by c.name,c.id limit 50 offset skip_count) r),'[]');
  elsif op='customer' and 'quotes'=any(rights) then
    if payload->>'id' is null then
      insert into customers(name,contact,organization) values(trim(payload->>'name'),trim(payload->>'contact'),tenant) returning id into num;
    else
      update customers set name=trim(payload->>'name'),contact=trim(payload->>'contact'),revision=revision+1
        where organization=tenant and id=(payload->>'id')::bigint and revision=(payload->>'revision')::int returning id into num;
      if not found then raise exception 'Customer changed. Refresh and retry.';end if;
    end if;
  elsif op='sales' and ((scope='Quote' and rights && array['quotes','approve','finance']) or
                          (scope='Invoice' and 'finance'=any(rights))) then
    return coalesce((select jsonb_agg(r) from (select s.id,s.kind,s.client,s.total,s.state,s.currency,s.valid_until,s.created,s.quotation_type,s.pricing_status,s.revision_of,s.revision_no,
      case when s.quotation_type='standard' then (select coalesce(sum(amount),0) from payments where invoice=s.id) end paid
      from sales s where s.organization=tenant and kind=scope and (api_v2 or s.quotation_type='standard') and position(term in lower(s.client||' '||s.state||' '||s.id))>0
      order by s.id desc limit 50 offset skip_count) r),'[]');
  elsif op='save' and 'quotes'=any(rights) then
    select * into cust from customers where organization=tenant and id=(payload->>'customer')::bigint;
    if not found then raise exception 'Select a customer.';end if;
    qt:=coalesce(payload->>'quotation_type','standard');
    pricing:=coalesce(payload->>'pricing_status','confirmed');
    if qt not in ('standard','unit_price') or pricing not in ('indicative','confirmed') then raise exception 'Check quotation type and pricing status.';end if;
    if jsonb_typeof(payload->'items') is distinct from 'array' or jsonb_array_length(payload->'items') not between 1 and 120
      then raise exception 'Include 1 to 120 items.';end if;
    if qt='unit_price' then
      if payload ?| array['vat','subtotal','total','quantity','discount','balance','payments','grand_total','amount','payment','vat_amount','balance_due'] then raise exception 'Unit rates cannot contain order amounts.';end if;
      rate:=null;sub:=null;gross:=null;
    else
      rate:=(payload->>'vat')::numeric;
      if rate is null or rate not between 0 and 100 or rate<>round(rate,2) then raise exception 'Check VAT percentage.';end if;
    end if;
    cur:=payload->>'currency';until_day:=(payload->>'until')::date;
    if cur not in ('NAD','USD') or cur is null or until_day is null or until_day<current_date or not isfinite(until_day) then raise exception 'Choose a valid currency and expiry date.';end if;
    if payload->>'id' is not null then
      select * into doc from sales where id=(payload->>'id')::bigint and organization=tenant and kind='Quote'
        and state='Draft' and revision=(payload->>'revision')::int for update;
      if not found then raise exception 'Draft changed. Reopen it before saving.';end if;
      rate_parent:=doc.rate_source;reuse_parent:=doc.reused_from;revision_parent:=doc.revision_of;rev_no:=doc.revision_no;
      if rate_parent is not null and qt<>'standard' then raise exception 'Linked quantity quotations must remain standard.';end if;
      if rate_parent is not null and doc.customer<>cust.id then raise exception 'Linked quotation customer cannot change.';end if;
    else
      rate_parent:=(payload->>'rate_source')::bigint;
      reuse_parent:=(payload->>'reused_from')::bigint;
      if reuse_parent is not null and not exists(select from sales where id=reuse_parent and organization=tenant and kind='Quote')
        then raise exception 'Reuse source unavailable.';end if;
      if payload->>'revision_of' is not null then
        select * into original from sales where id=(payload->>'revision_of')::bigint and organization=tenant and kind='Quote' and state in ('Issued','Invoiced');
        if not found then raise exception 'Original quotation unavailable.';end if;
        if original.customer is distinct from cust.id then raise exception 'Revision customer cannot change.';end if;
        revision_parent:=coalesce(original.revision_of,original.id);
        perform 1 from sales where id=revision_parent and organization=tenant for update;
        select coalesce(max(revision_no),0)+1 into rev_no from sales where revision_of=revision_parent and organization=tenant;
        rate_parent:=original.rate_source;reuse_parent:=original.reused_from;
      end if;
    end if;
    if rate_parent is not null then
      select * into original from sales where id=rate_parent and organization=tenant and kind='Quote'
        and quotation_type='unit_price' and state='Issued' and valid_until>=current_date;
      if not found or original.customer is distinct from cust.id or original.currency<>cur or qt<>'standard' then
        raise exception 'Rate quotation unavailable or incompatible.';end if;
    end if;
    for row_item in select jsonb_array_elements(payload->'items') loop
      price:=(row_item->>'price')::numeric;
      thumbnail:=nullif(row_item->>'thumbnail','');
      if thumbnail is not null and (length(thumbnail)>18000 or thumbnail !~ '^data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+$') then
        raise exception 'Product thumbnail must be a small PNG or JPEG.';end if;
      category:=trim(coalesce(row_item->>'category',''));spec:=trim(coalesce(row_item->>'specification',''));unit_name:=trim(coalesce(row_item->>'unit',''));
      if price is null or price not between 0 and 100000000 or price<>round(price,2)
        or length(trim(coalesce(row_item->>'name',''))) not between 1 and 180
        or length(category)>120 or length(spec)>400 or length(unit_name)>40 then raise exception 'Check item descriptions, specifications and prices.';end if;
      if qt='unit_price' and (price<=0 or unit_name='' or row_item ?| array['qty','quantity','amount','total','discount','vat','subtotal','line_amount','line_total','vat_amount']) then
        raise exception 'Specify a positive unit rate and unit without quantities or order amounts.';end if;
      key_text:=lower(regexp_replace(trim(row_item->>'name')||'|'||spec||'|'||unit_name,'[[:space:]]+',' ','g'));
      if key_text=any(keys) and qt='unit_price' and payload->'duplicates_acknowledged' is distinct from 'true'::jsonb then
        raise exception 'Equivalent lines detected. Review and explicitly acknowledge legitimate variants.';end if;
      keys:=array_append(keys,key_text);
      if rate_parent is not null then
        item_idx:=(row_item->>'source_index')::int;
        if item_idx is null or item_idx<0 or item_idx>=jsonb_array_length(original.items) or item_idx=any(seen)
          or (original.items->item_idx->>'name') is distinct from trim(row_item->>'name')
          or (original.items->item_idx->>'unit') is distinct from unit_name
          or (original.items->item_idx->>'specification') is distinct from spec
          or (original.items->item_idx->>'category') is distinct from category
          or (original.items->item_idx->>'thumbnail') is distinct from thumbnail
          or (original.items->item_idx->>'price')::numeric is distinct from price then raise exception 'Selected rate line changed or unavailable.';end if;
        seen:=array_append(seen,item_idx);
      else item_idx:=null;end if;
      if qt='standard' then
        q:=(row_item->>'qty')::numeric;
        if q is null or q not between 0.001 and 10000000 or q<>round(q,3) then raise exception 'Check positive quantities.';end if;
        sub:=sub+round(q*price*100)::bigint;
      end if;
      lines:=lines||jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('name',trim(row_item->>'name'),'price',price,'category',category,
        'specification',spec,'unit',unit_name,'thumbnail',thumbnail,'source_index',item_idx,'qty',case when qt='standard' then q end,
        'amount',case when qt='standard' then round(q*price*100) end)));
    end loop;
    if qt='standard' then gross:=sub+round(sub*rate/100)::bigint;end if;
    -- Keep private commercial metadata apart from customer-facing fields. Never trust supplied client/company identity.
    commercial_data:=jsonb_build_object('delivery',trim(coalesce(payload->>'delivery','')),'tax_basis',trim(coalesce(payload->>'tax_basis','')),
      'disclosure',trim(coalesce(payload->>'disclosure','')),'signatory',trim(coalesce(payload->>'signatory','')),
      'designation',trim(coalesce(payload->>'designation','')),'facilitator',coalesce(payload->'facilitator'='true'::jsonb,false));
    if length(commercial_data::text)>3000 then raise exception 'Commercial terms are too long.';end if;
    review:=coalesce(payload->'commercial_review','{}');
    if jsonb_typeof(review) is distinct from 'object' or length(review::text)>4000 then raise exception 'Check commercial review.';end if;
    review:=jsonb_build_object('supplier_reference',trim(coalesce(review->>'supplier_reference','')),
      'supplier_date',review->>'supplier_date','valid_until',review->>'valid_until','notes',trim(coalesce(review->>'notes','')),
      'units_verified',coalesce(review->'units_verified'='true'::jsonb,false),'rates_verified',coalesce(review->'rates_verified'='true'::jsonb,false),
      'disclosure_authorized',coalesce(review->'disclosure_authorized'='true'::jsonb,false),'seller_authority',coalesce(review->'seller_authority'='true'::jsonb,false),
      'invoice_authority',qt='standard' and coalesce(review->'invoice_authority'='true'::jsonb,false));
    if qt='unit_price' and (coalesce(payload->>'terms','')||' '||commercial_data::text) ~* '(bank account|banking details|account number|payment link|https?://|payable to|payment due|payment instructions|IBAN|SWIFT|QR code)' then
      raise exception 'Remove bank details, payment instructions and links from rate-only terms.';end if;
    brand:=mk_office.company_brand(tenant);
    if payload->>'id' is null then
      insert into sales(customer,client,contact,items,currency,vat,subtotal,total,terms,valid_until,author,organization,quotation_type,pricing_status,
       commercial,commercial_review,branding,rate_source,reused_from,revision_of,revision_no)
        values(cust.id,cust.name,cust.contact,lines,cur,rate,sub,gross,coalesce(payload->>'terms',''),until_day,me,tenant,qt,pricing,
        commercial_data,review,brand,rate_parent,reuse_parent,revision_parent,coalesce(rev_no,0)) returning id into num;
    else
      update sales set customer=cust.id,client=cust.name,contact=cust.contact,items=lines,currency=cur,
        vat=rate,subtotal=sub,total=gross,terms=coalesce(payload->>'terms',''),valid_until=until_day,revision=revision+1,
        quotation_type=qt,pricing_status=pricing,commercial=commercial_data,commercial_review=review,branding=brand
        where id=doc.id and organization=tenant returning id into num;
    end if;
  elsif op in ('detail','approve','issue','invoice','payment','export','return','preview') then
    select * into doc from sales where id=(payload->>'id')::bigint and organization=tenant for update;
    if not found or not (('finance'=any(rights)) or (doc.kind='Quote' and rights && array['quotes','approve']))
      then raise exception 'Record unavailable.';end if;
    num:=doc.id;
    if op in ('detail','export','preview') then
      if op='export' then
        if doc.state in ('Draft','Approved') or (doc.kind='Quote' and not ('approve'=any(rights)))
          then raise exception 'Only an authorised issuer can export issued records.';end if;
        insert into log(actor,event,target,organization) values(me,op,num::text,tenant);
      end if;
      if op='preview' and doc.kind<>'Quote' then raise exception 'Quotation preview unavailable.';end if;
      return (case when op='detail' then to_jsonb(doc)-'author'-'approved_by'
        else to_jsonb(doc)-'author'-'approved_by'-'commercial_review' end)||jsonb_build_object(
        'source_reference',(select 'Q-'||lpad(coalesce(s.revision_of,s.id)::text,5,'0')||case when s.revision_no>0 then '-R'||s.revision_no else '' end from sales s where s.id=doc.source and s.organization=tenant),
        'rate_reference',(select 'Q-'||lpad(coalesce(s.revision_of,s.id)::text,5,'0')||case when s.revision_no>0 then '-R'||s.revision_no else '' end from sales s where s.id=doc.rate_source and s.organization=tenant),
        'payments',
        (select coalesce(jsonb_agg(to_jsonb(p)-'recorder' order by p.id),'[]') from payments p where invoice=num));
    end if;
    if doc.revision is distinct from (payload->>'revision')::int then raise exception 'Record changed. Reopen it.';end if;
    if op in ('approve','issue') and doc.kind='Quote' and (doc.quotation_type='unit_price' or doc.rate_source is not null or doc.reused_from is not null or doc.commercial->>'facilitator'='true') then
      review:=doc.commercial_review;
      if (review->'units_verified'='true'::jsonb and review->'rates_verified'='true'::jsonb
          and review->'disclosure_authorized'='true'::jsonb and review->'seller_authority'='true'::jsonb) is distinct from true
        or coalesce(review->>'supplier_reference','')='' or coalesce(review->>'supplier_date','')=''
        or coalesce(review->>'valid_until','')='' or not isfinite((review->>'supplier_date')::date) or not isfinite((review->>'valid_until')::date) or (review->>'supplier_date')::date>current_date
        or (review->>'valid_until')::date<doc.valid_until then raise exception 'Commercial review unresolved. Verify source, units, rates, disclosure, seller authority and validity.';end if;
    end if;
    if op='approve' and 'approve'=any(rights) and doc.kind='Quote' and doc.state='Draft' and doc.valid_until>=current_date then
      update sales set state='Approved',approved_by=me,revision=revision+1 where id=num;
    elsif op='return' and 'approve'=any(rights) and doc.state='Approved' then
      update sales set state='Draft',approved_by=null,revision=revision+1 where id=num;
    elsif op='issue' and 'approve'=any(rights) and doc.kind='Quote' and doc.state='Approved' and doc.valid_until>=current_date then
      update sales set state='Issued',issued=current_date,revision=revision+1 where id=num;
    elsif op='invoice' and doc.quotation_type='unit_price' then
      raise exception 'Unit price quotations cannot be invoiced. Create a quantity quotation.';
    elsif op='invoice' and 'finance'=any(rights) and doc.state='Issued' and doc.kind='Quote' and doc.valid_until>=current_date then
      if doc.pricing_status<>'confirmed' or ((doc.rate_source is not null or doc.commercial->>'facilitator'='true') and doc.commercial_review->'invoice_authority' is distinct from 'true'::jsonb) then
        raise exception 'Confirmed pricing and explicit invoicing authority required.';end if;
      until_day:=(payload->>'until')::date;
      if until_day is null or until_day<current_date or not isfinite(until_day) then raise exception 'Check the due date.';end if;
      insert into sales(customer,client,contact,kind,source,state,items,currency,vat,subtotal,total,terms,valid_until,author,issued,organization,branding,commercial)
        values(doc.customer,doc.client,doc.contact,'Invoice',doc.id,'Unpaid',doc.items,doc.currency,doc.vat,doc.subtotal,doc.total,payload->>'terms',until_day,me,current_date,tenant,doc.branding,doc.commercial)
        returning id into num;
      update sales set state='Invoiced',revision=revision+1 where id=doc.id;
    elsif op='payment' and 'finance'=any(rights) and doc.kind='Invoice' and doc.state in ('Unpaid','Part paid') then
      amount_in:=(payload->>'amount')::bigint;
      select doc.total-coalesce(sum(amount),0) into gross from payments where invoice=num;
      if amount_in>gross then raise exception 'Payment exceeds balance.';end if;
      insert into payments(invoice,amount,reference,recorder) values(num,amount_in,trim(payload->>'reference'),me);
      update sales set state=case when amount_in=gross then 'Paid' else 'Part paid' end,revision=revision+1 where id=num;
    else raise exception 'Permission, status or expiry prevents this action.';end if;
  elsif op='reports' and 'finance'=any(rights) then
    return coalesce((select jsonb_agg(r) from (select s.currency,count(*) invoices,sum(s.total) billed,
      sum(coalesce(a.paid,0)) paid,sum(s.total-coalesce(a.paid,0)) outstanding,
      sum(case when s.valid_until<current_date then s.total-coalesce(a.paid,0) else 0 end) overdue
      from sales s left join (select invoice,sum(amount) paid from payments group by invoice) a on a.invoice=s.id
      where s.kind='Invoice' and s.organization=tenant group by s.currency) r),'[]');
  else raise exception 'Access denied.';end if;
  insert into log(actor,event,target,organization) values(me,op,coalesce(dest,num::text),tenant);
  return jsonb_build_object('ok',true,'id',num);
end $$;

notify pgrst,'reload schema';
