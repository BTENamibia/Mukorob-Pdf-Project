import {test,expect} from './browser-fixtures.mjs';
const base=process.env.MUKOROB_BASE_URL||'http://127.0.0.1:4173';

async function start(page,restore=false){
  await page.addInitScript(restore=>{
    const user={id:'internal-id'};
    const owner={...user,user_id:'owner.01',full_name:'Avery Example',role:'superadmin',active:true};
    const member={active:true,id:'member-1',user_id:user.id,organization_id:'office',organizations:{name:'Demo & Co',status:'active'},permissions:{}};
    const people=[owner,{id:'other',user_id:'demo.02',full_name:'Casey <Test>',updated_at:'v1',role:'org_admin',active:false}];
    window.addTestUsers=()=>{
      for(let i=0;i<100;i++)people.push({id:'person'+i,user_id:'test'+i,role:'staff',active:true});
    };
    let signedIn=restore;
    window.testRole='superadmin';
    window.directoryCalls=0;
    window.supabase={createClient:()=>({
      auth:{
        getSession:async()=>({data:{session:signedIn?{user,access_token:'demo'}:null}}),
        getUser:async()=>({data:{user:signedIn?user:null}}),
        signInWithPassword:async()=>{signedIn=true;return {data:{user}};},
        signOut:async()=>{signedIn=false;}
      },
      rpc:async()=>({data:0}),
      from:table=>({
        select(fields){
          if(table==='profiles'&&fields.includes('organization_members'))throw Error('Invalid relationship');
          return this;
        },
        eq(){return this;},order(){return this;},in(){return this;},
        maybeSingle:async()=>({data:{...owner,role:window.testRole}}),
        then(resolve){resolve({data:[member]});},
        async range(start,end){
          if(table==='profiles'){
            window.directoryCalls++;
            if(window.holdDirectory)await new Promise(done=>window.releaseDirectory=done);
            if(window.offlineDirectory)return {error:{message:'Unavailable'}};
            return {data:people.slice(start,end+1)};
          }
          if(table==='organizations')return {data:[{id:'office',name:'Demo & Co',status:'active',sector:'Test'},{id:'second',name:'Branch',status:'suspended',sector:'Other'}]};
          if(window.offlineCompany)return {error:{message:'Unavailable'}};
          return {data:[member]};
        }
      })
    })};
  },restore);
  await page.goto(base);
  await page.waitForSelector('#mkMigrationPanel',{state:'attached'});
}
async function login(page){
  await page.locator('#loginUser').fill('owner.01');
  await page.locator('#loginPassword').fill('synthetic-test-password');
  await page.locator('#btnLogin').click();
  await expect(page.locator('#authModal')).toBeHidden();
}
async function fits(page,selector){
  expect(await page.locator(selector).evaluate(el=>{
    const rect=el.getBoundingClientRect();
    return rect.left>=-1&&rect.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1;
  })).toBe(true);
}
test('Central sign-in refreshes the dashboard, directory and settings immediately',async({page})=>{
  await start(page);
  await expect(page.locator('#homeAccount')).toBeHidden();
  await login(page);
  await expect(page.locator('#homeName')).toHaveText('Avery Example');
  await expect(page.locator('#homeUserId')).toHaveText('User ID · owner.01');
  await expect(page.locator('#homeRole')).toContainText('Central Super Admin');
  await expect(page.locator('#homeAccount')).not.toContainText('internal-id');
  await expect(page.locator('#btnAdmin')).toBeVisible();
  await fits(page,'#homeAccount');
  await page.evaluate(()=>window.MukorobApp.db.put('users',{id:'device-only'}));
  await page.locator('#homeUsers').click();
  await expect(page.locator('#userListStatus')).toHaveText('Central directory · 2 accounts');
  await expect(page.locator('#userList')).toContainText('Demo & Co');
  await expect(page.locator('#userList')).not.toContainText('device-only');
  await expect(page.locator('#btnCreateUser')).toBeHidden();
  await page.locator('#filterUsers').fill('demo.02');
  await expect(page.locator('#userList .user-row:visible')).toHaveCount(1);
  await expect(page.locator('#userList .user-row:visible')).toContainText('Casey <Test>');
  await expect(page.locator('#userList .user-row:visible')).toContainText('Company Administrator · Disabled');
  await fits(page,'#adminModal .modal');
  await page.evaluate(()=>window.addTestUsers());
  await page.locator('#refreshUsers').click();
  await page.locator('#filterUsers').fill('test99');
  await expect(page.locator('#userListStatus')).toContainText('1 of 102 accounts');
  await page.locator('#btnAdminClose').click();
  await page.locator('#homeSettings').click();
  await expect(page.locator('#cfgName')).toBeVisible();
  await expect(page.locator('#userList button').filter({hasText:'Workspace permissions'})).toContainText('Workspace permissions');
  await fits(page,'#adminModal .modal');
  await page.locator('#btnAdminClose').click();
  await page.locator('#btnLogout').click();
  await expect(page.locator('#homeName')).toBeEmpty();
  await expect(page.locator('#homeUserId')).toBeEmpty();
  await expect(page.locator('#userList')).toBeEmpty();
  await expect(page.locator('#btnAdmin')).toBeHidden();
});
test('Restored central sessions retry list failures and discard late rows on logout',async({page})=>{
  await start(page,true);
  await expect(page.locator('#homeUsers')).toBeVisible();
  await page.evaluate(()=>window.offlineDirectory=true);
  await page.locator('#homeUsers').click();
  await expect(page.locator('#userListStatus')).toContainText('Could not load central accounts');
  await page.evaluate(()=>{window.offlineDirectory=false;window.offlineCompany=true;});
  await page.locator('#refreshUsers').click();
  await expect(page.locator('#userListStatus')).toContainText('Some company details are unavailable');
  await expect(page.locator('#userList .user-row')).toHaveCount(2);
  await page.evaluate(()=>{window.offlineCompany=false;window.holdDirectory=true;});
  await page.locator('#refreshUsers').click();
  await page.waitForFunction(()=>!!window.releaseDirectory);
  await page.evaluate(async()=>{await window.MukorobSupabase.centralLogout();window.releaseDirectory();});
  await expect(page.locator('#adminModal')).toBeHidden();
  await expect(page.locator('#userList')).toBeEmpty();
  await expect(page.locator('#homeAccount')).toBeHidden();
});
test('Staff and company administrators see their own name and ID without global controls',async({page})=>{
  await start(page);
  for(const role of ['staff','org_admin']){
    await page.evaluate(role=>window.testRole=role,role);
    await login(page);
    await expect(page.locator('#homeAccount')).toContainText('Avery Example');
    await expect(page.locator('#homeUserId')).toContainText('owner.01');
    for(const id of ['homeUsers','homeCompanies','homeSettings','btnAdmin','toolAdmin'])await expect(page.locator('#'+id)).toBeHidden();
    await page.evaluate(()=>document.querySelector('#homeUsers').click());
    await expect(page.locator('#adminModal')).toBeHidden();
    expect(await page.evaluate(()=>window.directoryCalls)).toBe(0);
    await page.locator('#btnLogout').click();
    await expect(page.locator('#authModal')).toBeVisible();
  }
});
test('Local Super Admin directory stays on this device',async({page})=>{
  await start(page);
  await page.evaluate(async()=>{
    const local={id:'device-user',fullName:'Local Example',role:'superadmin',permissions:{}};
    await window.MukorobApp.db.put('users',local);
    localStorage.setItem('mukorob-pdf-session-v1',JSON.stringify({id:local.id,token:'demo'}));
  });
  await page.reload();
  await expect(page.locator('#homeName')).toHaveText('Local Example');
  await expect(page.locator('#homeRole')).toContainText('Local Super Admin');
  await page.locator('#homeUsers').click();
  await expect(page.locator('#userListStatus')).toContainText('This device only · 1 account');
  await expect(page.locator('#userList')).toContainText('device-user');
  expect(await page.evaluate(()=>window.directoryCalls)).toBe(0);
});

