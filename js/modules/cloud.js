const A=window.MukorobApp;
const bucket='mukorob-cloud';
let activeDialog=null;
function withTimeout(promise,ms=12000){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Cloud request timed out. Check your connection and retry.')),ms);})]).finally(()=>clearTimeout(timer));}
async function cloud(mode='cloud'){
 if(activeDialog?.open)return;
 const c=window.MukorobSupabase?.client;
 let uid,store;
 const d=document.createElement('dialog');d.className='mk-signing-dialog mk-cloud-dialog';
 const add=(tag,text,parent=d)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;};
 add('h3',mode==='share'?'Mukorob Share':'☁ Mukorob Cloud');add('p',mode==='share'?'Send and receive private PDFs using central Mukorob accounts.':'Private PDF snapshots. Saving does not remove local files. Edits are flattened into the PDF.');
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

 const editable=add('button','Save editable copy to Cloud');d.insertBefore(editable,list);
 const working=add('button','Browse editable Cloud copies');d.insertBefore(working,list);
 const usage=add('p','Storage usage not yet checked.');d.insertBefore(usage,list);
 const usageButton=add('button','Check my storage usage');d.insertBefore(usageButton,list);
 usageButton.onclick=()=>run(async()=>{const result=await withTimeout(c.rpc('mk_cloud_my_usage'));if(result.error)throw result.error;if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');const v=result.data?.[0];if(!v)throw Error('Usage unavailable.');usage.textContent='Your Cloud PDF storage: '+(Number(v.stored_bytes)/1048576).toFixed(2)+' MiB · '+v.object_count+' files. Excludes signing and annotation database storage.';});
 const run=async(fn)=>{if(busy)return;busy=true;save.disabled=true;try{const {data,error}=await withTimeout(c.auth.getUser());if(error||data.user?.id!==uid||A.state.auth.user?.authUserId!==uid||A.state.auth.user?.authProvider!=='supabase')throw Error('Account changed. Reopen Cloud.');await fn();}catch(e){status.textContent=e.message;}finally{busy=false;save.disabled=!A.state.fileBytesForExport;}};
 const compose=(name,path)=>{
 if(!A.requirePermission('download'))return;
 const modal=document.createElement('dialog');modal.className='mk-signing-dialog mk-cloud-dialog';Object.assign(modal.style,{width:'min(680px,92vw)',maxWidth:'92vw',overflowX:'hidden'});
 add('h3','New document message',modal);add('p','Attachment: '+name,modal);
 const fields={};for(const kind of ['to','cc','bcc']){add('label',kind.toUpperCase()+' — Mukorob User IDs (comma separated)',modal);const input=add('input','',modal);input.type='text';input.placeholder='Enter User ID';input.style.width='100%';fields[kind]=input;}
 add('label','Subject',modal);const subject=add('input','',modal);subject.value=name.slice(0,200);subject.maxLength=200;subject.style.width='100%';
 add('label','Message',modal);const message=add('textarea','',modal);message.rows=5;message.maxLength=4000;message.style.width='100%';
 const info=add('p','Verify recipients before sending.',modal);info.setAttribute('role','status');info.style.whiteSpace='pre-wrap';
 const verify=add('button','Verify recipients',modal),send=add('button','Send',modal),cancel=add('button','Close',modal);send.disabled=true;
 let recipients=[],verified='',sending=false;
 const signature=()=>JSON.stringify(Object.values(fields).map(f=>f.value));
 for(const f of Object.values(fields))f.oninput=()=>{send.disabled=true;verified='';info.textContent='Verify recipients before sending.';};
 const check=async()=>{const session=await withTimeout(c.auth.getUser());if(session.error||session.data.user?.id!==uid||A.state.auth.user?.authUserId!==uid||!modal.open)throw Error('Account changed.');};
 verify.onclick=async()=>{verify.disabled=true;send.disabled=true;verified='';try{await check();const sig=signature(),rows=[],seen=new Set();for(const [kind,input] of Object.entries(fields)){for(const username of input.value.split(',').map(v=>v.trim().toLowerCase()).filter(Boolean)){if(seen.has(username))throw Error('Duplicate recipient: '+username);seen.add(username);if(seen.size>20)throw Error('Maximum 20 recipients per message.');const result=await withTimeout(c.rpc('mk_share_recipient_identity',{username}));if(result.error)throw result.error;if(result.data?.length!==1)throw Error('Recipient unavailable: '+username);rows.push({...result.data[0],kind});}}if(!rows.some(r=>r.kind==='to'))throw Error('Enter at least one To recipient.');await check();if(sig!==signature())throw Error('Recipients changed. Verify again.');recipients=rows;verified=sig;info.textContent=rows.map(r=>r.kind.toUpperCase()+': '+r.full_name+' ('+r.user_id+')').join('\n');send.disabled=false;}catch(e){info.textContent=e.message;}finally{verify.disabled=false;}};
 send.onclick=async()=>{if(sending||verified!==signature())return;sending=true;send.disabled=verify.disabled=cancel.disabled=true;try{await check();if(!confirm('Send this PDF to '+recipients.length+' verified recipient(s) for seven days? Recipients may retain copies.'))return;const result=await c.from('mk_cloud_shares').insert(recipients.map(r=>({recipient_id:r.id,recipient_kind:r.kind,source_path:path,name,subject:subject.value,message:message.value}))).select('id');if(result.error)throw result.error;if(result.data.length!==recipients.length)throw Error('Unexpected delivery record count. Check Sent before retrying.');info.textContent='Successfully shared with '+result.data.length+' recipient(s).';A.toast(info.textContent);status.textContent=info.textContent;verified='';await shares();}catch(e){info.textContent=e.message+' Check Sent before retrying.';verified='';}finally{sending=false;verify.disabled=cancel.disabled=false;send.disabled=verified!==signature();}};
 cancel.onclick=()=>{if(!sending)modal.close();};modal.addEventListener('cancel',e=>{if(sending)e.preventDefault();});modal.onclose=()=>modal.remove();document.body.append(modal);modal.showModal();
 };
 const shareMenu=add('button','Mukorob Share');d.insertBefore(shareMenu,list);
 const shares=async()=>{const result=await withTimeout(c.from('mk_cloud_shares').select('*').order('created_at',{ascending:false}).limit(100));if(result.error)throw result.error;if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');
 const inboxIds=result.data.filter(r=>r.recipient_id===uid).map(r=>r.id);
 let readIds;
 try{
   const receipts=inboxIds.length
     ? await withTimeout(c.from('mk_share_reads').select('share_id').eq('recipient_id',uid).in('share_id',inboxIds))
     : {data:[]};
   if(receipts.error)throw receipts.error;
   readIds=new Set(receipts.data.map(r=>r.share_id));
 }catch{readIds=null;}
 if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');
 list.replaceChildren();
 if(!readIds)add('p','Read status unavailable. Reopen Share to retry.',list).setAttribute('role','status');
 for(const direction of ['Inbox','Sent']){add('h3',direction,list);for(const r of result.data.filter(r=>direction==='Inbox'?r.recipient_id===uid:r.sender_id===uid)){const row=add('div','',list);row.className='mk-cloud-row';const valid=!r.revoked&&Date.parse(r.expires_at)>Date.now();add('strong',r.subject||r.name,row);if(r.message)add('p',r.message,row);add('span',r.name+' · '+(r.revoked?'Revoked':valid?'Expires '+new Date(r.expires_at).toLocaleString():'Expired'),row);
 if(direction==='Inbox'&&readIds?.has(r.id))add('span','Read',row);
 else if(direction==='Inbox'&&valid&&readIds){const read=add('button','Mark as read',row);read.onclick=()=>run(async()=>{const result=await c.from('mk_share_reads').insert({share_id:r.id});if(result.error&&result.error.code!=='23505')throw result.error;read.disabled=true;read.textContent='Read';await pollShare();});}
 if(direction==='Inbox'&&valid){const b=add('button','Open shared PDF',row);b.onclick=()=>run(async()=>{if(!A.requirePermission('open'))return;const result=await withTimeout(store.download(r.source_path),60000);if(result.error)throw result.error;if(A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');await A.openFile(new File([result.data],r.name,{type:'application/pdf'}));d.close();});}
 if(direction==='Sent'&&valid){const b=add('button','Revoke',row);b.onclick=()=>run(async()=>{if(!confirm('Revoke future access? Previously downloaded copies cannot be recalled.'))return;const result=await c.from('mk_cloud_shares').update({revoked:true}).eq('id',r.id).select('id').single();if(result.error)throw result.error;await shares();});}
 }}const back=add('button','Share a saved Cloud PDF',list);back.onclick=()=>run(refresh);search.oninput();};
 shareMenu.onclick=()=>run(shares);
 const workspace=add('button','Company workspaces');d.insertBefore(workspace,list);
 const companies=async()=>{const result=await withTimeout(c.from('organization_members').select('organization_id,permissions,organizations(name,status)').eq('user_id',uid).eq('active',true));if(result.error)throw result.error;if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');return result.data.filter(m=>m.permissions?.workspace_read===true&&m.organizations?.status==='active');};
 const showCompany=async(m)=>{const result=await withTimeout(c.from('mk_workspace_documents').select('id,name,source_path,created_at').eq('organization_id',m.organization_id).order('created_at',{ascending:false}).limit(100));if(result.error)throw result.error;if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');list.replaceChildren();add('h3',m.organizations.name+' — Company workspace',list);if(!result.data.length)add('p','No company documents.',list);for(const r of result.data){const row=add('div','',list);row.className='mk-cloud-row';add('span',r.name,row);const b=add('button','Open',row);b.onclick=()=>run(async()=>{if(!A.requirePermission('open'))return;
 const allowed=(await companies()).some(current=>current.organization_id===m.organization_id);
 if(!allowed){list.replaceChildren();throw Error('Workspace access changed. Reopen Company workspaces.');}
 const result=await withTimeout(store.download(r.source_path),60000);
 if(result.error)throw result.error;
 if(A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');
 await A.openFile(new File([result.data],r.name,{type:'application/pdf'}));d.close();});}const back=add('button','Company workspaces',list);back.onclick=()=>run(showCompanies);search.oninput();};
 const showCompanies=async()=>{const memberships=await companies();list.replaceChildren();add('h3','Company workspaces',list);if(!memberships.length)add('p','No authorised company workspaces. Contact your administrator.',list);for(const m of memberships){const b=add('button',m.organizations.name,list);b.onclick=()=>run(()=>showCompany(m));}const back=add('button','Personal PDF snapshots',list);back.onclick=()=>run(refresh);};
 workspace.onclick=()=>run(showCompanies);
 async function refresh(){
  const {data,error}=await withTimeout(store.list(uid,{limit:50,offset,sortBy:{column:'created_at',order:'desc'}}));if(error)throw error;
  if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed. Reopen Cloud.');
  list.replaceChildren();if(!data.length)add('p','No cloud PDFs on this page.',list);
  for(const f of data){if(!f.id||!f.name.endsWith('.pdf')||/^[0-9a-f-]{36}--editable\.pdf$/.test(f.name))continue;const row=add('div','',list);row.className='mk-cloud-row';const name=f.name.replace(/^[0-9a-f-]{36}--/,'');add('span',name+' ',row);const publish=add('button','Publish to company',row);publish.onclick=()=>run(async()=>{if(!A.requirePermission('download'))return;const memberships=(await companies()).filter(m=>m.permissions?.workspace_publish===true);if(!memberships.length)throw Error('No authorised publishing workspace.');const picker=document.createElement('dialog');picker.className='mk-signing-dialog';add('h3','Publish '+name+' to company',picker);for(const m of memberships){const choice=add('button',m.organizations.name,picker);choice.onclick=()=>{picker.close();run(async()=>{if(!confirm('Publish this PDF to '+m.organizations.name+'? Authorised company members can retain copies.'))return;const result=await c.from('mk_workspace_documents').insert({organization_id:m.organization_id,name,source_path:uid+'/'+f.name});if(result.error)throw result.error;status.textContent='Published to company workspace.';await showCompany(m);});};}const cancel=add('button','Cancel',picker);cancel.onclick=()=>picker.close();picker.onclose=()=>picker.remove();document.body.append(picker);picker.showModal();});const share=add('button','Share',row);share.onclick=()=>compose(name,uid+'/'+f.name);const b=add('button','Open',row);b.onclick=()=>run(async()=>{if(!A.requirePermission('open'))return;const {data,error}=await withTimeout(store.download(uid+'/'+f.name),60000);if(error)throw error;const session=await withTimeout(c.auth.getUser());if(session.error||session.data.user?.id!==uid||A.state.auth.user?.authProvider!=='supabase')throw Error('Account changed.');await A.openFile(new File([data],name,{type:'application/pdf'}));d.close();});}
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
 editable.onclick=()=>run(async()=>{
 const source=A.state.fileBytesForExport;if(!source)throw Error('Open a PDF first.');
 if(!A.requirePermission('download')||!A.requirePermission('annotate'))return;
 const annotations=structuredClone(A.state.annotations),rotations=[...A.state.pageRotations.entries()];
 for(const a of annotations)if(!A.requirePermission(a.type==='signature'?'signature':a.type==='stamp'?'stamp':'annotate'))return;
 const name=(A.state.fileName||'Document.pdf').slice(0,200),id=crypto.randomUUID(),source_path=uid+'/'+id+'--editable.pdf';
 if(source.byteLength>52428800||new Blob([JSON.stringify(annotations)]).size>2097152)throw Error('Editable copy exceeds pilot limits.');
 if(!confirm('Save the editable source and annotations privately to Cloud?'))return;
 const {error}=await store.upload(source_path,new Blob([source],{type:'application/pdf'}),{contentType:'application/pdf',upsert:false});if(error)throw error;
 if(A.state.auth.user?.authUserId!==uid)throw Error('Account changed after source upload.');
 const parentMatch=/^library-cloud-([0-9a-f-]{36})$/i.exec(A.state.fileHash||'');
 const result=await c.from('mk_cloud_checkpoints').insert({id,name,source_path,annotations,rotations,...(parentMatch?{parent_id:parentMatch[1]}:{})});
 if(result.error)throw Error('Source uploaded, but editable metadata could not be saved: '+result.error.message);
 status.textContent='Editable copy saved to Cloud.';
 });
 let category='active';
 const browse=async()=>{
 const {data,error}=await withTimeout(c.from('mk_cloud_checkpoints').select('id,name,source_path,folder,favourite,archived,trashed_at,parent_id,created_at').order('created_at',{ascending:false}).limit(100));if(error)throw error;
 if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');
 list.replaceChildren();if(!data.length)add('p','No editable Cloud copies.',list);
 const categories=add('select','',list);categories.setAttribute('aria-label','Editable Cloud category');for(const [value,label] of [['active','Active'],['favourites','Favourites'],['archive','Archive'],['trash','Recycle bin']]){const o=add('option',label,categories);o.value=value;}categories.value=category;categories.onchange=()=>run(async()=>{category=categories.value;await browse();});
 for(const r of data.filter(r=>category==='trash'?r.trashed_at:!r.trashed_at&&(category==='archive'?r.archived:!r.archived&&(category!=='favourites'||r.favourite)))){const row=add('div','',list);row.className='mk-cloud-row';add('span',r.name+(r.folder?' · '+r.folder:''),row);
 const change=async(patch)=>{const result=await c.from('mk_cloud_checkpoints').update(patch).eq('id',r.id).select('id').single();if(result.error)throw result.error;await browse();};
 if(r.trashed_at){const restore=add('button','Restore',row);restore.onclick=()=>run(()=>change({trashed_at:null}));continue;}
 const fav=add('button',r.favourite?'Unfavourite':'Favourite',row);fav.onclick=()=>run(()=>change({favourite:!r.favourite}));
 const folder=add('button','Move to folder',row);folder.onclick=()=>run(async()=>{const name=prompt('Folder name (blank for Unfiled)',r.folder||'');if(name!==null)await change({folder:name.trim().slice(0,120)||null});});
 const archive=add('button',r.archived?'Unarchive':'Archive',row);archive.onclick=()=>run(()=>change({archived:!r.archived}));
 const trash=add('button','Recycle bin',row);trash.onclick=()=>run(async()=>{if(confirm('Move this editable copy to the recycle bin?'))await change({trashed_at:new Date().toISOString()});});
 const history=add('button','Version history',row);history.onclick=()=>run(async()=>{
 const result=await withTimeout(c.from('mk_cloud_checkpoints').select('id,name,parent_id,created_at').order('created_at',{ascending:false}).limit(500));if(result.error)throw result.error;
 if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');
 const ids=new Set([r.id]);let changed=true;while(changed){changed=false;for(const v of result.data){if(ids.has(v.id)&&v.parent_id&&!ids.has(v.parent_id)){ids.add(v.parent_id);changed=true;}if(v.parent_id&&ids.has(v.parent_id)&&!ids.has(v.id)){ids.add(v.id);changed=true;}}}
 const lines=result.data.filter(v=>ids.has(v.id)).map(v=>v.name+' — '+new Date(v.created_at).toLocaleString());
 alert('Related saved versions (latest 500 records):\n'+lines.join('\n'));
 });
 const button=add('button','Continue editing',row);button.onclick=()=>run(async()=>{
 if(!A.requirePermission('open')||!A.requirePermission('annotate'))return;
 const detail=await withTimeout(c.from('mk_cloud_checkpoints').select('annotations,rotations').eq('id',r.id).single());if(detail.error)throw detail.error;
 if(A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');
 const {annotations,rotations}=detail.data;
 for(const a of annotations)if(!A.requirePermission(a.type==='signature'?'signature':a.type==='stamp'?'stamp':'annotate'))return;
 const result=await withTimeout(store.download(r.source_path),60000);if(result.error)throw result.error;
 if(A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');
 await A.openFile(new File([result.data],r.name,{type:'application/pdf'}),null,{docId:'cloud-'+r.id,userId:A.currentUserId(),workingAnnotations:annotations,workingRotations:rotations});d.close();
 });}
 const back=add('button','Back to PDF snapshots',list);back.onclick=()=>run(refresh);search.oninput();
 };
 working.onclick=()=>run(browse);
 try{if(mode==='share'){for(const el of [save,editable,working,usage,usageButton,workspace,shareMenu])el.hidden=true;await shares();status.textContent='Connected to Mukorob Share.';}else{await refresh();status.textContent='Connected to Mukorob Cloud.';}}catch(e){status.textContent=e.message;}finally{busy=false;save.disabled=!A.state.fileBytesForExport;}
}
document.querySelector('#toolCloud')?.addEventListener('click',()=>{document.querySelector('#toolsMenu').hidden=true;cloud().catch(e=>A.toast(e.message));});

document.querySelector('#btnCloud')?.addEventListener('click',()=>cloud().catch(e=>A.toast(e.message)));

const cloudButton=document.querySelector('#btnCloud');if(cloudButton&&!document.querySelector('#btnShare')){const b=document.createElement('button');b.id='btnShare';b.className='icon-btn';b.title='Mukorob Share';b.setAttribute('aria-label','Mukorob Share');b.textContent='↗';cloudButton.after(b);b.onclick=()=>cloud('share').catch(e=>A.toast(e.message));}

let sharePollBusy=false,sharePollOwner=null,shareSeen=new Set();
async function pollShare(){
 const b=document.querySelector('#btnShare'),u=A.state.auth.user,c=window.MukorobSupabase?.client;
 if(!b)return;
 const uid=u?.authProvider==='supabase'?u.authUserId:null;
 if(sharePollOwner!==uid){sharePollOwner=uid;shareSeen=new Set();b.textContent='↗';b.title='Mukorob Share';b.setAttribute('aria-label',b.title);}
 if(!uid||!c||sharePollBusy||document.hidden)return;
 sharePollBusy=true;
 try{const result=await withTimeout(c.rpc('mk_share_unread'));if(result.error)throw result.error;if(A.state.auth.user?.authUserId!==uid||sharePollOwner!==uid)return;
 const rows=result.data||[],n=rows.length;
 b.textContent=n?'↗ '+(n>100?'100+':n):'↗';b.title='Mukorob Share — '+(n>100?'100+':n)+' unread';b.setAttribute('aria-label',b.title);
 const fresh=rows.filter(r=>!shareSeen.has(r.id));for(const r of rows)shareSeen.add(r.id);
 if(fresh.length)A.toast('Mukorob Share: '+fresh.length+' new document message(s). Open Share to review.');
 }catch(e){/* Retain last confirmed unread count on temporary network failure. */}finally{sharePollBusy=false;}
}
setInterval(pollShare,30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollShare();});setTimeout(pollShare,3000);
