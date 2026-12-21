import {test,expect} from '@playwright/test';
import fs from 'node:fs';

const origin=process.env.MUKOROB_BASE_URL||'http://127.0.0.1:4173';
test.beforeEach(async({page})=>{
  await page.route('**/fixture.html',route=>route.fulfill({contentType:'text/html',body:
    '<meta name="viewport" content="width=device-width"><button id="btnCloud">Cloud</button><div class="topbar-actions"></div><div id="toolsMenu"></div>'}));
  await page.goto(new URL('fixture.html',origin+'/').href);
  await page.evaluate(()=>{
    window.MukorobApp={state:{auth:{user:{authProvider:'supabase',authUserId:'me',role:'superadmin'}},pdfDoc:{},numPages:5},
      requirePermission:()=>true,toast:()=>{},normalizeId:s=>s,db:{getAll:async()=>[{id:'test',permissions:{open:true}}]}};
    window.records=[];
    window.allowed=true;
    window.downloads=0;
    const membership={organization_id:'one',permissions:{workspace_read:true},organizations:{name:'Office',status:'active'}};
    const share={id:'doc',name:'Test.pdf',source_path:'sender/test.pdf',recipient_id:'me',expires_at:'2099-01-01'};
    window.MukorobSupabase={downloadPrivatePdf:async()=>{window.downloads++;throw Error('Unexpected download');},client:{
      auth:{getUser:async()=>({data:{user:{id:'me'}}})},
      storage:{from:()=>({list:async()=>({data:[]}),download:()=>{window.downloads++;throw Error('Unexpected download');}})},
      rpc:async()=>({data:[]}),
      from(table){
        const data={organization_members:window.allowed?[membership]:[],mk_workspace_documents:[share],mk_cloud_shares:[share],profiles:[]}[table];
        return {data,select(){return this},eq(){return this},order(){return this},limit(){return this},single:async()=>({data:{...share,revoked:!!window.revoked}}),
          in:()=>window.offline?{error:Error('offline')}:{data:window.records},
          insert:async row=>{window.records.push(row);return {}}};
      }
    }};
  });
});
test('Share retains read state and handles unavailable receipts',async({page})=>{
  await page.addScriptTag({path:'js/modules/cloud.js'});
  const open=()=>page.locator('#btnShare').click();
  await open();
  await page.getByText('Mark as read').click();
  await expect(page.getByText('Read',{exact:true})).toBeVisible();
  await page.getByText('Close').click();
  await open();
  await expect(page.getByText('Read',{exact:true})).toBeVisible();
  await page.getByText('Close').click();
  await page.evaluate(()=>window.offline=true);
  await open();
  await expect(page.getByText(/Read status unavailable/)).toBeVisible();
  await expect(page.getByText('Open shared PDF')).toBeVisible();
  expect(await page.evaluate(()=>window.records)).toEqual([{share_id:'doc'}]);
});
test('Share checks revocation again before opening a stale inbox entry',async({page})=>{
  await page.addScriptTag({path:'js/modules/cloud.js'});
  await page.locator('#btnShare').click();
  await expect(page.getByText('Open shared PDF')).toBeVisible();
  await page.evaluate(()=>window.revoked=true);
  await page.getByText('Open shared PDF').click();
  await expect(page.getByText(/Shared PDF access expired or was revoked/)).toBeVisible();
  expect(await page.evaluate(()=>window.downloads)).toBe(0);
});
test('Workspace rechecks membership before download',async({page})=>{
  await page.addScriptTag({path:'js/modules/cloud.js'});
  await page.locator('#btnCloud').click();
  await page.getByText('Company workspaces').click();
  await page.getByText('Office',{exact:true}).click();
  await page.evaluate(()=>window.allowed=false);
  await page.getByText('Open',{exact:true}).click();
  await expect(page.getByText(/Workspace access changed/)).toBeVisible();
  expect(await page.evaluate(()=>window.downloads)).toBe(0);
});
test('Successful migration survives a failed list refresh',async({page})=>{
  const source=fs.readFileSync('js/modules/supabase-auth.js','utf8');
  const centre=source.slice(source.indexOf('async function openMigrationCentre'),source.indexOf('function interceptUI'));
  await page.addScriptTag({content:`
    const A=window.MukorobApp,client=window.MukorobSupabase.client;
    const centralRequest=async req=>req.action==='list_companies'?{companies:[{id:'one',name:'Office',status:'active'}]}:{};
    const refreshCentralUsers=async()=>{throw Error('offline')};
    ${centre}
    openMigrationCentre();
  `});
  await page.locator('select').first().selectOption('one');
  await page.locator('input[type=password]').fill('synthetic-only');
  await page.locator('input[type=checkbox]').check();
  let review;
  page.on('dialog',async d=>{review=d.message();await d.accept()});
  await page.getByText('Register centrally').click();
  await expect(page.getByRole('status')).toHaveText(/Central account created.*Reopen/);
  expect(review).toContain('Office\nStaff\nPermissions: open');
  await expect(page.getByText('Registered')).toBeDisabled();
  await expect(page.locator('input[type=password]')).toHaveValue('');
});
test('Extraction previews odd pages and blocks empty selection',async({page})=>{
  await page.evaluate(async()=>{await import('./js/modules/document-tools.js');window.dispatchEvent(new Event('DOMContentLoaded'))});
  await page.locator('#btnDocumentTools').click();
  await page.locator('#toolExtractCopy').click();
  await page.locator('input').fill('odd');
  await expect(page.getByText(/3 of 5 pages selected/)).toBeVisible();
  await page.locator('input').fill('');
  await expect(page.locator('#btnExtractCopy')).toBeDisabled();
});