test('Central admin can manage both directories, with independent membership, password and profile actions',async({page})=>{
  const requests=[];
  await page.route('https://*.supabase.co/functions/v1/mukorob-admin',route=>{
    requests.push(route.request().postDataJSON());
    return route.fulfill({json:{ok:true}});
  });
  page.on('dialog',dialog=>dialog.accept());
  await start(page,true);
  await page.locator('#homeCompanies').click();
  await expect(page.locator('#companyListStatus')).toHaveText('2 of 2 companies');
  await page.locator('#filterCompanies').fill('branch');
  await expect(page.locator('#companyList .user-row:visible')).toHaveCount(1);
  await page.locator('#companyList .user-row:visible button').click();
  const dlg=page.locator('dialog[open]');
  await dlg.getByLabel('Company status').selectOption('active');
  await dlg.getByText('Save company').click();
  await expect(dlg).toHaveCount(0);
  expect(requests.at(-1)).toMatchObject({action:'update_company',organizationId:'second',status:'active',previousStatus:'suspended'});
  await page.getByRole('navigation',{name:'Administration'}).getByText('Registered users').click();
  const person=page.locator('#userList .user-row').filter({hasText:'demo.02'});
  await expect(page.locator('#userList .user-row').first().getByText('Reset password')).toHaveCount(0);
  await person.getByText('Manage user').click();
  await dlg.getByLabel('Full name').fill('Test Name');
  await dlg.getByLabel('Account role').selectOption('staff');
  await dlg.getByLabel('Account status').selectOption('true');
  await dlg.getByText('Save user').click();
  await expect(dlg).toHaveCount(0);
  expect(requests.at(-1)).toMatchObject({action:'update_user',profileId:'other',role:'staff',active:true,updatedAt:'v1'});
  await person.getByText('Company access').click();
  await dlg.getByText('Add to company').click();
  await expect(dlg).toHaveCount(0);
  expect(requests.at(-1)).toMatchObject({action:'set_membership',profileId:'other',organizationId:'office',active:true});
  await person.getByText('Reset password').click();
  await dlg.getByLabel('New password').fill('fake-synthetic-123');
  await dlg.getByLabel('Repeat password').fill('fake-synthetic-456');
  await dlg.getByText('Reset password',{exact:true}).click();
  await expect(dlg.getByRole('status')).toContainText('do not match');
  await dlg.getByLabel('Repeat password').fill('fake-synthetic-123');
  await dlg.getByText('Reset password',{exact:true}).click();
  await expect(dlg).toHaveCount(0);
  expect(requests.at(-1)).toMatchObject({action:'reset_user_password',profileId:'other'});
  expect(requests).toHaveLength(4);
  await page.locator('#registerUserBox summary').click();
  await expect(page.locator('#btnCreateUser')).toBeVisible();
  await expect(page.locator('#newUserCompany option')).toHaveCount(2);
  await fits(page,'#adminModal .modal');
});

