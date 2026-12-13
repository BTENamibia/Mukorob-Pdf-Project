const A=window.MukorobApp;
const bucket='mukorob-cloud';
let activeDialog=null;
function withTimeout(promise,ms=12000){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Cloud request timed out. Check your connection and retry.')),ms);})]).finally(()=>clearTimeout(timer));}
async function cloud(){
 if(activeDialog?.open)return;
 const c=window.MukorobSupabase?.client;
 let uid,store;
 const d=document.createElement('dialog');d.className='mk-signing-dialog mk-cloud-dialog';
 const add=(tag,text,parent=d)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;};
 add('h3','☁ Mukorob Cloud');add('p','Private PDF snapshots. Saving does not remove local files. Edits are flattened into the PDF.');
 const status=add('p','Connecting to Mukorob Cloud…');status.setAttribute('role','status');
 const save=add('button','Save current PDF to Cloud'), close=add('button','Close'), list=add('div','');
 list.className='mk-cloud-list';save.className='mk-cloud-save';
 const search=add('input','');search.type='search';search.placeholder='Search this page of documents';search.setAttribute('aria-label','Search cloud documents');d.insertBefore(search,list);search.oninput=()=>{for(const row of list.querySelectorAll('.mk-cloud-row'))row.hidden=!row.textContent.toLowerCase().includes(search.value.toLowerCase());};
 let busy=false,offset=0;
 save.disabled=true;
 close.onclick=()=>{if(!busy)d.close();};
 d.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
 d.onclose=()=>{d.remove();if(activeDialog===d)activeDialog=null;};
 activeDialog=d;document.body.append(d);d.showModal();
 try{
 if(!c||A.state.auth.user?.authProvider!=='supabase')throw Error('Central account not connected. Sign in with your existing credentials; do not activate again.');
 let timer;const result=await Promise.race([c.auth.getUser(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Cloud connection timed out. Check your internet connection and retry.')),12000);})]).finally(()=>clearTimeout(timer));
 if(!d.open)return;
 if(result.error||!result.data?.user)throw Error('Central session unavailable. Sign out and sign in again.');
 uid=result.data.user.id;if(A.state.auth.user?.authUserId!==uid)throw Error('Account changed. Reopen Cloud.');store=c.storage.from(bucket);status.textContent='Connected. Loading documents…';
 }catch(e){status.textContent=e.message;return;}

 const run=async(fn)=>{if(busy)return;busy=true;save.disabled=true;try{const {data,error}=await withTimeout(c.auth.getUser());if(error||data.user?.id!==uid||A.state.auth.user?.authUserId!==uid||A.state.auth.user?.authProvider!=='supabase')throw Error('Account changed. Reopen Cloud.');await fn();}catch(e){status.textContent=e.message;}finally{busy=false;save.disabled=!A.state.fileBytesForExport;}};
 async function refresh(){
  const {data,error}=await withTimeout(store.list(uid,{limit:50,offset,sortBy:{column:'created_at',order:'desc'}}));if(error)throw error;
  if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed. Reopen Cloud.');
  list.replaceChildren();if(!data.length)add('p','No cloud PDFs on this page.',list);
  for(const f of data){if(!f.id||!f.name.endsWith('.pdf'))continue;const row=add('div','',list);row.className='mk-cloud-row';const name=f.name.replace(/^[0-9a-f-]{36}--/,'');add('span',name+' ',row);const b=add('button','Open',row);b.onclick=()=>run(async()=>{if(!A.requirePermission('open'))return;const {data,error}=await withTimeout(store.download(uid+'/'+f.name),60000);if(error)throw error;const session=await withTimeout(c.auth.getUser());if(session.error||session.data.user?.id!==uid||A.state.auth.user?.authProvider!=='supabase')throw Error('Account changed.');await A.openFile(new File([data],name,{type:'application/pdf'}));d.close();});}
  search.oninput();
  const prev=add('button','Previous',list),next=add('button','Next',list);prev.disabled=offset===0;next.disabled=data.length<50;prev.onclick=()=>run(async()=>{offset=Math.max(0,offset-50);await refresh();});next.onclick=()=>run(async()=>{offset+=50;await refresh();});
 }
 save.onclick=()=>run(async()=>{if(!A.state.fileBytesForExport)throw Error('Open a PDF first.');if(!A.requirePermission('download'))return;for(const a of A.state.annotations){if(!A.requirePermission(a.type==='signature'?'signature':a.type==='stamp'?'stamp':'annotate'))return;}
 const source=A.state.fileBytesForExport,hash=A.state.fileHash,owner=A.state.auth.user?.id;
 const name=(A.state.fileName||'Document.pdf').replace(/[^a-zA-Z0-9._ -]/g,'_').slice(0,120).replace(/\.pdf$/i,'')+'.pdf';
 if(!confirm('Upload a private PDF snapshot to Mukorob Cloud?'))return;
 const bytes=await A.buildWorkingPdfBytes();if(!bytes)throw Error('PDF export failed.');
 if(bytes.byteLength>52428800)throw Error('Pilot supports PDFs up to 50 MB.');
 const {data,error}=await withTimeout(c.auth.getUser());if(error||data.user?.id!==uid||A.state.auth.user?.authUserId!==uid||A.state.auth.user?.id!==owner||A.state.fileHash!==hash||A.state.fileBytesForExport!==source)throw Error('Document or account changed. Retry saving.');
 const {error:uploadError}=await store.upload(uid+'/'+crypto.randomUUID()+'--'+name,new Blob([bytes],{type:'application/pdf'}),{contentType:'application/pdf',upsert:false});if(uploadError)throw uploadError;
 status.textContent='Saved to Cloud.';offset=0;await refresh();});
 try{await refresh();status.textContent='Connected to Mukorob Cloud.';}catch(e){status.textContent=e.message;}finally{busy=false;save.disabled=!A.state.fileBytesForExport;}
}
document.querySelector('#toolCloud')?.addEventListener('click',()=>{document.querySelector('#toolsMenu').hidden=true;cloud().catch(e=>A.toast(e.message));});

document.querySelector('#btnCloud')?.addEventListener('click',()=>cloud().catch(e=>A.toast(e.message)));
