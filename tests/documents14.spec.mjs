import {test,expect,openTestPdf} from './browser-fixtures.mjs';
import {PDFDocument,PDFName} from 'pdf-lib';
import {analyse,classify,difference} from '../js/modules/local-analysis.mjs';
test('Local ranking, classification, source references and change detection',()=>{
 const p=[{page:1,text:'Contract between two parties. Termination requires 30 days notice.'},{page:2,text:'Payment of NAD 150.00 is due 25 January 2027.'}];
 expect(analyse(p,'Ask','When is the payment due?')[0].page).toBe(2);
 expect(analyse(p,'Ask','Who is Tasmania?')).toHaveLength(0);
 expect(analyse(p,'Details').map(x=>x.value)).toEqual(['30 days','NAD 150.00','25 January 2027']);
 expect(analyse(p,'Summary').length).toBeGreaterThan(1);
 expect(analyse(p,'Clauses')[0].page).toBe(1);
 expect(classify('Invoice number 245, amount payable and balance due')).toBe('Invoice');
 expect(classify('Quotation price valid until July')).toBe('Quotation');
 expect(difference(p,p)).toHaveLength(0);expect(difference(p,[p[0]])[0].page).toBe(2);
});
async function open(page){
 const pdf=await PDFDocument.create(),p=pdf.addPage();p.drawText('Payment due on 25 January 2027.',{x:30,y:450,size:14});
 await openTestPdf(page,await pdf.save());
 await page.evaluate(()=>{window.MukorobApp.saveBytesAs=async(bytes,name)=>{window.__saved={bytes:Array.from(bytes),name};};});
}
test('Office text formats round trip locally and AI cites the open PDF',async({page})=>{
 await open(page);
 const result=await page.evaluate(async()=>{
   const {importText,exportText}=await import('./js/modules/formats.js');
   const rows=[];
   for(const ext of ['docx','pptx','xlsx']){
     const b=exportText('Test & data\nNAD\t123.45\n---\nSecond',ext);
     rows.push(await importText(new File([b],'Test.'+ext)));
   }
   return rows;
 });
 for(const s of result){expect(s).toContain('Test & data');expect(s).toContain('123.45');expect(s).toContain('Second');}
 await page.evaluate(()=>document.querySelector('#toolAI').click());
 const d=page.locator('.mk-suite[open]');
 await d.getByLabel('Question').fill('When is payment due?');
 await d.getByText('Find answers').click();
 await expect(d.getByText('Payment due on 25 January 2027.')).toBeVisible();
 await page.evaluate(()=>{
   const target=window.MukorobApp.state.pageEls[0].wrap;
   const scroll=target.scrollIntoView.bind(target);
   target.scrollIntoView=opts=>{window.followedSource=true;scroll(opts);};
 });
 await d.getByText('Go to page 1').click();
 expect(await page.evaluate(()=>window.followedSource)).toBe(true);
 await page.evaluate(()=>document.querySelector('#toolOffice').click());
 await d.getByText('Extract open PDF text').click();
 await expect(d.getByLabel('Document text')).toHaveValue(/Payment due/);
 await d.getByText('Save PDF',{exact:true}).click();
 await page.waitForFunction(()=>window.__saved);
 const out=await PDFDocument.load(Uint8Array.from(await page.evaluate(()=>window.__saved.bytes)));
 expect(out.getPageCount()).toBe(1);
});
test('New copy operations write bookmarks, crop, labels, fields and links without replacing source',async({page})=>{
 await open(page);
 await page.evaluate(()=>document.querySelector('#toolOffice').click());
 const d=page.locator('.mk-suite[open]');
 await d.getByText('PDF copies').click();
 async function save(op,label,value){
   await d.getByLabel('Operation').selectOption(op);
   if(label)await d.getByLabel(label).fill(value);
   await page.evaluate(()=>window.__saved=null);
   await d.getByText('Save edited copy').click();
   await page.waitForFunction(()=>window.__saved,null,{timeout:6000});
   return PDFDocument.load(Uint8Array.from(await page.evaluate(()=>window.__saved.bytes)));
 }
 const crop=await save('Crop margins');expect(crop.getPage(0).getCropBox().x).toBe(18);
 const b=await save('Add bookmark','Bookmark title','Introduction');expect(b.catalog.has(PDFName.of('Outlines'))).toBeTruthy();
 const f=await save('Create form field','Unique field name','Contact');expect(f.getForm().getFields()).toHaveLength(1);
 const l=await save('Add link','HTTPS destination','https://example.org');expect(l.getPage(0).node.Annots().size()).toBe(1);
 const lab=await save('Set page labels');expect(lab.catalog.has(PDFName.of('PageLabels'))).toBeTruthy();
 const meta=await save('Edit properties','Author','Synthetic');expect(meta.getAuthor()).toEqual('Synthetic');
 expect(meta.getPage(0).getCropBox().x).toBe(0);
});
