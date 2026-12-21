import {test,expect} from './browser-fixtures.mjs';
import {officeDb,uid} from './office-db.mjs';
import {PDFDocument} from 'pdf-lib';
import fs from 'node:fs';
test('Internal sales, receipts, support and owner controls use database rules',async({page},testInfo)=>{
  test.setTimeout(95000);
  const {db,call,as}=await officeDb();
  try{
    await as(1);
    await page.exposeFunction('requestOffice',async(op,payload)=>{try{return {data:await call(op,payload)}}catch(e){return {error:{message:e.message}}}});
    await page.addInitScript(id=>{
      const user={id};window.supabase={createClient:()=>({
        auth:{getSession:async()=>({data:{session:{user}}}),getUser:async()=>({data:{user}})},
        rpc:async(name,{op,payload}={})=>name==='mk_office_request'?window.requestOffice(op,payload):{data:[]},
        from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:{id,user_id:'owner',full_name:'Test Owner',role:'superadmin',active:true}}),then(resolve){resolve({data:[]})}})
      })};
    },uid(1));
    page.on('dialog',dialog=>dialog.accept());
    await page.goto(process.env.MUKOROB_BASE_URL||'http://127.0.0.1:4173');
    const d=page.locator('.mk-suite[open]'),click=name=>d.getByRole('button',{name,exact:true}).click(),fill=(name,value)=>d.getByLabel(name,{exact:true}).fill(value);
    await page.locator('#homeBackOffice').click();
    await expect(d.getByText('Business overview')).toBeVisible();
    await page.screenshot({path:testInfo.outputPath('overview.png'),scale:'css'});
    await click('Team');await fill('Central user ID','staff');await d.getByLabel('Prepare quotations').check();
    await click('Save access');await expect(d.getByText(/Internal Test/)).toBeVisible();
    await click('Customers');await click('New customer');await fill('Customer name','Customer Test');await click('Save customer');await click('New quotation');
    await fill('Description / unit','Transport');await fill('Unit price','100');await fill('VAT %','15');
    await expect(d.getByText(/Total NAD 115.00/)).toBeVisible();
    await page.screenshot({path:testInfo.outputPath('quote.png'),scale:'css'});
    expect(await d.evaluate(n=>n.querySelector('section').scrollWidth<=n.clientWidth+1)).toBeTruthy();
    await click('Save draft');await click('Approve');await click('Issue quotation');
    await page.evaluate(()=>{window.MukorobApp.saveBytesAs=async(bytes,name)=>{window.exported={bytes:Array.from(bytes),name};};});
    await click('Download quotation PDF');
    await page.waitForFunction(()=>window.exported?.name==='Q-00001.pdf');
    const pdf=await PDFDocument.load(Uint8Array.from(await page.evaluate(()=>window.exported.bytes)));expect(pdf.getPageCount()).toBe(1);
    if(!process.env.CI)fs.writeFileSync(testInfo.outputPath('sample.pdf'),Buffer.from(await page.evaluate(()=>window.exported.bytes)));
    await click('Create invoice');await fill('Payment reference','Test');await click('Record payment');
    await click('Receipt R-00001');await page.waitForFunction(()=>window.exported?.name==='R-00001.pdf');
    await click('Reports');await expect(d.getByText('NAD 115.00')).toHaveCount(2);
    await click('Close');await page.locator('#homeTickets').click();await click('New ticket');await fill('Subject','Test ticket');await fill('Message','Support test');await click('Send request');
    await click('Open conversation');await expect(d.getByText('Support test')).toBeVisible();
  }finally{await db.close();}
});
test('Group Sign verifies the snapshot, collects a typed acknowledgement and renders the completion page',async({page})=>{
  const pdf=await PDFDocument.create();pdf.addPage([240,280]);const bytes=Array.from(await pdf.save());
  await page.route('**/storage/v1/object/authenticated/mukorob-cloud/**',route=>route.fulfill({status:200,contentType:'application/pdf',headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'apikey,authorization'},body:Buffer.from(bytes)}));
  await page.addInitScript(bytes=>{
    const user={id:'internal'};
    window.testPerson={name:'Example Person',user:'member'};
    window.supabase={createClient:()=>({
      auth:{getSession:async()=>({data:{session:{user,access_token:'synthetic-test-token'}}}),getUser:async()=>({data:{user}})},
      from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:user.id,user_id:'member',full_name:'Example Person',role:'staff',active:true}}),
        then(resolve){resolve({data:[{organizations:{status:'active'},permissions:{open:true,signature:true,download:true}}]});}}),
      rpc:async(name,{op,payload}={})=>{
        if(name!=='mk_group_sign')return {data:[]};
        const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes))),x=>x.toString(16).padStart(2,'0')).join('');
        const env={id:'sample',mark:'Both',name:'Sample.pdf',path:'internal/sample.pdf',deadline:'2099-04-01',digest,people:[window.testPerson],total:1,done:0,owner:!!window.testOwner};
        if(op==='list')return {data:[env]};
        if(op==='sign'&&payload.signature===window.testPerson.name&&payload.digest===digest&&payload.consent){
          Object.assign(window.testPerson,payload,{signed:'2026-12-16'});return {data:{ok:true}};
        }
        return {data:env};
      }
    })};
  },bytes);
  page.on('dialog',dialog=>dialog.accept());await page.goto('http://127.0.0.1:4173');
  const d=page.locator('.mk-suite[open]');
  await page.locator('#homeSign').click();await d.getByText('Review request').click();await d.getByText('Review original PDF').click();
  await d.getByLabel('Type your registered name exactly').fill('Example Person');await d.getByLabel('Initials').fill('EP');
  await d.getByRole('checkbox').check();await d.getByText('Confirm signature').click();
  await expect(d.getByText(/Confirmed ·/)).toBeVisible();
  await page.evaluate(()=>{window.testOwner=true;window.MukorobApp.saveBytesAs=async(bytes)=>{window.savedPages=(await PDFLib.PDFDocument.load(bytes)).getPageCount()};});
  await d.getByText('Requests',{exact:true}).click();await d.getByText('Review request').click();await d.getByText('Save completed PDF').click();
  await page.waitForFunction(()=>window.savedPages===2);
});

