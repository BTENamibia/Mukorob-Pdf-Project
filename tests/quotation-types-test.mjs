import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {officeDb,uid} from './office-db.mjs';
import * as PDFLib from 'pdf-lib';
import pdfjs from 'pdfjs-dist/legacy/build/pdf.js';
import {salesPDF,salesRef} from '../js/modules/sales-pdf.js';

let historic;
const {db,as,call}=await officeDb({beforeMigration:async({as,call})=>{
  await as(1);
  const c=await call('customer',{name:'Historical synthetic customer',contact:'Example'});
  const q=await call('save',{customer:c.id,currency:'NAD',vat:15,terms:'Historic terms',until:'2099-01-01',items:[{name:'Original',qty:2,price:50}]});
  await call('approve',{...q,revision:1});await call('issue',{...q,revision:2});
  historic=await call('export',q);
}});
const reject=(op,data,regex=/denied|unavailable|changed|prevents|Check|review|Verify|cannot|Remove|Select|Specify|Equivalent|inconsistent|authority|permission/i)=>assert.rejects(call(op,data),regex);
const until='2099-01-01';
const review={supplier_reference:'PRIVATE-FIXTURE-ONLY',supplier_date:'2020-01-01',valid_until:until,
  notes:'Private synthetic supplier note',units_verified:true,rates_verified:true,disclosure_authorized:true,seller_authority:true,invoice_authority:false};
const names=['Example White','Example Ivory','Example Sky'];
const lines=[...names.map(name=>({name,category:'Synthetic raw blocks',specification:'Grade B',unit:'MT',price:880})),
  ...names.map(name=>({name,category:'Synthetic slabs',specification:'20 mm',unit:'m²',price:200}))];
