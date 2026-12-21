import {A,el,panel,field} from './suite.js';
import {money,ref,salesPDF,salesRef} from './sales-pdf.js';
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
    if(actor===A.state.auth.user)office.hidden=!info.owner&&!info.scopes?.length&&!info.companies?.length;
  }catch{if(openPanel?.open)openPanel.close();}
}
window.addEventListener('mukorob:auth-changed',refresh);
window.addEventListener('online',refresh);
window.addEventListener('offline',()=>{openPanel?.close();refresh();});
refresh();
office.onclick=()=>launch(false);support.onclick=()=>launch(true);
async function launch(mine){
  if(openPanel?.open)return;
  const {d,actor,body,btn,page,run,status,nav,ensure}=panel(mine?'My tickets':'Back Office',mine?'Mukorob support':'Commercial workspace');
  openPanel=d;
  let rights,organization,brand={},companyChoices=[];
  const rpc=async(op,args={})=>{ensure();const data=await request(actor,op,{...args,quotation_api:2,...(!mine&&organization?{organization}:{})});ensure();return data;};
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
    el(group,'h4','Sales documents');hint(group,'Prepare, approve and issue quotations. Only authorised standard quotations can become invoices. Unit price quotations never establish an order total.');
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
  const rateOnly=doc=>doc.quotation_type==='unit_price';
  const valueLabel=doc=>rateOnly(doc)?'Unit rates only':money(doc.total,doc.currency);
  const unitOptions=['MT','kg','m²','m³','m','L','piece','block','slab','bag','pallet','container','load','hour','day','month'];
  const reviewFields=[['units_verified','Units and specifications verified'],['rates_verified','Rates verified'],
    ['disclosure_authorized','Permission to disclose rates'],['seller_authority','Seller authority verified'],
    ['invoice_authority','Separate authority to invoice goods (standard quotes only)']];
  const disclosureText='Bradz Trading Enterprises CC facilitates buyer introductions for the supply side. The authorised seller confirms availability, specifications and final terms. This quotation creates no purchase obligation and does not authorise payment.';
  async function loadBrand(){brand=rights.quotations_v2?await rpc('branding'):{};}
  async function brandSettings(){
    await loadBrand();page('Branding','Company quotation identity');
    hint(body,brand.name+' · Settings affect new drafts and revisions only.');
    const fields={};for(const [key,title] of [['registered','Registration details'],['contact','Registered contact and address'],
      ['signatory','Signatory'],['designation','Signatory title'],['delivery','Default delivery terms'],
      ['disclosure','Default agency disclosure'],['accent','Accent colour (#RRGGBB)']])fields[key]=field(body,title,brand[key]||'',key==='disclosure'?'area':'text');
    let logo=brand.logo||'';
    const upload=field(body,'Company logo (PNG or JPEG, maximum 60 KB)','','file');upload.accept='image/png,image/jpeg';
    upload.onchange=async()=>{try{logo=await imageData(upload.files[0],60000);status.textContent='Logo selected.';}catch(e){status.textContent=e.message;upload.value='';}};
    btn(body,'Clear custom logo',()=>{logo='';upload.value='';});
    btn(body,'Save branding',async()=>{await rpc('save_branding',{branding:{...Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value])),logo}});await brandSettings();},'primary');
  }
  async function imageData(file,max){
    if(!file||!['image/png','image/jpeg'].includes(file.type)||file.size>max)throw Error('Select a PNG or JPEG within the stated size.');
    const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file);});
    const img=new Image();img.src=data;await img.decode();return data;
  }
  async function companyAccess(){
    const companies=await rpc('tenant_admin');page('Company access','Authorise another company');
    if(!companies.length){hint(body,'No other active companies.');return;}
    hint(body,'Only verified active members can receive sales scopes. This does not grant access to Bradz records.');
    const target=field(body,'Company',companies[0].id,'',companies.map(c=>[c.id,c.name])),user=field(body,'Central user ID');
    const checks=Object.entries(labels).filter(([k])=>k!=='support').map(([k,v])=>[k,field(body,v,false,'checkbox')]);
    btn(body,'Replace company access',async()=>{
      if(!confirm('Replace the specified member’s sales access in this company? No checked scopes revokes access.'))return;
      await rpc('tenant_grant',{target_organization:target.value,user:user.value,scopes:checks.filter(([,v])=>v.checked).map(([k])=>k)});
      hint(body,'Company access updated. The member must reopen Back Office.');
    },'primary');
  }
  function draft(c,doc={}){
    const linked=!!doc.rate_source;
    const editing=!!doc.id;
    page('Quotations',(editing?'Edit '+salesRef(doc):doc.revision_of?'New linked revision':'New quotation')+' · '+c.name);
    const top=row(body);
    const mode=field(top,'Quotation type',doc.quotation_type||'standard','',[['standard','Standard quotation'],['unit_price','Unit price quotation']]);
    mode.disabled=linked||!rights.quotations_v2;
    const pricing=field(top,'Pricing status',doc.pricing_status||'confirmed','',[['indicative','Indicative'],['confirmed','Confirmed']]);
    const currency=field(top,'Currency',doc.currency||'NAD','',['NAD','USD']);currency.disabled=linked;
    const vat=field(top,'VAT %',doc.vat??'','number'),until=field(top,'Valid through',doc.valid_until||dateIn(30),'date');
    if(!doc.quotation_type)vat.value=doc.vat??0;
    const indicator=el(body,'p','','mk-rate-banner');
    const columnHead=el(body,'div','','mk-quote-columns');
    const columnLabels=['Product','Category','Specification','Unit','Quantity','Rate'];
    const headings=columnLabels.map(label=>el(columnHead,'strong',label));
    const items=el(body,'div','','mk-quote-lines'),entries=[];
    const controls=row(body),summary=el(body,'p','','mk-total'),warn=el(body,'p','','mk-quote-warning');
    const duplicateAck=field(body,'I confirm equivalent lines are intentional',false,'checkbox');
    const commercial=doc.commercial||{};
    const delivery=field(body,'Delivery terms',commercial.delivery??brand.delivery??'');
    const taxBasis=field(body,'Tax basis note',commercial.tax_basis||'');
    const disclosure=field(body,'Agency disclosure',commercial.disclosure??brand.disclosure??'','area');
    const signatory=field(row(body),'Signatory',commercial.signatory??brand.signatory??'');
    const designation=field(signatory.parentElement.parentElement,'Signatory title',commercial.designation??brand.designation??'');
    const facilitator=field(body,'Issuing company acts as facilitator / introducer',!!commercial.facilitator,'checkbox');
    const terms=field(body,'Terms, delivery and payment instructions',doc.terms||'','area');terms.maxLength=2000;
    const privateBox=box(body);el(privateBox,'h4','Private commercial review');
    hint(privateBox,'Internal only. Verify every remaining line; remove any unconfirmed line before approval. Review does not authorise payment.');
    const review=doc.commercial_review||{};
    const supplierReference=field(privateBox,'Supplier reference',review.supplier_reference||'');
    const supplierDate=field(privateBox,'Supplier confirmation date',review.supplier_date||'','date');
    const supplierValidity=field(privateBox,'Supplier rates valid through',review.valid_until||'','date');
    const checks=reviewFields.map(([key,label])=>[key,field(privateBox,label,review[key]===true,'checkbox')]);
    const notes=field(privateBox,'Private review notes',review.notes||'','area');
    let current=mode.value;
    function invalidateReview(){checks.forEach(([,v])=>v.checked=false);}
    for(const f of [pricing,until,delivery,taxBasis,disclosure,terms,supplierReference,supplierDate,supplierValidity])f.addEventListener('input',invalidateReview);
    function duplicateKeys(){
      const seen=new Set();let duplicate=false;
      for(const i of entries){const k=[i.name.value,i.spec.value,readUnit(i)].map(v=>v.trim().toLowerCase().replace(/\s+/g,' ')).join('|');if(seen.has(k))duplicate=true;seen.add(k);}
      return duplicate;
    }
    function readUnit(i){return i.unit.value==='custom'?i.custom.value.trim():i.unit.value;}
    function totals(reset=false){
      const unit=current==='unit_price';
      if(reset)duplicateAck.checked=false;
      const duplicate=unit&&duplicateKeys();
      warn.textContent=duplicate?'Equivalent product/specification/unit lines detected. Review, correct or acknowledge legitimate variants.':'';
      duplicateAck.parentElement.hidden=!duplicate;
      if(unit){summary.textContent='Unit rates only';return;}
      if(entries.some(i=>!i.qty.value||Number(i.qty.value)<=0||i.price.value==='')||vat.value===''){summary.textContent='Complete quantities, rates and VAT to calculate the order value.';return;}
      const sub=entries.reduce((v,i)=>v+Math.round(Math.round(+i.qty.value*1000)*Math.round(+i.price.value*100)/1000),0);
      const tax=Math.round(sub*Math.round(+vat.value*100)/10000);
      summary.textContent='Subtotal '+money(sub,currency.value)+'   ·   VAT '+money(tax,currency.value)+'   ·   Total '+money(sub+tax,currency.value);
    }
    function setMode(){
      const unit=current==='unit_price';
      indicator.hidden=!unit;indicator.textContent='Unit rates only — quantities and order totals do not apply.';
      vat.parentElement.hidden=unit;taxBasis.parentElement.hidden=!unit;
      terms.parentElement.firstChild.textContent=unit?'Customer-facing non-payment terms':'Terms, delivery and payment instructions';
      privateBox.hidden=!(unit||linked||doc.reused_from||facilitator.checked);
      const invoiceCheck=checks.find(([k])=>k==='invoice_authority')[1];invoiceCheck.parentElement.hidden=unit;if(unit)invoiceCheck.checked=false;
      columnHead.classList.toggle('rate-only',unit);headings[4].hidden=unit;
      items.classList.toggle('rate-only',unit);
      for(const i of entries){
        i.qty.parentElement.hidden=unit;i.amount.hidden=unit;i.price.min=unit?'0.01':'0';
        i.category.parentElement.hidden=false;
        i.spec.parentElement.hidden=false;
        i.unit.parentElement.hidden=false;
        i.custom.parentElement.hidden=i.unit.value!=='custom'||i.unit.parentElement.hidden;
        i.update(false);
      }
      totals();
    }
    mode.onchange=()=>{
      if(mode.value===current)return;
      if(entries.some(i=>i.name.value||i.price.value)&&!confirm(mode.value==='unit_price'?'Switch to unit rates? Quantities, VAT and order/payment terms will be cleared from this unsaved draft. Rates and product details are preserved.':'Switch to standard? Enter explicit quantities and VAT before saving.')){mode.value=current;return;}
      current=mode.value;
      for(const i of entries)i.qty.value='';
      vat.value='';terms.value='';checks.forEach(([,v])=>v.checked=false);
      setMode();
    };
    facilitator.onchange=()=>{invalidateReview();setMode();};
    function add(item={}){
      if(entries.length>=120)throw Error('Maximum 120 items.');
      const line=el(items,'article','','mk-quote-line');
      const name=field(line,'Description / unit',item.name||'');
      const category=field(line,'Product category',item.category||'');
      const spec=field(line,'Specification (grade, dimensions, finish)',item.specification||'');
      const customUnit=item.unit&&!unitOptions.includes(item.unit);
      const unit=field(line,'Unit of measure',customUnit?'custom':item.unit||'','',[['','Select unit'],...unitOptions,['custom','Custom unit']]);
      const custom=field(line,'Custom unit',customUnit?item.unit:'');
      const qty=field(line,'Quantity',item.qty??(current==='standard'&&!linked&&!editing&&!doc.items?1:''),'number'),price=field(line,'Unit price',item.price??'','number');
      for(const [i,f] of [name,category,spec,unit,qty,price].entries())f.parentElement.classList.add('mk-core-field','mk-core-'+i);
      custom.parentElement.classList.add('mk-unit-custom');
      name.maxLength=180;category.maxLength=120;spec.maxLength=400;custom.maxLength=40;
      qty.min='0.001';qty.step='0.001';price.min=vat.min='0';price.step=vat.step='.01';vat.max='100';
      const amount=el(line,'span','','mk-line-amount');
      const entry={name,category,spec,unit,custom,qty,price,amount,line,source_index:item.source_index,thumbnail:item.thumbnail||''};entries.push(entry);
      const thumb=el(line,'img');thumb.alt='Product thumbnail';thumb.className='mk-product-thumb';thumb.hidden=!entry.thumbnail;if(entry.thumbnail)thumb.src=entry.thumbnail;
      if(!linked){
        const upload=field(line,'Optional thumbnail (PNG/JPEG, max 12 KB)','','file');upload.parentElement.classList.add('mk-thumb-upload');upload.accept='image/png,image/jpeg';
        upload.onchange=async()=>{try{entry.thumbnail=await imageData(upload.files[0],12000);thumb.src=entry.thumbnail;thumb.hidden=false;}catch(e){status.textContent=e.message;upload.value='';}};
        btn(line,'Clear thumbnail',()=>{entry.thumbnail='';thumb.removeAttribute('src');thumb.hidden=true;upload.value='';}).classList.add('mk-thumb-clear');
      }
      const update=(reset=true)=>{if(reset)invalidateReview();amount.textContent=current==='unit_price'?'':!qty.value||price.value===''?'':money(Math.round(Math.round(+qty.value*1000)*Math.round(+price.value*100)/1000),currency.value);totals(reset);};
      entry.update=update;
      name.oninput=category.oninput=spec.oninput=custom.oninput=qty.oninput=price.oninput=()=>update();
      unit.onchange=()=>{custom.parentElement.hidden=unit.value!=='custom';update();};
      const buttons=row(line);
      function move(delta){const i=entries.indexOf(entry),j=i+delta;if(j<0||j>=entries.length)return;const other=entries[j];entries.splice(i,1);entries.splice(j,0,entry);if(delta<0)items.insertBefore(line,other.line);else items.insertBefore(other.line,line);}
      btn(buttons,'Move up',()=>move(-1));btn(buttons,'Move down',()=>move(1));
      btn(buttons,'Remove',()=>{line.remove();entries.splice(entries.indexOf(entry),1);totals(true);});
      if(linked){for(const f of [name,category,spec,unit,custom,price])f.disabled=true;}
      setMode();
    }
    vat.oninput=()=>{invalidateReview();totals();};currency.onchange=()=>{invalidateReview();entries.forEach(i=>i.update(false));};
    for(const item of doc.items||[{}])add(item);
    if(!linked)btn(controls,'Add line',()=>add());
    if(brand.bradz_logo&&!linked)btn(controls,'Apply Bradz marble terms',()=>{
      if(!confirm('Apply Bradz marble FOB terms and agency disclosure to this draft?'))return;
      delivery.value='FOB Port of Walvis Bay, Namibia — Incoterms® 2020';disclosure.value=disclosureText;facilitator.checked=true;invalidateReview();setMode();
    });
    hint(body,'Save only authorised customer-facing terms. Private supplier references and review are not printed.');
    function payload(){
      const unit=current==='unit_price';
      if(!entries.length||entries.some(i=>!i.name.value.trim()||i.price.value===''||!i.price.validity.valid||(unit&&!readUnit(i))||(!unit&&(!i.qty.value||!i.qty.validity.valid)))||!until.value||(!unit&&(vat.value===''||!vat.validity.valid)))throw Error('Complete valid item descriptions, prices, units or quantities, tax and expiry.');
      if(unit&&duplicateKeys()&&!duplicateAck.checked)throw Error('Review equivalent lines before continuing.');
      return {id:doc.id,revision:doc.revision,customer:c.id,currency:currency.value,until:until.value,quotation_type:current,pricing_status:pricing.value,
        ...(doc.revision_of&&!editing?{revision_of:doc.revision_of}:{}),...(doc.reused_from&&!editing?{reused_from:doc.reused_from}:{}),...(linked?{rate_source:doc.rate_source}:{}),
        ...(unit?{}:{vat:Number(vat.value)}),terms:terms.value,delivery:delivery.value,tax_basis:taxBasis.value,
        disclosure:disclosure.value,signatory:signatory.value,designation:designation.value,facilitator:facilitator.checked,
        duplicates_acknowledged:duplicateAck.checked,
        commercial_review:{supplier_reference:supplierReference.value,supplier_date:supplierDate.value,valid_until:supplierValidity.value,notes:notes.value,
          ...Object.fromEntries(checks.map(([k,v])=>[k,v.checked]))},
        items:entries.map(i=>({name:i.name.value,category:i.category.value,specification:i.spec.value,unit:readUnit(i),price:Number(i.price.value),...(i.thumbnail?{thumbnail:i.thumbnail}:{}),...(unit?{}:{qty:Number(i.qty.value)}),...(linked?{source_index:i.source_index}:{})}))};
    }
    async function pdfPreview(){
      const data=payload(),unit=current==='unit_price';
      const lines=data.items.map(i=>unit?i:{...i,amount:Math.round(Math.round(i.qty*1000)*Math.round(i.price*100)/1000)});
      const sub=unit?null:lines.reduce((sum,i)=>sum+i.amount,0);
      const preview={kind:'Quote',id:doc.id||0,client:c.name,contact:c.contact||doc.contact||'',currency:data.currency,
        created:dateIn(0),valid_until:data.until,quotation_type:current,pricing_status:pricing.value,state:'Draft',items:lines,vat:unit?null:data.vat,
        subtotal:sub,total:unit?null:sub+Math.round(sub*Math.round(data.vat*100)/10000),terms:data.terms,branding:brand,
        commercial:{delivery:data.delivery,tax_basis:data.tax_basis,disclosure:data.disclosure,signatory:data.signatory,designation:data.designation}};
      await showPreview(preview);
    }
    btn(body,'Preview PDF',pdfPreview);
    btn(body,'Save draft',async()=>{const result=await rpc('save',payload());await detail(result.id);},'primary');
    setMode();
  }
  async function showPreview(doc){
    const file=await salesPDF({...doc,preview:true});ensure();
    const pdf=await window.pdfjsLib.getDocument({data:file.bytes.slice()}).promise;
    ensure();
    const preview=el(body,'article');el(preview,'h4','PDF preview · Not for issue');
    const tools=row(preview),counter=el(tools,'span'),canvas=el(preview,'canvas');canvas.title='Quotation PDF preview';canvas.className='mk-quote-preview';
    let pageNo=1,closed=false;
    const close=()=>{if(!closed){closed=true;pdf.destroy().catch(()=>{});}preview.remove();};
    const prev=btn(tools,'Previous page',()=>render(pageNo-1)),next=btn(tools,'Next page',()=>render(pageNo+1));
    btn(tools,'Close preview',close);
    async function render(n){
      if(closed||n<1||n>pdf.numPages)return;
      const pg=await pdf.getPage(n);ensure();const vp=pg.getViewport({scale:1.5});
      canvas.width=Math.ceil(vp.width);canvas.height=Math.ceil(vp.height);
      await pg.render({canvasContext:canvas.getContext('2d'),viewport:vp}).promise;
      pageNo=n;counter.textContent='Page '+pageNo+' of '+pdf.numPages;prev.disabled=pageNo===1;next.disabled=pageNo===pdf.numPages;
    }
    d.addEventListener('close',close,{once:true});
    try{await render(1);preview.scrollIntoView({block:'start'});}catch(e){close();throw e;}
  }
  function convertRates(doc){
    page('Quotations','Create quantity quotation · '+salesRef(doc));
    hint(body,'Select requested lines. Enter the actual quantities and explicit tax rate in the next step. The source quotation stays unchanged.');
    const selected=doc.items.map((i,index)=>[i,index,field(body,i.name+' · '+i.specification+' · '+i.unit,true,'checkbox')]);
    btn(body,'Continue to quantity draft',()=>{
      const lines=selected.filter(([, ,v])=>v.checked).map(([i,index])=>({...i,qty:'',source_index:index}));
      if(!lines.length)throw Error('Select at least one line.');
      draft({id:doc.customer,name:doc.client,contact:doc.contact},{rate_source:doc.id,quotation_type:'standard',pricing_status:doc.pricing_status,
        currency:doc.currency,items:lines,commercial:doc.commercial,terms:'',valid_until:doc.valid_until});
    },'primary');
  }
  const sales=kind=>list(kind==='Quote'?'Quotations':'Invoices','sales',kind,r=>{
    const card=box(body),bar=row(card);
    const info=el(bar,'div');el(info,'strong',salesRef(r)+'  ·  '+r.client);hint(info,r.state+'  ·  '+r.created);
    el(bar,'strong',valueLabel(r));btn(bar,'View',()=>detail(r.id));
  },bar=>{if(kind==='Quote'&&allowed('quotes'))btn(bar,'New quotation',()=>customers(),'primary');});
  async function detail(id){
    const doc=await rpc('detail',{id});
    const quote=doc.kind==='Quote',num=salesRef(doc),unit=rateOnly(doc);
    const cash=v=>money(v,doc.currency);
    page(quote?'Quotations':'Invoices',num+' · '+doc.client);
    hint(body,doc.contact);
    el(body,'p',doc.state+' · '+(quote?(doc.pricing_status==='indicative'?'Indicative · ':'Confirmed · ')+'Valid until ':'Due ')+doc.valid_until);
    const table=box(body);
    let category=null;
    const lines=unit?Array.from(new Set(doc.items.map(i=>i.category||'Products'))).flatMap(cat=>doc.items.filter(i=>(i.category||'Products')===cat)):doc.items;
    for(const i of lines){
      if(unit&&(i.category||'Products')!==category){category=i.category||'Products';el(table,'h4',category);}
      const line=row(table);el(line,'div',i.name+(i.specification?' · '+i.specification:''));
      if(unit)el(line,'strong',doc.currency+' '+Number(i.price).toFixed(2)+' / '+i.unit);
      else{el(line,'span',i.qty+' × '+Number(i.price).toFixed(2)+(i.unit?' / '+i.unit:''));el(line,'strong',cash(i.amount));}
    }
    if(unit){el(body,'p','Unit rates only','mk-total');hint(body,'Prices are per unit. Order value will be confirmed once quantities and specifications are agreed.');}
    else el(body,'p','VAT '+cash(doc.total-doc.subtotal)+' · Total '+cash(doc.total),'mk-total');
    if(doc.commercial?.delivery)el(body,'p',doc.commercial.delivery);
    if(doc.commercial?.tax_basis)el(body,'p',doc.commercial.tax_basis);
    if(doc.commercial?.disclosure)el(body,'p',doc.commercial.disclosure);
    el(body,'p',doc.terms);
    if(quote&&doc.commercial_review&&Object.keys(doc.commercial_review).length&&(unit||doc.rate_source||doc.reused_from||doc.commercial?.facilitator)){
      const review=box(body);el(review,'h4','Private commercial review');const v=doc.commercial_review;
      hint(review,[v.supplier_reference,v.supplier_date,v.valid_until].filter(Boolean).join(' · '));hint(review,v.notes||'');
      for(const [key,label] of reviewFields)el(review,'p',(v[key]?'✓ ':'Pending · ')+label);
    }
    const bar=row(body);
    const transition=async(op,extra={})=>{
      if(!confirm('Confirm '+op+' for '+num+' · '+valueLabel(doc)+'?'))return;
      const changed=await rpc(op,{id,revision:doc.revision,...extra});
      await detail(changed.id);
    };
    async function exportFile(receiptId){
      const fresh=await rpc('export',{id});
      const file=await salesPDF(fresh,fresh.payments.find(p=>p.id===receiptId));
      ensure();await A.saveBytesAs(file.bytes,file.name);
    }
    if(quote){
      if(rights.quotations_v2)btn(bar,'Preview PDF',async()=>showPreview(await rpc('preview',{id})));
      if(allowed('quotes')){
        if(doc.state==='Draft')btn(bar,'Edit draft',()=>draft({id:doc.customer,name:doc.client,contact:doc.contact},doc));
        btn(bar,'Reuse for customer',()=>customers({currency:doc.currency,vat:doc.vat,quotation_type:doc.quotation_type,pricing_status:'indicative',reused_from:doc.id,items:doc.items.map(({source_index,qty,amount,...i})=>i),commercial:{facilitator:doc.commercial?.facilitator},terms:''}));
        if(['Issued','Invoiced'].includes(doc.state))btn(bar,'Create revision',()=>draft({id:doc.customer,name:doc.client,contact:doc.contact},{...doc,id:undefined,revision:undefined,revision_of:doc.id,commercial_review:{},valid_until:dateIn(30)}));
        if(unit&&doc.state==='Issued')btn(bar,'Create quantity quotation',()=>convertRates(doc));
      }
      if(allowed('approve')){
        if(doc.state==='Draft')btn(bar,'Approve',()=>transition('approve'),'primary');
        if(doc.state==='Approved'){
          btn(bar,'Return to draft',()=>transition('return'));
          btn(bar,'Issue quotation',()=>transition('issue'),'primary');
        }
        if(['Issued','Invoiced'].includes(doc.state))btn(bar,'Download quotation PDF',()=>exportFile(),'primary');
      }
      if(!unit&&doc.state==='Issued'&&doc.pricing_status!=='indicative'&&allowed('finance')){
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
      const file=await salesPDF({kind:'Report',date:dateIn(0),branding:brand,rows:await rpc('reports')});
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
    if(!mine&&!rights.quotations_v2){finish('Database update required','This development build needs the approved quotation migration before commercial documents can be edited.');return;}
    companyChoices=rights.companies||[];
    if(!mine&&!rights.scopes.length&&companyChoices.length){organization=companyChoices[0].id;rights=await rpc('access');}
    if(mine){await ticketList();return;}
    if(!rights.owner&&!rights.scopes.length){office.hidden=true;finish('Access restricted','Contact the central owner.');return;}
    async function navigation(){
      nav.replaceChildren();
      if(companyChoices.length>1){
        const selector=field(nav,'Company',rights.organization,'',companyChoices.map(c=>[c.id,c.name]));
        selector.onchange=()=>run(async()=>{organization=selector.value;rights=await rpc('access');await navigation();});
      }
      d.querySelector('header small').textContent=companyChoices.find(c=>c.id===rights.organization)?.name||'Commercial workspace';
      if(rights.scopes.some(k=>['quotes','approve','finance'].includes(k)))await loadBrand();
      if(rights.owner)menu('Overview',overview);
    const trading=['quotes','approve','finance'].some(allowed);
    if(trading){menu('Customers',()=>customers());menu('Quotations',()=>sales('Quote'));}
    if(allowed('finance')){menu('Invoices',()=>sales('Invoice'));menu('Reports',reports);}
    if(allowed('support'))menu('Tickets',ticketList);
    if(allowed('approve'))menu('Branding',brandSettings);
    if(rights.owner){menu('Team',showTeam);menu('Company access',companyAccess);}
    if(rights.company_audit)menu('Audit',()=>audit());
    if(rights.owner)await overview();else if(trading)await sales('Quote');else await ticketList();
    }
    await navigation();
    const timer=setInterval(async()=>{
      if(!d.open){clearInterval(timer);return;}
      try{const current=await rpc('access');if(JSON.stringify(current)!==JSON.stringify(rights))throw Error();}
      catch{d.close();refresh();}
    },60000);
    d.addEventListener('close',()=>clearInterval(timer),{once:true});
  });
}
