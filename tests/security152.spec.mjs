import {test,expect} from './browser-fixtures.mjs';
import {createCipheriv,pbkdf2Sync,randomBytes} from 'node:crypto';

const base=process.env.MUKOROB_BASE_URL||'http://127.0.0.1:4173';
const password='synthetic-backup-pass';
function backup(iterations,rounds=250000){
  const salt=randomBytes(16),iv=randomBytes(12),format='mukorob-local-backup';
  const cipher=createCipheriv('aes-256-gcm',pbkdf2Sync(password,salt,rounds,32,'sha256'),iv);
  const stores={users:[{id:'restored'}],drafts:[{id:'draft',title:'My draft'}]};
  const body=JSON.stringify({format,database:{schema:3,stores}});
  const ciphertext=Buffer.concat([cipher.update(body),cipher.final(),cipher.getAuthTag()]);
  return {format,version:'0.7.1',iterations,kdf:'PBKDF2-SHA256',cipher:'AES-256-GCM',
    salt:salt.toString('base64'),iv:iv.toString('base64'),ciphertext:ciphertext.toString('base64')};
}
async function firstRun(page){
  await page.goto(base);
  await page.locator('#mkFirstRunRestore summary').click();
  await expect(page.locator('#mkFirstRunChoose')).toBeVisible();
  await expect(page.locator('#bootstrapView')).toBeHidden();
  await page.locator('#mkFirstRunPassword').fill(password);
}
async function restore(page,env,message){
  await page.locator('#mkFirstRunFile').setInputFiles({
    name:'test.mkb.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(env))
  });
  await expect(page.locator('#mkFirstRunStatus')).toContainText(message,{timeout:15000});
}
for(const [value,rounds] of [[undefined,250000],['invalid',250000],[125000,125000],[1,100000],[2000001,2000000]]){
  test('First-run backup restores without a session, iterations '+value,async({page})=>{
    await firstRun(page);
    await restore(page,backup(value,rounds),'Restore complete');
    expect(await page.evaluate(async()=>{
      const {state,db}=window.MukorobApp;
      return [state.auth.user,(await db.get('users','restored')).id,(await db.get('drafts','draft')).title];
    })).toEqual([null,'restored','My draft']);
  });
}
test('First-run restore rejects tampering, wrong credentials and changes of owner',async({page})=>{
  await firstRun(page);
  const env=backup(250000);
  const bytes=Buffer.from(env.ciphertext,'base64');bytes[0]^=1;
  await restore(page,{...env,ciphertext:bytes.toString('base64')},'damaged');
  await page.locator('#mkFirstRunPassword').fill('wrong password');
  await restore(page,env,'incorrect');
  await page.locator('#mkFirstRunPassword').fill(password);
  await page.evaluate(()=>window.MukorobApp.state.auth.user={id:'staff',role:'staff'});
  await restore(page,env,'Super Admin authentication');
  await page.evaluate(async()=>{
    const {db,state}=window.MukorobApp;
    state.auth.user=null;
    const original=db.importSnapshot;
    db.importSnapshot=async(...args)=>{
      db.importSnapshot=original;
      await db.put('users',{id:'concurrent'});
      return original(...args);
    };
  });
  await restore(page,env,'Account state changed');
  await restore(page,env,'signed-in Super Admin');
  // Even the regular Verify path must refuse a signed-out user.
  await page.locator('#mkBackupPassword').evaluate(el=>el.value='synthetic-backup-pass');
  await page.locator('#mkVerifyFile').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(env))});
  await expect(page.locator('#mkMigrationStatus')).toContainText('Super Admin authentication required');
  expect(await page.evaluate(async()=>{
    const db=window.MukorobApp.db;
    return [await db.getAll('users'),await db.get('drafts','draft')];
  })).toEqual([[{id:'concurrent'}],null]);
  await page.reload();
  await expect(page.locator('#mkFirstRunRestore')).toBeHidden();
});

test('Local Supabase initializes with CDNs blocked and permits only expected Auth and Storage calls',async({page})=>{
  const cdns=[],requests=[];
  await page.addInitScript(()=>{
    window.cspErrors=[];
    document.addEventListener('securitypolicyviolation',e=>window.cspErrors.push(e.violatedDirective));
  });
  await page.route(/^https:\/\/(esm\.sh|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net)\//,r=>{
    cdns.push(r.request().url());return r.abort();
  });
  await page.route('https://bitxwbayqnwyblkwqspy.supabase.co/**',route=>{
    const pathname=new URL(route.request().url()).pathname;
    requests.push(pathname);
    if(pathname==='/auth/v1/token')return route.fulfill({status:400,json:{error:'invalid_grant',error_description:'synthetic refusal'}});
    return route.fulfill({contentType:'application/pdf',body:'%PDF-synthetic'});
  });
  await page.goto(base);
  await page.waitForFunction(()=>window.MukorobSupabase?.client);
  const result=await page.evaluate(async()=>{
    const client=window.MukorobSupabase.client;
    const {error}=await client.auth.signInWithPassword({email:'test@example.invalid',password:'demo-only'});
    const {data}=await client.storage.from('fixture').download('demo.pdf');
    return [!!error,await data?.text(),performance.getEntriesByType('resource').some(r=>r.name.includes('/vendor/supabase.min.mjs'))];
  });
  expect(result).toEqual([true,'%PDF-synthetic',true]);
  expect(requests).toEqual(['/auth/v1/token','/storage/v1/object/fixture/demo.pdf']);
  expect(cdns).toEqual([]);
  expect(await page.evaluate(()=>window.cspErrors)).toEqual([]);
  await page.waitForFunction(()=>navigator.serviceWorker.controller);
  expect(await page.evaluate(async()=>!!await caches.match(new URL('./vendor/supabase.min.mjs',location.href)))).toBe(true);
});

test('Offline retries survive a full reload, escalate per account and clear on success',async({page})=>{
  await page.goto(base);
  await page.waitForFunction(()=>window.MukorobSupabase?.client);
  await page.evaluate(async()=>{
    const offline=await import('./js/modules/offline.js');
    const account={id:'example',role:'superadmin',fullName:'Test',authProvider:'supabase'};
    await offline.remember(account,'fixture-pass',true);
    for(let i=0;i<5;i++)await offline.unlock(' EXAMPLE ','wrong').catch(()=>{});
  });
  const lock=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('mk-unlock-lock-v1:example')));
  expect((await lock()).failures).toBe(5);
  await page.reload();
  const attempt=(id,password,now)=>page.evaluate(async({id,password,now})=>{
    const offline=await import('./js/modules/offline.js');
    if(now)Date.now=()=>now;
    try{await offline.unlock(id,password);return 'unlocked';}catch(e){return e.message;}
  },{id,password,now});
  let until=(await lock()).lockedUntil;
  expect(await attempt('example','fixture-pass',until-30000)).toMatch(/Wait 30 seconds/);
  expect(await attempt('other','fixture-pass')).toMatch(/not set up/);
  for(const delay of [120000,600000]){
    expect(await attempt('example','wrong',until)).toMatch(/Could not unlock/);
    expect((await lock()).lockedUntil-until).toBe(delay);
    until+=delay;
  }
  expect(await attempt('example','fixture-pass',until)).toBe('unlocked');
  expect(await lock()).toBeNull();
  await page.evaluate(async()=>{
    const offline=await import('./js/modules/offline.js');
    localStorage.setItem('mk-unlock-lock-v1:example','{"failures":5,"lockedUntil":100}');
    await offline.remember({id:'example',role:'superadmin',authProvider:'supabase'},'fixture-pass',true);
  });
  expect(await lock()).toBeNull();
});
