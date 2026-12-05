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
