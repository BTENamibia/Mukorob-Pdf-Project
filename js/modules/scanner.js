import {detectPage,shutter,straighten} from './scan-edges.mjs';

// The camera session, thumbnails and draft scans never leave this device.
(() => {
  const A=window.MukorobApp;
  if(!A)return;
  const $=(s,root=document)=>root.querySelector(s);
  let view=null,pages=[],busy=false,facing='environment',generation=0;
  function makeButton(label,action,parent,id,cls=''){
    const b=document.createElement('button');
    b.type='button';b.textContent=label;b.className=cls;if(id)b.id=id;
    b.addEventListener('click',action);parent.append(b);return b;
  }
  function stopCamera(){
    generation++;
    if(!view)return;
    clearTimeout(view.timer);
    view.video.srcObject?.getTracks().forEach(track=>track.stop());
    view.video.srcObject=null;view.video.pause();
    view.capture.disabled=true;view.outline.removeAttribute('points');
  }
  function closeScanner(force=false){
    if(!view||(busy&&!force))return;
    stopCamera();
    view.observer.disconnect();
    view.dialog.close();view.dialog.remove();
    pages=[];view=null;busy=false;
  }
  function openScanner(){
    if(!A.state.auth.user||!A.requirePermission('open'))return;
    if(view)return;
    $('#toolsMenu').hidden=true;
    const dialog=document.createElement('dialog');
    dialog.id='mukorobScanner';dialog.setAttribute('aria-labelledby','mkScannerTitle');
    dialog.innerHTML=`
      <header><button id="mkScannerClose" aria-label="Close scanner">✕</button>
        <h2 id="mkScannerTitle">Scan document</h2>
        <button id="mkScannerAuto" aria-pressed="true">Auto</button></header>
      <div class="mk-live">
        <div class="mk-scanner-camera">
          <video muted autoplay playsinline aria-label="Live document camera preview"></video>
          <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
            <path d="M65 150V65H150 M850 65H935V150 M935 850V935H850 M150 935H65V850"/>
            <polygon vector-effect="non-scaling-stroke"/>
          </svg>
          <p id="mkCameraHint" role="status"></p>
          <button id="mkScannerFlip" aria-label="Switch camera" title="Switch camera">↻</button>
        </div>
        <div class="mk-camera-actions">
          <button id="mkScannerUpload">Upload images</button>
          <button id="mkScannerCapture" aria-label="Capture page" title="Capture page" disabled></button>
          <button id="mkScannerReview" disabled>Review (0)</button>
        </div>
        <input type="file" id="mkScannerFiles" hidden multiple accept="image/jpeg,image/png,image/webp">
      </div>
      <div class="mk-scan-review" hidden>
        <div class="mk-review-scroll">
          <p role="status" id="mkReviewStatus"></p>
          <div id="mkScannerGallery"></div>
          <label><input id="mkScannerEnhance" type="checkbox" checked> Enhance contrast and use grayscale</label>
          <label>Trim edges <input id="mkScannerCrop" type="range" min="0" max="12" value="0"><output>0%</output></label>
        </div>
        <footer><button id="mkScannerAdd">Add page</button><button id="mkScannerSave">Create PDF</button></footer>
      </div>`;
    document.body.append(dialog);
    const el=s=>$(s,dialog);
    const v=view={dialog,owner:A.state.auth.user,video:el('video'),wrap:el('.mk-scanner-camera'),
      live:el('.mk-live'),review:el('.mk-scan-review'),title:el('h2'),auto:el('#mkScannerAuto'),
      capture:el('#mkScannerCapture'),outline:el('polygon'),hint:el('#mkCameraHint'),reviewButton:el('#mkScannerReview'),
      gallery:el('#mkScannerGallery'),save:el('#mkScannerSave'),crop:el('#mkScannerCrop'),enhance:el('#mkScannerEnhance'),
      status:el('#mkReviewStatus'),probe:document.createElement('canvas'),automatic:true};
    v.video.muted=true;
    v.video.onresize=()=>{fitPreview(v);v.trigger=shutter();};
    v.observer=new ResizeObserver(()=>fitPreview(v));v.observer.observe(v.wrap);
    el('#mkScannerClose').onclick=()=>closeScanner();
    dialog.oncancel=e=>{e.preventDefault();closeScanner();};
    v.auto.onclick=()=>{
      v.automatic=!v.automatic;v.trigger=shutter();
      v.auto.setAttribute('aria-pressed',String(v.automatic));
      v.auto.textContent=v.automatic?'Auto':'Manual';
      if(!v.automatic)v.outline.removeAttribute('points');
    };
    el('#mkScannerFlip').onclick=()=>{facing=facing==='environment'?'user':'environment';startCamera();};
    v.capture.onclick=()=>capturePage(v,null);
    v.reviewButton.onclick=showReview;
    el('#mkScannerAdd').onclick=showCamera;
    v.save.onclick=savePdf;
    v.crop.oninput=()=>el('output').textContent=v.crop.value+'%';
    const input=el('#mkScannerFiles');
    el('#mkScannerUpload').onclick=()=>input.click();
    input.onchange=async()=>{
      if(!input.files.length||v!==view)return;
      stopCamera();
      try{
        for(const file of input.files){
          if(!/^image\/(jpeg|png|webp)$/i.test(file.type))continue;
          const data=await new Promise((resolve,reject)=>{
            const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);
          });
          if(v!==view)return;
          pages.push({data,rotation:0});
        }
      }catch{A.toast('An image could not be opened.');}
      input.value='';
      if(v===view){if(pages.length)showReview();else startCamera();}
    };
    dialog.showModal();showCamera();
  }

  function showCamera(){
    if(!view||busy)return;
    view.live.hidden=false;view.review.hidden=true;view.auto.hidden=false;view.title.textContent='Scan document';
    refreshCount();startCamera();
  }
  function showReview(){
    if(!view||busy||!pages.length)return;
    stopCamera();view.live.hidden=true;view.review.hidden=false;view.auto.hidden=true;
    view.title.textContent='Review pages';renderPages();
  }
  function refreshCount(){
    view.reviewButton.textContent='Review ('+pages.length+')';
    view.reviewButton.disabled=!pages.length;
  }
  async function startCamera(){
    stopCamera();
    const v=view,session=generation;
    if(!v||v.live.hidden||document.hidden)return;
    v.hint.textContent='Starting camera…';
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{
        facingMode:{ideal:facing},width:{ideal:1920},height:{ideal:1440}
      }});
      if(session!==generation){stream.getTracks().forEach(t=>t.stop());return;}
      v.video.srcObject=stream;await v.video.play();
      if(session!==generation)return;
      v.capture.disabled=false;v.trigger=shutter();
      look(v,session);
    }catch(e){
      if(session!==generation)return;
      stopCamera();
      v.hint.textContent=e?.name==='NotAllowedError'?'Allow camera access or upload images.':'Camera unavailable. Upload images to continue.';
    }
  }

  // Keep the page visible when the sensor and screen have different orientations.
  // The overlay, detection sample and final pixels use the same rectangle.
  function fitPreview(v){
    const {wrap,video}=v,w=video.videoWidth,h=video.videoHeight;
    if(!w||!h||!wrap.clientHeight)return;
    const r=wrap.clientWidth/wrap.clientHeight,ratio=w/h;
    v.contain=Math.max(r/ratio,ratio/r)>1.4;
    video.style.objectFit=v.contain?'contain':'cover';
    const svg=v.outline.ownerSVGElement;
    svg.style.width=(v.contain?Math.min(1,ratio/r)*100:100)+'%';
    svg.style.height=(v.contain?Math.min(1,r/ratio)*100:100)+'%';
  }
  function frame(v,c,max){
    const {video,wrap}=v,w=video.videoWidth,h=video.videoHeight;
    if(!w||!h||!wrap.clientWidth||!wrap.clientHeight)return false;
    fitPreview(v);
    const ratio=v.contain?w/h:wrap.clientWidth/wrap.clientHeight;
    const sw=Math.min(w,h*ratio),sh=Math.min(h,w/ratio);
    const scale=Math.min(1,max/Math.max(sw,sh));
    const W=Math.max(1,Math.round(sw*scale)),H=Math.max(1,Math.round(sh*scale));
    if(c.width!==W||c.height!==H){c.width=W;c.height=H;}
    c.getContext('2d',{alpha:false,willReadFrequently:true}).drawImage(video,(w-sw)/2,(h-sh)/2,sw,sh,0,0,W,H);
    return true;
  }
  function look(v,session){
    if(session!==generation||v!==view)return;
    let message='Tap the shutter to capture the full frame.';
    if(v.automatic){
      try{
        const c=v.probe;
        if(frame(v,c,240)){
          const q=detectPage(c.getContext('2d').getImageData(0,0,c.width,c.height));
          const phase=v.trigger(q,performance.now());
          v.outline.setAttribute('points',q?q.map(p=>p.x*1000+','+p.y*1000).join(' '):'');
          message=phase==='next'?'Page saved. Remove it before the next scan.':
            q?'Hold steady…':'Fit all four corners against a darker surface.';
          if(phase==='capture'){capturePage(v,q);message='Page saved. Remove it before the next scan.';}
        }
      }catch{
        v.automatic=false;v.auto.setAttribute('aria-pressed','false');v.auto.textContent='Manual';
        v.outline.removeAttribute('points');message='Auto scan unavailable. Tap the shutter.';
      }
    }
    if(v.hint.textContent!==message)v.hint.textContent=message;
    if(session===generation)v.timer=setTimeout(()=>look(v,session),165);
  }
  function capturePage(v,quad){
    if(v!==view||busy||v.capture.disabled||v.owner!==A.state.auth.user)return;
    const c=document.createElement('canvas');
    if(!frame(v,c,2304))return;
    const original=c.toDataURL('image/jpeg',.94);
    const cropped=quad?straighten(c,quad).toDataURL('image/jpeg',.94):null;
    pages.push({original,cropped,data:cropped||original,rotation:0});
    refreshCount();
    v.reviewButton.animate?.([{opacity:.35},{opacity:1}],350);
    // A manual tap must also prevent an immediate automatic duplicate.
    if(!quad&&v.automatic)v.trigger=shutter(true);
  }
  function renderPages(){
    const v=view;
    v.gallery.replaceChildren();
    v.status.textContent=pages.length+' page'+(pages.length===1?'':'s')+' · Check the edges before creating your PDF.';
    pages.forEach((page,index)=>{
      const item=document.createElement('article'),img=document.createElement('img');
      img.src=page.data;img.alt='Page '+(index+1);img.style.transform='rotate('+page.rotation+'deg)';
      const actions=document.createElement('div');
      const label=document.createElement('strong');label.textContent='Page '+(index+1);
      actions.append(label);item.append(img,actions);v.gallery.append(item);
      if(page.cropped)makeButton(page.data===page.cropped?'Full frame':'Auto crop',()=>{
        if(busy)return;
        page.data=page.data===page.cropped?page.original:page.cropped;renderPages();
      },actions);
      makeButton('Rotate',()=>{if(!busy){page.rotation=(page.rotation+90)%360;renderPages();}},actions);
      makeButton('Remove',()=>{if(!busy){pages.splice(index,1);if(pages.length)renderPages();else showCamera();}},actions);
    });
    v.save.disabled=!pages.length||busy;
  }
  document.addEventListener('visibilitychange',()=>{
    if(!view||view.live.hidden)return;
    if(document.hidden)stopCamera();else startCamera();
  });
  window.addEventListener('pagehide',stopCamera);
  window.addEventListener('pageshow',()=>{if(view&&!view.live.hidden&&!view.video.srcObject)startCamera();});
  window.addEventListener('mukorob:auth-changed',()=>{if(view&&view.owner!==A.state.auth.user)closeScanner(true);});

  function loadImage(src) {
    return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('A scanned image could not be processed.'));img.src=src;});
  }

  async function makePdfBytes() {
    const v=view;
    if(!window.PDFLib?.PDFDocument)throw new Error('The PDF engine is not ready. Reload Mukorob App and try again.');
    const doc=await PDFLib.PDFDocument.create();
    const margin=Number(v.crop.value)/100;
    for(const item of pages){
      const img=await loadImage(item.data);
      if(v!==view)throw Error("Scanner closed.");
      const source=document.createElement('canvas');
      const quarter=item.rotation%180!==0;
      source.width=quarter?img.height:img.width;source.height=quarter?img.width:img.height;
      const ctx=source.getContext('2d',{alpha:false});
      ctx.save();ctx.translate(source.width/2,source.height/2);ctx.rotate(item.rotation*Math.PI/180);
      ctx.drawImage(img,-img.width/2,-img.height/2);ctx.restore();
      const cutX=Math.round(source.width*margin),cutY=Math.round(source.height*margin);
      const w=Math.max(1,source.width-2*cutX),h=Math.max(1,source.height-2*cutY);
      const output=document.createElement('canvas');output.width=w;output.height=h;
      const out=output.getContext('2d',{alpha:false});
      out.drawImage(source,cutX,cutY,w,h,0,0,w,h);
      if(v.enhance.checked){
        const pixels=out.getImageData(0,0,w,h),d=pixels.data;
        for(let i=0;i<d.length;i+=4){const grey=.299*d[i]+.587*d[i+1]+.114*d[i+2];const v=Math.max(0,Math.min(255,(grey-128)*1.22+128));d[i]=d[i+1]=d[i+2]=v;}
        out.putImageData(pixels,0,0);
      }
      const jpeg=await new Promise(resolve=>output.toBlob(resolve,'image/jpeg',.88));
      if(!jpeg)throw new Error('Could not encode a scanned page.');
      const embedded=await doc.embedJpg(await jpeg.arrayBuffer());
      // Preserve the captured page's aspect ratio instead of forcing it into A4.
      const pointsPerPixel=0.75;
      const pw=Math.max(144,Math.min(14400,embedded.width*pointsPerPixel));
      const ph=Math.max(144,Math.min(14400,embedded.height*pointsPerPixel));
      const scale=Math.min(pw/embedded.width,ph/embedded.height);
      const dw=embedded.width*scale,dh=embedded.height*scale;
      doc.addPage([pw,ph]).drawImage(embedded,{x:(pw-dw)/2,y:(ph-dh)/2,width:dw,height:dh});
    }
    doc.setTitle('Mukorob App Scan');
    doc.setCreator('Mukorob App · Bradz Trading Enterprises CC');
    return doc.save();
  }

  async function savePdf(){
    if(busy||!pages.length||!A.requirePermission('open'))return;
    const v=view,count=pages.length;
    busy=true;v.save.disabled=true;v.crop.disabled=true;v.enhance.disabled=true;
    v.status.textContent='Creating PDF…';
    try{
      const bytes=await makePdfBytes();
      if(view!==v||A.state.auth.user!==v.owner||!A.requirePermission('open'))return;
      const file=new File([bytes],'Mukorob Scan '+new Date().toISOString().slice(0,10)+'.pdf',{type:'application/pdf'});
      const previous=A.state.pdfDoc;
      await A.openFile(file);
      if(view!==v)return;
      if(!A.state.pdfDoc||A.state.pdfDoc===previous)throw Error('PDF could not be opened. Your scans are still here.');
      closeScanner(true);
      await A.writeAudit('mobile-scan-created',{pages:count});
      A.toast('Scanned PDF ready. Use Share PDF to send a copy.');
    }catch(e){if(v===view)v.status.textContent=e?.message||'Could not create PDF.';}
    finally{if(view===v){busy=false;v.save.disabled=false;v.crop.disabled=false;v.enhance.disabled=false;}}
  }

  function install() {
    const empty=$('#emptyState');
    const open=$('#btnOpenEmpty');
    if(empty&&open&&!$('#btnScanDocument')){
      const b=makeButton('Scan document',openScanner,$('#mkOpenActions')||empty,'btnScanDocument','text-btn mk-scanner-launch');
      b.title='Scan one or more pages using your camera';
    }
    const menu=$('#toolsMenu');
    if(menu&&!$('#toolScanDocument')){
      const b=makeButton('▧  Scan document',openScanner,menu,'toolScanDocument','mk-scanner-menu-item');
      b.title='Create a PDF using the device camera';
    }
    window.addEventListener('mukorob:auth-changed',()=>{const b=$('#btnScanDocument');if(b)b.disabled=!A.state.auth.user;});
  }

  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});
  else install();
})();