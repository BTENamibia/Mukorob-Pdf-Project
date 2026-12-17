import fs from 'node:fs';
import {test,expect} from '@playwright/test';

const root=process.env.MUKOROB_BASE_URL||'http://127.0.0.1:4173';
const html=fs.readFileSync('index.html','utf8').replace(/<script[^>]*><\/script>/g,'');
test.beforeEach(async({page})=>{
  await page.route('**/workspace-fixture.html',route=>route.fulfill({contentType:'text/html',body:html}));
  await page.goto(new URL('workspace-fixture.html',root+'/').href);
  await page.evaluate(()=>{
    const user={authProvider:'supabase',authUserId:'reviewer',role:'superadmin'};
    window.MukorobApp={state:{auth:{user}},requirePermission:()=>true,toast:text=>window.notice=text};
    window.reviews=[{action:'requested',revision:1,actor_label:'Publisher',created_at:new Date().toISOString()}];
    window.member={organization_id:'org',organizations:{name:'Demo company',status:'active'},permissions:{
      workspace_read:true,workspace_publish:true,workspace_approve:true,workspace_departments:['fin']}};
    window.MukorobSupabase={client:{
      rpc:async()=>({data:[]}),auth:{getUser:async()=>({data:{user:{id:'reviewer'}}})},
      storage:{from:()=>({list:async()=>({data:[{id:'snapshot',name:'Report.pdf'}]})})},
      from(table){
        const data={organization_members:[window.member],mk_workspace_departments:[{id:'fin',name:'Finance'}],
          mk_workspace_documents:[{id:'doc',name:'Report.pdf',owner_id:'publisher',department_id:'fin',
            mk_workspace_reviews:window.reviews.slice(0,1),created_at:new Date().toISOString()}],
          mk_workspace_reviews:window.reviews}[table];
        return {data,select(){return this},single(){return this},eq(){return this},order(){return this},limit(){return this},
          update(row){window.changed=row;return this},
          insert(row){
            if(table==='mk_workspace_reviews')window.reviews.unshift({...row,actor_label:'Reviewer',created_at:new Date().toISOString()});
            if(table==='mk_workspace_documents')window.published=row;
            return this;
          }};
      }
    }};
  });
  await page.addScriptTag({url:new URL('js/modules/support.js',page.url()).href});
  await page.addScriptTag({url:new URL('js/modules/cloud.js',page.url()).href});
  page.on('dialog',dialog=>dialog.accept());
});
async function openCloud(page){
  await page.evaluate(()=>document.querySelector('#toolCloud').click());
  await expect(page.getByText('Connected to Mukorob Cloud.')).toBeVisible();
}
test('Department selection, review decisions and account change',async({page})=>{
  await openCloud(page);
  const d=page.locator('dialog[open]');
  await d.getByText('Company workspaces').click();
  await d.getByText('Demo company',{exact:true}).click();
  await d.getByLabel('Department folder').selectOption('fin');
  await expect(d.getByLabel('Department folder')).toHaveValue('fin');
  await d.getByText('Review & history').click();
  await d.getByText('Return for changes').click();
  await expect(d.getByText(/Give a reason/)).toBeVisible();
  await d.getByLabel('Review note').fill('Verified');
  await d.getByText('Approve',{exact:true}).click();
  await expect(d.getByText('Approved · Reviewer')).toBeVisible();
  await expect(d.getByText('Verified')).toBeVisible();
  expect(await d.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await page.evaluate(()=>{window.MukorobApp.state.auth.user=null;window.dispatchEvent(new Event('mukorob:auth-changed'))});
  await expect(d).toHaveCount(0);
});
test('Publish only to the selected department',async({page})=>{
  await openCloud(page);
  await page.getByText('Publish to company').click();
  await page.getByText('Department · Finance',{exact:true}).click();
  await expect(page.getByLabel('Department folder')).toHaveValue('fin');
  expect(await page.evaluate(()=>window.published)).toEqual({organization_id:'org',name:'Report.pdf',source_path:'reviewer/Report.pdf',department_id:'fin'});
});
test('Admin permissions require read and preserve unrelated grants',async({page})=>{
  const source=fs.readFileSync('js/modules/supabase-auth.js','utf8');
  const url=new URL('workspace-permissions-fixture.js',page.url()).href;
  await page.route(url,route=>route.fulfill({contentType:'application/javascript',body:`
    const client=window.MukorobSupabase.client,refreshCentralUsers=async()=>{};
    window.member.permissions.print=true;
    ${source.slice(source.indexOf('async function workspacePermissions'),source.indexOf('async function refreshCentralUsers'))}
    workspacePermissions({id:'staff',user_id:'test'},window.member);`}));
  await page.addScriptTag({url});
  const d=page.locator('dialog[open]');
  await expect(d.getByLabel('Finance')).toBeChecked();
  await d.getByLabel('Read company documents').uncheck();
  await d.getByText('Save permissions').click();
  await expect(d.getByText(/require read/)).toBeVisible();
  await d.getByLabel('Read company documents').check();
  await d.getByLabel('Finance').uncheck();
  await d.getByText('Save permissions').click();
  await expect(d).toHaveCount(0);
  expect(await page.evaluate(()=>window.changed.permissions)).toMatchObject({print:true,workspace_departments:[]});
});
test('Support downloads exclude secrets and request import never grants privileges',async({page})=>{
  await page.evaluate(()=>{document.getElementById('loginPassword').value='test-only';document.getElementById('loginSupport').click()});
  const d=page.locator('#mkSupport');
  await d.getByLabel('Full name').fill('Example Staff');
  await d.getByLabel('Company').fill('Test company');
  await d.getByLabel('Preferred user ID').fill('example');
  const download=async text=>{
    const event=page.waitForEvent('download');
    await d.getByText(text).click();
    return JSON.parse(fs.readFileSync(await (await event).path(),'utf8'));
  };
  const request=await download('Download registration request');
  expect(request).toEqual({name:'Example Staff',company:'Test company',userId:'example',type:'mukorob-staff-request-v1'});
  await d.getByRole('button',{name:'Help',exact:true}).click();
  await d.getByLabel('Search help').fill('approval');
  await expect(d.locator('details:visible')).toHaveCount(1);
  const report=await download('Download diagnostics');
  expect(Object.keys(report).sort()).toEqual(['app','installed','offlineWorker','online','version']);
  expect(await d.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await d.getByText('Close').click();
  await page.locator('#userManagementSection input[type=file]').setInputFiles({name:'staff.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({...request,role:'superadmin',password:'invalid'}))});
  await expect(page.locator('#newUserName')).toHaveValue('example');
  await expect(page.locator('#newUserRole')).toHaveValue('staff');
  await expect(page.locator('#newUserPassword')).toHaveValue('');
});
test('Original workspace stays usable before rollout',async({page})=>{
  await page.evaluate(()=>{
    const client=window.MukorobSupabase.client,from=client.from;
    window.member.permissions.workspace_departments=[];
    client.from=table=>{
      const result=from(table);
      if(table==='mk_workspace_documents'){
        result.select=function(columns){
          if(columns==='department_id')this.error={code:'42703'};
          this.data[0].department_id=null;
          return this;
        };
      }
      return result;
    };
  });
  await openCloud(page);
  const d=page.locator('dialog[open]');
  await d.getByText('Company workspaces').click();
  await d.getByText('Demo company',{exact:true}).click();
  await expect(d.getByText('Report.pdf')).toBeVisible();
  await expect(d.getByText('Review & history')).toHaveCount(0);
});
test('Share can reach older messages and return to the latest',async({page})=>{
  await page.evaluate(()=>{
    const client=window.MukorobSupabase.client,from=client.from;
    const messages=Array.from({length:41},(_,i)=>({id:String(i),name:'Note-'+i+'.pdf',sender_id:'reviewer',revoked:true}));
    client.from=table=>table!=='mk_cloud_shares'?from(table):{
      select(){return this},order(){return this},limit(n){return {data:messages.slice(0,n)}},
      range(a,b){return {data:messages.slice(a,b+1)}}
    };
    document.querySelector('#btnShare').click();
  });
  const d=page.locator('dialog[open]');
  await d.getByText('Older messages').click();
  await expect(d.getByText('Note-40.pdf',{exact:true})).toBeVisible();
  await d.getByText('Newer messages').click();
  await expect(d.getByText('Note-0.pdf',{exact:true})).toBeVisible();
});