test('About has approved public details without launching an external app',async({page})=>{
  await start(page,true);
  await page.locator('#homeAbout').click();
  const details=page.locator('#mkSupport address');
  await expect(details).toContainText('Registration No. CC/2015/05865');
  await expect(details).toContainText('Banhof Street, Rehoboth, Namibia');
  await expect(details.getByText('+264-81-467-1687')).toHaveAttribute('href','tel:+264814671687');
  await expect(details.getByText('Open WhatsApp')).toHaveAttribute('href','https://wa.me/264814671687');
  await expect(details.getByText('info.btenamibia@gmail.com')).toHaveAttribute('href','mailto:info.btenamibia@gmail.com');
  await fits(page,'#mkSupport');
});

test('Installed browser PDF file survives waiting for central sign-in',async({page})=>{
  const {PDFDocument}=await import('pdf-lib');
  const doc=await PDFDocument.create();doc.addPage([200,200]);
  await page.addInitScript(()=>{
    Object.defineProperty(window,'launchQueue',{configurable:true,value:{setConsumer(fn){window.openFromOS=fn;}}});
  });
  await start(page);
  await page.waitForFunction(()=>!!window.openFromOS);
  await page.evaluate(async bytes=>{
    const f=new File([new Uint8Array(bytes)],'Demo #1 & cost.PDF',{type:'application/pdf'});
    await window.openFromOS({files:[{getFile:async()=>f}]});
  },Array.from(await doc.save()));
  expect(await page.evaluate(()=>window.MukorobApp.state.pendingLaunchFiles.length)).toBe(1);
  await login(page);
  await expect(page.locator('#docTitle')).toHaveText('Demo #1 & cost');
  expect(await page.evaluate(()=>window.MukorobApp.state.pendingLaunchFiles.length)).toBe(0);
});

