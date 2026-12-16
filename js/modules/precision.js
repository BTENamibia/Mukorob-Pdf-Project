// All document operations use local, bundled libraries. Never log a certificate or passphrase.
const cryptoLib=()=>import('../../vendor/security.mjs');
const fail=message=>{throw Error(message);};
export async function protect(bytes,password){
  if(password.length<12||new TextEncoder().encode(password).length>120)fail('Use a password of at least 12 characters and at most 120 UTF-8 bytes.');
  const {PDF}=await cryptoLib(),pdf=await PDF.load(bytes);
  if(pdf.isEncrypted||pdf.getForm()?.getSignatureFields().some(f=>f.isSigned()))fail('Use an unencrypted, unsigned copy. Protecting it would change signed bytes.');
  pdf.setProtection({userPassword:password,algorithm:'AES-256'});
  const result=await pdf.save();
  const reopened=await PDF.load(result,{credentials:password});
  if(!reopened.isEncrypted||!reopened.isAuthenticated)fail('Encryption check failed.');
  return result;
}
const hex=str=>Uint8Array.from(str.match(/../g)||[],n=>parseInt(n,16));
export async function verify(bytes){
  const {fromBER,ContentInfo,SignedData}=await cryptoLib();
  const raw=new TextDecoder('latin1').decode(bytes);
  const found=[];
  for(const match of raw.matchAll(/\/ByteRange\s*\[\s*0\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)){
    if(found.length>=12)fail('Use a desktop certificate viewer for this many signatures.');
    const [a,b,len]=match.slice(1).map(Number),end=b+len;
    if(a<1||b<=a||b-a>1048576||end>bytes.length||match.index>=end||match.index>=a&&match.index<b)continue;
    const gap=raw.slice(a,b);
    if(!/^<[\da-fA-F\s]+>$/.test(gap)||!/\/Contents\s*$/.test(raw.slice(Math.max(0,a-100),a)))continue;
    try{
      const content=new ContentInfo({schema:fromBER(hex(gap.slice(1,-1).replace(/\s/g,''))).result});
      const cms=new SignedData({schema:content.content});
      if(cms.encapContentInfo.eContent||cms.signerInfos.length!==1)fail('Unsupported CMS structure.');
      const payload=new Uint8Array(a+len);payload.set(bytes.subarray(0,a));payload.set(bytes.subarray(b,end),a);
      const result=await cms.verify({signer:0,data:payload.buffer,checkChain:false,extendedMode:true});
      const cert=result.signerCertificate;
      const name=cert?.subject.typesAndValues.find(v=>v.type==='2.5.4.3')?.value.valueBlock.value;
      found.push({ok:result.signatureVerified===true,complete:end===bytes.length,name:name||'Unnamed signer',end});
    }catch{found.push({ok:false,complete:false,name:'Invalid or unsupported signature',end});}
  }
  return found;
}
export async function certify(bytes,p12,password,reason){
  const {PDF,P12Signer,Certificate,fromBER}=await cryptoLib();
  if(!p12.length||p12.length>1024*1024)fail('Choose a PKCS#12 file up to 1 MB.');
  const doc=await PDF.load(bytes);
  if(doc.isEncrypted)fail('Use an unencrypted PDF.');
  if(doc.getForm()?.getSignatureFields().some(f=>f.isSigned())){
    const earlier=await verify(bytes);
    if(!earlier.some(s=>s.complete)||earlier.some(s=>!s.ok))fail('Check the earlier signatures in a trusted viewer first.');
  }
  let signer;
  try{signer=await P12Signer.create(p12,password,{buildChain:false});}
  catch{fail('Check the certificate, its password and browser support.');}
  finally{p12.fill(0);}
  const cert=new Certificate({schema:fromBER(signer.certificate).result});
  if(cert.notBefore.value>new Date()||cert.notAfter.value<new Date())fail('Certificate outside its validity period.');
  const signed=await doc.sign({signer,reason:reason.slice(0,180),level:'B-B',digestAlgorithm:'SHA-256'});
  const results=await verify(signed.bytes);
  if(!results.some(s=>s.complete&&s.ok)||results.some(s=>!s.ok))fail('The signature integrity check failed. No file saved.');
  return signed.bytes;
}
// Edit an actual text operator. Never hide text with a covering rectangle.
export async function rewrite(L,bytes,pageNo,find,replacement){
  if(!/^[ -~]{1,200}$/.test(find)||!/^[ -~]{1,200}$/.test(replacement)||replacement.length>200||find===replacement)
    fail('Enter two different phrases of 1 to 200 printable ASCII characters.');
  const pdf=await L.PDFDocument.load(bytes,{updateMetadata:false});
  if(pdf.getForm().getFields().some(f=>f instanceof L.PDFSignature))fail('Use an unsigned copy.');
  const p=pdf.getPage(pageNo-1),ctx=pdf.context,N=L.PDFName.of;
  const fonts=p.node.Resources()?.lookupMaybe(N('Font'),L.PDFDict);
  const streams=pg=>{
    const contents=pg.node.get(N('Contents')),value=ctx.lookup(contents);
    return value instanceof L.PDFArray?value.asArray():[contents];
  };
  const options=[];
  for(const ref of streams(p)){
    const stream=ctx.lookup(ref);
    if(!(ref instanceof L.PDFRef)||!(stream instanceof L.PDFRawStream))continue;
    const filter=stream.dict.get(N('Filter'));
    if(filter&&String(filter)!=='/FlateDecode')continue;
    const data=L.decodePDFRawStream(stream).decode();
    if(data.length>4000000)continue;
    const str=L.arrayAsString(data);
    if(/\bBI\b/.test(str))continue;
    let fontName,active=false;
    const token=/%[^\r\n]*|\((?:\\[\s\S]|[^\\()])*\)\s*(?:Tj)?|<([0-9a-fA-F\s]+)>\s*(?:Tj)?|\/([\w.+-]+)\s+[-.\d]+\s+Tf\b|\b(?:BT|ET)\b/g;
    for(const m of str.matchAll(token)){
      if(m[0]==='BT'){active=true;fontName=null;continue;}
      if(m[0]==='ET'){active=false;continue;}
      if(m[2]){fontName=m[2];continue;}
      if(!active||!fontName||!m[0].endsWith('Tj')||m[0][0]==='%')continue;
      const value=m[1]?L.PDFHexString.of(m[1].replace(/\s/g,'')).decodeText():L.PDFString.of(m[0].slice(1,m[0].lastIndexOf(')'))).decodeText();
      if(!value.includes(find)||!/^[ -~]+$/.test(value))continue;
      const font=fonts?.lookupMaybe(N(fontName),L.PDFDict);
      const face=font?.get(N('BaseFont'))?.decodeText();
      if(!font||font.has(N('ToUnicode'))||!['/WinAnsiEncoding','undefined'].includes(String(font.get(N('Encoding'))))||!Object.values(L.StandardFonts).includes(face)||['Symbol','ZapfDingbats'].includes(face))continue;
      const metrics=await pdf.embedFont(face);
      const changed=value.replaceAll(find,()=>replacement);
      if(metrics.widthOfTextAtSize(changed,12)>metrics.widthOfTextAtSize(value,12)+.001)fail('The new text is wider than the original. Use a shorter phrase.');
      if(pdf.getPages().flatMap(streams).filter(r=>r===ref).length!==1)fail('This content stream is shared across pages.');
      options.push({ref,stream,str,start:m.index,end:m.index+m[0].length,encoded:metrics.encodeText(changed).toString()+' Tj'});
    }
  }
  if(!options.length)fail('No editable match on that page. Use one text run in a standard Latin font. Split, scanned or custom-encoded text cannot be rewritten here.');
  for(const ref of new Set(options.map(v=>v.ref))){
    const entries=options.filter(e=>e.ref===ref).reverse();let {str}=entries[0];
    for(const e of entries)str=str.slice(0,e.start)+e.encoded+str.slice(e.end);
    ctx.assign(ref,ctx.flateStream(Uint8Array.from(str,c=>c.charCodeAt(0))));
  }
  return {bytes:await pdf.save(),count:options.length};
}

// PDF/A-2b visual archive. A new image-only PDF avoids embedded actions,
// unembedded source fonts, form scripts and references to the original.
export async function archivePDF(L,render,profile){
  const pdf=await L.PDFDocument.create({updateMetadata:false});
  const ctx=pdf.context,N=L.PDFName.of,S=L.PDFString.of;
  const icc=ctx.register(ctx.flateStream(profile,{N:3}));
  const intent=ctx.obj({Type:'OutputIntent',S:'GTS_PDFA1',OutputConditionIdentifier:S('sRGB'),Info:S('sRGB'),DestOutputProfile:icc});
  pdf.catalog.set(N('OutputIntents'),ctx.obj([ctx.register(intent)]));
  const xml='<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>\n<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="2" pdfaid:conformance="B"/></rdf:RDF></x:xmpmeta>\n<?xpacket end="w"?>';
  pdf.catalog.set(N('Metadata'),ctx.register(ctx.stream(new TextEncoder().encode(xml),{Type:'Metadata',Subtype:'XML'})));
  const id=L.PDFHexString.of(Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join(''));
  ctx.trailerInfo.ID=ctx.obj([id,id]);
  for await(const {width,height,bytes} of render){
    if(width<3||height<3||width>14400||height>14400)fail('Page size outside supported archive limits.');
    const img=await pdf.embedJpg(bytes);
    pdf.addPage([width,height]).drawImage(img,{x:0,y:0,width,height});
  }
  return pdf.save({useObjectStreams:false});
}
export async function* snapshots(pdf,indices,ensure){
  if(indices.length>75)fail('Export up to 75 pages at once.');
  let total=0;
  for(const i of indices){
    ensure();const p=await pdf.getPage(i+1),bounds=p.getViewport({scale:1});
    const vp=p.getViewport({scale:Math.min(2.5,3300/Math.max(bounds.width,bounds.height))});
    const c=document.createElement('canvas');c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);
    await p.render({canvasContext:c.getContext('2d'),viewport:vp,background:'#ffffff'}).promise;
    const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.96));c.width=c.height=0;
    if(!blob||(total+=blob.size)>60000000)fail('Export fewer pages.');
    yield {width:bounds.width,height:bounds.height,bytes:new Uint8Array(await blob.arrayBuffer())};
  }
}

