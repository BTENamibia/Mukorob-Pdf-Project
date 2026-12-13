/* Mukorob PDF v0.7.3 — interactive signature/stamp overlay controller.
   Geometry is stored normalized to the rendered PDF page: x,y,w,h ∈ [0,1].
   The DOM control is the single interactive representation; PDF.js/core canvas
   rendering never creates a second signature/stamp control.
*/
const A = window.MukorobApp;
const { state, $, toast, requirePermission, persistAnnotations, writeAudit } = A;
const DB = A.db;

let placement = null;
let selected = null;
let copied = null;
const permissionFor = type => type==='text'?'annotate':type;
const visualType = a => ['signature','stamp','text'].includes(a.type);
let drag = null;
let resize = null;
let observer = null;

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const normalRect = r => {
  const w = clamp(Number(r?.w) || .2, .02, 1);
  const h = clamp(Number(r?.h) || .08, .02, 1);
  return {
    x: clamp(Number(r?.x) || 0, 0, 1 - w),
    y: clamp(Number(r?.y) || 0, 0, 1 - h),
    w,
    h
  };
};

/* Screen pixels -> normalized page coordinates. The page wrapper is always
   measured at interaction time, so zoom, resize and high-DPI backing canvases
   do not alter the stored geometry. */
function screenToNormalized(layer, clientX, clientY) {
  const r = layer.getBoundingClientRect();
  if (!r.width || !r.height) return { x: 0, y: 0 };
  return {
    x: clamp((clientX - r.left) / r.width, 0, 1),
    y: clamp((clientY - r.top) / r.height, 0, 1)
  };
}

/* Normalized rendered-page coordinates -> PDF points (bottom-left origin).
   rotation is the active PDF page rotation in clockwise degrees.
   For rotated pages the rendered viewport dimensions are swapped by PDF.js;
   the formulas below map the visible, rotated page back to its unrotated PDF
   point space. */
function normalizedToPdfPoints(rect, pageWidthPt, pageHeightPt, rotation = 0) {
  const r = normalRect(rect);
  const W = Number(pageWidthPt) || 0;
  const H = Number(pageHeightPt) || 0;
  const rot = ((Number(rotation) || 0) % 360 + 360) % 360;

  const point = (nx, ny) => {
    if (rot === 90) return { x: (1 - ny) * W, y: nx * H };
    if (rot === 180) return { x: (1 - nx) * W, y: ny * H };
    if (rot === 270) return { x: ny * W, y: (1 - nx) * H };
    return { x: nx * W, y: (1 - ny) * H };
  };

  const p1 = point(r.x, r.y);
  const p2 = point(r.x + r.w, r.y + r.h);
  return {
    x: Math.min(p1.x, p2.x),
    y: Math.min(p1.y, p2.y),
    w: Math.abs(p2.x - p1.x),
    h: Math.abs(p2.y - p1.y)
  };
}

function normalizedToCss(rect) {
  const r = normalRect(rect);
  return {
    left: (r.x * 100) + '%',
    top: (r.y * 100) + '%',
    width: (r.w * 100) + '%',
    height: (r.h * 100) + '%'
  };
}

function hitAnnotation(pageNum, x, y) {
  const items = state.annotations.filter(a =>
    a.page === pageNum && visualType(a)
  );
  for (let i = items.length - 1; i >= 0; i--) {
    const r = normalRect(items[i].rect);
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return items[i];
  }
  return null;
}

function signatureArtwork(text,color){
  const c=document.createElement('canvas'),ctx=c.getContext('2d');
  const font='italic bold 100px cursive';ctx.font=font;
  c.width=Math.ceil(ctx.measureText(text).width)+32;c.height=150;
  ctx.font=font;ctx.fillStyle=color||'#0B4F8A';ctx.textBaseline='middle';ctx.fillText(text,16,75);
  return c.toDataURL('image/png');
}
function pageSize(page){
  const d=state.pageDimensions.get(page)||state.baseViewport;
  const swapped=Math.abs((state.pageRotations.get(page)||0)%180)===90;
  return swapped?{width:d.height,height:d.width}:d;
}
function beginPlacement(type, src = null, text = null, color = '#0B4F8A', initials = false) {
  if(type==='signature'&&!src&&text)src=signatureArtwork(text,color);
  if (!state.pdfDoc) return toast('Open a PDF first.');
  const perm = permissionFor(type);
  if (!requirePermission(perm)) return;
  placement = { type, src, text, color, initials };
  state.activeTool='select';
  selected = null;
  $('#annotToolbar').hidden = true;
  $('#pagesContainer').classList.add('placing-annotation');
  toast(type === 'signature'
    ? 'Tap/click where the signature should go.'
    : 'Tap/click where the company stamp should go.');
}