test('Unread badge and message filters follow read state and sign out',async({page})=>{
  await page.evaluate(()=>{
    const quick=document.createElement('nav');quick.id='mkQuick';
    const btn=document.createElement('button');btn.dataset.mkOpen='btnShare';btn.textContent='Share';quick.append(btn);document.body.append(quick);
    window.MukorobSupabase.client.rpc=async()=>({data:window.records.length?[]:[{id:'doc'}]});
  });
  await page.addScriptTag({path:'js/modules/cloud.js'});
  await page.evaluate(()=>window.dispatchEvent(new Event('mukorob:auth-changed')));
  await expect(page.locator('#mkQuick .mk-unread')).toHaveText('1');
  await page.locator('#btnShare').click();
  await page.getByLabel('Filter messages').selectOption('Sent');
  await expect(page.getByText('Mark as read')).toBeHidden();
  await page.getByLabel('Filter messages').selectOption('Unread');
  await page.getByText('Mark as read').click();
  await expect(page.locator('#mkQuick .mk-unread')).toHaveCount(0);
  await expect(page.getByText('No matching messages on this page.')).toBeVisible();
  await page.getByLabel('Filter messages').selectOption('Inbox');
  await expect(page.getByText('Read',{exact:true})).toBeVisible();
  await page.evaluate(()=>{window.MukorobApp.state.auth.user=null;window.dispatchEvent(new Event('mukorob:auth-changed'));});
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});
test('Share composes local attachments with a saved draft and separate recipient rows',async({page})=>{
  await page.evaluate(()=>{
    const c=window.MukorobSupabase.client;
    const old=c.from;window.uploads=[];window.inserted=[];
    c.rpc=async(name,{username}={})=>({data:name==='mk_share_recipient_identity'?[{id:username,user_id:username,full_name:'Example'}]:[]});
    c.storage.from=()=>({upload:async key=>{window.uploads.push(key);return {};}});
    c.from=table=>({...old(table),insert(rows){window.inserted=rows;return {select:async()=>({data:rows})};}});
  });
  page.on('dialog',d=>d.accept());
  await page.addScriptTag({path:'js/modules/cloud.js'});await page.locator('#btnShare').click();
  await page.getByText('New message').click();
  const d=page.locator('dialog[open]').last();
  await d.getByPlaceholder('Enter User ID').first().fill('one');
  await d.getByPlaceholder('Enter User ID').last().fill('two');
  await d.getByText('Save text draft on this device').click();
  await d.getByText('Load draft').click();
  await d.getByLabel('Attach PDFs').setInputFiles(['Test1.pdf','Test2.pdf'].map(name=>({name,mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 fixture')})));
  await d.getByText('Verify recipients',{exact:true}).click();
  await d.getByText('Send',{exact:true}).click();
  await expect(d.getByText(/Successfully shared 2 PDF/)).toBeVisible();
  expect(await page.evaluate(()=>window.uploads.length)).toEqual(2);
  expect(await page.evaluate(()=>window.inserted.map(r=>r.recipient_kind))).toEqual(['to','bcc','to','bcc']);
});
