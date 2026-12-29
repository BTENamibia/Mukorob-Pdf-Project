import {test,expect,openTestPdf} from './browser-fixtures.mjs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),lib=require('pdf-lib');
async function fixture(){const doc=await lib.PDFDocument.create();doc.addPage([300,400]);return doc.save();}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1YkAAAAASUVORK5CYII=','base64');

test('scanner converts uploaded camera images into a PDF and opens it in Recent workflow',async({page})=>{
 await page.addInitScript(()=>{
  if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:()=>Promise.reject(Object.assign(new Error('No camera in test browser'),{name:'NotFoundError'}))});
 });
 await openTestPdf(page,await fixture());
 await page.locator('#btnTools').click();
 await page.locator('#toolScanDocument').click();
 await expect(page.locator('#mukorobScanner')).toBeVisible();
 await page.locator('#mkScannerFiles').setInputFiles({name:'scan-page.png',mimeType:'image/png',buffer:png});
 await expect(page.locator('#mkScannerGallery img')).toHaveCount(1);
 await expect(page.locator('#mkScannerSave')).toBeEnabled();
 await page.locator('#mkScannerSave').click();
 await expect(page.locator('#docTitle')).toContainText('Mukorob Scan');
 await expect(page.locator('#mukorobScanner')).toHaveCount(0);
 await expect(page.locator('.pdf-page')).toHaveCount(1);
});

test('Automatic scan waits for a whole steady sheet, corrects perspective and avoids duplicates',async({page},info)=>{
 await page.addInitScript(()=>{
   const c=document.createElement('canvas');c.width=720;c.height=1120;
   const ctx=c.getContext('2d');
   window.frameMode='blank';
   window.paint=()=>{
     ctx.fillStyle='#383936';ctx.fillRect(0,0,720,1120);
     if(window.frameMode==='blank')return;
     ctx.save();
     ctx.beginPath();ctx.moveTo(161,207);ctx.lineTo(577,232);ctx.lineTo(549,923);ctx.lineTo(135,910);ctx.closePath();
     ctx.fillStyle='white';ctx.fill();
     ctx.fillStyle='#152946';ctx.fillRect(223,350,193,12);
     for(let y=421;y<800;y+=22)ctx.fillRect(222,y,248,4);
     ctx.restore();
   };
   Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{
     window.paint();
     window.frameTimer=setInterval(window.paint,50);
     window.mockCamera=c.captureStream(20);return window.mockCamera;
   }});
 });
 await openTestPdf(page,await fixture());
 await page.locator('#btnTools').click();await page.locator('#toolScanDocument').click();
 await expect(page.locator('#mkScannerCapture')).toBeEnabled();
 const size=await page.locator('.mk-scanner-camera').boundingBox();
 if(info.project.name==='mobile'){
   expect(size.width).toBeGreaterThan(page.viewportSize().width*.96);
   expect(size.height).toBeGreaterThan(page.viewportSize().height*.70);
 }
 await page.waitForTimeout(1150);await expect(page.locator('#mkScannerReview')).toBeDisabled();
 await page.evaluate(()=>window.frameMode='steady');
 await expect(page.locator('#mkScannerReview')).toHaveText('Review (1)',{timeout:10000});
 if(process.env.MUKOROB_SCREENSHOTS)await page.screenshot({path:'../mobile153/scan-'+info.project.name+'.png',scale:'css'});
 await page.waitForTimeout(1600);
 await expect(page.locator('#mkScannerReview')).toHaveText('Review (1)');
 await page.evaluate(()=>window.frameMode='blank');
 await expect(page.locator('#mkCameraHint')).toContainText('corners');
 await page.waitForTimeout(930);
 await page.evaluate(()=>window.frameMode='steady');
 await expect(page.locator('#mkScannerReview')).toHaveText('Review (2)',{timeout:10000});
 await page.locator('#mkScannerReview').click();
 expect(await page.evaluate(()=>window.mockCamera.getVideoTracks()[0].readyState)).toBe('ended');
 const img=page.locator('#mkScannerGallery img').first();
 const dims=()=>img.evaluate(async el=>{await el.decode();return [el.naturalWidth,el.naturalHeight];});
 const cropped=await dims();
 await page.getByRole('button',{name:'Full frame'}).first().click();
 const full=await dims();
 expect(full[1]).toBeGreaterThan(cropped[1]);expect(full[0]).toBeGreaterThan(cropped[0]);
 await page.getByRole('button',{name:'Auto crop'}).click();
 await page.locator('#mkScannerSave').click();
 await expect(page.locator('#mukorobScanner')).toHaveCount(0);
 expect(await page.evaluate(()=>window.MukorobApp.state.numPages)).toBe(2);
});
