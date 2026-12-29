import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {pageIndices,visiblePoint,decoratePdf,imagesToPdf,formSchema,fillForm,exportWorkingPdf,extractPdf,combinePdfs} from '../js/modules/document-engine.mjs';
const require=createRequire(import.meta.url), lib=require('pdf-lib');
const doc=await lib.PDFDocument.create();doc.addPage([600,800]);doc.addPage([800,600]).setRotation(lib.degrees(90));
const form=doc.getForm();const text=form.createTextField('Full name');text.addToPage(doc.getPage(0),{x:30,y:700,width:200,height:24});
const check=form.createCheckBox('Approved');check.addToPage(doc.getPage(0),{x:30,y:650,width:20,height:20});
const choice=form.createDropdown('Office');choice.addOptions(['Windhoek','Walvis Bay']);choice.addToPage(doc.getPage(0),{x:30,y:600,width:180,height:24});
const locked=form.createTextField('Reference');locked.setText('BTE-001');locked.enableReadOnly();locked.addToPage(doc.getPage(0),{x:30,y:550,width:180,height:24});
const bytes=await doc.save();
assert.deepEqual(pageIndices('1,2-2,1',2),[0,1]);assert.deepEqual(pageIndices('all',2),[0,1]);
for(const bad of ['0','3','2-1','1,,2','1.5','foo'])assert.throws(()=>pageIndices(bad,2));
assert.deepEqual(visiblePoint(10,20,600,800,90),{x:20,y:10});
assert.deepEqual(visiblePoint(10,20,600,800,180),{x:590,y:20});
assert.deepEqual(visiblePoint(10,20,600,800,270),{x:580,y:790});
const filled=await fillForm(lib,bytes,{'Full name':'Bradz Trading Enterprises CC',Approved:true,Office:'Windhoek',Reference:'changed'});
const reopened=await lib.PDFDocument.load(filled);assert.equal(reopened.getForm().getTextField('Full name').getText(),'Bradz Trading Enterprises CC');
assert.equal(reopened.getForm().getCheckBox('Approved').isChecked(),true);assert.deepEqual(reopened.getForm().getDropdown('Office').getSelected(),['Windhoek']);assert.equal(reopened.getForm().getTextField('Reference').getText(),'BTE-001');
assert.equal(formSchema(lib,reopened).length,4);
assert.equal((await lib.PDFDocument.load(await fillForm(lib,filled,{},true))).getForm().getFields().length,0);
assert.equal((await lib.PDFDocument.load(bytes)).getForm().getTextField('Full name').getText(),undefined,'source bytes remain unchanged');
const decorated=await lib.PDFDocument.load(await decoratePdf(lib,filled,{watermark:'BTE COPY',numbering:true,pages:'2',start:5}));
assert.equal(decorated.getPageCount(),2);assert.equal(decorated.getPage(1).getRotation().angle,90);assert.equal(decorated.getForm().getTextField('Full name').getText(),'Bradz Trading Enterprises CC');
await assert.rejects(()=>decoratePdf(lib,bytes,{numbering:true,start:0}));
const png=fs.readFileSync(new URL('../icons/mukorob-blue-192.png',import.meta.url));
const imagePdf=await lib.PDFDocument.load(await imagesToPdf(lib,[{type:'image/png',bytes:png},{type:'image/png',bytes:png}]));
assert.equal(imagePdf.getPageCount(),2);assert.equal(imagePdf.getCreator(),'Mukorob App · Bradz Trading Enterprises CC');
await assert.rejects(()=>imagesToPdf(lib,[]));await assert.rejects(()=>imagesToPdf(lib,[{type:'text/plain',bytes:png}]));
const contents=page=>{
 const c=page.node.Contents();const streams=c instanceof lib.PDFArray?c.asArray().map(x=>page.doc.context.lookup(x)):[c];
 return streams.map(s=>Buffer.from(lib.decodePDFRawStream(s).decode()).toString()).join('\n');
};
for(const rotation of [0,90,180,270]){
 const base=await lib.PDFDocument.create();base.addPage([600,800]);
 const annotations=[{page:1,type:'signature',text:'Bradz',rect:{x:.1,y:.2,w:.3,h:.1}},{page:1,type:'stamp',src:'data:image/png;base64,'+png.toString('base64'),rect:{x:.1,y:.2,w:.3,h:.1}},{page:1,type:'highlight',rect:{x:.1,y:.2,w:.3,h:.1}},{page:1,type:'ink',points:[{x:.1,y:.2},{x:.2,y:.3}]}];
 const out=await lib.PDFDocument.load(await exportWorkingPdf(lib,await base.save(),new Map([[1,rotation]]),annotations));
 assert.equal(out.getPage(0).getRotation().angle,rotation);const stream=contents(out.getPage(0));assert.match(stream,/Tj/);assert.match(stream,/Do/);assert.match(stream,/h\nf\n/);assert.match(stream,/ l\n/);
 const W=rotation%180?800:600,H=rotation%180?600:800,p=visiblePoint(.1*W,.2*H,600,800,rotation);
 assert.ok(stream.includes(`${p.x} ${p.y} m`),`ink point maps correctly at ${rotation} degrees`);
}
// Drawn/uploaded PNG signatures must be written as images, not substituted with text.
{
 const picture=await lib.PDFDocument.create();picture.addPage([600,800]);
 const src='data:image/png;base64,'+png.toString('base64');
 const annotated=await lib.PDFDocument.load(await exportWorkingPdf(lib,await picture.save(),new Map(),[
  {page:1,type:'signature',src,rect:{x:.15,y:.22,w:.35,h:.12}}
 ]));
 assert.match(contents(annotated.getPage(0)),/Do/,'image signature must be embedded');
}
const manifest=JSON.parse(fs.readFileSync(new URL('../manifest.webmanifest',import.meta.url)));
for(const icon of manifest.icons){const data=fs.readFileSync(new URL('../'+icon.src,import.meta.url));assert.equal(data.subarray(1,4).toString(),'PNG');assert.equal(icon.sizes,`${data.readUInt32BE(16)}x${data.readUInt32BE(20)}`);}
console.log('Document workflows: form filling/flattening, images, decorations, all rotation exports and icon sizes PASS');

