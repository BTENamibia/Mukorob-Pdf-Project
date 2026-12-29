import {test,expect,openTestPdf} from './browser-fixtures.mjs';
import {PDFDocument,degrees} from 'pdf-lib';
import fs from 'node:fs';

async function agreement(){
  const doc=await PDFDocument.create();
  doc.addPage([600,840]);
  for(const angle of [0,90,180,270]){
    const p=doc.addPage([700,900]);
    p.setMediaBox(-25,-60,700,900);
    p.setCropBox(17,-30,550,800);
    p.setRotation(degrees(angle));
  }
  const last=doc.addPage([600,840]);
  last.setCropBox(0,0,600,1160); // Scanner crop extends beyond the physical sheet.
  for(const [label,y] of [['First signer',500],['Second signer',360]]){
    last.drawText(label,{x:60,y:y+20,size:12});
    last.drawLine({start:{x:110,y},end:{x:260,y},thickness:1});
  }
  return doc.save();
}
async function mark(page){
  await openTestPdf(page,await agreement());
  await page.evaluate(async()=>{
    const A=window.MukorobApp,s=A.state;
    A.setScale(.56);
    s.pageEls[5].wrap.scrollIntoView();
    await A.renderPage(6,true);
    const c=document.createElement('canvas');c.width=180;c.height=48;
    const ctx=c.getContext('2d');ctx.fillStyle='#f00000';ctx.fillRect(0,0,180,48);
    const src=c.toDataURL();
    s.annotations=Array.from({length:5},(_,i)=>({id:'test-'+i,page:i+2,type:'signature',src,
      rect:{x:.18,y:.54,w:.14,h:.06}}));
    A.drawAnnotationsForPage(6);
  });
  await page.waitForFunction(()=>{const s=window.MukorobApp.state;return !s.zoomPending && !s.pageEls[5].rendering && s.pageEls[5].canvas;});
  const overlay=page.locator('[data-annotation-id="test-4"] img');
  await expect(overlay).toBeVisible();
  const center=await overlay.evaluate(el=>{
    const rect=el.getBoundingClientRect(),page=el.closest('.pdf-page').querySelector('canvas').getBoundingClientRect();
    return [(rect.x+rect.width/2-page.x)/page.width,(rect.y+rect.height/2-page.y)/page.height];
  });
  expect(center[0]).toBeCloseTo(.25,2);expect(center[1]).toBeCloseTo(.57,2);
  return center;
}
// Render the actual file again. Checking for a PDF image operator alone misses misplaced marks.
async function positions(page,data){
  return page.evaluate(async bytes=>{
    const doc=await pdfjsLib.getDocument({data:new Uint8Array(bytes)}).promise,centres=[];
    for(let i=2;i<=6;i++){
      const p=await doc.getPage(i),viewport=p.getViewport({scale:1});
      const c=document.createElement('canvas');c.width=viewport.width;c.height=viewport.height;
      const ctx=c.getContext('2d');await p.render({canvasContext:ctx,viewport}).promise;
      const rgba=ctx.getImageData(0,0,c.width,c.height).data;
      let x=0,y=0,n=0;
      for(let k=0;k<rgba.length;k+=4)if(rgba[k]>190&&rgba[k+1]<50&&rgba[k+2]<50){
        n++;x+=(k/4)%c.width+.5;y+=Math.floor(k/4/c.width)+.5;
      }
      centres.push(n?[x/n/c.width,y/n/c.height]:null);
    }
    await doc.destroy();return centres;
  },data);
}
test('Downloaded signatures land on the same line at 56% zoom on cropped and rotated pages',async({page})=>{
  const center=await mark(page);
  const pending=page.waitForEvent('download');
  if(await page.locator('#btnDownload').isVisible())await page.locator('#btnDownload').click();
  else{await page.locator('#btnTools').click();await page.locator('#toolDownload').click();await page.getByRole('button',{name:'Save to PC',exact:true}).click();}
  const coords=await positions(page,Array.from(fs.readFileSync(await (await pending).path())));
  for(const xy of coords){
    expect.soft(xy?.[0]).toBeCloseTo(center[0],2);
    expect.soft(xy?.[1]).toBeCloseTo(center[1],2);
  }
});

