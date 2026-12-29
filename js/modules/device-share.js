// Export once. Preview, device share and the save fallback all use that exact copy.
const A=window.MukorobApp;
const S=A.state;
const byId=id=>document.getElementById(id);

async function reviewPdf(){
  byId('toolsMenu').hidden=true;
  if(byId('mkSharePdf')||!S.pdfDoc||!S.fileBytesForExport||!A.canExportWorkingPdf())return;
  const owner=S.auth.user,doc=S.pdfDoc,source=S.fileBytesForExport;
  const fingerprint=()=>JSON.stringify([S.annotations,[...S.pageRotations]]);
  const revision=fingerprint();
  const name=(S.fileName||'Document.pdf').replace(/\.pdf$/i,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,126)
    +(A.hasWorkingEdits()?' (Mukorob edited)':'')+'.pdf';
  const marks=[...new Set(S.annotations.filter(a=>a.type==='signature'||a.type==='stamp').map(a=>a.page))].sort((a,b)=>a-b);
  const pages=marks.length?marks:[S.currentPage||1];
  const dialog=document.createElement('dialog');
  dialog.id='mkSharePdf';dialog.className='mk-signing-dialog mk-device-share';
  dialog.setAttribute('aria-labelledby','mkShareHeading');
  dialog.innerHTML='<header><h2 id="mkShareHeading">Share PDF</h2><button type="button" aria-label="Close preview">✕</button></header>'+
    '<div class="share-name"></div><select aria-label="Preview page"></select><canvas hidden aria-label="Final PDF preview"></canvas>'+
    '<p role="status">Preparing PDF…</p><footer><button id="mkShareSave" disabled>Save PDF</button>'+
    '<button class="primary-btn" id="mkShareSend" disabled>Share to…</button></footer>';
  const status=dialog.querySelector('p'),canvas=dialog.querySelector('canvas'),select=dialog.querySelector('select');
  const send=dialog.querySelector('#mkShareSend'),save=dialog.querySelector('#mkShareSave');
  dialog.querySelector('.share-name').textContent=name;
  for(const n of pages)select.add(new Option('Page '+n+' of '+S.numPages+(marks.length?' · Check placement':''),n));
  if(pages.includes(S.currentPage))select.value=String(S.currentPage);
  select.disabled=true;
  const zoom=document.createElement('button'),panel=document.createElement('div');
  zoom.type='button';zoom.textContent='Zoom in';zoom.disabled=true;
  zoom.id='mkShareZoom';zoom.setAttribute('aria-pressed','false');
  const controls=document.createElement('div');controls.className='share-page-controls';
  select.before(controls);controls.append(select,zoom);
  panel.className='share-preview';canvas.before(panel);panel.append(canvas);
  function magnify(on){
    panel.classList.toggle('magnified',on);
    zoom.setAttribute('aria-pressed',String(on));
    zoom.textContent=on?'Fit page':'Zoom in';
    if(!on)return;
    const mark=S.annotations.find(a=>a.page===Number(select.value)&&['signature','stamp'].includes(a.type))?.rect;
    const x=mark?mark.x+mark.w/2:.5,y=mark?mark.y+mark.h/2:.5;
    panel.scrollLeft=canvas.offsetWidth*x-panel.clientWidth/2;
    panel.scrollTop=canvas.offsetHeight*y-panel.clientHeight/2;
  }
  zoom.onclick=()=>magnify(!panel.classList.contains('magnified'));
  dialog.querySelector('header button').onclick=()=>dialog.close();
  const end=()=>dialog.close();
  let loading,render,busy=false;
  const changes=['mukorob:auth-changed','mukorob:document-closed','mukorob:document-opened'];
  for(const event of changes)window.addEventListener(event,end);
  dialog.onclose=()=>{
    for(const event of changes)window.removeEventListener(event,end);
    render?.cancel();loading?.destroy().catch(()=>{});
    canvas.width=0;dialog.remove();
  };
  document.body.append(dialog);dialog.showModal();
  function current(){
    if(!dialog.open)return false;
    if(owner===S.auth.user&&doc===S.pdfDoc&&source===S.fileBytesForExport&&revision===fingerprint()&&A.canExportWorkingPdf())return true;
    end();A.toast('The document or access changed. Open Share PDF again.');return false;
  }
  try{
    const bytes=await A.buildWorkingPdfBytes();
    if(!current())return;
    const file=new File([bytes],name,{type:'application/pdf'});
    const native=!!(window.mukorobNativeShare&&window.MukorobSave);
    let supported=native;
    try{supported ||= !!(navigator.share&&navigator.canShare?.({files:[file]}));}catch{}
    send.hidden=!supported;
    const hint=supported?'Choose WhatsApp, email or another app on your device.':'File sharing is unavailable here. Save the PDF and attach it in your preferred app.';
    function ready(){
      zoom.disabled=busy;select.disabled=busy||pages.length<2;save.disabled=busy;send.disabled=busy||!supported;
    }
    // A second, explicit tap preserves transient activation even after a large PDF export.
    async function deliver(share){
      if(busy||!current())return;
      busy=true;ready();
      try{
        if(share){
          if(native){if(!await window.mukorobNativeShare(file,name,current))return;}
          else await navigator.share({files:[file],title:name});
        }else if(!await A.saveBytesAs(bytes,name))return;
        if(current()){end();await A.writeAudit(share?'device-share-requested':'download',{signedPages:marks.length});}
      }catch(error){
        status.textContent=error.name==='AbortError'?'Sharing cancelled.':share?'Sharing could not start. Save the PDF and attach it instead.':'Could not save this copy. Try again.';
      }finally{busy=false;ready();}
    }
    send.onclick=()=>deliver(true);save.onclick=()=>deliver(false);
    loading=pdfjsLib.getDocument({data:new Uint8Array(bytes).slice(),isEvalSupported:false});
    const preview=await loading.promise;
    async function show(){
      if(!current()||busy)return;
      busy=true;ready();magnify(false);canvas.hidden=true;status.textContent='Rendering final copy…';
      try{
        const page=await preview.getPage(Number(select.value));
        const size=page.getViewport({scale:1}),scale=Math.min(1200/size.width,1600/size.height);
        const viewport=page.getViewport({scale});
        canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
        render=page.render({canvasContext:canvas.getContext('2d'),viewport});
        await render.promise;
        if(!current())return;
        canvas.hidden=false;status.textContent=hint;
        busy=false;ready();
      }catch{if(dialog.open)status.textContent='Cannot preview the final PDF. Close and retry before sharing.';}
    }
    select.onchange=show;await show();
  }catch{if(dialog.open)status.textContent='Could not prepare this PDF. Your original and edits are still here.';}
}
for(const id of ['btnDeviceShare','toolDeviceShare'])byId(id).addEventListener('click',reviewPdf);
