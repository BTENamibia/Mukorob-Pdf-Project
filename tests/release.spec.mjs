import { test,expect,openTestPdf } from './browser-fixtures.mjs';
import { PDFDocument } from 'pdf-lib';
import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
const base=process.env.MUKOROB_BASE_URL||'http://127.0.0.1:4173';
async function sheet(page,mode,url){
  const source=await PDFDocument.create();
  source.addPage([450,180]).drawText('MUKOROB TEST',{x:40,y:78,size:38});
  source.setTitle('Private original');
  await openTestPdf(page,await source.save(),url);
  await page.locator('#btnTools').click();
  await page.locator('#toolDocumentTools').click();
  await page.locator('#studio-'+mode).click();
}
async function saved(page){
  await expect(page.locator('#documentToolsModal [role=status]')).toContainText('copy saved',{timeout:45000});
  return page.evaluate(async()=>{
    const doc=await pdfjsLib.getDocument({data:new Uint8Array(window.__saved.bytes)}).promise;
    const first=await doc.getPage(1);
    const canvas=document.createElement('canvas'),viewport=first.getViewport({scale:1});
    canvas.width=viewport.width;canvas.height=viewport.height;
    const ctx=canvas.getContext('2d');
    await first.render({canvasContext:ctx,viewport}).promise;
    return {text:(await first.getTextContent()).items.map(i=>i.str).join(''),title:(await doc.getMetadata()).info.Title,
      pixel:ctx.getImageData(150,110,1,1).data[0],pages:doc.numPages,name:window.__saved.name};
  });
}
test('English OCR uses verified engine assets and produces selectable text',async({page})=>{
  const files={
    'worker.min.js':'tesseract.js/dist/worker.min.js','tesseract.min.js':'tesseract.js/dist/tesseract.min.js',
    'tesseract-core-lstm.wasm.js':'tesseract.js-core/tesseract-core-lstm.wasm.js',
    'eng.traineddata.gz':'@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'
  };
  for(const [file,source] of Object.entries(files)){
    expect(fs.readFileSync('vendor/ocr/'+file).equals(fs.readFileSync('node_modules/'+source))).toBe(true);
  }
  const external=[];
  page.on('request',req=>{if(req.url().includes('cdn.jsdelivr.net'))external.push(req.url());});
  await sheet(page,'ocr');await page.locator('#mkSaveStudio').click();
  const result=await saved(page);
  expect(result.text).toMatch(/MUKOROB\s*TEST/i);
  expect(external).toEqual([]);
});
test('Android OCR reads the uncompressed language file packaged in the APK',async({page})=>{
  const app='https://appassets.androidplatform.net/assets/app/';
  const language='vendor/ocr/eng.traineddata';
  const requests=[];
  await page.route('https://appassets.androidplatform.net/**',async route=>{
    const url=new URL(route.request().url());
    if(!url.href.startsWith(app))return route.abort();
    const path=url.pathname.slice('/assets/app/'.length);
    if(path.startsWith(language)){
      requests.push(path);
      if(path!==language)return route.fulfill({status:404});
      return route.fulfill({body:gunzipSync(fs.readFileSync(language+'.gz')),contentType:'application/octet-stream'});
    }
    return route.fulfill({response:await route.fetch({url:base+'/'+path+url.search})});
  });
  await sheet(page,'ocr',app+'index.html');
  await page.locator('#mkSaveStudio').click();
  await expect.poll(()=>requests,{timeout:15000}).toEqual([language]);
  expect((await saved(page)).text).toMatch(/MUKOROB\s*TEST/i);
});
test('Redaction removes original content and metadata and overwrites marked pixels',async({page})=>{
  await sheet(page,'redact');
  await expect(page.locator('#documentToolsModal [role=status]')).toContainText('0 marked');
  const c=page.locator('.mk-mask');
  await c.scrollIntoViewIfNeeded();
  const {x,y,width,height}=await c.boundingBox();
  await page.mouse.move(x+.04*width,y+.1*height);await page.mouse.down();
  await page.mouse.move(x+.95*width,y+.85*height);await page.mouse.up();
  await expect(page.locator('#documentToolsModal [role=status]')).toContainText('1 marked');
  await page.locator('#mkSaveStudio').click();
  const result=await saved(page);
  expect(result.text).toBe('');expect(result.title).toBeFalsy();expect(result.pixel).toBe(0);
  expect(result.name).toContain('redacted');
});
test('Optimisation produces a separate image copy',async({page})=>{
  await sheet(page,'optimise');await page.locator('#mkSaveStudio').click();
  expect(await saved(page)).toMatchObject({pages:1,text:'',name:'Fixture (optimised).pdf'});
});
async function home(page){
  await page.goto(base);
  await page.waitForSelector('#mkMigrationPanel',{state:'attached'});
  await page.evaluate(()=>{
    const app=window.MukorobApp;
    app.state.auth.user={role:'superadmin',id:'test-only',permissions:{}};
    document.getElementById('authModal').hidden=true;
    document.getElementById('accessGate').hidden=true;
    window.dispatchEvent(new Event('mukorob:auth-changed'));
  });
}
test('Backup verifies without writing, restores binary records and aborts a partial import',async({page})=>{
  await home(page);
  await page.evaluate(async()=>{
    const db=window.MukorobApp.db;
    await db.put('users',{id:'synthetic'});
    await db.put('drafts',{id:'sample',bytes:new Uint8Array([1,2,3])});
  });
  await page.locator('#mkMigrationBtn').click();
  const pass=page.locator('#mkBackupPassword');
  await pass.fill('Synthetic-Only-003');
  const download=page.waitForEvent('download');
  await page.locator('#mkCreateBackup').click();
  const path=await (await download).path();
  expect(fs.readFileSync(path,'utf8')).not.toContain('synthetic');
  await page.evaluate(()=>window.MukorobApp.db.del('drafts','sample'));
  await pass.fill('wrong-passphrase');
  await page.locator('#mkVerifyFile').setInputFiles(path);
  await expect(page.locator('#mkMigrationStatus')).toContainText('incorrect');
  await pass.fill('Synthetic-Only-003');
  await page.locator('#mkVerifyFile').setInputFiles(path);
  await expect(page.locator('#mkMigrationStatus')).toContainText('Decryption verified');
  expect(await page.evaluate(()=>window.MukorobApp.db.get('drafts','sample'))).toBeNull();
  page.on('dialog',dialog=>dialog.accept());
  await page.locator('#mkRestoreFile').setInputFiles(path);
  await expect(page.locator('#mkMigrationStatus')).toContainText('Restore complete');
  expect(await page.evaluate(async()=>{
    const db=window.MukorobApp.db;
    let aborted=false;
    try{await db.importSnapshot({users:[{id:'unexpected'}],drafts:[{}]},false,()=>true);}catch{aborted=true;}
    return [aborted,await db.get('users','unexpected'),Array.from((await db.get('drafts','sample')).bytes)];
  })).toEqual([true,null,[1,2,3]]);
});
test('Download Centre only offers artifacts for a successful matching revision',async({page})=>{
  await home(page);
  await page.route('https://api.github.com/**',route=>{
    const run={head_branch:'main',event:'push',conclusion:'success',head_sha:'verified',id:90};
    if(route.request().url().includes('artifacts'))return route.fulfill({json:{artifacts:[
      {name:'mukorob-pdf-windows-v0.15.2-test',expired:false,id:10,size_in_bytes:1024},
      {name:'mukorob-pdf-android-v0.15.2-debug',expired:true,id:11}
    ]}});
    return route.fulfill({json:{workflow_runs:route.request().url().includes('native-build')?[{...run,id:89,head_sha:'untested'},run]:[run]}});
  });
  await page.locator('#homeDownloads').click();await page.getByText('Check available downloads').click();
  await expect(page.getByText('Download Windows ZIP')).toHaveAttribute('href',/runs\/90\/artifacts\/10$/);
  await expect(page.getByText('Download Android ZIP')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#mkQuick button')).toHaveCount(4);
  expect(await page.locator('#viewer').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
});
test('Android bridge waits for the save picker and acknowledges bounded chunks',async({page})=>{
  await page.route('https://appassets.androidplatform.net/**',r=>r.fulfill({body:'<html></html>',contentType:'text/html'}));
  await page.goto('https://appassets.androidplatform.net/assets/app/index.html');
  await page.addScriptTag({path:'js/native-file-bridge.js'});
  const result=await page.evaluate(async()=>{
    const parts=[];
    let meta,cancel=false;
    window.MukorobSave={postMessage(msg){
      if(msg.startsWith('{'))meta=JSON.parse(msg);
      else parts.push(atob(msg).length);
      const data=cancel?'cancelled':parts.reduce((a,b)=>a+b,0)===meta.size?'saved':'next';
      queueMicrotask(()=>this.onmessage({data}));
    }};
    const blob=new Blob([new Uint8Array(250000)],{type:'application/pdf'});
    const saved=await window.mukorobNativeSave(blob,'Sample.pdf');
    cancel=true;
    const second=await window.mukorobNativeSave(blob,'Sample.pdf');
    return {saved,second,parts,meta};
  });
  expect(result).toEqual({saved:true,second:false,parts:[98304,98304,53392],meta:{name:'Sample.pdf',mime:'application/pdf',size:250000}});
});
