import {A,el,field,download} from './suite.js';
import {archive,pack,exportText} from './formats.js';
import {snapshots} from './precision.js';
import {pageIndices} from './document-engine.mjs';

const tags=(root,t)=>Array.from(root.getElementsByTagNameNS('*',t));
const mime='application/vnd.openxmlformats-officedocument.';
const serial=doc=>new XMLSerializer().serializeToString(doc);
const xmlNs='http://www.w3.org/XML/1998/namespace';
const extension=f=>f.name.split('.').pop().toLowerCase();
const docTypes={docx:'word/document.xml',pptx:'ppt/presentation.xml',xlsx:'xl/workbook.xml'};
const sheetName=/^xl\/worksheets\/sheet\d+\.xml$/;
const valid=(v,msg)=>{if(!v)throw Error(msg);};
export async function editOffice(file,{find='',replacement='',cell='',formula='',sheet='xl/worksheets/sheet1.xml'}){
  const ext=extension(file),zip=await archive(file),files=Object.create(null);
  valid(Object.hasOwn(docTypes,ext)&&zip.entries.has(docTypes[ext]),'Choose a Word, Excel or PowerPoint file in the modern Office format.');
  valid(find&&find.length<256||ext==='xlsx'&&cell,'Enter text to replace or choose a formula cell.');
  valid(!/[\x00-\x08\x0b-\x1f]/.test(replacement)&&replacement.length<=500,'Choose a short plain-text replacement.');
  let changes=0,newSize=0,formulaSet=false;
  for(const name of zip.entries.keys()){
    valid(!/vbaProject|_xmlsignatures|embeddings\/.*\.exe$/i.test(name),'Signed or macro-enabled packages cannot be edited safely.');
    const isSheet=sheetName.test(name);
    const editable=/^word\/(document|header\d+|footer\d+)\.xml$|^ppt\/slides\/slide\d+\.xml$|^xl\/sharedStrings\.xml$/.test(name)||isSheet;
    if(!editable&&!(name==='xl/workbook.xml'&&cell)){files[name]=await zip.raw(name);continue;}
    const {doc,data}=await zip.read(name,true);
    let dirty=false;
    if(find&&editable){
      for(const t of tags(doc,'t')){
        if(!t.textContent.includes(find))continue;
        const n=t.textContent.split(find).length-1;
        newSize+=Math.max(0,replacement.length-find.length)*n;changes+=n;
        valid(newSize<=2000000&&changes<=50000,'Choose a more specific text match.');
        t.textContent=t.textContent.replaceAll(find,()=>replacement);
        t.setAttributeNS(xmlNs,'xml:space','preserve');dirty=true;
      }
    }
    if(isSheet&&cell&&name===sheet){
      const target=tags(doc,'c').find(c=>c.getAttribute('r')===cell.toUpperCase());
      valid(target&&!tags(target,'f').some(f=>f.hasAttribute('t')),'Choose an existing, non-array cell.');
      const expression=formula.trim().replace(/^=/,'').toUpperCase();
      valid(expression.length<=300&&/^[0-9A-Z$():,. +*/^%-]+$/.test(expression)&&
        !/[A-Z]{4,}[0-9]/.test(expression)&&
        !/[A-Z]/.test(expression.replace(/\b(SUM|ROUND|AVERAGE|MAX|MIN|COUNT)\s*\(/g,'(').replace(/\$?[A-Z]{1,3}\$?[1-9]\d*/g,''))&&
        !/\d\s*\(/.test(expression),'Use arithmetic, cell references, SUM, ROUND, AVERAGE, COUNT, MIN or MAX.');
      const next=doc.createElementNS(target.namespaceURI,'f');next.textContent=expression;
      target.removeAttribute('t');target.replaceChildren(next);dirty=formulaSet=true;
    }
    if(name==='xl/workbook.xml'&&cell){
      let calc=tags(doc,'calcPr')[0];
      if(!calc){calc=doc.createElementNS(doc.documentElement.namespaceURI,'calcPr');doc.documentElement.append(calc);}
      calc.setAttribute('fullCalcOnLoad','1');calc.setAttribute('forceFullCalc','1');dirty=true;
    }
    files[name]=dirty?serial(doc):data;
  }
  valid(!cell||formulaSet,'Choose the worksheet containing the cell.');
  valid(changes||formulaSet,'No matching text runs. Try a shorter phrase within a single text style.');
  return {bytes:pack(files),changes,formulaSet};
}

const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
const draw='http://schemas.openxmlformats.org/drawingml/2006/';
const imgRel=(id,target)=>'<Relationship Id="'+id+'" Type="'+rel+'/image" Target="'+target+'"/>';
const image=(id,n,w,h,word)=>{
  const p=word?'pic':'p';
  return '<'+p+':pic><'+p+':nvPicPr><'+p+':cNvPr id="'+n+'" name="Page '+n+'"/><'+p+':cNvPicPr/>'+(word?'':'<p:nvPr/>')+'</'+p+':nvPicPr><'+p+':blipFill><a:blip r:embed="'+id+'"/><a:stretch><a:fillRect/></a:stretch></'+p+':blipFill><'+p+':spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+w+'" cy="'+h+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></'+p+':spPr></'+p+':pic>';
};
export function visualOffice(pages,ext){
  const word=ext==='docx',files=exportText(pages.map(()=>'.').join('\n---\n'),ext,true);
  files['[Content_Types].xml']=files['[Content_Types].xml'].replace('</Types>','<Default Extension="jpg" ContentType="image/jpeg"/></Types>');
  let body='',links='';
  const width=pages[0].width,height=pages[0].height,scale=Math.min(12700,48000000/Math.max(width,height));
  const cw=Math.round(width*scale),ch=Math.round(height*scale);
  if(!word)files['ppt/presentation.xml']=files['ppt/presentation.xml'].replace(/<p:sldSz[^>]+>/,'<p:sldSz cx="'+cw+'" cy="'+ch+'"/>');
  pages.forEach(({width,height,bytes},i)=>{
    const n=i+1,id='img'+n,file='page'+n+'.jpg';
    files[(word?'word':'ppt')+'/media/'+file]=bytes;
    if(word){
      const factor=Math.min(20,31000/Math.max(width,height));
      const x=Math.round(width*factor),y=Math.round(height*factor);
      const settings='<w:sectPr><w:pgSz w:w="'+x+'" w:h="'+y+'"/><w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>';
      const w=x*635,h=y*635;
      body+='<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>'+(i<pages.length-1?settings:'')+'</w:pPr><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="0" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="'+w+'" cy="'+h+'"/><wp:wrapNone/><wp:docPr id="'+n+'" name="Page '+n+'"/><a:graphic><a:graphicData uri="'+draw+'picture">'+image(id,n,w,h,true)+'</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>';
      if(i===pages.length-1)body+=settings;
      links+=imgRel(id,'media/'+file);
    }else{
      const factor=Math.min(cw/width,ch/height);
      const w=Math.round(width*factor),h=Math.round(height*factor);
      const key='ppt/slides/slide'+n+'.xml',rels='ppt/slides/_rels/slide'+n+'.xml.rels';
      const picture=image(id,n+1,w,h,false).replace('<a:off x="0" y="0"/>','<a:off x="'+Math.round((cw-w)/2)+'" y="'+Math.round((ch-h)/2)+'"/>');
      files[key]=files[key].replace(/<p:sp>.*?<\/p:sp>/s,picture);
      files[rels]=files[rels].replace('</Relationships>',imgRel(id,'../media/'+file)+'</Relationships>');
    }
  });
  if(word){
    files['word/document.xml']=files['word/document.xml'].replace('<w:document ','<w:document xmlns:wp="'+draw+'wordprocessingDrawing" xmlns:a="'+draw+'main" xmlns:pic="'+draw+'picture" xmlns:r="'+rel+'" ').replace(/<w:body>.*<\/w:body>/s,'<w:body>'+body+'</w:body>');
    files['word/_rels/document.xml.rels']='<Relationships xmlns="'+pkg+'">'+links+'</Relationships>';
  }
  return pack(files);
}

export function conversion({body,btn,ensure,page,status,run},original,base,pagesOf,types){
  const check=()=>{ensure();valid(A.hasPermission('edit')&&A.hasPermission('download'),'Editing and download permissions required.');};
  const typeFor=ext=>mime+types[ext];
  page('Keep layout','Preserve Office formatting');
  el(body,'p','Edit a copy in the original format. Keeps embedded media, layouts, charts and formulas. Matching is case sensitive and stays within each text run. Text length may change wrapping. Use trusted documents only.','muted');
  const input=field(body,'Office source','','file');input.accept='.docx,.xlsx,.pptx';
  const find=field(body,'Text to replace'),replacement=field(body,'New text');
  const area=el(body,'article');area.hidden=true;
  const sheet=field(area,'Worksheet part','','',[]),cell=field(area,'Existing cell (optional)'),formula=field(area,'New Excel formula');
  cell.placeholder='C6';formula.placeholder='=SUM(C2:C5)';
  const list=el(area,'p','','muted');
  input.onchange=()=>run(async()=>{
    area.hidden=true;cell.value=formula.value='';sheet.replaceChildren();list.replaceChildren();
    const file=input.files[0];if(!file||extension(file)!=='xlsx')return;
    const zip=await archive(file);ensure();
    for(const n of zip.entries.keys())if(sheetName.test(n))sheet.add(new Option(n.split('/').pop(),n));
    area.hidden=false;
    const inspect=async()=>{
      const entries=tags(await (await archive(file)).read(sheet.value),'c').filter(c=>tags(c,'f').length);
      ensure();list.textContent=entries.length+' formulas. Excel recalculates edited formulas on open. '+entries.slice(0,8).map(c=>c.getAttribute('r')+' = '+tags(c,'f')[0].textContent).join(' · ');
    };
    sheet.onchange=()=>run(inspect);await inspect();
  });
  btn(body,'Save Office copy',async()=>{
    check();const file=input.files[0];valid(file,'Select a modern Office file.');
    const result=await editOffice(file,{find:find.value,replacement:replacement.value,cell:cell.value.trim(),formula:formula.value,sheet:sheet.value});
    check();const ext=extension(file);
    await download(result.bytes,file.name.replace(/\.[^.]+$/,'')+' edited.'+ext,typeFor(ext));
    status.textContent=result.changes+' text replacements.'+(result.formulaSet?' Formula updated.':'');
  },'primary');
  el(body,'h4','Office and legacy conversion');
  el(body,'p','The Windows desktop reader uses a local LibreOffice installation to convert DOC, XLS, PPT, modern Office and OpenDocument formats. Use trusted files. Check the converted layout and fonts.','muted');
  if(location.origin==='http://127.0.0.1:8787'){
    const source=field(body,'File for Windows conversion','','file');
    source.accept='.doc,.xls,.ppt,.docx,.xlsx,.pptx,.odt,.ods,.odp,.rtf';
    const dest=field(body,'Convert to','pdf','',[['pdf','PDF'],['modern','Modern Office equivalent'],['archive','PDF/A-2b']]);
    const consent=field(body,'I trust this file and want to convert it locally with LibreOffice.',false,'checkbox');
    btn(body,'Convert on this PC',async()=>{
      check();const f=source.files[0];
      valid(f&&f.size<=32000000&&consent.checked,'Choose a trusted file up to 32 MB and confirm.');
      const response=await fetch('/api/convert',{method:'POST',headers:{'X-Mukorob-Input':extension(f),'X-Mukorob-Output':dest.value},body:f,cache:'no-store'});
      valid(response.ok,response.status===503?'Install LibreOffice on this PC and reopen Mukorob.':'Unable to convert. Check the file type, Windows installation and LibreOffice.');
      const ext=response.headers.get('X-Mukorob-Format');
      valid(ext==='pdf'||Object.hasOwn(types,ext),'Unexpected conversion format.');
      const data=await response.arrayBuffer();check();
      await download(data,f.name.replace(/\.[^.]+$/,'')+' converted.'+ext,ext==='pdf'?'application/pdf':typeFor(ext));
    });
  }
  el(body,'h4','Keep PDF page appearance');
  if(!original){el(body,'p','Open a PDF first to export page images to Word, PowerPoint or JPEG.');return;}
  el(body,'p','Visual copies use page images. For editable content, use Convert → Extract open PDF text.','muted');
  const range=field(body,'Export pages','all');
  const bar=el(body,'div','','mk-row');
  for(const [ext,label] of [['docx','Visual Word'],['pptx','Visual PowerPoint'],['zip','JPEG archive'],['csv','Text as CSV']]){
    btn(bar,label,async()=>{
      const ready=()=>{check();valid(A.state.pdfDoc===original&&!A.hasWorkingEdits(),'Save any edits and reopen the copy first.');};
      ready();
      if(ext==='csv'){
        const rows=await pagesOf(original,range.value);ready();
        const quote=x=>'"'+(/^[\s]*[=+@-]/.test(x)?"'":'')+x.replaceAll('"','""')+'"';
        const csv=rows.flatMap(p=>p.text.split('\n').map(s=>p.page+','+s.split('\t').map(quote).join(','))).join('\r\n');
        await download('\ufeff'+csv,base+'.csv','text/csv');return;
      }
      const pages=[],indices=pageIndices(range.value,original.numPages);
      for await(const row of snapshots(original,indices,ready))pages.push(row);
      ready();
      const zip=ext==='zip';
      const bytes=zip?pack(Object.fromEntries(pages.map((p,i)=>['Page-'+(indices[i]+1)+'.jpg',p.bytes]))):visualOffice(pages,ext);
      await download(bytes,base+' pages.'+ext,zip?'application/zip':typeFor(ext));
    });
  }
}