test('A Windows ticket loads a PDF once and keeps its path out of the URL and cache',async({page})=>{
  const {PDFDocument}=await import('pdf-lib');
  const doc=await PDFDocument.create();doc.addPage([200,200]);
  const bytes=Buffer.from(await doc.save());
  const ticket='a'.repeat(32),requests=[];
  await page.addInitScript(()=>Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>({update:async()=>{}}),getRegistration:async()=>null}}));
  await page.route('http://127.0.0.1:8787/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/api/open'){
      requests.push([route.request().method(),route.request().headers()['x-mukorob-launch']]);
      const name=requests.length===1?'Invoice #1 & Ö.PDF':'Second invoice.PDF';
      return route.fulfill({body:bytes,contentType:'application/pdf',headers:{'X-Mukorob-Name':encodeURIComponent(name),'Cache-Control':'no-store'}});
    }
    const response=await page.request.get(new URL(path,base).href);
    return route.fulfill({response});
  });
  await page.goto('http://127.0.0.1:8787/#launch='+ticket);
  await page.waitForFunction(()=>window.MukorobApp?.state.auth&&window.MukorobApp.state.pendingLaunchFiles.length===1);
  expect(page.url()).toBe('http://127.0.0.1:8787/');
  await page.evaluate(async()=>{
    const app=window.MukorobApp;
    app.state.auth.user={id:'example',role:'superadmin',permissions:{}};
    window.dispatchEvent(new Event('mukorob:auth-changed'));
    await app.consumePendingLaunchFiles();
    await app.consumePendingLaunchFiles();
  });
  await expect(page.locator('#docTitle')).toHaveText('Invoice #1 & Ö');
  expect(requests).toEqual([['POST',ticket]]);
  const second='b'.repeat(32);
  await page.evaluate(id=>{location.hash='launch='+id;},second);
  await expect(page.locator('#docTitle')).toHaveText('Second invoice');
  expect(page.url()).toBe('http://127.0.0.1:8787/');
  expect(requests).toEqual([['POST',ticket],['POST',second]]);
});
test('Trusted device unlocks a PDF offline after restart without granting central rights',async({page,context})=>{
  await start(page);
  await page.locator('#trustOffline').check();
  await login(page);
  await page.waitForFunction(()=>navigator.serviceWorker.controller);
  const stored=await page.evaluate(()=>localStorage.getItem('mk-unlock-v1:owner.01'));
  expect(stored).toBeTruthy();expect(stored).not.toContain('synthetic');
  await page.locator('#btnLogout').click();
  await expect(page.locator('#authModal')).toBeVisible();
  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#loginUser').fill('owner.01');
  await page.locator('#loginPassword').fill('wrong');
  await page.locator('#btnLogin').click();
  await expect(page.locator('#loginError')).toContainText('Could not unlock');
  await login(page);
  await expect(page.locator('#homeRole')).toContainText('Offline');
  await expect(page.locator('#homeAdmin')).toBeHidden();
  await expect(page.locator('#homeBackOffice')).toBeHidden();
  const {PDFDocument}=await import('pdf-lib');
  const pdf=await PDFDocument.create();pdf.addPage([120,120]);
  await page.locator('#fileInput').setInputFiles({name:'Local test.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())});
  await expect(page.locator('#docTitle')).toHaveText('Local test');
  await page.locator('#btnAccountSettings').click();
  await page.getByText('Remove offline access on this device').click();
  expect(await page.evaluate(()=>localStorage.getItem('mk-unlock-v1:owner.01'))).toBeNull();
});
test('Returning to login never diverts password input into the visible user ID',async({page})=>{
  await start(page);
  const focused=await page.evaluate(async()=>{
    document.querySelector('#btnForgotPassword').click();
    document.querySelector('#btnBackLogin').click();
    document.querySelector('#loginPassword').focus();
    // Cover the late autofocus timer that used to interrupt fast input.
    await new Promise(done=>setTimeout(done,120));
    return document.activeElement?.id;
  });
  expect(focused).toBe('loginPassword');
});
