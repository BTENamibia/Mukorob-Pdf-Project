-- The live owner and parent company are pinned once. Matching names never confer access.
create schema mk_office;
revoke all on schema mk_office from public,anon,authenticated;
create table mk_office.identity(
  singleton boolean primary key default true check(singleton),
  owner_id uuid not null, parent_id uuid not null);
insert into mk_office.identity(owner_id,parent_id)
values ((select id from public.profiles where role='superadmin' and active),
        (select id from public.organizations where lower(trim(name))='bradz trading enterprises cc' and status='active'));
create table mk_office.staff(
  person uuid primary key, team text not null check(team in ('Bradz','Mukorob')),
  scopes text[] not null default '{}', changed timestamptz not null default now());
create table mk_office.activity(person uuid, day date default current_date, primary key(day,person));
create table mk_office.tickets(
  id bigint generated always as identity primary key, customer uuid not null, agent uuid,
  subject text not null check(length(subject) between 1 and 150),
  state text not null default 'Open' check(state in ('Open','In progress','Resolved')),
  changed timestamptz default now(), resolved timestamptz);
create index on mk_office.tickets(customer,id);
create index on mk_office.tickets(agent,id);
create table mk_office.messages(
  id bigint generated always as identity primary key, ticket bigint references mk_office.tickets,
  author uuid not null, body text not null check(length(body) between 1 and 4000), created timestamptz default now());
create index on mk_office.messages(ticket,id);
create table mk_office.customers(
  id bigint generated always as identity primary key, name text not null check(length(name) between 1 and 140),
  contact text not null check(length(contact)<=350), revision int not null default 1);
create table mk_office.sales(
  id bigint generated always as identity primary key, customer bigint references mk_office.customers,
  client text not null, contact text not null, kind text not null default 'Quote', source bigint unique references mk_office.sales,
  state text not null default 'Draft', revision int not null default 1, currency text not null check(currency in ('NAD','USD')),
  items jsonb not null, vat numeric(5,2) not null check(vat between 0 and 100), subtotal bigint not null,
  total bigint not null check(total between 1 and 9000000000000), terms text not null check(length(terms)<=2000),
  valid_until date not null, created date default current_date, author uuid not null, approved_by uuid, issued date);
create table mk_office.payments(
  id bigint generated always as identity primary key, invoice bigint references mk_office.sales,
  amount bigint not null check(amount>0), reference text not null check(length(reference) between 1 and 120),
  created date default current_date, recorder uuid not null,unique(invoice,reference));
create table mk_office.log(
  id bigint generated always as identity primary key, actor uuid not null, event text not null, target text, at timestamptz default now());
revoke all on all tables in schema mk_office from public, anon, authenticated;
revoke all on all sequences in schema mk_office from public, anon, authenticated;
alter table mk_office.identity enable row level security;
alter table mk_office.staff enable row level security;
alter table mk_office.activity enable row level security;
alter table mk_office.tickets enable row level security;
alter table mk_office.messages enable row level security;
alter table mk_office.customers enable row level security;
alter table mk_office.sales enable row level security;
alter table mk_office.payments enable row level security;
alter table mk_office.log enable row level security;

create function mk_office.eligible(who uuid,team_name text) returns boolean
language sql stable set search_path='' as $$
  select exists(select 1 from public.profiles p where p.id=who and p.active and
    (team_name='Mukorob' or (team_name='Bradz' and exists(
      select 1 from public.organization_members m join public.organizations o on m.organization_id=o.id
      join mk_office.identity i on i.parent_id=o.id where m.user_id=who and m.active and o.status='active'))))
$$;
create function mk_office.run(op text, payload jsonb) returns jsonb language plpgsql security definer
set search_path=pg_catalog,mk_office,pg_temp as $$
declare
  me uuid:=auth.uid(); boss boolean; rights text[]:='{}'; all_scopes text[]:=array['support','quotes','approve','finance'];
  who uuid; perms text[]; team_name text; num bigint; dest text; cur text; rate numeric; row_item jsonb;
  q numeric; price numeric; sub bigint:=0; gross bigint; lines jsonb:='[]'; until_day date;
  doc sales%rowtype; t tickets%rowtype; cust customers%rowtype; amount_in bigint;
  skip_count int:=greatest(0,least(1000000,coalesce((payload->>'offset')::int,0)));
  term text:=lower(left(coalesce(payload->>'search',''),100));
  scope text:=payload->>'scope';