const number=doc=>({id:doc.id,revision:doc.revision});
async function pdfText(doc){
  globalThis.window={PDFLib};
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async path=>{assert.equal(path,'icons/bradz-letterhead.png');return new Response(readFileSync(new URL('../icons/bradz-letterhead.png',import.meta.url)));};
  try{
    const file=await salesPDF(doc);
    const pdf=await pdfjs.getDocument({data:file.bytes.slice(),useSystemFonts:true}).promise;
    const pages=[];
    for(let i=1;i<=pdf.numPages;i++)pages.push((await (await pdf.getPage(i)).getTextContent()).items.map(x=>x.str).join(' '));
    await pdf.destroy();
    return {...file,pages,text:pages.join(' ')};
  }finally{globalThis.fetch=originalFetch;}
}
try{
  await db.exec(`insert into organizations values ('${uid(6)}','Example Other Company','active');
    insert into organization_members values ('${uid(3)}','${uid(6)}',true)`);
  await as(1);
  const migrated=await call('export',{id:historic.id});
  for(const k of ['id','customer','kind','client','contact','state','revision','currency','items','vat','subtotal','total','terms','valid_until','issued'])assert.deepEqual(migrated[k],historic[k],k);
  assert.equal(migrated.branding,null);assert.equal(migrated.quotation_type,'standard');
  const c=await call('customer',{name:'Synthetic Marble Buyer',contact:'Example Customer, Doha'});
  const standard={customer:c.id,currency:'USD',vat:0,terms:'',until,items:lines.map(i=>({...i,qty:1}))};
  const q=await call('save',standard);
  let doc=await call('detail',q);
  assert.equal(doc.total,324000);
  const draft={...number(doc),customer:c.id,currency:'USD',until,quotation_type:'unit_price',pricing_status:'indicative',
    items:lines,terms:'Rates subject to acceptance.',tax_basis:'Tax treatment will be confirmed.',delivery:'FOB Port of Walvis Bay, Namibia — Incoterms® 2020',
    facilitator:true,commercial_review:review,signatory:'Test Signatory',designation:'Founder & Managing Member'};
  await reject('save',{...draft,vat:0},/Unit rates/);
  await reject('save',{...draft,items:[{...lines[0],qty:1}]},/quantities/);
  await reject('save',{...draft,items:[{...lines[0],price:-1}]},/Check/);
  await reject('save',{...draft,items:[{...lines[0],price:0}]},/positive unit rate/);
  await reject('save',{...draft,items:[{...lines[0],unit:''}]},/Specify/);
  await reject('save',{...draft,items:[lines[0],{...lines[0],name:'  EXAMPLE  White '} ]},/Equivalent/);
  await reject('save',{...draft,terms:'Payment link: https://example.invalid'},/Remove/);
  await call('save',{...draft,commercial_review:{}});
  doc=await call('detail',q);
  assert.equal(doc.total,null);assert.equal(doc.subtotal,null);assert.equal(doc.vat,null);
  assert.equal(doc.items.length,6);assert.equal(doc.items[3].unit,'m²');assert.ok(doc.items.every(i=>!('qty'in i)&&!('amount'in i)));
  assert.equal((await call('sales',{scope:'Quote'}))[0].total,null);
  assert.ok((await call('sales',{scope:'Quote',quotation_api:1})).every(x=>x.quotation_type==='standard'));
  await assert.rejects(call('detail',{...q,quotation_api:1}),/Update Mukorob/);
  await reject('approve',number(doc),/Commercial review/);
  await reject('invoice',number(doc),/cannot be invoiced/);
  const preview=await call('preview',q);assert.ok(!('commercial_review'in preview));
  const previewPdf=await pdfText(preview);assert.match(previewPdf.text,/PREVIEW — NOT FOR ISSUE/);
  assert.match(previewPdf.text,/INDICATIVE UNIT PRICE QUOTATION/);assert.match(previewPdf.text,/m²/);assert.match(previewPdf.text,/Incoterms® 2020/);
  assert.doesNotMatch(previewPdf.text,/PRIVATE-FIXTURE|Private synthetic|Subtotal|Grand total|Quantity|3,240|VAT \(|payment instructions/i);
  await call('save',{...draft,revision:doc.revision});doc=await call('detail',q);
  await as(1);await call('approve',number(doc));doc=await call('detail',q);await call('issue',number(doc));doc=await call('detail',q);
  await reject('invoice',{...number(doc),until,terms:''},/cannot be invoiced/);
  const issued=await call('export',q);assert.ok(!('commercial_review'in issued));const pdf=await pdfText(issued);
  assert.doesNotMatch(pdf.text,/PREVIEW|PRIVATE-FIXTURE|Subtotal|Grand total|Quantity|3,240/i);
  assert.match(pdf.text,/Prices are per unit/);assert.equal(pdf.pages.length,1);
  if(process.env.MUKOROB_FIXTURE_PDF){mkdirSync('artifacts',{recursive:true});const safe=await pdfText({...preview,items:preview.items.map((i,n)=>({...i,price:[100,120,140,50,60,70][n]}))});writeFileSync('artifacts/rate-quote-synthetic.pdf',safe.bytes);}
  const revision=await call('save',{...draft,id:undefined,revision:undefined,revision_of:q.id,commercial_review:{}});
  assert.equal(salesRef(await call('detail',revision)),salesRef(doc)+'-R1');assert.equal((await call('detail',q)).state,'Issued');
  assert.equal((await call('reports')).length,0);
  const reuseCustomer=await call('customer',{name:'Synthetic Second Buyer',contact:'Different contact'});
  const reused=await call('save',{...draft,id:undefined,revision:undefined,reused_from:q.id,customer:reuseCustomer.id,commercial_review:{},terms:''});
  const reuseDoc=await call('detail',reused);assert.equal(reuseDoc.customer,reuseCustomer.id);assert.equal(reuseDoc.state,'Draft');assert.equal(reuseDoc.reused_from,q.id);
  await reject('approve',number(reuseDoc),/Commercial review/);
  // Explicitly priced imaginary source for quantity conversion. The source is immutable and its rates preserved.
  const rateItems=[{name:'Fixture A',category:'Blocks',specification:'Grade B',unit:'MT',price:100},{name:'Fixture B',category:'Slabs',specification:'20 mm',unit:'m²',price:50}];
  const source=await call('save',{...draft,id:undefined,revision:undefined,pricing_status:'confirmed',items:rateItems});
  let src=await call('detail',source);await call('approve',number(src));src=await call('detail',source);await call('issue',number(src));src=await call('detail',source);
  const linked={customer:c.id,rate_source:source.id,quotation_type:'standard',pricing_status:'confirmed',currency:'USD',vat:0,until,terms:'',commercial_review:review,
    items:rateItems.map((i,index)=>({...i,source_index:index,qty:index?20:10}))};
  await reject('save',{...linked,items:[{...linked.items[0],qty:undefined}]},/positive quantities/);
  await reject('save',{...linked,items:[{...linked.items[0],price:101}]},/unavailable/);
  const qty=await call('save',linked);let quantity=await call('detail',qty);assert.equal(quantity.subtotal,200000);assert.equal(quantity.total,200000);
  assert.deepEqual((await call('detail',source)).items,src.items);
  await call('approve',number(quantity));quantity=await call('detail',qty);await call('issue',number(quantity));quantity=await call('detail',qty);
  await reject('invoice',{...number(quantity),until,terms:''},/invoicing authority/);
  const authorised=await call('save',{...linked,commercial_review:{...review,invoice_authority:true}});
  let authorisedDoc=await call('detail',authorised);await call('approve',number(authorisedDoc));authorisedDoc=await call('detail',authorised);
  await call('issue',number(authorisedDoc));authorisedDoc=await call('detail',authorised);
  const invoice=await call('invoice',{...number(authorisedDoc),until,terms:'Authorised synthetic transaction'});
  assert.equal((await call('detail',invoice)).total,200000);
  assert.equal((await call('reports')).find(x=>x.currency==='USD').billed,200000);
  assert.equal((await call('detail',source)).total,null);
  const many=await call('save',{...draft,id:undefined,revision:undefined,items:Array.from({length:60},(_,i)=>({...lines[i%6],name:'Synthetic item '+i,unit:i%2?'custom crate':'m³'}))});
  const multi=await pdfText(await call('preview',many));assert.ok(multi.pages.length>1);
  assert.ok(multi.pages.filter(p=>p.includes('Synthetic item')).every(p=>p.includes('Unit rate (USD)')));
  await call('tenant_grant',{target_organization:uid(6),user:'outside',scopes:['quotes','approve','finance']});
  await as(3);
  const other={organization:uid(6)};
  assert.ok((await call('access')).companies.some(c=>c.id===uid(6)));
  await reject('detail',{...q,...other});await reject('export',{...q,...other});await reject('save',{...draft,...other});
  await reject('customer',{...c,...other,revision:1,name:'Attempt',contact:''});
  const oc=await call('customer',{...other,name:'Separate Buyer',contact:''});
  const oq=await call('save',{...draft,id:undefined,revision:undefined,customer:oc.id,...other,facilitator:false});
  const ext=await call('preview',{...oq,...other});
  assert.equal(ext.branding.name,'Example Other Company');assert.equal(ext.branding.bradz_logo,false);
  const extPdf=await pdfText(ext);assert.doesNotMatch(extPdf.text,/BRADZ TRADING ENTERPRISES CC|CC\/2015\/05865/);
  await reject('sales',{scope:'Quote'});await reject('tenant_grant',{...other,target_organization:uid(6),user:'outside',scopes:['quotes']});
  await as(1);await reject('detail',{...oq,...other}); // owner must be explicitly authorised in the other tenant
  await call('tenant_grant',{target_organization:uid(6),user:'outside',scopes:[]});await as(3);await reject('detail',{...oq,...other});
  console.log('Quotation types passed: legacy 3240.00, null totals, six grouped rates, preview/PDF confidentiality, review/issue, direct invoice guard, revision, conversion 2000.00, pagination, tenant isolation and revocation.');
}finally{await db.close();}
