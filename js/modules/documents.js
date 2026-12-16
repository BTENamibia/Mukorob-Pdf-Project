import {A,panel,el,field,download} from './suite.js';
import {security,access} from './protection.js';
import {conversion} from './convert.js';
import {pageIndices} from './document-engine.mjs';
import {importText,exportText,pack} from './formats.js';
const row=p=>el(p,'div','','mk-row');
const hint=(p,s)=>el(p,'p',s,'muted');
const types={docx:'wordprocessingml.document',xlsx:'spreadsheetml.sheet',pptx:'presentationml.presentation'};
export async function pagesOf(pdf,range='all'){
  const pages=[];let length=0;
  for(const index of pageIndices(range,pdf.numPages)){
    const content=await (await pdf.getPage(index+1)).getTextContent();
    let line='',end=0,y=0;const lines=[];
    for(const item of content.items){
      if(!item.str)continue;
      const [, , , ,x,top]=item.transform;
      if(line&&Math.abs(top-y)>3){lines.push(line);line='';}
      if(line&&x-end>18)line+='\t';
      else if(line&&!line.endsWith(' ')&&x-end>1)line+=' ';
      line+=item.str;y=top;end=x+item.width;
      if(item.hasEOL){lines.push(line);line='';}
    }
    if(line)lines.push(line);
    const text=lines.join('\n');length+=text.length;
    if(length>500000)throw Error('Select fewer pages. The text limit is 500,000 characters.');
    pages.push({page:index+1,text});
  }
  if(!pages.some(p=>p.text.trim()))throw Error('No readable text. Use PDF tools → Recognise text (OCR) and open the searchable copy.');
  return pages;
}
export async function createTextPdf(value){
  const pdf=await PDFLib.PDFDocument.create(),font=await pdf.embedFont(PDFLib.StandardFonts.Helvetica);
  if(!value.trim()||value.length>500000)throw Error('Enter text up to 500,000 characters.');
  let pg,y;
  function next(){
    pg=pdf.addPage([595,842]);y=782;
    pg.drawText(String(pdf.getPageCount()),{x:534,y:28,font,size:9});
  }
  next();
  function draw(line){
    if(y<54)next();
    pg.drawText(line,{x:44,y,font,size:11});y-=16;
  }
  for(const paragraph of value.split(/\r?\n/)){
    if(paragraph==='---'){next();continue;}
    let line='';
    for(const word of paragraph.replace(/\t/g,'    ').split(' ')){
      const s=line?line+' '+word:word;
      if(font.widthOfTextAtSize(s,11)<=505){line=s;continue;}
      if(line)draw(line);line='';
      for(const c of word){if(font.widthOfTextAtSize(line+c,11)>505){draw(line);line='';}line+=c;}
    }
    draw(line);
  }
  return pdf.save();
}
async function working(){
  if(!A.hasPermission('edit')||!A.hasPermission('download'))throw Error('Editing and download permissions required.');
  for(const a of A.state.annotations){
    if(!A.hasPermission(['signature','stamp'].includes(a.type)?a.type:'annotate'))throw Error('Missing annotation permission.');
  }
  return A.buildWorkingPdfBytes();
}
export function documents(start){
  if(!A.requirePermission('open'))return;
  const ui=panel('Office documents','Mukorob App · on this device');
  const {d,body,nav,btn,page,ensure,run,status}=ui;
  const original=A.state.pdfDoc;
  const base=(A.state.fileName||'Document').replace(/\.pdf$/i,'');
  const requirePdf=()=>{ensure();if(!original||original!==A.state.pdfDoc)throw Error('Open a PDF and try again.');};
  const checkDownload=()=>{ensure();if(!A.hasPermission('download'))throw Error('Download permission required.');};
  function office(){
    page('Convert','Create or convert a document');
    hint(body,'Text mode imports text and stored values. Use Keep layout for Office formatting, images, formulas and Windows file conversion.');
    const pick=field(body,'Word, Excel, PowerPoint, OpenDocument or text file','','file');
    pick.accept='.docx,.xlsx,.pptx,.odt,.odp,.ods,.txt,.csv,.tsv,.md';
    const actions=row(body);
    const name=field(body,'Output name',base);
    const edit=field(body,'Document text','','area');edit.rows=10;edit.maxLength=500000;
    edit.placeholder='Type here or import a document. Use a line containing --- for a page or slide break.';
    pick.onchange=()=>run(async()=>{
      const file=pick.files[0];if(!file)return;
      const text=await importText(file);ensure();
      if(!text.trim()||text.length>500000)throw Error('No readable text or document too large.');
      name.value=file.name.replace(/\.[^.]+$/,'');edit.value=text;
    });
    if(original){
      const range=field(actions,'PDF pages','all');
      btn(actions,'Extract open PDF text',async()=>{
        requirePdf();checkDownload();
        const text=await pagesOf(original,range.value);requirePdf();
        edit.value=text.map(p=>p.text).join('\n---\n');
      });
    }
    hint(body,'Excel uses tabs or three spaces between columns. PDF output uses a simple Latin text layout.');
    const bar=row(body);
    const output=()=>name.value.replace(/[\\/:*?"<>|]/g,'-').trim().slice(0,120)||'Document';
    async function render(){
      checkDownload();
      try{return await createTextPdf(edit.value);}
      catch(e){throw /WinAnsi/.test(e.message)?Error('Some characters require a different font. Save as Word to retain them.'):e;}
    }
    btn(bar,'Save PDF',async()=>{const bytes=await render();checkDownload();await A.saveBytesAs(bytes,output()+'.pdf');},'primary');
    btn(bar,'Open as PDF',async()=>{
      if(A.state.pdfDoc&&!confirm('Save any unsaved changes first. Open this document in the reader?'))return;
      const bytes=await render();checkDownload();d.close();
      await A.openFile(new File([bytes],output()+'.pdf',{type:'application/pdf'}));
    });
    for(const [ext,label] of [['docx','Word'],['xlsx','Excel'],['pptx','PowerPoint']]){
      btn(bar,'Save '+label,async()=>{checkDownload();await download(exportText(edit.value,ext),output()+'.'+ext,'application/vnd.openxmlformats-officedocument.'+types[ext]);});
    }
    btn(bar,'Save text',async()=>{checkDownload();await download(edit.value,output()+'.txt','text/plain');});
  }
  function copies(){
    requirePdf();page('PDF copies','Edit a PDF copy');
    hint(body,'Creates a new PDF. Cropping only changes the visible area. Use Redact a copy to remove sensitive content.');
    const action=field(body,'Operation','Crop margins','',['Crop margins','Insert pages','Replace page','Add bookmark','Set page labels','Attach a file','Edit properties','Create form field','Add link','Export PNG images']);
    const fields=el(body,'div');
    action.onchange=()=>{
      fields.replaceChildren();
      const op=action.value;
      const multiple=['Crop margins','Export PNG images'].includes(op);
      const range=!['Edit properties','Attach a file'].includes(op)?field(fields,multiple?'Pages':'Page number',multiple?'all':String(A.state.currentPage||1)):null;
      let file,text,author,coords,kind;
      if(['Replace page','Insert pages','Attach a file'].includes(op)){
        if(op==='Insert pages')hint(fields,'All pages from the selected PDF will be inserted before this page.');
        if(op==='Replace page')hint(fields,'Choose a one-page PDF to replace the selected page.');
        file=field(fields,'Choose file','','file');if(op!=='Attach a file')file.accept='.pdf';
      }
      if(op==='Crop margins')coords=field(fields,'Left, bottom, right, top (points)','18, 18, 18, 18');
      if(op==='Add link'||op==='Create form field'){
        text=field(fields,op==='Add link'?'HTTPS destination':'Unique field name');
        coords=field(fields,'X, Y, width, height in points from lower left of unrotated page','50, 50, 160, 24');
        if(op==='Create form field')kind=field(fields,'Field type','Text','',['Text','Check box']);
      }
      if(op==='Add bookmark')text=field(fields,'Bookmark title');
      if(op==='Set page labels'){text=field(fields,'Number prefix','Page ');hint(fields,'Replaces existing page labels from the chosen start page with a new numbering sequence.');}
      if(op==='Edit properties'){text=field(fields,'Title',base);author=field(fields,'Author');}
      btn(fields,op==='Export PNG images'?'Save PNG archive':'Save edited copy',async()=>{
        requirePdf();checkDownload();
        const pages=range?pageIndices(range.value,original.numPages):[];
        if(!multiple&&range&&pages.length!==1)throw Error('Choose a single page.');
        const lib=window.PDFLib,doc=await lib.PDFDocument.load(await working());
        const i=pages[0],p=range?doc.getPage(i):null;
        if(op==='Export PNG images'){
          if(pages.length>20)throw Error('Export at most 20 pages per archive.');
          const pdf=await pdfjsLib.getDocument({data:await doc.save()}).promise,files={};let size=0;
          try{
            for(const index of pages){
              requirePdf();status.textContent='Rendering page '+(index+1);
              const page=await pdf.getPage(index+1),raw=page.getViewport({scale:1});
              const viewport=page.getViewport({scale:Math.min(2,2000/Math.max(raw.width,raw.height))});
              const canvas=document.createElement('canvas');canvas.width=viewport.width;canvas.height=viewport.height;
              await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
              const blob=await new Promise(resolve=>canvas.toBlob(resolve));size+=blob.size;
              if(size>64000000)throw Error('Select fewer pages. PNG output exceeds 64 MB.');
              files['page-'+(index+1)+'.png']=new Uint8Array(await blob.arrayBuffer());
            }
            checkDownload();await download(pack(files),base+' images.zip','application/zip');status.textContent='Image archive prepared.';
          }finally{await pdf.destroy();}
          return;
        }
        let rect;
        if(coords){
          rect=coords.value.split(',').map(Number);
          if(rect.length!==4||rect.some(v=>!Number.isFinite(v)||v<0))throw Error('Enter four non-negative measurements.');
        }
        if(op==='Crop margins'){
          const [l,b,r,t]=rect;
          for(const n of pages){
            const pg=doc.getPage(n),box=pg.getCropBox();
            if(l+r>=box.width||b+t>=box.height)throw Error('Margins exceed the selected page.');
            pg.setCropBox(box.x+l,box.y+b,box.width-l-r,box.height-b-t);
          }
        }
        if(file){
          const f=file.files[0];if(!f||f.size>20000000)throw Error('Choose a file up to 20 MB.');
          if(op==='Attach a file')await doc.attach(await f.arrayBuffer(),f.name,{mimeType:f.type||'application/octet-stream'});
          else{
            const src=await lib.PDFDocument.load(await f.arrayBuffer());
            if(op==='Replace page'&&src.getPageCount()!==1)throw Error('Select a single-page replacement.');
            const add=await doc.copyPages(src,src.getPageIndices());
            add.forEach((pg,k)=>doc.insertPage(i+k,pg));if(op==='Replace page')doc.removePage(i+1);
          }
        }
        if(op==='Edit properties'){doc.setTitle(text.value);doc.setAuthor(author.value);}
        const key=k=>lib.PDFName.of(k),str=s=>lib.PDFHexString.fromText(s),ctx=doc.context;
        if(op==='Set page labels'){
          const nums=i?[0,{S:'D'}]:[];nums.push(i,{S:'D',P:str(text.value),St:1});doc.catalog.set(key('PageLabels'),ctx.obj({Nums:nums}));
        }
        if(op==='Add bookmark'){
          if(!text.value.trim())throw Error('Name your bookmark.');
          let outlines=doc.catalog.lookup(key('Outlines'));
          if(!outlines){outlines=ctx.obj({Type:'Outlines'});doc.catalog.set(key('Outlines'),ctx.register(outlines));}
          const prev=outlines.get(key('Last'));
          const item=ctx.obj({Title:str(text.value),Parent:doc.catalog.get(key('Outlines')),Dest:[p.ref,'Fit']});
          const link=ctx.register(item);
          if(prev){item.set(key('Prev'),prev);ctx.lookup(prev).set(key('Next'),link);}else outlines.set(key('First'),link);
          outlines.set(key('Last'),link);
          outlines.set(key('Count'),lib.PDFNumber.of((outlines.lookup(key('Count'))?.asNumber()||0)+1));
        }
        if(op==='Add link'||op==='Create form field'){
          const [x,y,width,height]=rect;
          if(width<5||height<5||x+width>p.getWidth()||y+height>p.getHeight()||!text.value.trim())throw Error('Fill the label and fit the rectangle on the page.');
          if(kind){
            const form=doc.getForm(),f=kind.value==='Text'?form.createTextField(text.value):form.createCheckBox(text.value);
            f.addToPage(p,{x,y,width,height});
          }else{
            const url=new URL(text.value);if(url.protocol!=='https:')throw Error('Use an HTTPS address.');
            const annot=ctx.obj({Type:'Annot',Subtype:'Link',Rect:[x,y,x+width,y+height],Border:[0,0,1],C:[0,.3,.8],A:{Type:'Action',S:'URI',URI:lib.PDFString.of(url.href.replaceAll('(','%28').replaceAll(')','%29'))}});
            p.node.addAnnot(ctx.register(annot));
          }
        }
        const bytes=await doc.save();requirePdf();checkDownload();await A.saveBytesAs(bytes,base+' copy.pdf');
      },'primary');
    };
    action.onchange();
  }
  const layout=()=>conversion(ui,original,base,pagesOf,types);
  const protect=()=>security(ui,original,base);
  const accessible=()=>access(ui,original,base,pagesOf);
  if(A.hasPermission('edit')){
    btn(nav,'Convert',office);btn(nav,'Keep layout',layout);
    if(original)btn(nav,'PDF copies',copies);
  }
  if(original){
    btn(nav,'Security',protect);btn(nav,'Accessibility',accessible);
    if(start==='security'||!A.hasPermission('edit'))return protect();
    if(start==='access')return accessible();
  }
  if(!A.hasPermission('edit')){d.close();A.toast('Open a PDF to check accessibility or sign.');return;}
  if(start==='layout')layout();else office();
}
document.querySelector('#toolOffice')?.addEventListener('click',()=>{
  document.querySelector('#toolsMenu').hidden=true;documents();
});
document.querySelector('#homeDocuments')?.addEventListener('click',()=>documents());
