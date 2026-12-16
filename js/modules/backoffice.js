import {A,el,panel,field} from './suite.js';
import {money,ref,salesPDF} from './sales-pdf.js';
const labels={support:'Handle assigned tickets',quotes:'Prepare quotations',approve:'Approve and issue quotations',finance:'Invoices, payments and reports'};
const row=p=>el(p,'div','','mk-row'),box=p=>el(p,'article'),hint=(p,t)=>el(p,'p',t,'muted');
const dateIn=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const date=s=>new Date(s).toLocaleString();
const office=A.$('#homeBackOffice'),support=A.$('#homeTickets');
async function request(actor,op,payload={}){
  const c=window.MukorobSupabase?.client;
  function verify(){
    if(!c||!actor?.authUserId||actor.authProvider!=='supabase'||actor!==A.state.auth.user||!navigator.onLine)
      throw Error('Sign in online with your central account.');
  }
  verify();
  const {data:session}=await c.auth.getSession();
  verify();if(session?.session?.user?.id!==actor.authUserId)throw Error('Reconnect your central account.');
  const {data,error}=await c.rpc('mk_office_request',{op,payload});
  verify();
  if(error)throw Error(error.code==='23505'?'This reference is already in use. Check the latest record.':error.message);
  if(!data||typeof data!=='object')throw Error('Back Office is unavailable. Reconnect and retry.');
  return data;
}
let openPanel=null;
async function refresh(){
  const actor=A.state.auth.user;
  office.hidden=support.hidden=true;
  if(actor?.authProvider!=='supabase'||!navigator.onLine)return;
  support.hidden=false;
  try{
    const info=await request(actor,'access');
    if(actor===A.state.auth.user)office.hidden=!info.owner&&!info.scopes?.length;
  }catch{if(openPanel?.open)openPanel.close();}
}
window.addEventListener('mukorob:auth-changed',refresh);
window.addEventListener('online',refresh);
window.addEventListener('offline',()=>{openPanel?.close();refresh();});
refresh();
office.onclick=()=>launch(false);support.onclick=()=>launch(true);
async function launch(mine){
  if(openPanel?.open)return;
  const {d,actor,body,btn,page,run,status,nav,ensure}=panel(mine?'My tickets':'Back Office',mine?'Mukorob support':'Bradz Trading Enterprises CC');
  openPanel=d;
  let rights;
  const rpc=async(op,args)=>{ensure();const data=await request(actor,op,args);ensure();return data;};
  const allowed=k=>rights.scopes.includes(k);
  const menu=(name,fn)=>btn(nav,name,fn);
  const dataCard=(parent,label,value)=>{const card=box(parent);el(card,'small',label);el(card,'strong',value);};
  const finish=(title,text)=>{page(title);el(body,'p',text);btn(body,'Return to dashboard',()=>d.close());};
  const pager=(offset,n,fn)=>{
    const bar=row(body);
    if(offset)btn(bar,'Previous',()=>fn(offset-50));
    if(n===50)btn(bar,'Next',()=>fn(offset+50));
    if(!n)hint(body,'No matching records.');
  };
  async function list(title,op,scope,render,actions,offset=0,search=''){
    const rows=await rpc(op,{scope,offset,search});
    page(title);
    const reload=(n,s=search)=>list(title,op,scope,render,actions,n,s);
    const buttons=row(body);actions?.(buttons);
    const query=field(buttons,'Search records',search,'search');
    const go=btn(buttons,'Search',()=>reload(0,query.value));
    query.onkeydown=e=>{if(e.key==='Enter')go.click();};
    for(const r of rows)render(r);
    pager(offset,rows.length,reload);
  }
  async function overview(){
    const data=await rpc('overview');
    page('Overview','Business overview');
    const grid=el(body,'div','','mk-grid');
    for(const [label,value] of [['Active accounts',data.accounts],['Active companies',data.companies],['Seen today · UTC',data.today],['Unresolved tickets',data.tickets]])dataCard(grid,label,value);
    const group=box(body);el(group,'h4','Central administration');
    const buttons=row(group);
    for(const [label,id] of [['Registered users','homeUsers'],['Companies','homeCompanies'],['Settings','homeSettings']])
      btn(buttons,label,()=>{d.close();A.$('#'+id).click();});
    el(group,'h4','Subscriptions · Free Testing Mode');
    hint(group,'Account billing is off. No payment collection is enabled.');
    for(const [name,count] of Object.entries(data.subscriptions))el(group,'p',name+' · '+count);
    el(group,'h4','Sales documents');hint(group,'Prepare a quotation, approve its terms and issue it. Finance can convert an issued quotation to an invoice and record payments.');
  }
  async function team(offset=0){
    const people=await rpc('team',{offset});page('Team','Team access');
    hint(body,'Choose verified internal staff only. Bradz membership is checked on every request. Selecting Mukorob appoints the account to your internal team.');
    const form=box(body),inputs=row(form),user=field(inputs,'Central user ID'),group=field(inputs,'Team','Bradz','',['Bradz','Mukorob']);
    const checks=Object.entries(labels).map(([k,v])=>[k,field(form,v,false,'checkbox')]);
    async function change(name,team,scopes){
      if(!name.trim())throw Error('Enter a verified user ID.');
      if(!confirm('Replace Back Office access for '+name+' ('+team+') with '+(scopes.map(k=>labels[k]).join(', ')||'no access')+'?'))return;
      await rpc('grant',{user:name,team,scopes});await refresh();await showTeam();
    }
    btn(form,'Save access',()=>change(user.value,group.value,checks.filter(([,v])=>v.checked).map(([k])=>k)),'primary');
    for(const p of people){
      const card=box(body);el(card,'strong',p.full_name+' · '+p.user_id+' · '+p.team);
      hint(card,!p.eligible?'Inactive':p.scopes.map(k=>labels[k]).join(' · ')||'No access');
      hint(card,p.pending+' pending · '+p.resolved+' resolved');
      const bar=row(card);
      btn(bar,'Edit access',()=>{user.value=p.user_id;group.value=p.team;for(const [k,v] of checks)v.checked=p.scopes.includes(k);user.focus();body.scrollTop=0;});
      if(p.scopes.length)btn(bar,'Revoke access',()=>change(p.user_id,p.team,[]));
    }
    pager(offset,people.length,team);
  }
  async function showTeam(){await team();}
  async function audit(offset=0){
    const data=await rpc('audit',{offset});page('Audit','Back Office activity');
    for(const e of data){
      const card=box(body);el(card,'strong',e.user_id+' · '+e.event);hint(card,date(e.at)+' · '+(e.target||''));
    }
    pager(offset,data.length,audit);
  }
  const ticketList=()=>list('Tickets','tickets',mine?'mine':'staff',t=>{
    const card=box(body);el(card,'strong','#'+t.id+'  '+t.subject);hint(card,[t.state,t.requester,t.assignee,date(t.changed)].filter(Boolean).join(' · '));
    btn(card,'Open conversation',()=>thread(t));
  },bar=>{
    if(mine)btn(bar,'New ticket',()=>{
      page('Tickets','New support request');
      const subject=field(body,'Subject'),message=field(body,'Message','','area');
      hint(body,'Leave out passwords, private documents and payment details.');
      btn(body,'Send request',async()=>{await rpc('ticket',{subject:subject.value,message:message.value});await ticketList();},'primary');
    },'primary');
  });
  async function thread(t,offset=0){
    const messages=await rpc('thread',{id:t.id,offset});
    page('Tickets','#'+t.id+' · '+t.subject);
    const bar=row(body);btn(bar,'All tickets',ticketList);
    if(!mine){
      const state=field(bar,'Status',t.state,'',['Open','In progress','Resolved']);
      btn(bar,'Update status',async()=>{await rpc('status',{id:t.id,state:state.value});await ticketList();});
      if(rights.owner){
        const person=field(bar,'Agent user ID',t.assignee||'');
        btn(bar,'Assign',async()=>{await rpc('assign',{id:t.id,user:person.value});await ticketList();});
      }
    }
    const reply=field(body,'Reply','','area');
    btn(body,'Send reply',async()=>{await rpc('reply',{id:t.id,message:reply.value});await thread(t);},'primary');
    for(const msg of messages){
      const card=box(body);hint(card,(msg.own?'You':msg.customer?'Customer':'Support')+' · '+date(msg.created));el(card,'p',msg.body);
    }
    pager(offset,messages.length,n=>thread(t,n));
  }
  function customer(c={}){
    page('Customers',c.id?'Edit customer':'New customer');
    const name=field(body,'Customer name',c.name),contact=field(body,'Contact and address',c.contact,'area');
    btn(body,'Save customer',async()=>{
      const details={...c,name:name.value,contact:contact.value};
      const result=await rpc('customer',details);
      page('Customers','Customer saved');el(body,'p',details.name);
      btn(body,'New quotation',()=>draft({...details,id:result.id}),'primary');btn(body,'All customers',()=>customers());
    },'primary');
  }
  const customers=(copy)=>list('Customers','customers','',c=>{
    const card=box(body);el(card,'strong',c.name);hint(card,c.contact);
    const bar=row(card);
    if(allowed('quotes')){
      btn(bar,copy?'Use this customer':'New quotation',()=>draft(c,copy));
      btn(bar,'Edit customer',()=>customer(c));
    }
  },bar=>{if(allowed('quotes'))btn(bar,'New customer',()=>customer(),'primary');});
  function draft(c,doc={}){
    page('Quotations',(doc.id?'Revise '+ref('Quote',doc.id):'New quotation')+' · '+c.name);
    const top=row(body);
    const currency=field(top,'Currency',doc.currency||'NAD','',['NAD','USD']);
    const vat=field(top,'VAT %',doc.vat??0,'number'),until=field(top,'Valid through',doc.valid_until||dateIn(30),'date');
    const items=el(body,'div'),entries=[];
    const controls=row(body),summary=el(body,'p','','mk-total');
    function totals(){
      const sub=entries.reduce((s,i)=>s+Math.round(Math.round(+i.qty.value*1000)*Math.round(+i.price.value*100)/1000),0);
      const tax=Math.round(sub*Math.round(+vat.value*100)/10000);
      summary.textContent='Subtotal '+money(sub,currency.value)+'   ·   VAT '+money(tax,currency.value)+'   ·   Total '+money(sub+tax,currency.value);
    }
    function add(item={}){
      if(entries.length>=120)throw Error('Maximum 120 items.');
      const line=el(items,'div','','mk-line');
      const name=field(line,'Description / unit',item.name||''),qty=field(line,'Quantity',item.qty??1,'number'),price=field(line,'Unit price',item.price??'','number');
      name.maxLength=180;qty.min='0.001';qty.step='0.001';price.min=vat.min='0';price.step=vat.step='.01';vat.max='100';
      const result=el(line,'span'),entry={name,qty,price};entries.push(entry);
      const update=()=>{result.textContent=(Math.round(Math.round(+qty.value*1000)*Math.round(+price.value*100)/1000)/100).toFixed(2);totals();};
      qty.oninput=price.oninput=update;
      btn(line,'Remove',()=>{line.remove();entries.splice(entries.indexOf(entry),1);totals();});update();
    }
    vat.oninput=currency.onchange=totals;
    for(const item of doc.items||[{}])add(item);
    btn(controls,'Add line',()=>add());
    const terms=field(body,'Terms, delivery and payment instructions',doc.terms||'','area');terms.maxLength=2000;
    hint(body,'Use only authorised terms. Unsaved changes stay on this screen until you leave.');
    btn(body,'Save draft',async()=>{
      if(!entries.length||entries.some(i=>!i.name.value.trim()||!i.price.value||!i.qty.value)||!until.value)throw Error('Complete the line items and expiry date.');
      const result=await rpc('save',{id:doc.id,revision:doc.revision,customer:c.id,currency:currency.value,until:until.value,
        vat:Number(vat.value),terms:terms.value,items:entries.map(i=>({name:i.name.value,qty:Number(i.qty.value),price:Number(i.price.value)}))});
      await detail(result.id);
    },'primary');
  }
  const sales=kind=>list(kind==='Quote'?'Quotations':'Invoices','sales',kind,r=>{
    const card=box(body),bar=row(card);
    const info=el(bar,'div');el(info,'strong',ref(kind,r.id)+'  ·  '+r.client);hint(info,r.state+'  ·  '+r.created);
    el(bar,'strong',money(r.total,r.currency));btn(bar,'View',()=>detail(r.id));
  },bar=>{if(kind==='Quote'&&allowed('quotes'))btn(bar,'New quotation',()=>customers(),'primary');});
  async function detail(id){
    const doc=await rpc('detail',{id});
    const quote=doc.kind==='Quote',num=ref(doc.kind,id);
    const cash=v=>money(v,doc.currency);
    page(quote?'Quotations':'Invoices',num+' · '+doc.client);
    hint(body,doc.contact);
    el(body,'p',doc.state+' · '+(quote?'Valid until ':'Due ')+doc.valid_until);
    const table=box(body);
    for(const i of doc.items){
      const line=row(table);el(line,'div',i.name);el(line,'span',i.qty+' × '+i.price.toFixed(2));el(line,'strong',cash(i.amount));
    }
    el(body,'p','VAT '+cash(doc.total-doc.subtotal)+' · Total '+cash(doc.total),'mk-total');
    el(body,'p',doc.terms);
    const bar=row(body);
    const transition=async(op,extra={})=>{
      if(!confirm('Confirm '+op+' for '+num+' · '+cash(doc.total)+'?'))return;
      const changed=await rpc(op,{id,revision:doc.revision,...extra});
      await detail(changed.id);
    };
    async function exportFile(receiptId){
      const fresh=await rpc('export',{id});
      const file=await salesPDF(fresh,fresh.payments.find(p=>p.id===receiptId));
      ensure();await A.saveBytesAs(file.bytes,file.name);
    }
    if(quote){
      if(allowed('quotes')){
        if(doc.state==='Draft')btn(bar,'Edit draft',()=>draft({id:doc.customer,name:doc.client},doc));
        btn(bar,'Reuse for customer',()=>customers({currency:doc.currency,vat:doc.vat,items:doc.items,terms:doc.terms}));
      }
      if(allowed('approve')){
        if(doc.state==='Draft')btn(bar,'Approve',()=>transition('approve'),'primary');
        if(doc.state==='Approved'){
          btn(bar,'Return to draft',()=>transition('return'));
          btn(bar,'Issue quotation',()=>transition('issue'),'primary');
        }
        if(['Issued','Invoiced'].includes(doc.state))btn(bar,'Download quotation PDF',()=>exportFile(),'primary');
      }
      if(doc.state==='Issued'&&allowed('finance')){
        const b=box(body),until=field(b,'Invoice due date',dateIn(30),'date'),terms=field(b,'Invoice terms',doc.terms,'area');
        btn(b,'Create invoice',()=>transition('invoice',{until:until.value,terms:terms.value}));
      }
    }else{
      btn(bar,'Download invoice PDF',()=>exportFile(),'primary');
      const balance=doc.total-doc.payments.reduce((s,r)=>s+r.amount,0);
      el(body,'h4','Balance · '+cash(balance));
      for(const p of doc.payments){
        const r=row(body);el(r,'div',p.created+' · '+p.reference+' · '+cash(p.amount));
        btn(r,'Receipt '+ref('Receipt',p.id),()=>exportFile(p.id));
      }
      if(balance>0){
        const b=box(body);hint(b,'Record money already received. No card or bank charge will be made.');
        const amount=field(b,'Payment amount',(balance/100).toFixed(2),'number'),reference=field(b,'Payment reference');amount.step='.01';
        btn(b,'Record payment',async()=>{
          if(!/^\d+(\.\d{1,2})?$/.test(amount.value)||!reference.value.trim()||Number(amount.value)<=0)throw Error('Enter a positive payment and reference.');
          const received=Math.round(Number(amount.value)*100);
          if(!confirm('Record '+cash(received)+' received on '+num+'? Verify the amount before saving.'))return;
          await rpc('payment',{id,revision:doc.revision,amount:received,reference:reference.value});await detail(id);
        });
      }
    }
  }
  async function reports(){
    const rows=await rpc('reports');page('Reports','Invoicing and payments');
    hint(body,'All issued invoices and recorded receipts, grouped by currency. These figures do not include subscription charges.');
    if(!rows.length)hint(body,'No invoices yet.');
    else btn(body,'Download sales report',async()=>{
      const file=await salesPDF({kind:'Report',date:dateIn(0),rows:await rpc('reports')});
      ensure();await A.saveBytesAs(file.bytes,file.name);
    });
    for(const r of rows){
      el(body,'h4',r.currency+' · '+r.invoices+' invoices');
      const grid=el(body,'div','','mk-grid');
      for(const key of ['Billed','Paid','Outstanding','Overdue'])dataCard(grid,key,money(r[key.toLowerCase()],r.currency));
    }
  }
  await run(async()=>{
    rights=await rpc('access');
    if(mine){await ticketList();return;}
    if(!rights.owner&&!rights.scopes.length){office.hidden=true;finish('Access restricted','Contact the central owner.');return;}
    if(rights.owner)menu('Overview',overview);
    const trading=['quotes','approve','finance'].some(allowed);
    if(trading){menu('Customers',()=>customers());menu('Quotations',()=>sales('Quote'));}
    if(allowed('finance')){menu('Invoices',()=>sales('Invoice'));menu('Reports',reports);}
    if(allowed('support'))menu('Tickets',ticketList);
    if(rights.owner){menu('Team',showTeam);menu('Audit',()=>audit());}
    if(rights.owner)await overview();else if(trading)await sales('Quote');else await ticketList();
    const timer=setInterval(async()=>{
      if(!d.open){clearInterval(timer);return;}
      try{const current=await rpc('access');if(JSON.stringify(current)!==JSON.stringify(rights))throw Error();}
      catch{d.close();refresh();}
    },60000);
    d.addEventListener('close',()=>clearInterval(timer),{once:true});
  });
}