function cancelPlacement() {
  placement = null;
  $('#pagesContainer')?.classList.remove('placing-annotation');
}

async function saveUserStamp(src) {
  const userId = A.currentUserId?.();
  if (!userId || !DB || !src) return;
  await DB.put('settings', {
    key: 'userStamp:' + userId,
    userId,
    value: src,
    updatedAt: Date.now()
  });
}

async function getUserStamp() {
  const userId = A.currentUserId?.();
  if (!userId || !DB) return null;
  const row = await DB.get('settings', 'userStamp:' + userId);
  return row?.value || null;
}

function addPlaced(type, page, pt, src, text, color = '#0B4F8A', initials = false) {
  const r = type === 'stamp'
    ? { x: clamp(pt.x - .16, 0, .68), y: clamp(pt.y - .07, 0, .86), w: .32, h: .14 }
    : { x: clamp(pt.x - .18, 0, .64), y: clamp(pt.y - .045, 0, .91), w: .36, h: .09 };

  if(initials){r.w=.16;r.h=.065;r.x=clamp(pt.x-r.w/2,0,1-r.w);r.y=clamp(pt.y-r.h/2,0,1-r.h);}
  const a = {
    type,
    page,
    rect: normalRect(r),
    color,
    initials,
    id: 'a_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    createdAt: Date.now()
  };
  if (src) a.src = src;
  if (text) a.text = text;

  state.annotations.push(a);
  state.undoStack.push({ op: 'add', id: a.id });
  state.redoStack = [];
  persistAnnotations();

  /* Core draw may paint non-interactive PDF annotation graphics. The
     interactive control below is deliberately created once by decoratePage. */
  selected = a;
  A.drawAnnotationsForPage(page);
  decoratePage(page);

  writeAudit(type + '-placed', { file: state.fileName, page });
  toast(type === 'signature'
    ? 'Signature placed. Drag or resize it as needed.'
    : 'Company stamp placed. Drag or resize it as needed.');
}

function applyRectStyle(el, rect) {
  const css = normalizedToCss(rect);
  el.style.left = css.left;
  el.style.top = css.top;
  el.style.width = css.width;
  el.style.height = css.height;
}

function finishInteraction(kind, pageNum, a) {
  if (!drag && !resize) return;
  a.rect = normalRect(a.rect);
  persistAnnotations();
  writeAudit('annotation-' + kind, {
    file: state.fileName,
    page: pageNum,
    type: a.type,
    id: a.id,
    rect: { ...a.rect }
  });
  drag = null;
  resize = null;
  /* Reflow only after pointerup. Never redraw the annotation layer from
     pointermove; doing so destroys the captured DOM node. */
  requestAnimationFrame(() => decoratePage(pageNum));
}

function removeAnnotation(a,pageNum) {
  if(!requirePermission(permissionFor(a.type)))return;
  const index=state.annotations.findIndex(x=>x.id===a.id);
  if(index<0)return;
  const removed=state.annotations.splice(index,1)[0];
  state.undoStack.push({op:'delete',annotation:structuredClone(removed),index});
  state.redoStack=[];
  selected=null;
  persistAnnotations();
  A.drawAnnotationsForPage(pageNum);
  decoratePage(pageNum);
  writeAudit('annotation-deleted',{file:state.fileName,page:pageNum,type:a.type,id:a.id});
  toast('Removed. Use Undo to restore it.');
}