test('Unit rate editor has no monetary totals, blocks duplicates and creates an issued customer PDF',async({page},testInfo)=>{
  test.setTimeout(95000);
  const {db,call,as}=await officeDb();
  try{
    await as(1);
    await page.exposeFunction('requestOffice',async(op,payload)=>{try{return {data:await call(op,payload)}}catch(e){return {error:{message:e.message}}}});
    await page.addInitScript(id=>{
      const user={id};window.supabase={createClient:()=>({
        auth:{getSession:async()=>({data:{session:{user}}}),getUser:async()=>({data:{user}})},
        rpc:async(name,{op,payload}={})=>name==='mk_office_request'?window.requestOffice(op,payload):{data:[]},
        from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:{id,user_id:'owner',full_name:'Test Owner',role:'superadmin',active:true}}),then(resolve){resolve({data:[]})}})
      })};
    },uid(1));
    page.on('dialog',dialog=>dialog.accept());
    await page.goto(process.env.MUKOROB_BASE_URL||'http://127.0.0.1:4173');
    const d=page.locator('.mk-suite[open]'),click=name=>d.getByRole('button',{name,exact:true}).click(),fill=(name,value)=>d.getByLabel(name,{exact:true}).fill(value);
    await page.locator('#homeBackOffice').click();
    await click('Customers');await click('New customer');await fill('Customer name','Synthetic Buyer');await click('Save customer');await click('New quotation');
    await fill('Description / unit','Synthetic blocks');await fill('Unit price','100');
    await d.getByLabel('Quotation type').selectOption('unit_price');
    await expect(d.getByLabel('Quantity',{exact:true})).toBeHidden();
    await expect(d.getByLabel('VAT %',{exact:true})).toBeHidden();
    await expect(d.getByText('Unit rates only',{exact:true})).toBeVisible();
    await expect(d.getByText(/Subtotal.*Total/)).toHaveCount(0);
    await d.getByLabel('Unit of measure').selectOption('MT');await fill('Product category','Blocks');
    await click('Add line');
    await d.getByLabel('Description / unit').nth(1).fill('Synthetic blocks');await d.getByLabel('Unit of measure').nth(1).selectOption('MT');await d.getByLabel('Unit price',{exact:true}).nth(1).fill('100');
    await expect(d.getByText(/Equivalent product/)).toBeVisible();
    await d.getByLabel('Description / unit').nth(1).fill('Synthetic slabs');
    await d.getByLabel('Unit of measure').nth(1).selectOption('m²');await d.getByLabel('Product category').nth(1).fill('Slabs');
    await d.getByLabel('Unit price',{exact:true}).nth(1).fill('50');
    await expect(d.getByText(/Equivalent product/)).toBeHidden();
    await fill('Supplier reference','Private test');await fill('Supplier confirmation date','2020-01-01');await fill('Supplier rates valid through','2099-01-01');
    for(const label of ['Units and specifications verified','Rates verified','Permission to disclose rates','Seller authority verified'])await d.getByLabel(label,{exact:true}).check();
    await click('Preview PDF');await expect(d.getByTitle('Quotation PDF preview')).toBeVisible();
    await click('Close preview');
    await d.locator('section').evaluate(e=>e.scrollTop=0);
    await page.screenshot({path:testInfo.outputPath('unit-rate-editor.png'),scale:'css'});
    expect(await d.evaluate(n=>n.querySelector('section').scrollWidth<=n.clientWidth+1)).toBeTruthy();
    await click('Save draft');await expect(d.getByText('Unit rates only',{exact:true})).toBeVisible();
    await expect(d.getByText(/VAT .*Total/)).toHaveCount(0);
    await click('Approve');await click('Issue quotation');
    await expect(d.getByRole('button',{name:'Create invoice',exact:true})).toHaveCount(0);
    await page.evaluate(()=>{window.MukorobApp.saveBytesAs=async(bytes,name)=>{window.exported={bytes:Array.from(bytes),name};};});
    await click('Download quotation PDF');await page.waitForFunction(()=>window.exported?.name==='Q-00001.pdf');
    const pdf=await PDFDocument.load(Uint8Array.from(await page.evaluate(()=>window.exported.bytes)));expect(pdf.getPageCount()).toBe(1);
    await click('Create quantity quotation');await click('Continue to quantity draft');
    await expect(d.getByText(/Complete quantities/)).toBeVisible();
    await d.getByLabel('Quantity',{exact:true}).nth(0).fill('10');await d.getByLabel('Quantity',{exact:true}).nth(1).fill('20');
    await fill('VAT %','0');await expect(d.getByText(/Subtotal NAD 2,000.00/)).toBeVisible();
    await click('Save draft');await expect(d.getByText(/Total NAD 2,000.00/)).toBeVisible();
  }finally{await db.close();}
});