// Reflow extracted paragraphs in explicit reading order. This is a reading
// companion, never an assertion of PDF/UA conformance for the source file.
export async function taggedReadingCopy(L,pages,title,lang){
  const out=await L.PDFDocument.create(),ctx=out.context,N=L.PDFName.of;
  const regular=await out.embedFont(L.StandardFonts.Helvetica),bold=await out.embedFont(L.StandardFonts.HelveticaBold);
  const root=ctx.obj({Type:'StructTreeRoot'}),rootRef=ctx.register(root);
  const container=ctx.obj({Type:'StructElem',S:'Document',P:rootRef}),parent=ctx.register(container);
  const sections=[],tree=[];
  root.set(N('K'),parent);
  out.catalog.set(N('StructTreeRoot'),rootRef);
  out.catalog.set(N('MarkInfo'),ctx.obj({Marked:true}));
  out.catalog.set(N('Lang'),L.PDFString.of(lang));
  out.catalog.set(N('ViewerPreferences'),ctx.obj({DisplayDocTitle:true}));
  out.setTitle(title);
  let p,y,refs;
  function next(){
    const i=out.getPageCount();refs=ctx.obj([]);
    p=out.addPage([595,842]);y=780;
    p.node.set(N('StructParents'),L.PDFNumber.of(i));p.node.set(N('Tabs'),N('S'));
    tree.push(i,refs);
  }
  next();
  function block(value,tag){
    const font=tag==='P'?regular:bold,size=tag==='H1'?21:tag==='H2'?16:12;
    const words=value.trim().split(/\s+/).filter(Boolean);
    const lines=[];let line='';
    for(const word of words){
      if(line&&font.widthOfTextAtSize(line+' '+word,size)>490){lines.push(line);line='';}
      if(line)line+=' ';
      for(const char of word){
        if(font.widthOfTextAtSize(line+char,size)>490){lines.push(line);line='';}
        line+=char;
      }
    }
    if(line)lines.push(line);
    while(lines.length){
      if(y<64)next();
      const mcid=refs.size(),slice=lines.splice(0,Math.max(1,Math.floor((y-48)/(size*1.45))));
      const element=ctx.register(ctx.obj({Type:'StructElem',S:tag,P:parent,Pg:p.ref,K:mcid}));
      refs.push(element);sections.push(element);
      p.pushOperators(L.PDFOperator.of('BDC',[N(tag),ctx.obj({MCID:mcid})]));
      for(const s of slice){p.drawText(s,{font,size,x:52,y});y-=size*1.45;}
      p.pushOperators(L.PDFOperator.of('EMC',[]));y-=7;
    }
  }
  try{
    block(title,'H1');
    for(const item of pages){
      block('Page '+item.page,'H2');
      for(const line of (item.text||'No text layer. Review the source PDF.').split('\n'))block(line,'P');
    }
  }catch(e){if(/WinAnsi/.test(e.message))throw Error('Use the HTML reading copy for this language.');throw e;}
  container.set(N('K'),ctx.obj(sections));
  root.set(N('ParentTree'),ctx.register(ctx.obj({Nums:tree})));
  root.set(N('ParentTreeNextKey'),L.PDFNumber.of(out.getPageCount()));
  return out.save();
}