function makeInteractive(pageNum, a, layer) {
  const rect = normalRect(a.rect);
  a.rect = rect;
  if(a.type==='signature'&&!a.src&&a.text)a.src=signatureArtwork(a.text,a.color);

  const el = document.createElement('div');
  el.className = 'v07-annotation-control' + (selected === a ? ' selected' : '');
  el.dataset.annotationId = a.id;
  el.dataset.annotationType = a.type;
  el.style.touchAction = 'none';
  applyRectStyle(el, rect);

  /* Exactly one visual child for each annotation. Signature text is isolated
     in this one node; it is never copied into the core canvas/text layer. */
  if ((a.type === 'signature'||a.type==='text') && !a.src) {
    const text = document.createElement('div');
    text.className = a.type==='text'?'mk-inserted-text':'v07-signature-visual';
    if(a.type==='text'){text.style.fontSize=(a.fontSize||12)*layer.getBoundingClientRect().height/(state.baseViewport?.height||792)+'px';}
    text.dataset.signatureText = 'true';
    text.textContent = a.text || 'Signature';
    text.style.color = a.color || '#0B4F8A';
    el.appendChild(text);
  } else if (a.src) {
    const img = document.createElement('img');
    img.src = a.src || '';
    img.alt = a.type;
    img.draggable = false;
    el.appendChild(img);
  }

  const copy=document.createElement('button');copy.type='button';copy.className='mk-copy-annotation';copy.textContent='Copy';copy.title='Copy annotation';copy.addEventListener('pointerdown',e=>e.stopPropagation());copy.addEventListener('click',e=>{e.stopPropagation();copyAnnotation(a);});el.append(copy);
  const handle = document.createElement('span');
  handle.className = 'v07-resize-handle';
  handle.title = 'Resize';
  handle.setAttribute('aria-label', 'Resize ' + a.type);
  el.appendChild(handle);

  const remove=document.createElement('button');
  remove.className='v07-remove-handle';
  remove.type='button';remove.textContent='×';remove.title='Remove '+a.type;remove.setAttribute('aria-label',remove.title);
  remove.style.cssText='position:absolute;right:0;top:0;z-index:2;background:#a52222;color:white;border:0;min-width:24px;min-height:24px';
  remove.addEventListener('pointerdown',e=>e.stopPropagation());
  remove.addEventListener('click',e=>{e.stopPropagation();removeAnnotation(a,pageNum);});
  el.appendChild(remove);
  const startInteraction = e => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    selected = a;
    syncSelection();

    const start = screenToNormalized(layer, e.clientX, e.clientY);
    if (e.target === handle || e.target.closest?.('.v07-resize-handle')) {
      resize = {
        a,
        pageNum,
        pointerId: e.pointerId,
        start,
        rect: { ...normalRect(a.rect) }
      };
      drag = null;
    } else {
      drag = {
        a,
        pageNum,
        pointerId: e.pointerId,
        start,
        rect: { ...normalRect(a.rect) }
      };
      resize = null;
    }

    try { el.setPointerCapture(e.pointerId); } catch {}
    el.classList.add('dragging');
  };

  const moveInteraction = e => {
    const active = drag?.a === a ? drag : resize?.a === a ? resize : null;
    if (!active || active.pointerId !== e.pointerId) return;
    e.preventDefault();

    const pt = screenToNormalized(layer, e.clientX, e.clientY);
    const dx = pt.x - active.start.x;
    const dy = pt.y - active.start.y;

    if (drag?.a === a) {
      a.rect.x = clamp(active.rect.x + dx, 0, 1 - active.rect.w);
      a.rect.y = clamp(active.rect.y + dy, 0, 1 - active.rect.h);
    } else {
      a.rect.w = clamp(active.rect.w + dx, .02, 1 - active.rect.x);
      a.rect.h = clamp(active.rect.h + dy, .02, 1 - active.rect.y);
    }

    /* Only mutate the captured control during the gesture. This is a
       compositor-friendly percentage update and avoids layout-wide redraws. */
    applyRectStyle(el, a.rect);
    selected = a;
  };

  const endInteraction = e => {
    const active = drag?.a === a ? drag : resize?.a === a ? resize : null;
    if (!active || (e?.pointerId !== undefined && active.pointerId !== e.pointerId)) return;
    try {
      if (el.hasPointerCapture?.(active.pointerId)) el.releasePointerCapture(active.pointerId);
    } catch {}
    el.classList.remove('dragging');
    finishInteraction('repositioned', pageNum, a);
  };

  el.addEventListener('pointerdown', startInteraction, { passive: false });
  el.addEventListener('pointermove', moveInteraction, { passive: false });
  el.addEventListener('pointerup', endInteraction);
  el.addEventListener('pointercancel', endInteraction);
  el.addEventListener('lostpointercapture', endInteraction);

  el.addEventListener('dblclick',e=>{e.preventDefault();e.stopPropagation();clearSelection();});

  layer.appendChild(el);
  return el;
}