begin
  if me is null or not exists(select from public.profiles where id=me and active) then raise exception 'Central sign-in required.';end if;
  if jsonb_typeof(payload) is distinct from 'object' or length(payload::text)>110000 then raise exception 'Invalid request.';end if;
  boss:=exists(select from identity i join public.profiles p on p.id=i.owner_id where p.id=me and p.role='superadmin' and p.active);
  if boss then rights:=all_scopes;
  else
    select scopes into rights from staff where person=me and eligible(person,team);
    rights:=coalesce(rights,'{}');
  end if;
  if op='access' then
    insert into activity(person) values(me) on conflict do nothing;
    return jsonb_build_object('owner',boss,'scopes',rights);
  end if;
  if op='overview' and boss then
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
  elsif op='audit' and boss then
    return coalesce((select jsonb_agg(r) from (select p.user_id,l.event,l.target,l.at from log l
      left join public.profiles p on p.id=l.actor order by l.id desc limit 50 offset skip_count) r),'[]');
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
  elsif op='tickets' and (scope='mine' or (scope='staff' and 'support'=any(rights))) then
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
      where position(term in lower(c.name||' '||c.contact))>0 order by c.name,c.id limit 50 offset skip_count) r),'[]');
  elsif op='customer' and 'quotes'=any(rights) then
    if payload->>'id' is null then
      insert into customers(name,contact) values(trim(payload->>'name'),trim(payload->>'contact')) returning id into num;
    else
      update customers set name=trim(payload->>'name'),contact=trim(payload->>'contact'),revision=revision+1
        where id=(payload->>'id')::bigint and revision=(payload->>'revision')::int returning id into num;
      if not found then raise exception 'Customer changed. Refresh and retry.';end if;
    end if;
  elsif op='sales' and ((scope='Quote' and rights && array['quotes','approve','finance']) or
                          (scope='Invoice' and 'finance'=any(rights))) then
    return coalesce((select jsonb_agg(r) from (select s.id,s.kind,s.client,s.total,s.state,s.currency,s.valid_until,s.created,
      (select coalesce(sum(amount),0) from payments where invoice=s.id) paid
      from sales s where kind=scope and position(term in lower(s.client||' '||s.state||' '||s.id))>0
      order by s.id desc limit 50 offset skip_count) r),'[]');
  elsif op='save' and 'quotes'=any(rights) then
    select * into cust from customers where id=(payload->>'customer')::bigint;
    if not found then raise exception 'Select a customer.';end if;
    if jsonb_typeof(payload->'items') is distinct from 'array' or jsonb_array_length(payload->'items') not between 1 and 120
      then raise exception 'Include 1 to 120 items.';end if;
    rate:=(payload->>'vat')::numeric;
    if rate is null or rate not between 0 and 100 or rate<>round(rate,2) then raise exception 'Check VAT percentage.';end if;
    for row_item in select jsonb_array_elements(payload->'items') loop
      q:=(row_item->>'qty')::numeric;price:=(row_item->>'price')::numeric;
      if q is null or q not between 0.001 and 10000000 or q<>round(q,3)
      or price is null or price not between 0 and 100000000 or price<>round(price,2)
      or length(trim(coalesce(row_item->>'name',''))) not between 1 and 180 then raise exception 'Check item descriptions, quantities and prices.';end if;
      sub:=sub+round(q*price*100)::bigint;
      lines:=lines||jsonb_build_array(jsonb_build_object('name',trim(row_item->>'name'),'qty',q,'price',price,'amount',round(q*price*100)));
    end loop;
    gross:=sub+round(sub*rate/100)::bigint;
    cur:=payload->>'currency';until_day:=(payload->>'until')::date;
    if until_day<current_date or not isfinite(until_day) then raise exception 'Choose a valid expiry date.';end if;
    if payload->>'id' is null then
      insert into sales(customer,client,contact,items,currency,vat,subtotal,total,terms,valid_until,author)
        values(cust.id,cust.name,cust.contact,lines,cur,rate,sub,gross,payload->>'terms',until_day,me) returning id into num;
    else
      update sales set customer=cust.id,client=cust.name,contact=cust.contact,items=lines,currency=cur,
        vat=rate,subtotal=sub,total=gross,terms=payload->>'terms',valid_until=until_day,revision=revision+1
        where id=(payload->>'id')::bigint and kind='Quote' and state='Draft' and revision=(payload->>'revision')::int returning id into num;
      if not found then raise exception 'Draft changed. Reopen it before saving.';end if;
    end if;
  elsif op in ('detail','approve','issue','invoice','payment','export','return') then
    select * into doc from sales where id=(payload->>'id')::bigint for update;
    if not found or not (('finance'=any(rights)) or (doc.kind='Quote' and rights && array['quotes','approve']))
      then raise exception 'Record unavailable.';end if;
    num:=doc.id;
    if op in ('detail','export') then
      if op='export' then
        if doc.state in ('Draft','Approved') or (doc.kind='Quote' and not ('approve'=any(rights)))
          then raise exception 'Only an authorised issuer can export issued records.';end if;
        insert into log(actor,event,target) values(me,op,num::text);
      end if;
      return to_jsonb(doc)-'author'-'approved_by'||jsonb_build_object('payments',
        (select coalesce(jsonb_agg(to_jsonb(p)-'recorder' order by p.id),'[]') from payments p where invoice=num));
    end if;
    if doc.revision is distinct from (payload->>'revision')::int then raise exception 'Record changed. Reopen it.';end if;
    if op='approve' and 'approve'=any(rights) and doc.state='Draft' and doc.valid_until>=current_date then
      update sales set state='Approved',approved_by=me,revision=revision+1 where id=num;
    elsif op='return' and 'approve'=any(rights) and doc.state='Approved' then
      update sales set state='Draft',approved_by=null,revision=revision+1 where id=num;
    elsif op='issue' and 'approve'=any(rights) and doc.state='Approved' and doc.valid_until>=current_date then
      update sales set state='Issued',issued=current_date,revision=revision+1 where id=num;
    elsif op='invoice' and 'finance'=any(rights) and doc.state='Issued' and doc.kind='Quote' and doc.valid_until>=current_date then
      until_day:=(payload->>'until')::date;
      if until_day<current_date or not isfinite(until_day) then raise exception 'Check the due date.';end if;
      insert into sales(customer,client,contact,kind,source,state,items,currency,vat,subtotal,total,terms,valid_until,author,issued)
        values(doc.customer,doc.client,doc.contact,'Invoice',doc.id,'Unpaid',doc.items,doc.currency,doc.vat,doc.subtotal,doc.total,payload->>'terms',until_day,me,current_date)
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
      where s.kind='Invoice' group by s.currency) r),'[]');
  else raise exception 'Access denied.';end if;
  insert into log(actor,event,target) values(me,op,coalesce(dest,num::text));
  return jsonb_build_object('ok',true,'id',num);