test('Share sheet sends the actual marked PDF and leaves the source intact',async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'canShare',{value:({files})=>files.length===1&&files[0].type==='application/pdf'});
    Object.defineProperty(navigator,'share',{value:async({files})=>{
      window.shared={name:files[0].name,bytes:Array.from(new Uint8Array(await files[0].arrayBuffer()))};
    }});
  });
  const center=await mark(page);
  await page.locator('#btnDeviceShare').click();
  await expect(page.locator('#mkSharePdf canvas')).toBeVisible();
  await page.locator('#mkSharePdf select').selectOption('6');
  await expect(page.locator('#mkShareSend')).toBeEnabled();
  if(process.env.MUKOROB_SCREENSHOTS)await page.screenshot({path:'../mobile153/share-'+page.viewportSize().width+'.png',scale:'css'});
  await page.locator('#mkShareZoom').click();
  expect(await page.locator('.share-preview').evaluate(el=>el.scrollHeight>el.clientHeight&&el.scrollTop>0)).toBe(true);
  await page.locator('#mkShareZoom').click();
  expect(await page.evaluate(()=>window.shared)).toBeUndefined();
  await page.locator('#mkShareSend').click();
  await expect(page.locator('#mkSharePdf')).toHaveCount(0);
  const data=await page.evaluate(()=>window.shared);
  expect(data.name).toMatch(/edited.+pdf$/);
  for(const xy of await positions(page,data.bytes)){
    expect(xy[0]).toBeCloseTo(center[0],2);expect(xy[1]).toBeCloseTo(center[1],2);
  }
  const original=await page.evaluate(()=>Array.from(new Uint8Array(window.MukorobApp.state.fileBytesForExport)));
  expect((await positions(page,original)).every(x=>x===null)).toBe(true);
});

test('Unsupported sharing offers save and rechecks access before handing over any bytes',async({page})=>{
  await page.addInitScript(()=>Object.defineProperty(navigator,'canShare',{value:()=>false}));
  await openTestPdf(page,await agreement());
  await page.locator('#btnTools').click();await page.locator('#toolDeviceShare').click();
  await expect(page.locator('#mkShareSave')).toBeEnabled();
  await expect(page.locator('#mkShareSend')).toBeHidden();
  await page.evaluate(()=>{window.MukorobApp.state.auth.user.role='staff';});
  await page.locator('#mkShareSave').click();
  await expect(page.locator('#mkSharePdf')).toHaveCount(0);
  expect(await page.evaluate(()=>window.__saved)).toBeUndefined();
});

test('Android share bridge sends all PDF bytes and can stop before another chunk',async({page})=>{
  await page.route('https://appassets.androidplatform.net/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
  await page.goto('https://appassets.androidplatform.net/assets/app/index.html');
  await page.addScriptTag({path:'js/native-file-bridge.js'});
  const result=await page.evaluate(async()=>{
    const calls=[];
    window.MukorobSave={postMessage(message){
      if(message.startsWith('{'))calls.push({meta:JSON.parse(message),received:0});
      const call=calls.at(-1);
      if(!message.startsWith('{')&&message!=='cancel')call.received+=atob(message).length;
      const data=message==='cancel'?'cancelled':call.received===call.meta.size?'shared':'next';
      queueMicrotask(()=>this.onmessage({data}));
    }};
    const pdf=new Blob([new Uint8Array(230000)],{type:'application/pdf'});
    const first=await window.mukorobNativeShare(pdf,'Scan.pdf',()=>true);
    const next=await window.mukorobNativeShare(pdf,'Private.pdf',()=>false);
    return {first,next,calls};
  });
  expect(result.first).toBe(true);expect(result.next).toBe(false);
  expect(result.calls[0]).toEqual({meta:{mime:'application/pdf',name:'Scan.pdf',size:230000,share:true},received:230000});
  expect(result.calls[1].received).toBe(0);
});
