import {test,expect,openTestPdf} from './browser-fixtures.mjs';
import {PDFDocument} from 'pdf-lib';
import fs from 'node:fs';

async function sample(page){
  const doc=await PDFDocument.create();
  doc.addPage().drawText('Payment is due Tuesday.',{size:12,x:60,y:600});
  await openTestPdf(page,await doc.save());
}
test('Document tools choose a PDF from the dashboard and offer real operations',async({page})=>{
  await sample(page);
  await page.evaluate(async()=>{await window.MukorobApp.closeDocument();document.querySelector('#toolDocumentTools').click();});
  for(const id of ['toolImagesToPdf','toolCombinePdfs','toolExtractCopy','toolDecoratePdf','toolFillForm','studio-ocr','studio-redact','studio-optimise']){
    await expect(page.locator('#'+id)).toBeEnabled();
  }
  await page.locator('#toolDecoratePdf').click();
  const pdf=await PDFDocument.create();pdf.addPage();
  await page.getByLabel('Choose a PDF to continue').setInputFiles({name:'Example.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())});
  await expect(page.getByLabel('Watermark text (optional)')).toBeVisible({timeout:25000});
});
test('Office preservation retains embedded binary content and edits one formula',async({page})=>{
  await sample(page);
  const data=await page.evaluate(async()=>{
    const {archive,exportText,pack}=await import('./js/modules/formats.js');
    const {editOffice}=await import('./js/modules/convert.js');
    const parts=exportText('Item\tPrice\nBoxes\t10\nTotal\t0','xlsx',true);
    parts['xl/media/picture.png']=new Uint8Array([11,23,47]);
    const input=new File([pack(parts)],'Demo.xlsx');
    const saved=await editOffice(input,{find:'Boxes',replacement:'Files',cell:'B3',formula:'=SUM(B2:B2)'});
    const zip=await archive(new File([saved.bytes],'Edited.xlsx'));
    const text=(await zip.read('xl/worksheets/sheet1.xml')).documentElement.textContent;
    const untouched=await zip.raw('xl/media/picture.png');
    return [text,Array.from(untouched)];
  });
  expect(data[0]).toContain('Files');expect(data[0]).toContain('SUM(B2:B2)');expect(data[1]).toEqual([11,23,47]);
});
test('Security rewrites source operators, encrypts and reopens with password, exports archive',async({page},info)=>{
  test.setTimeout(100000);
  await sample(page);
  const show=()=>page.evaluate(()=>document.querySelector('#toolOffice').click());
  const d=page.locator('.mk-suite[open]');
  await show();await d.getByRole('button',{name:'Security',exact:true}).click();
  await d.getByLabel('Find exact text').fill('Tuesday');await d.getByLabel('Replacement').fill('Friday');
  await d.getByText('Save rewritten PDF').click();
  await expect(d.locator('[role=status]')).toContainText('1 text runs');
  const changed=await page.evaluate(async()=>{
    const doc=await pdfjsLib.getDocument({data:new Uint8Array(window.__saved.bytes)}).promise;
    return (await (await doc.getPage(1)).getTextContent()).items.map(x=>x.str).join('');
  });
  expect(changed).toContain('Friday');expect(changed).not.toContain('Tuesday');
  await d.getByRole('button',{name:'Accessibility',exact:true}).click();
  await d.getByText('Inspect pages').click();
  await expect(d.getByText(/No structure tree/)).toBeVisible();
  await page.evaluate(()=>window.__saved=null);
  await d.getByText('Save PDF/A-2b copy').click();
  await page.waitForFunction(()=>window.__saved?.name.endsWith('archive.pdf'));
  const pdf=Buffer.from(await page.evaluate(()=>window.__saved.bytes));
  expect(pdf.toString('latin1')).toContain('pdfaid:conformance="B"');
  if(!process.env.CI)fs.writeFileSync(info.outputPath('archive.pdf'),pdf);
  await d.getByRole('button',{name:'Security',exact:true}).click();
  for(const label of ['New PDF password','Confirm PDF password'])await d.getByLabel(label).fill('test-only-123456');
  await d.getByText('Save encrypted PDF').click();
  await page.waitForFunction(()=>window.__saved?.name.endsWith('protected.pdf'));
  await d.getByRole('button',{name:'Close',exact:true}).click();
  await page.evaluate(()=>{window.MukorobApp.openFile(new File([new Uint8Array(window.__saved.bytes)],'Test protected.pdf',{type:'application/pdf'}));});
  await page.getByLabel('Enter the PDF password').fill('test-only-123456');
  await page.locator('dialog[open]').getByRole('button',{name:'Open PDF',exact:true}).click();
  await expect(page.locator('#docTitle')).toHaveText('Test protected');
});
test('AI prepares a reviewable brief with page citations without sending it',async({page})=>{
  await sample(page);
  await page.evaluate(()=>document.querySelector('#toolAI').click());
  const d=page.locator('.mk-suite[open]');
  await d.getByRole('button',{name:'Workspace',exact:true}).click();
  await d.getByRole('combobox',{name:'Task',exact:true}).selectOption('Obligations');
  await d.getByText('Prepare brief').click();
  await expect(d.getByLabel('Review and remove private information')).toHaveValue(/\[p. 1\] Payment is due Tuesday/);
  await expect(d.getByRole('link',{name:'Open ChatGPT'})).toHaveAttribute('href','https://chatgpt.com/');
});
test('Mobile update checks use a new icon and respect active work and native installation rules',async({page})=>{
  const source=fs.readFileSync('js/modules/update-manager.js','utf8');
  const manifest=JSON.parse(fs.readFileSync('manifest.webmanifest','utf8'));
  expect(manifest.id).toBe(manifest.start_url);
  expect(manifest.icons.every(x=>x.src.endsWith('?blue='+manifest.version))).toBe(true);
  const result=await page.evaluate(async script=>{
    const check=async(native,busy)=>{
      const state={reload:0,downloads:0,checked:0};
      const panel=document.createElement('section');let click;
      const doc={visibilityState:'visible',readyState:'complete',querySelector:s=>s.startsWith('meta')?{content:'0.14.0'}:null,
        getElementById:()=>null,createElement:t=>t==='section'?panel:document.createElement(t),
        body:{appendChild:node=>{click=node;}},head:{appendChild(){}},addEventListener(){}};
      const app={MukorobApp:{state:{pdfDoc:busy?{}:null}},addEventListener(){},dispatchEvent:()=>state.downloads++};
      const location={hostname:native?'appassets.androidplatform.net':'btenamibia.github.io',protocol:'https:',href:'https://btenamibia.github.io/Mukorob-Pdf-Project/index.html',replace:()=>state.reload++};
      const navigator={onLine:true,serviceWorker:{getRegistration:async()=>null,register:async()=>({update:async()=>{}}),controller:{postMessage:(m,[p])=>p.postMessage({version:'0.15.0'})},addEventListener(){}}};
      const fetch=async()=>{state.checked++;return {ok:true,text:async()=>'0.15.0'};};
      new Function('window','location','document','navigator','fetch','setInterval','sessionStorage',script)(app,location,doc,navigator,fetch,()=>{},new MapStorage());
      for(let i=0;i<50&&!state.reload&&!click;i++)await new Promise(done=>setTimeout(done,10));
      if(native)click?.querySelector('#mkUpdateNow')?.click();
      return state;
    };
    class MapStorage{getItem(){return null}setItem(){}}
    return [await check(false,false),await check(false,true),await check(true,false)];
  },source);
  expect(result[0].reload).toBe(1);expect(result[1].reload).toBe(0);
  expect(result[2]).toMatchObject({reload:0,downloads:1,checked:1});
});