end $$;
revoke all on all functions in schema mk_office from public,anon,authenticated;
grant usage on schema mk_office to authenticated;
grant execute on function mk_office.run(text,jsonb) to authenticated;
create function public.mk_office_request(op text,payload jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$select mk_office.run(op,payload)$$;
revoke all on function public.mk_office_request(text,jsonb) from public,anon;
grant execute on function public.mk_office_request(text,jsonb) to authenticated;
notify pgrst,'reload schema';

-- A single original plus independent consent records. The sender assembles completed copies on demand.
create table mk_office.envelopes(
  id uuid primary key default gen_random_uuid(), sender uuid not null, path text not null,
  name text not null, digest text not null check(digest ~ '^[a-f0-9]{64}$'),
  mark text not null check(mark in ('Signature','Initials','Both')),
  deadline timestamptz not null, created timestamptz default now());
create index on mk_office.envelopes(sender,created);
create table mk_office.signers(
  envelope uuid references mk_office.envelopes, signer uuid, share_id uuid not null unique,
  username text not null, display_name text not null, signature text, initials text, signed_at timestamptz,
  primary key(envelope,signer));
create index on mk_office.signers(signer,envelope);
create table mk_office.groups(
  creator uuid, name text check(length(name) between 1 and 100), members text[] not null,
  primary key(creator,name));
alter table mk_office.envelopes enable row level security;
alter table mk_office.signers enable row level security;
alter table mk_office.groups enable row level security;
revoke all on mk_office.envelopes,mk_office.signers,mk_office.groups from public,anon,authenticated;
create function mk_office.permitted(who uuid,ability text) returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from public.profiles p where p.id=who and p.active and
    (p.role='superadmin' or exists(select 1 from public.organization_members m join public.organizations o on o.id=m.organization_id
      where m.user_id=p.id and m.active and o.status='active' and m.permissions->>'open'='true' and m.permissions->>ability='true')))
$$;
create function mk_office.signing(op text,payload jsonb) returns jsonb language plpgsql security definer
set search_path=pg_catalog,mk_office,pg_temp as $$
declare
  me uuid:=auth.uid(); env envelopes%rowtype; people text[]; target text; recipient record;
  sid uuid; my_mark signers%rowtype; days int; sig text; initials_text text;
