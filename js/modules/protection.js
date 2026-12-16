import {A,el,field,download} from './suite.js';
import {protect,certify,verify,rewrite,archivePDF,snapshots,taggedReadingCopy} from './precision.js';
export function certificateForm({body,btn,status,ensure},source,name){
  el(body,'h4','Sign with a certificate');
  el(body,'p','Use your own PKCS#12 digital ID. Its private key and password stay on this device. Review the exact PDF first. A basic PAdES signature uses the local clock. Trust, authority and revocation must be checked separately.','muted');
  const file=field(body,'Digital ID (.p12 or .pfx)','','file');file.accept='.p12,.pfx,application/x-pkcs12';
  const password=field(body,'Certificate password','','password');
  const reason=field(body,'Reason for signing','Approved');
  const agree=field(body,'I reviewed this file and authorise signing with my certificate.',false,'checkbox');
  btn(body,'Sign and save PDF',async()=>{
    if(!A.hasPermission('signature')||!A.hasPermission('download'))throw Error('Signing and download permissions required.');
    if(!agree.checked||!file.files[0]||file.files[0].size>1048576)throw Error('Choose your digital ID up to 1 MB and confirm your review.');
    const id=file.files[0],pw=password.value;file.value=password.value='';agree.checked=false;
    const data=await source();ensure();
    const signed=await certify(data,new Uint8Array(await id.arrayBuffer()),pw,reason.value);ensure();
    if(await A.saveBytesAs(signed,name))status.textContent='Signed copy saved. Integrity checked locally. Check certificate trust separately.';
  },'primary');
}
export function security(ui,original,base){
  const {page,body,btn,status,ensure}=ui;
  page('Security','Protect and sign a PDF');
  const source=()=>{
    ensure();
    if(original!==A.state.pdfDoc||!A.hasPermission('open'))throw Error('Reopen the document.');
    if(A.hasWorkingEdits())throw Error('Save a copy with your edits and open that copy first. These tools work on the exact file.');
    return new Uint8Array(A.state.fileBytesForExport.slice(0));
  };
  const copy=()=>{
    if(!A.hasPermission('edit')||!A.hasPermission('download'))throw Error('Editing and download permissions required.');
    return source();
  };
  el(body,'p','These operations use the original file bytes. Save current edits separately first.','muted');
  btn(body,'Check signature integrity',async()=>{
    const list=await verify(source());ensure();
    status.textContent=list.length?'This checks embedded CMS signatures only. Identity, chain of trust, revocation and signing time are unverified.':'No supported certificate signatures found. Typed approvals are different.';
    for(const r of list)el(body,'article',r.ok?r.name+' · '+(r.complete?'Signature matches the complete file':'Signature matches an earlier revision only'):'Invalid or unsupported signature');
  });
  if(A.hasPermission('signature')&&A.hasPermission('download'))certificateForm(ui,source,base+' certified.pdf');
  if(!A.hasPermission('edit')||!A.hasPermission('download'))return;
  el(body,'h4','Encrypt a copy with AES-256');
  el(body,'p','Keep your password safe. Recovery is unavailable. The source and local drafts retain their existing protection.','muted');
  const pw=field(body,'New PDF password','','password'),repeat=field(body,'Confirm PDF password','','password');
  btn(body,'Save encrypted PDF',async()=>{
    if(pw.value!==repeat.value)throw Error('Passwords do not match.');
    const password=pw.value;pw.value=repeat.value='';
    const bytes=await protect(copy(),password);ensure();
    await A.saveBytesAs(bytes,base+' protected.pdf');
  });
  el(body,'h4','Rewrite PDF text');
  el(body,'p','Replace matching text runs on one page with a phrase that fits. Supports simple standard Latin fonts. Use Redact a copy to remove sensitive information.','muted');
  const index=field(body,'Page number',String(A.state.currentPage||1),'number');
  const find=field(body,'Find exact text'),to=field(body,'Replacement');
  btn(body,'Save rewritten PDF',async()=>{
    const i=Number(index.value);
    if(!Number.isInteger(i)||i<1||i>original.numPages)throw Error('Choose a valid page.');
    const {bytes,count}=await rewrite(PDFLib,copy(),i,find.value,to.value);ensure();
    if(await A.saveBytesAs(bytes,base+' revised.pdf'))status.textContent=count+' text runs changed. Check the saved copy.';
  });
}
export function access(ui,original,base,pagesOf){
  const {page,body,btn,status,ensure}=ui;
  page('Accessibility','Check reading order and accessibility');
  const current=()=>{ensure();if(A.state.pdfDoc!==original||!A.hasPermission('open'))throw Error('Document changed.');};
  const allow=()=>{current();if(!A.hasPermission('download'))throw Error('Download permission required.');};
  el(body,'p','Review reading order, headings, table structure and image descriptions in the original. An automated check cannot certify accessibility.','muted');
  const range=field(body,'Pages to read','all');
  const output=el(body,'div');
  btn(body,'Inspect pages',async()=>{
    current();output.replaceChildren();
    const {info,metadata}=await original.getMetadata();current();
    el(output,'p','Title · '+(info.Title||metadata?.get('dc:title')||'Missing'));
    let language='';
    try{language=(await PDFLib.PDFDocument.load(await original.getData(),{updateMetadata:false})).catalog.get(PDFLib.PDFName.of('Lang'))?.decodeText();}catch{}
    el(output,'p','Language · '+(language||'Missing or unavailable'));
    const {pageIndices}=await import('./document-engine.mjs');
    const indices=pageIndices(range.value,original.numPages);
    if(indices.length>100)throw Error('Inspect up to 100 pages at once.');
    for(const i of indices){
      const p=await original.getPage(i+1);
      const [tree,content]=await Promise.all([p.getStructTree(),p.getTextContent()]);current();
      let missing=0;const walk=node=>{if(node.role==='Figure'&&!node.alt)missing++;for(const r of node.children||[])walk(r);};
      if(tree)walk(tree);
      el(output,'article','Page '+(i+1)+' · '+(tree?'Tags detected':'No structure tree')+' · '+(content.items.some(x=>x.str?.trim())?'Text present':'Check OCR')+(missing?' · '+missing+' figures missing descriptions':''));
    }
  });
  const language=field(body,'Reading language','en');
  btn(body,'Export accessible HTML',async()=>{
    allow();const lang=language.value;
    if(!/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(lang))throw Error('Choose a language code such as en.');
    const doc=document.implementation.createHTMLDocument(base);doc.documentElement.lang=lang;
    const meta=el(doc.head,'meta');meta.charset='utf-8';
    el(doc.head,'style','body{max-width:66ch;margin:auto;padding:2rem;font:1.2rem/1.6 system-ui;overflow-wrap:anywhere}p{white-space:pre-wrap}a{color:#05448a}');
    const main=el(doc.body,'main');el(main,'h1',base);const nav=el(main,'nav');nav.setAttribute('aria-label','Pages');
    for(const item of await pagesOf(original,range.value)){
      const title='Page '+item.page,id='p'+item.page;
      el(nav,'a',title).href='#'+id;nav.append(' ');
      const section=el(main,'section');el(section,'h2',title).id=id;el(section,'p',item.text||'No text layer. Review this page in the PDF.');
    }
    allow();await download('<!doctype html>'+doc.documentElement.outerHTML,base+' reading.html','text/html');
    status.textContent='Text reading copy prepared. Check the order of columns and tables.';
  });
  btn(body,'Save tagged reading PDF',async()=>{
    allow();const lang=language.value;
    if(!/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(lang))throw Error('Choose a language code such as en.');
    const bytes=await taggedReadingCopy(PDFLib,await pagesOf(original,range.value),base,lang);
    allow();await A.saveBytesAs(bytes,base+' reading.pdf');
  });
  el(body,'p','Reading copies reflow the text. Check images and tables against the source. This is not PDF/UA certification.','muted');
  el(body,'h4','Archive a visual copy');
  el(body,'p','PDF/A-2b output renders each page as an image. Search, interactive fields, tags and digital signatures are lost. Keep the original and validate the archive with veraPDF.','muted');
  btn(body,'Save PDF/A-2b copy',async()=>{
    allow();if(!A.hasPermission('edit'))throw Error('Editing permission required.');
    if(A.hasWorkingEdits())throw Error('Save changes and reopen the saved copy first.');
    const profile=await fetch('vendor/sRGB.icc');
    if(!profile.ok)throw Error('Colour profile unavailable.');
    const bytes=await archivePDF(PDFLib,snapshots(original,Array.from({length:original.numPages},(_,i)=>i),allow),new Uint8Array(await profile.arrayBuffer()));
    allow();await A.saveBytesAs(bytes,base+' archive.pdf');
  });
}
