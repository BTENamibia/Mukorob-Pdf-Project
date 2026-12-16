/* Mukorob App mobile document scanner.
   Camera capture stays on-device. No image is uploaded to Supabase. */
(() => {
  const A = window.MukorobApp;
  if (!A) return;

  const $ = (s, root=document) => root.querySelector(s);
  let stream = null;
  let pages = [];
  let video = null;
  let facing = 'environment';
  let busy = false;
  let view = null;

  function makeButton(label, action, parent, id, cls='') {
    const b=document.createElement('button');
    b.type='button'; b.textContent=label; b.className=cls;
    if(id)b.id=id;
    b.addEventListener('click',action);
    parent.appendChild(b);
    return b;
  }

  function stopCamera() {
    if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}
    if(video){video.pause();video.srcObject=null;}
  }

  function closeScanner() {
    if(busy)return;
    stopCamera();
    view?.backdrop.remove();
    view=null; pages=[];
  }

  function openScanner() {
    if(!A.state.auth.user){A.toast('Please sign in before scanning documents.');return;}
    if(view){return;}
    pages=[];
    const backdrop=document.createElement('div');
    backdrop.className='modal-backdrop mk-scanner-backdrop';
    backdrop.id='mukorobScanner';
    const card=document.createElement('section');
    card.className='modal mk-scanner-modal';
    card.setAttribute('role','dialog');card.setAttribute('aria-modal','true');
    card.setAttribute('aria-labelledby','mkScannerTitle');
    const head=document.createElement('header');head.className='modal-head';
    const h=document.createElement('h2');h.id='mkScannerTitle';h.textContent='Scan document';
    head.appendChild(h);
    const close=makeButton('Close',closeScanner,head,'mkScannerClose','text-btn');
    const body=document.createElement('div');body.className='modal-body mk-scanner-body';
    const cameraWrap=document.createElement('div');cameraWrap.className='mk-scanner-camera';
    video=document.createElement('video');video.autoplay=true;video.muted=true;video.playsInline=true;
    video.setAttribute('aria-label','Live document camera preview');
    cameraWrap.appendChild(video);
    const cameraStatus=document.createElement('p');cameraStatus.className='hint';cameraStatus.setAttribute('role','status');cameraStatus.textContent='Requesting camera access…';
    const controls=document.createElement('div');controls.className='mk-scanner-controls';
    const capture=makeButton('Capture page',()=>capturePage(),controls,'mkScannerCapture','primary-btn');
    makeButton('Switch camera',switchCamera,controls,'mkScannerFlip','text-btn');
    makeButton('Upload images',()=>$('#mkScannerFiles')?.click(),controls,'mkScannerUpload','text-btn');
    const fileInput=document.createElement('input');fileInput.id='mkScannerFiles';fileInput.type='file';fileInput.accept='image/jpeg,image/png,image/webp';fileInput.multiple=true;fileInput.hidden=true;
    fileInput.addEventListener('change',async()=>{for(const f of [...fileInput.files])await addFilePage(f);fileInput.value='';renderPages();});
    const options=document.createElement('div');options.className='mk-scanner-options';
    const enhanceLabel=document.createElement('label');enhanceLabel.className='checkbox-row';
    const enhance=document.createElement('input');enhance.type='checkbox';enhance.checked=true;enhance.id='mkScannerEnhance';
    enhanceLabel.append(enhance,document.createTextNode(' Enhance document (grayscale and contrast)'));
    const cropLabel=document.createElement('label');cropLabel.className='mk-scanner-crop';
    const cropText=document.createElement('span');cropText.textContent='Trim edges';
    const crop=document.createElement('input');crop.type='range';crop.min='0';crop.max='12';crop.step='1';crop.value='0';crop.id='mkScannerCrop';
    const cropValue=document.createElement('output');cropValue.textContent='0%';
    crop.addEventListener('input',()=>cropValue.textContent=crop.value+'%');
    cropLabel.append(cropText,crop,cropValue);
    options.append(enhanceLabel,cropLabel);
    const pagesHeading=document.createElement('h3');pagesHeading.textContent='Captured pages';
    const gallery=document.createElement('div');gallery.className='mk-scanner-gallery';gallery.id='mkScannerGallery';
    const footer=document.createElement('div');footer.className='mk-scanner-footer';
    const status=document.createElement('p');status.className='hint';status.setAttribute('role','status');status.textContent='Capture one or more pages, review them, then create your PDF.';
    const cancel=makeButton('Cancel',closeScanner,footer,'mkScannerCancel','text-btn');
    const save=makeButton('Create PDF',savePdf,footer,'mkScannerSave','primary-btn');save.disabled=true;
    body.append(cameraWrap,cameraStatus,controls,fileInput,options,pagesHeading,gallery,status,footer);
    card.append(head,body);backdrop.appendChild(card);document.body.appendChild(backdrop);
    backdrop.addEventListener('click',e=>{if(e.target===backdrop)closeScanner();});
    backdrop.addEventListener('keydown',e=>{if(e.key==='Escape'&&!busy){e.preventDefault();closeScanner();}});
    view={backdrop,card,video,cameraStatus,capture,save,gallery,status,enhance,crop};
    startCamera();
    renderPages();
    close.focus();
  }

  async function startCamera() {
    if(!navigator.mediaDevices?.getUserMedia){view.cameraStatus.textContent='Camera access is unavailable in this browser. Use Upload images instead.';return;}
    try{
      stopCamera();
      stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:facing},width:{ideal:1920},height:{ideal:1080}}});
      video.srcObject=stream;
      await video.play();
      view.cameraStatus.textContent='Position the document inside the frame and capture each page.';
      view.capture.disabled=false;
    }catch(e){
      view.cameraStatus.textContent=e?.name==='NotAllowedError'
        ? 'Camera permission was denied. Allow camera access in your browser settings or use Upload images.'
        : 'Could not start the camera. Use Upload images or check that the camera is available.';
      view.capture.disabled=true;
    }
  }

  async function switchCamera(){facing=facing==='environment'?'user':'environment';await startCamera();}

  function capturePage() {
    if(!video?.videoWidth||!video.videoHeight)return;
    const canvas=document.createElement('canvas');
    canvas.width=video.videoWidth;canvas.height=video.videoHeight;
    canvas.getContext('2d',{alpha:false}).drawImage(video,0,0);
    pages.push({data:canvas.toDataURL('image/jpeg',.92),rotation:0,name:'Scan '+(pages.length+1)});
    renderPages();
    view.status.textContent=pages.length+' page(s) captured. Continue scanning or create your PDF.';
  }

  async function addFilePage(file) {
    if(!/^image\/(jpeg|png|webp)$/i.test(file.type))return;
    const data=await new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);
    });
    pages.push({data,rotation:0,name:file.name});
  }

  function renderPages() {
    if(!view)return;
    view.gallery.replaceChildren();
    pages.forEach((page,index)=>{
      const item=document.createElement('article');item.className='mk-scanner-page';
      const img=document.createElement('img');img.src=page.data;img.alt='Captured page '+(index+1);
      img.style.transform='rotate('+page.rotation+'deg)';
      const label=document.createElement('span');label.textContent='Page '+(index+1);
      const actions=document.createElement('div');actions.className='mk-scanner-page-actions';
      makeButton('Rotate',()=>{page.rotation=(page.rotation+90)%360;renderPages();},actions);
      makeButton('Remove',()=>{pages.splice(index,1);renderPages();},actions);
      item.append(img,label,actions);view.gallery.appendChild(item);
    });
    view.save.disabled=!pages.length||busy;
  }

  function loadImage(src) {
    return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('A scanned image could not be processed.'));img.src=src;});
  }

  async function makePdfBytes() {
    if(!window.PDFLib?.PDFDocument)throw new Error('The PDF engine is not ready. Reload Mukorob App and try again.');
    const doc=await PDFLib.PDFDocument.create();
    const margin=Number(view.crop.value)/100;
    for(const item of pages){
      const img=await loadImage(item.data);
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
      if(view.enhance.checked){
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

  async function savePdf() {
    if(busy||!pages.length)return;
    busy=true;view.save.disabled=true;view.capture.disabled=true;
    view.status.textContent='Creating your PDF…';
    try{
      const bytes=await makePdfBytes();
      const stamp=new Date().toISOString().slice(0,10);
      const file=new File([bytes],'Mukorob Scan '+stamp+'.pdf',{type:'application/pdf',lastModified:Date.now()});
      await A.openFile(file);
      await A.writeAudit('mobile-scan-created',{pages:pages.length});
      stopCamera();view.backdrop.remove();view=null;pages=[];
      A.toast('Scanned PDF created and added to Recent documents.');
    }catch(e){
      console.error('[Mukorob scanner]',e);
      view.status.textContent=e?.message||'Could not create the scanned PDF.';
    }finally{busy=false;if(view){view.save.disabled=!pages.length;view.capture.disabled=!stream;}}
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