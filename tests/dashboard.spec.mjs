import {test,expect} from './browser-fixtures.mjs';
const base=process.env.MUKOROB_BASE_URL||'http://127.0.0.1:4173';

async function start(page,restore=false){
  await page.addInitScript(restore=>{
    const user={id:'internal-id'};
    const owner={...user,user_id:'owner.01',full_name:'Avery Example',role:'superadmin',active:true};
    const member={user_id:user.id,organization_id:'office',organizations:{name:'Demo & Co',status:'active'},permissions:{}};
    const people=[owner,{id:'other',user_id:'demo.02',full_name:'Casey <Test>',role:'org_admin',active:false}];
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
  await expect(page.locator('#userList button')).toContainText('Workspace permissions');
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
    for(const id of ['homeUsers','homeSettings','btnAdmin','toolAdmin'])await expect(page.locator('#'+id)).toBeHidden();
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