begin
  if me is null or not permitted(me,'open') or length(payload::text)>10000 then raise exception 'Active PDF access required.';end if;
  if op='groups' then
    return coalesce((select jsonb_agg(jsonb_build_object('name',g.name,'members',g.members) order by g.name) from groups g where g.creator=me),'[]');
  elsif op='list' then
    return coalesce((select jsonb_agg(r) from (
      select e.id,e.name,e.mark,e.deadline,e.sender=me as owner,e.created,
        (select count(*) from signers where envelope=e.id) as total,
        (select count(*) from signers where envelope=e.id and signed_at is not null) as done
      from envelopes e where e.sender=me or exists(select from signers s join public.mk_cloud_shares h on s.share_id=h.id
        where s.envelope=e.id and s.signer=me and h.recipient_id=me and not h.revoked and h.expires_at>now())
      order by e.created desc limit 50 offset greatest(0,coalesce((payload->>'offset')::int,0))) r),'[]');
  elsif op in ('create','group') and permitted(me,'download') then
    select array(select distinct lower(trim(x)) from jsonb_array_elements_text(payload->'people') x) into people;
    if cardinality(people) not between 1 and 20 or cardinality(people)<>jsonb_array_length(payload->'people') then raise exception 'Supply 1 to 20 distinct users.';end if;
    if op='create' then
      days:=(payload->>'days')::int;
      if days not between 1 and 7 or not mk_private.owns_pdf_object(payload->>'path') then raise exception 'Check the snapshot and deadline.';end if;
      insert into envelopes(sender,path,name,digest,mark,deadline)
        values(me,payload->>'path',payload->>'name',payload->>'digest',payload->>'mark',now()+days*interval '1 day') returning * into env;
    end if;
    foreach target in array people loop
      select p.id,p.user_id,p.full_name into recipient from public.profiles p
        where p.user_id=target and p.id<>me and permitted(p.id,'signature');
      if not found then raise exception 'Check signatory IDs and signature permissions.';end if;
      if op='create' then
        insert into public.mk_cloud_shares(sender_id,recipient_id,source_path,name,subject,message,expires_at)
         values(me,recipient.id,env.path,env.name,'Group Sign request', 'Open Group Sign on your dashboard to review and sign this PDF.',env.deadline)
         returning id into sid;
        insert into signers(envelope,signer,share_id,username,display_name)
          values(env.id,recipient.id,sid,recipient.user_id,coalesce(recipient.full_name,recipient.user_id));
      end if;
    end loop;
    if op='group' then
      insert into groups(creator,name,members) values(me,trim(payload->>'name'),people)
        on conflict(creator,name) do update set members=excluded.members;
    end if;
    return jsonb_build_object('ok',true,'id',env.id);
  end if;
  select * into env from envelopes where id=(payload->>'id')::uuid for update;
  if not found then raise exception 'Request unavailable.';end if;
  if env.sender<>me then
    select s.* into my_mark from signers s join public.mk_cloud_shares sh on sh.id=s.share_id
      where s.envelope=env.id and s.signer=me and sh.recipient_id=me and sh.source_path=env.path and not sh.revoked
        and sh.expires_at>now() and env.deadline>now() for update of sh;
    if not found then raise exception 'Request expired or withdrawn.';end if;
  end if;
  if op='read' then
    return to_jsonb(env)-'sender'||jsonb_build_object('owner',env.sender=me,'people',
      (select jsonb_agg(jsonb_build_object('name',s.display_name,'user',s.username,'signature',s.signature,
        'initials',s.initials,'signed',s.signed_at,'revoked',sh.revoked) order by s.username)
        from signers s left join public.mk_cloud_shares sh on sh.id=s.share_id
        where s.envelope=env.id and (env.sender=me or s.signer=me)));
  elsif op='sign' and env.sender<>me and permitted(me,'signature') and my_mark.signed_at is null
    and payload->>'digest'=env.digest and payload->'consent'='true'::jsonb then
    sig:=trim(payload->>'signature');initials_text:=trim(payload->>'initials');
    if env.mark<>'Initials' and (sig is null or sig<>my_mark.display_name) then raise exception 'Type your registered name exactly.';end if;
    if env.mark<>'Signature' and coalesce(initials_text,'') !~ '^[[:alpha:].-]{1,12}$' then raise exception 'Enter your initials.';end if;
    update signers set signed_at=now(),signature=case when env.mark<>'Initials' then sig end,
      initials=case when env.mark<>'Signature' then initials_text end
      where envelope=env.id and signer=me and signed_at is null;
    return '{"ok":true}';
  else raise exception 'Access denied or signature already recorded.';end if;
end $$;
revoke all on function mk_office.permitted(uuid,text),mk_office.signing(text,jsonb) from public,anon,authenticated;
grant execute on function mk_office.signing(text,jsonb) to authenticated;
create function public.mk_group_sign(op text,payload jsonb default '{}') returns jsonb language sql security invoker set search_path=''
  as $$select mk_office.signing(op,payload)$$;
revoke all on function public.mk_group_sign(text,jsonb) from public,anon;
grant execute on function public.mk_group_sign(text,jsonb) to authenticated;
notify pgrst,'reload schema';
