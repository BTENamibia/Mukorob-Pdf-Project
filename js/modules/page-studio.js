// PDF copies only. Inputs are the current working PDF, including saved rotations and marks.
const assets=[
 ['tesseract.js@6.0.1/dist/tesseract.min.js','10fff78484067759c43028a02a72d76d0b90eb17302bb23b58a9ec5410bc928b'],
 ['tesseract.js@6.0.1/dist/worker.min.js','38645599043239c0eb6db08a6504a92dcdc292200535f3e9339cd77c4443b842'],
 ['tesseract.js-core@6.0.0/tesseract-core-lstm.wasm.js','775a35df6f2ae100e02609443e6bd5cafcd07983dd6175454ca4a432a7730687'],
 ['@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz','45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91']
];
async function verifiedAsset([file,expected]){
  const url='https://cdn.jsdelivr.net/npm/'+file;
  let cache;
  try{cache=await caches.open('mukorob-ocr-eng-6');}catch{}
  const cached=await cache?.match(url);
  const response=cached||await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(60000)});
  if(!response.ok)throw Error('OCR download failed. Check the connection.');
  const bytes=await response.arrayBuffer();
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
  if(hash!==expected){await cache?.delete(url);throw Error('OCR download did not pass verification.');}
  if(!cached)try{await cache?.put(url,new Response(bytes));}catch{}
  return bytes;
}
async function english(){
  const [main,worker,core,language]=await Promise.all(assets.map(verifiedAsset));
  // Tesseract 6 uses the language data as the filename when given object-form languages.
  // Pass a language code and serve only the verified local model inside the worker.
  const model=URL.createObjectURL(new Blob([language]));
  const loader='const localFetch=self.fetch.bind(self);self.fetch=(url)=>String(url)==="https://ocr.invalid/eng.traineddata.gz"?localFetch('+JSON.stringify(model)+'):Promise.reject(Error("Unknown OCR asset"));\n';
  const urls=[main,new Blob([loader,worker]),core].map(bytes=>URL.createObjectURL(new Blob([bytes],{type:'text/javascript'})));
  try{
    const script=document.createElement('script');
    await new Promise((resolve,reject)=>{
      script.onload=resolve;script.onerror=()=>reject(Error('The OCR engine could not start.'));
      script.src=urls[0];document.head.append(script);
    });
    script.remove();
    let timer;
    const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('OCR could not start. Retry on a device with more available memory.')),45000);});
    try{return await Promise.race([deadline,window.Tesseract.createWorker('eng',1,{
      langPath:'https://ocr.invalid',
      workerPath:urls[1],corePath:urls[2]+'#core.js',workerBlobURL:false,cacheMethod:'none',errorHandler:()=>{}
    })]);}finally{clearTimeout(timer);}
  }finally{[model,...urls].forEach(url=>URL.revokeObjectURL(url));}
}
async function draw(doc,n,canvas,maxPixels){
  const page=await doc.getPage(n),base=page.getViewport({scale:1});
  const scale=Math.min(2.7,Math.sqrt(maxPixels/(base.width*base.height)),4096/Math.max(base.width,base.height));
  const viewport=page.getViewport({scale});
  canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
  const ctx=canvas.getContext('2d',{alpha:false});
  await page.render({canvasContext:ctx,viewport,background:'#ffffff'}).promise;
  page.cleanup();
  return base;
}
function cover(canvas,box){
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#000';
  ctx.fillRect(Math.floor(box.x*canvas.width)-1,Math.floor(box.y*canvas.height)-1,
    Math.ceil(box.w*canvas.width)+3,Math.ceil(box.h*canvas.height)+3);
}
function encode(canvas,type,quality){
  return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b.arrayBuffer()):reject(Error('Image export failed.')),type,quality));
}
function textLayer(lib,page,font,blocks,canvas){
  const sx=page.getWidth()/canvas.width,sy=page.getHeight()/canvas.height;
  let count=0;
  for(const block of blocks||[])for(const para of block.paragraphs)for(const line of para.lines)for(const word of line.words){
    const text=word.text.replace(/[^ -~]/g,'').trim();
    if(!text)continue;
    const {x0,x1,y0,y1}=word.bbox;
    const size=Math.min((y1-y0)*sy,(x1-x0)*sx/font.widthOfTextAtSize(text,1));
    if(!(size>0))continue;
    page.drawText(text,{font,size,x:x0*sx,y:page.getHeight()-y1*sy,opacity:0});
    count++;
  }
  return count;
}
export function studio({A,modal,button,run,canCopy,workingBytes,name},mode){
  if(!canCopy())return;
  const ocr=mode==='ocr',redact=mode==='redact';
  const v=modal(ocr?'Searchable PDF · English OCR':redact?'Redact a copy':'Optimise a PDF copy');
  const source=A.state.pdfDoc,actor=A.state.auth.user;
  const check=()=>{
    if(A.state.pdfDoc!==source||A.state.auth.user!==actor||!v.body.isConnected||!canCopy())throw Error('Reopen this tool for the current document.');
  };
  const intro=document.createElement('p');v.body.append(intro);
  intro.textContent=ocr?'The first run downloads about 7 MB from jsDelivr. Recognition stays on this device. Check the text for errors.':
    redact?'Drag over sensitive areas. Mark every occurrence. The saved copy contains only page images with the marked pixels replaced. Inspect the copy before sharing.':
    'Rebuild pages as compressed images for smaller scans. Text search will be lost. Compare the file sizes before replacing any copy.';
  const warning=document.createElement('p');warning.className='hint';
  warning.textContent='A new PDF will be created. Interactive forms, links, bookmarks and digital signatures will not carry over.';
  v.body.append(warning);
  const boxes=[];
  let pdf,opening,index=1;
  async function load(){
    check();
    opening??=(async()=>{
      const bytes=await workingBytes();check();
      pdf=await pdfjsLib.getDocument({data:new Uint8Array(bytes).slice(),isEvalSupported:false}).promise;
      check();return pdf;
    })();
    return opening;
  }
  const cleanup=new MutationObserver(()=>{
    if(!v.body.isConnected){cleanup.disconnect();opening?.then(doc=>doc.destroy()).catch(()=>{});}
  });
  cleanup.observe(document.body,{childList:true});
  if(redact){
    const nav=document.createElement('div');nav.className='mk-pages-nav';
    const canvas=document.createElement('canvas');canvas.className='mk-mask';
    const holder=document.createElement('div');holder.className='mk-preview';holder.append(canvas);
    v.body.append(nav,holder);
    let start=null,ready=false,bitmap;
    const previous=button('Previous',()=>preview(index-1),nav);
    const label=document.createElement('span');nav.append(label);
    const next=button('Next',()=>preview(index+1),nav);
    const undo=button('Undo mark',()=>{const last=boxes.pop();if(last)preview(last.page);},nav);
    const repaint=()=>{
      canvas.getContext('2d').putImageData(bitmap,0,0);
      for(const b of boxes)if(b.page===index)cover(canvas,b);
      v.status.textContent=boxes.length+' marked area(s) · Page '+index+' of '+source.numPages;
      undo.disabled=!boxes.length;
    };
    async function preview(n){
      if(n<1||n>source.numPages)return;
      ready=false;start=null;index=n;previous.disabled=next.disabled=undo.disabled=true;
      try{
        const doc=await load();await draw(doc,n,canvas,1600000);check();
        bitmap=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
        label.textContent=n+' / '+doc.numPages;previous.disabled=n===1;next.disabled=n===doc.numPages;
        repaint();ready=true;
      }catch(e){v.status.textContent=e.message;}
    }
    const point=e=>{
      const r=canvas.getBoundingClientRect(),limit=x=>Math.min(1,Math.max(0,x));
      return {x:limit((e.clientX-r.left)/r.width),y:limit((e.clientY-r.top)/r.height)};
    };
    const box=e=>{
      const p=point(e);
      return {page:index,x:Math.min(p.x,start.x),y:Math.min(p.y,start.y),w:Math.abs(p.x-start.x),h:Math.abs(p.y-start.y)};
    };
    canvas.onpointerdown=e=>{
      if(!ready||!e.isPrimary||v.body.hasAttribute('aria-busy'))return;
      canvas.setPointerCapture(e.pointerId);start=point(e);
    };
    canvas.onpointermove=e=>{if(start&&e.isPrimary){repaint();cover(canvas,box(e));}};
    canvas.onpointerup=e=>{
      if(!start||!e.isPrimary)return;
      const mark=box(e);start=null;
      if(mark.w*canvas.width>=2&&mark.h*canvas.height>=2)boxes.push(mark);
      repaint();
    };
    canvas.onpointercancel=()=>{start=null;if(ready)repaint();};
    preview(1);
  }
  button(ocr?'Recognise and save':redact?'Save redacted copy':'Save optimised copy',()=>run(v,async()=>{
    check();
    if(redact&&!boxes.length)throw Error('Mark at least one area before saving.');
    const doc=await load(),out=await PDFLib.PDFDocument.create();
    const canvas=document.createElement('canvas');
    let engine,words=0,total=0;
    try{
      if(ocr){v.status.textContent='Verifying English OCR files…';engine=await english();}
      const font=ocr?await out.embedFont(PDFLib.StandardFonts.Helvetica):null;
      for(let n=1;n<=doc.numPages;n++){
        check();v.status.textContent='Processing page '+n+' of '+doc.numPages+'…';
        const {width,height}=await draw(doc,n,canvas,ocr||redact?4400000:1500000);
        if(redact)for(const b of boxes)if(b.page===n)cover(canvas,b);
        const bytes=await encode(canvas,redact?'image/png':'image/jpeg',ocr ? .91 : .72);
        total+=bytes.byteLength;
        if(total>125000000)throw Error('Copy too large for this device. Extract smaller sections first.');
        const img=redact?await out.embedPng(bytes):await out.embedJpg(bytes);
        const page=out.addPage([width,height]);page.drawImage(img,{x:0,y:0,width,height});
        if(ocr){
          const {data}=await engine.recognize(canvas,{}, {blocks:true,text:true});
          words+=textLayer(PDFLib,page,font,data.blocks,canvas);
        }
      }
      if(ocr&&!words)throw Error('No readable English text found. Try a clearer scan.');
      const output=await out.save();check();
      const saved=await A.saveBytesAs(output,name(ocr?' (searchable)':redact?' (redacted)':' (optimised)'));
      if(saved)warning.textContent='Copy size · '+(output.length/1048576).toFixed(2)+' MiB'+(ocr?' · '+words+' words recognised':'');
      return saved;
    }finally{canvas.width=canvas.height=1;await engine?.terminate();}
  }),v.body,'mkSaveStudio');
}