const extracted=await lib.PDFDocument.load(await extractPdf(lib,filled,'2,1'));
assert.equal(extracted.getPage(0).getWidth(),800);assert.equal(extracted.getPage(0).getRotation().angle,90);assert.equal(extracted.getForm().getFields().length,0);
assert.equal((await lib.PDFDocument.load(filled)).getForm().getFields().length,4);
const combined=await lib.PDFDocument.load(await combinePdfs(lib,[filled,filled]));assert.equal(combined.getPageCount(),4);assert.equal(combined.getForm().getFields().length,0);
await assert.rejects(()=>combinePdfs(lib,[filled]));await assert.rejects(()=>extractPdf(lib,filled,'3'));
console.log('Combine/extract: page order, rotations, forms, input validation and unchanged source PASS');
for(const [mode,width] of [['odd',600],[' EVEN ',800]]){
  const copy=await lib.PDFDocument.load(await extractPdf(lib,filled,mode));
  assert.equal(copy.getPageCount(),1);
  assert.equal(copy.getPage(0).getWidth(),width);
  const single=await copy.save();
  await assert.rejects(()=>extractPdf(lib,single,'even'),/no even pages/);
}
await assert.rejects(()=>extractPdf(lib,filled,' '),/Enter pages/);

for(const angle of [0,90,180,270]){
  const source=await lib.PDFDocument.create();
  const page=source.addPage([640,800]);
  page.setCropBox(30,50,500,660);page.setRotation(lib.degrees(angle));
  const original=await source.save();
  const result=await lib.PDFDocument.load(await decoratePdf(lib,original,{
    numbering:true,prefix:'BTE-',digits:6,start:9,position:'left'
  }));
  const stream=contents(result.getPage(0));
  assert.ok(stream.includes(Buffer.from('BTE-000009').toString('hex').toUpperCase()));
  const pt=visiblePoint(24,(angle%180?500:660)-24,500,660,angle);
  assert.ok(stream.includes(' '+(pt.x+30)+' '+(pt.y+50)+' Tm'),'Bates label crop offset '+angle);
}
await assert.rejects(()=>decoratePdf(lib,filled,{numbering:true,digits:14}),/digits/);
console.log('Bates numbering with crop offsets and four rotations passed.');
const fileBytes=name=>fs.readFileSync(new URL('../'+name,import.meta.url));
const shell=fileBytes('sw.js').toString();
const sameIcon=(alias,art)=>{
  assert.deepEqual(fileBytes(alias),fileBytes('icons/mukorob-blue-'+art+'.png'),alias);
  assert.ok(shell.includes("'./"+alias+"'"),'Missing offline icon '+alias);
};
for(const suffix of ['192','512','maskable-512']){
  for(const prefix of ['icon-','icons/icon-','icons/launcher-blue-'])sameIcon(prefix+suffix+'.png',suffix);
}
for(const apple of ['apple-touch-icon.png','apple-touch-icon-precomposed.png'])sameIcon(apple,'180');
for(const icon of [...manifest.icons,...manifest.shortcuts.flatMap(s=>s.icons),...manifest.file_handlers.flatMap(h=>h.icons)]){
  const size=icon.sizes.split('x')[0];
  assert.equal(icon.src,'icons/launcher-blue-'+(icon.purpose==='maskable'?'maskable-':'')+size+'.png?blue=15');
}
assert.match(fileBytes('index.html').toString(),/rel="apple-touch-icon" [^>]*href="apple-touch-icon\.png/);
assert.match(fileBytes('android/app/build.gradle').toString(),/launcher-blue-maskable-512\.png/);
console.log('Launcher assets match approved blue artwork on legacy, web, Apple and Android paths.');