function decoratePage(pageNum) {
  const p = state.pageEls[pageNum - 1];
  if (!p?.annotLayer || !p.canvas) return;

  /* Idempotent render: remove only this module's controls, then create exactly
     one control per stored signature/stamp annotation ID. */
  const layer = p.annotLayer;
  layer.querySelectorAll('.v07-annotation-control').forEach(e => e.remove());

  const annotations = state.annotations.filter(a =>
    a.page === pageNum && visualType(a)
  );
  const seen = new Set();
  annotations.forEach(a => {
    if (!a.id || seen.has(a.id)) return;
    seen.add(a.id);
    makeInteractive(pageNum, a, layer);
  });
}

function syncSelection(){
  $('#pagesContainer')?.querySelectorAll('.v07-annotation-control').forEach(el=>el.classList.toggle('selected',el.dataset.annotationId===selected?.id));
}
function clearSelection(){selected=null;syncSelection();}
function decorateAll() {
  state.pageEls.forEach((_, i) => decoratePage(i + 1));
}

function onLayerPointerDown(e, layer) {
  if (!placement) return;
  if (e.target.closest('.v07-annotation-control')) return;

  const pageNum = Number(layer.closest('.pdf-page')?.dataset.page);
  if (!pageNum) return;

  const pt = screenToNormalized(layer, e.clientX, e.clientY);
  e.preventDefault();
  e.stopImmediatePropagation();

  if(placement.template){const a=structuredClone(placement.template);a.id=crypto.randomUUID();const from=pageSize(a.page),to=pageSize(pageNum);if(from&&to){a.rect.w=Math.min(1,a.rect.w*from.width/to.width);a.rect.h=Math.min(1,a.rect.h*from.height/to.height);}a.page=pageNum;a.rect=normalRect({...a.rect,x:clamp(pt.x-a.rect.w/2,0,1-a.rect.w),y:clamp(pt.y-a.rect.h/2,0,1-a.rect.h)});a.createdAt=Date.now();state.annotations.push(a);state.undoStack.push({op:'add',id:a.id});state.redoStack=[];selected=a;persistAnnotations();A.drawAnnotationsForPage(pageNum);decoratePage(pageNum);cancelPlacement();return;}
  if (placement.type === 'signature') {
    if(placement.src) addPlaced('signature',pageNum,pt,placement.src,null,placement.color,placement.initials);
    else if(placement.text) addPlaced('signature',pageNum,pt,null,placement.text,placement.color,placement.initials);
    cancelPlacement();
  } else if (placement.type === 'stamp') {
    addPlaced('stamp', pageNum, pt, placement.src);
    cancelPlacement();
  }
}

function wire() {
  const pages = $('#pagesContainer');
  if (!pages) return;

  /* Capture phase is only for placement. Existing controls are excluded above,
     so dragging an existing annotation is never mistaken for placing a new one. */
  pages.addEventListener('pointerdown', e => {
    const layer = e.target.closest('.annot-layer');
    if (layer) onLayerPointerDown(e, layer);
  }, true);

  pages.addEventListener('dblclick',e=>{if(!placement&&!e.target.closest('.v07-remove-handle'))clearSelection();},true);
  let lastTap=null;
  pages.addEventListener('pointerup',e=>{if(e.pointerType!=='touch'||placement||e.target.closest('.v07-remove-handle'))return;const now=performance.now();if(lastTap&&now-lastTap.t<400&&Math.hypot(e.clientX-lastTap.x,e.clientY-lastTap.y)<25){clearSelection();lastTap=null;}else lastTap={t:now,x:e.clientX,y:e.clientY};},true);
  for(const [id,fn] of [['toolSigningLibrary',()=>openLibrary()],['toolPasteAnnotation',pasteAnnotation],['toolInsertText',insertText]])$('#'+id)?.addEventListener('click',()=>{$('#toolsMenu').hidden=true;fn();});
  document.addEventListener('keydown',e=>{if(e.target.closest?.('input,textarea,select,[contenteditable],dialog')||!state.pdfDoc||!(e.ctrlKey||e.metaKey))return;if(e.key.toLowerCase()==='c'&&selected&&state.annotations.includes(selected)){e.preventDefault();copyAnnotation(selected);}if(e.key.toLowerCase()==='v'&&copied?.owner===A.currentUserId?.()){e.preventDefault();pasteAnnotation();}});
  let queued = false;
  let decorating = false;
  observer = new MutationObserver(() => {
    if (decorating || queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      decorating = true;
      observer.disconnect();
      decorateAll();
      observer.observe(pages, { subtree: true, childList: true });
      decorating = false;
    });
  });
  observer.observe(pages, { subtree: true, childList: true });

  $('#btnESignature')?.addEventListener('click', e => {
    e.stopImmediatePropagation();
    chooseSignature();
  }, true);
  $('#toolESignature')?.addEventListener('click', e => {
    e.stopImmediatePropagation();
    $('#toolsMenu').hidden = true;
    chooseSignature();
  }, true);
  $('#btnCompanyStamp')?.addEventListener('click', e => {
    e.stopImmediatePropagation();
    chooseStamp();
  }, true);
  $('#toolCompanyStamp')?.addEventListener('click', e => {
    e.stopImmediatePropagation();
    $('#toolsMenu').hidden = true;
    chooseStamp();
  }, true);
  $('#toolUploadStamp')?.addEventListener('click', e => {
    e.stopImmediatePropagation();
    $('#toolsMenu').hidden = true;
    uploadUserStamp();
  }, true);

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {if(placement)cancelPlacement();clearSelection();}
  });
  window.addEventListener('resize', decorateAll);
}

function copyAnnotation(a){if(!requirePermission(permissionFor(a.type)))return;copied={owner:A.currentUserId?.(),item:structuredClone(a)};toast('Copied. Go to another page and choose Paste annotation or Ctrl+V.');}
function pasteAnnotation(){if(!copied||copied.owner!==A.currentUserId?.())return toast('Copy an annotation first.');const a=copied.item;beginPlacement(a.type,a.src,a.text,a.color,a.initials);if(placement)placement.template=a;}
function insertText(){if(!state.pdfDoc||!requirePermission('annotate'))return;const d=document.createElement('dialog');d.className='mk-signing-dialog';d.innerHTML='<h3>Insert text</h3><label>Text <input maxlength="200" aria-label="Insert text"></label><label>Size (pt) <input type="number" min="6" max="72" value="12"></label><label>Colour <input type="color" value="#000000"></label><div class="mk-signing-controls"><button type="button">Place text</button><button type="button">Cancel</button></div>';const [input,size,color]=d.querySelectorAll('input');const [place,cancel]=d.querySelectorAll('button');place.onclick=()=>{const text=input.value.trim();if(!text)return;const fontSize=Math.max(6,Math.min(72,Number(size.value)||12));beginPlacement('text',null,text,color.value);if(placement)placement.template={type:'text',text,color:color.value,fontSize,rect:{w:Math.min(.9,Math.max(.08,text.length*fontSize*.55/(state.baseViewport?.width||612))),h:fontSize*1.4/(state.baseViewport?.height||792)}};d.close();};cancel.onclick=()=>d.close();d.onclose=()=>d.remove();document.body.append(d);d.showModal();}
async function libraryItems(owner){return (await DB.get('settings','signingLibrary:'+owner))?.value||[];}
async function saveLibrary(item){const owner=A.currentUserId?.();if(!owner)return;const items=await libraryItems(owner);items.push({...item,id:crypto.randomUUID()});await DB.put('settings',{key:'signingLibrary:'+owner,userId:owner,value:items,updatedAt:Date.now()});}
async function openLibrary(){const owner=A.currentUserId?.();if(!owner)return toast('Sign in first.');const d=document.createElement('dialog');d.className='mk-signing-dialog';const title=document.createElement('h3');title.textContent='My signing library';d.append(title);const items=await libraryItems(owner);const button=(label,fn,parent=d)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;parent.append(b);};for(const item of items){const row=document.createElement('div');row.className='mk-signing-controls';const label=document.createElement('span');label.textContent=item.name;row.append(label);if(item.src){const img=document.createElement('img');img.src=item.src;img.style.cssText='width:100px;height:45px;object-fit:contain;background:white';row.append(img);}button('Use',()=>{if(owner!==A.currentUserId?.())return;beginPlacement(item.type,item.src,item.text,item.color,item.initials);d.close();},row);button('Delete',async()=>{if(owner!==A.currentUserId?.()||!confirm('Remove saved item?'))return;await DB.put('settings',{key:'signingLibrary:'+owner,userId:owner,value:(await libraryItems(owner)).filter(x=>x.id!==item.id),updatedAt:Date.now()});row.remove();},row);d.append(row);}let syncing=false;const sync=async(restore)=>{if(syncing)return;syncing=true;try{
const c=window.MukorobSupabase?.client,uid=state.auth.user?.authUserId;
const active=()=>d.open&&owner===A.currentUserId()&&uid===state.auth.user?.authUserId;
if(!c||!uid||!active())throw Error('Connect your central account first.');
const session=await c.auth.getUser();if(session.error||session.data.user?.id!==uid||!active())throw Error('Central account changed.');
if(!requirePermission('signature')||!requirePermission('stamp'))return;
if(!confirm(restore?'Merge the latest private Cloud signing backup into this device?':'Save your private signing assets to Cloud?'))return;
if(restore){const result=await c.from('mk_cloud_signing_backups').select('items').order('created_at',{ascending:false}).limit(1);if(result.error)throw result.error;if(!active())throw Error('Account changed.');
if(!result.data.length)throw Error('No signing backup found.');
const local=await libraryItems(owner),ids=new Set(local.map(x=>x.id));for(const item of result.data[0].items){if(item&&typeof item.id==='string'&&['signature','stamp'].includes(item.type)&&(!item.src||/^data:image\/(png|jpeg);base64,/i.test(item.src))&&!ids.has(item.id)){local.push(item);ids.add(item.id);}}
if(!active())throw Error('Account changed.');await DB.put('settings',{key:'signingLibrary:'+owner,userId:owner,value:local,updatedAt:Date.now()});d.close();toast('Signing library merged from Cloud.');
}else{const items=await libraryItems(owner);if(!active())throw Error('Account changed.');if(new Blob([JSON.stringify(items)]).size>2097152)throw Error('Signing backup exceeds 2 MB.');const result=await c.from('mk_cloud_signing_backups').insert({items});if(result.error)throw result.error;toast('Private signing backup saved.');}
}catch(e){toast(e.message);}finally{syncing=false;}};
button('Back up signing library to Cloud',()=>sync(false));button('Restore signing library from Cloud',()=>sync(true));button('Add signature / initials',()=>{d.close();chooseVisual('signature');});button('Add stamp',()=>{d.close();chooseVisual('stamp');});button('Close',()=>d.close());d.onclose=()=>d.remove();document.body.append(d);d.showModal();}
function chooseSignature(){chooseVisual('signature');}
function chooseStamp(){chooseVisual('stamp');}
async function chooseVisual(type){
  if(!state.pdfDoc||!requirePermission(type))return;
  const dialog=document.createElement('dialog');
  dialog.className='mk-signing-dialog';
  const title=document.createElement('h3');title.textContent=type==='signature'?'Create signature':'Create company stamp';dialog.append(title);
  const hint=document.createElement('p');hint.textContent='Draw with your mouse or finger, upload PNG/JPEG, or use an existing stamp.';dialog.append(hint);
  const canvas=document.createElement('canvas');canvas.width=600;canvas.height=220;canvas.className='mk-signing-canvas';dialog.append(canvas);
  const ctx=canvas.getContext('2d');ctx.strokeStyle='#0B4F8A';ctx.lineWidth=5;ctx.lineCap='round';ctx.lineJoin='round';
  let drawing=false,ink=false;
  const point=e=>{const r=canvas.getBoundingClientRect();return[(e.clientX-r.left)*canvas.width/r.width,(e.clientY-r.top)*canvas.height/r.height];};
  canvas.addEventListener('pointerdown',e=>{e.preventDefault();drawing=true;ink=true;canvas.setPointerCapture(e.pointerId);const p=point(e);ctx.beginPath();ctx.moveTo(...p);ctx.lineTo(p[0]+.1,p[1]+.1);ctx.stroke();});
  canvas.addEventListener('pointermove',e=>{if(!drawing)return;e.preventDefault();ctx.lineTo(...point(e));ctx.stroke();});
  canvas.addEventListener('pointerup',()=>drawing=false);
  canvas.addEventListener('pointercancel',()=>drawing=false);
  const controls=document.createElement('div');controls.className='mk-signing-controls';dialog.append(controls);
  const button=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.className='text-btn';b.addEventListener('click',fn);controls.append(b);return b;};
  let color='#0B4F8A', initials=false;
  if(type==='signature'){
    const options=document.createElement('div');options.className='mk-signing-controls';
    const mode=document.createElement('select');mode.setAttribute('aria-label','Signature or initials');for(const [value,label] of [['signature','Signature'],['initials','Initials']]){const o=document.createElement('option');o.value=value;o.textContent=label;mode.append(o);}mode.onchange=()=>{initials=mode.value==='initials';};options.append(mode);
    const label=document.createElement('label');label.textContent='Ink colour ';const picker=document.createElement('input');picker.type='color';picker.value=color;picker.setAttribute('aria-label','Ink colour');picker.oninput=()=>{color=picker.value;ctx.strokeStyle=color;ctx.globalCompositeOperation='source-in';ctx.fillStyle=color;ctx.fillRect(0,0,canvas.width,canvas.height);ctx.globalCompositeOperation='source-over';};label.append(picker);options.append(label);dialog.insertBefore(options,canvas);
  }
  const libraryButton=document.createElement('button');libraryButton.type='button';libraryButton.textContent='My signing library';libraryButton.onclick=()=>{dialog.close();openLibrary();};dialog.append(libraryButton);
  const saveLabel=document.createElement('label');const saveCheck=document.createElement('input');saveCheck.type='checkbox';saveCheck.checked=true;saveLabel.append(saveCheck,' Save to my library');dialog.append(saveLabel);
  const use=(src,text=null)=>{if(saveCheck.checked){const name=prompt('Name this saved item',initials?'My initials':type==='stamp'?'My stamp':'My signature');if(name?.trim())saveLibrary({name:name.trim(),type,src,text,color,initials}).catch(()=>toast('Could not save to library.'));}if(type==='stamp'&&src)saveUserStamp(src).catch(e=>console.warn('Stamp storage',e));beginPlacement(type,src,text,color,initials);dialog.close();};
  button('Use drawing',()=>{if(!ink)return toast('Draw on the canvas first.');use(canvas.toDataURL('image/png'));});
  button('Clear',()=>{ctx.clearRect(0,0,canvas.width,canvas.height);ink=false;});
  if(type==='signature'){
    const typed=document.createElement('input');typed.type='text';typed.maxLength=100;typed.placeholder='Or type your name';typed.setAttribute('aria-label','Typed signature');dialog.append(typed);
    button('Use typed signature',()=>{const name=typed.value.trim();if(!name)return toast('Type your signature name.');use(null,name);});
  }else{
    const stored=await getUserStamp().catch(()=>null);
    if(stored)button('Use saved stamp',()=>use(stored));
  }
  const input=document.createElement('input');input.type='file';input.accept='image/png,image/jpeg';input.setAttribute('aria-label','Upload '+type+' image');input.onchange=()=>{
    const f=input.files?.[0];if(!f)return;
    if(!['image/png','image/jpeg'].includes(f.type)||f.size>10_000_000)return toast('Choose a PNG/JPEG under 10 MB.');
    const rd=new FileReader();rd.onload=()=>use(rd.result);rd.onerror=()=>toast('Image could not be loaded.');rd.readAsDataURL(f);
  };dialog.append(input);
  button('Cancel',()=>dialog.close());
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();
}

async function uploadUserStamp() {
  if (!requirePermission('stamp')) return;
  $('#stampInput')?.click();
}

window.addEventListener('DOMContentLoaded', () => {
  wire();
  $('#stampInput')?.addEventListener('change', e => {
    e.stopImmediatePropagation();
    const f = e.target.files?.[0];
    if (!f) return;
    if (!['image/png','image/jpeg'].includes(f.type) || f.size > 10_000_000) return toast('Choose a PNG/JPEG under 10 MB.');
    const rd = new FileReader();
    rd.onload = async () => {
      await saveUserStamp(rd.result);
      beginPlacement('stamp', rd.result);
    };
    rd.readAsDataURL(f);
    e.target.value = '';
  }, true);
  decorateAll();
});

/* Expose pure geometry helpers for export code and deterministic smoke tests.
   No credentials or document contents are exposed here. */
window.MukorobAnnotations = {
  clamp,
  normalRect,
  screenToNormalized,
  normalizedToCss,
  normalizedToPdfPoints
};
